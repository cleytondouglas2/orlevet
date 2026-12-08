import { audit, one, run, transaction } from './db.js'
import { authorizedInvoiceXml, validateFiscalXml } from './sefaz-invoice.js'
import { inspectCompanyCertificate } from './sefaz-distribution.js'
import { SefazError } from './sefaz-soap.js'
import { queueFiscalRejection } from './operation-rules.js'

const finalCodes=new Set(['100','150'])
const cancelledCodes=new Set(['101','151','155'])
const duplicateCodes=new Set(['204','205','539'])
const deniedCodes=new Set(['110','301','302','303'])
const transientCodes=new Set(['105','106','108','109','137','999','656'])
const queryThenRetryDelay=60000

export function authorityOptions(row,settings,errors) {
  if (!row.sefaz_key) errors.conflict('Este documento anterior não tem uma chave registrada para consulta direta.')
  if (row.issuer!==settings?.profile.cnpj) errors.conflict('Configure o certificado A1 do CNPJ emitente desta nota.')
  const cert=certificateFor(settings,errors)
  return {key:row.sefaz_key,uf:row.sefaz_uf,model:row.model,environment:row.environment,emissionType:row.emission_type,cert}
}

export function certificateFor(settings,errors,sign=false) {
  try { return inspectCompanyCertificate(settings?.credentials,settings?.profile.cnpj,Date.now(),sign) }
  catch (error) { errors.conflict(error.message) }
}

async function changeFromResponse(row,result,operation) {
  const protocol=result.protocol
  const code=protocol?.code||result.code
  const message=String(protocol?.message||result.message||'').slice(0,240)
  const receipt=/^\d{15,17}$/.test(result.receipt||'')?result.receipt:null
  if (!/^\d{3}$/.test(code||'')) throw new SefazError()
  if (operation==='consult'&&cancelledCodes.has(result.code)&&result.key===row.sefaz_key)
    return {status:'cancelado',code:result.code,message:String(result.message||'').slice(0,240),receipt}
  if (finalCodes.has(code)) {
    if (protocol?.key!==row.sefaz_key||protocol.digest!==row.digest||!/^\d{15,17}$/.test(protocol.number||'')||
        !Number.isFinite(Date.parse(protocol.receivedAt))||!protocol.xml)
      throw new SefazError('O protocolo não corresponde à chave e ao XML assinados pela Orlevet.')
    const authorized=authorizedInvoiceXml(row.signed_xml,protocol.xml)
    if (!(await validateFiscalXml(authorized,'authorized')).valid) throw new SefazError('O protocolo recebido não passou na verificação do leiaute fiscal.')
    return {status:'autorizado',code,message,receipt,authorized}
  }
  if (deniedCodes.has(code)) return {status:'denegado',code,message,receipt}
  if (operation==='consult') {
    if (row.status==='contingencia'&&!row.last_sent_at&&code==='217')
      return {status:'contingencia',code,message,receipt}

    if (code==='217'&&result.key===row.sefaz_key&&Date.now()-row.last_sent_at>=queryThenRetryDelay)
      return {status:'nao_localizada',code,message,receipt}
    return null
  }
  if (['108','109','114'].includes(code)&&row.emission_type!=='1')
    return {status:'contingencia',code,message,receipt}
  if (code==='103'&&receipt||code==='105') return {status:'processando_autorizacao',code,message,receipt}
  if (duplicateCodes.has(code)||transientCodes.has(code)||/^1\d{2}$/.test(code))
    return {status:'indeterminado',code,message,receipt}
  return {status:'erro_autorizacao',code,message,receipt}
}

async function record(ctx,row,change,operation) {
  if (!change) return
  await transaction(ctx.db,async()=>{
    const current=await one(ctx.db,`SELECT id,model,environment,number,series,reference,status,sefaz_key,digest,last_sent_at,receipt
      FROM fiscal_documents WHERE company_id=? AND id=?`,ctx.company.id,row.id)
    if (!current||current.sefaz_key!==row.sefaz_key||current.digest!==row.digest||current.last_sent_at!==row.last_sent_at) return
    if (current.status==='cancelado'||current.status==='denegado'||
      current.status==='autorizado'&&change.status!=='cancelado'||
      current.status==='erro_autorizacao'&&change.status==='nao_localizada'||
      current.status==='transmitindo'&&operation==='consult'&&change.status==='nao_localizada'&&Date.now()-current.last_sent_at<queryThenRetryDelay) return
    const authorized=change.status==='autorizado'
    const now=Date.now()
    await run(ctx.db,`UPDATE fiscal_documents SET status=?,authority_code=?,authority_message=?,
      receipt=COALESCE(?,receipt),authorized_xml=COALESCE(?,authorized_xml),access_key=CASE WHEN ?=1 THEN sefaz_key ELSE access_key END,updated_at=?
      WHERE company_id=? AND id=?`,change.status,change.code,change.message,change.receipt,change.authorized||null,authorized?1:0,now,
      ctx.company.id,row.id)
    await queueFiscalRejection(ctx,current,change,now)
    await audit(ctx.db,ctx.company.id,ctx.user.id,'Retorno SEFAZ '+change.code+' · '+change.status,row.id)
  })
}

export async function transmitSigned(ctx,row,options) {
  try {
    const response=await ctx.sefaz.authorize({...options,signed:row.signed_xml,lot:row.lot})
    await record(ctx,row,await changeFromResponse(row,response,'authorize'),'authorize')
  } catch (error) {
    // A broken connection may still have delivered the signed note to the authority.
    if (error.code&&!['ECONNRESET','ETIMEDOUT','ECONNREFUSED','ENOTFOUND'].includes(error.code)) throw error
    await run(ctx.db,`UPDATE fiscal_documents SET status='indeterminado',authority_message=?,updated_at=?
      WHERE company_id=? AND id=? AND status='transmitindo' AND last_sent_at=?`,
      'O envio não foi confirmado. Consulte a chave na SEFAZ antes de tentar novamente.',Date.now(),ctx.company.id,row.id,row.last_sent_at)
  }
}
export async function consultDirect(ctx,row,settings,errors) {
  const options=authorityOptions(row,settings,errors)
  try {
    let result
    let operation='consult'
    if (row.receipt&&row.status==='processando_autorizacao') {
      operation='receipt'
      result=await ctx.sefaz.receipt({...options,receipt:row.receipt})
    }
    if (!result||result.code==='106') {
      operation='consult'
      result=await ctx.sefaz.consult(options)
    }
    const change=await changeFromResponse(row,result,operation)
    if (!change) {
      if (result.code==='217') errors.conflict('A nota ainda não foi localizada. Aguarde um minuto após o envio e consulte novamente.')
      errors.conflict('A consulta ainda não confirmou a situação da nota (retorno '+result.code+').')
    }
    await record(ctx,row,change,operation)
  } catch (error) {
    if (error.status) throw error
    errors.conflict(error instanceof SefazError&&error.message?error.message:'A SEFAZ não confirmou a consulta. Tente novamente antes de reenviar.')
  }
}
