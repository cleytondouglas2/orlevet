import { attempt, digest } from './auth.js'
import { all, audit, insertId, one, run, transaction } from './db.js'
import { loadSettings } from './fiscal.js'
import { decodeInvoice, DistributionError, inspectCompanyCertificate, invoiceFromXml, maxInvoiceBytes, validInvoiceKey } from './sefaz-distribution.js'

export const stockInvoicePath=ctx=>ctx.base+'/empresa/'+ctx.company.slug+'/estoque/notas'
export const reviewWindow=20*60000
const maxStock=100000000
const hour=60*60000

export function stockInvoice(ctx,id) {
  return one(ctx.db,'SELECT * FROM stock_invoice_receipts WHERE company_id=? AND id=?',ctx.company.id,id)
}

function submittedXml(form,bad) {
  const base64=form.get('xml')||''
  if (!base64||base64.length>Math.ceil(maxInvoiceBytes/3)*4) bad('Selecione um arquivo XML de até 700 KB.')
  const bytes=Buffer.from(base64,'base64')
  if (bytes.toString('base64')!==base64||bytes.length>maxInvoiceBytes) bad('Selecione um arquivo XML válido de até 700 KB.')
  return decodeInvoice(bytes)
}

export async function verifyStockInvoice(ctx,errors) {
  const {form,company,db,distribution}=ctx
  const {select,value,bad,conflict}=errors
  const source=select(form,'source',['xml','key'])
  let settings,invoice,xml
  try {
    settings=await loadSettings(ctx)
    if (!settings?.profile.cnpj) conflict('Configure o CNPJ e o certificado A1 da empresa na Central fiscal.')
    const {cnpj,uf}=settings.profile
    const upload=source==='xml'?invoiceFromXml(submittedXml(form,bad),cnpj):null
    const key=upload?.key||value(form,'access_key',60,true).replace(/\s+/g,'')
    if (!validInvoiceKey(key)) bad('Informe a chave de acesso válida de 44 dígitos de uma NF-e (modelo 55).')
    const existing=await one(db,'SELECT id,received_at FROM stock_invoice_receipts WHERE company_id=? AND access_key=?',company.id,key)
    if (existing?.received_at) return existing.id
    const cert=await distribution.inspect(settings.credentials,cnpj)
    const limitKey='sefaz-chave:'+digest(cnpj)
    const blockKey='sefaz-pausa:'+digest(cnpj)
    const blocked=await one(db,'SELECT reset_at FROM login_attempts WHERE key=?',blockKey)
    if (blocked?.reset_at>Date.now()||!await attempt(db,limitKey,18,hour)) {
      conflict('Limite de consultas à SEFAZ para este CNPJ. Aguarde até uma hora e tente novamente.')
    }
    try { xml=await distribution.lookup({cnpj,uf,key,cert}) }
    catch(error) {
      if (error.code==='656') await run(db,`INSERT INTO login_attempts VALUES (?,1,?)
        ON CONFLICT(key) DO UPDATE SET reset_at=excluded.reset_at`,blockKey,Date.now()+hour)
      throw error
    }
    invoice=invoiceFromXml(xml,cnpj,key)
    if (upload&&JSON.stringify(upload)!==JSON.stringify(invoice)) {
      conflict('Os dados do arquivo enviado divergem do XML distribuído pela SEFAZ. Confira com o fornecedor ou consulte pela chave.')
    }
  } catch(error) {
    if (error instanceof DistributionError) conflict(error.message)
    throw error
  }
  return transaction(db,async()=>{
    const latest=await one(db,'SELECT updated_at FROM fiscal_settings WHERE company_id=?',company.id)
    if (latest?.updated_at!==settings.updated_at) conflict('A configuração fiscal mudou. Consulte a NF-e novamente.')
    const now=Date.now()
    await run(db,'DELETE FROM stock_invoice_receipts WHERE company_id=? AND received_at IS NULL AND verified_at<? AND access_key<>?',
      company.id,now-reviewWindow,invoice.key)
    const prior=await one(db,'SELECT id,received_at FROM stock_invoice_receipts WHERE company_id=? AND access_key=?',company.id,invoice.key)
    if (prior) {
      if (!prior.received_at) await run(db,`UPDATE stock_invoice_receipts SET source=?,xml=?,invoice=?,settings_updated_at=?,verified_at=?
        WHERE company_id=? AND id=?`,source,xml,JSON.stringify(invoice),settings.updated_at,now,company.id,prior.id)
      return prior.id
    }
    return insertId(db,`INSERT INTO stock_invoice_receipts(company_id,access_key,source,xml,invoice,settings_updated_at,verified_at)
      VALUES (?,?,?,?,?,?,?)`,company.id,invoice.key,source,xml,JSON.stringify(invoice),settings.updated_at,now)
  })
}

export async function receiveStockInvoice(ctx,id,errors) {
  const {company,db,form,user}=ctx
  const {bad,conflict,missing,value}=errors
  return transaction(db,async()=>{
    const record=await stockInvoice(ctx,id)
    if (!record) missing()
    if (record.received_at) return
    const now=Date.now()
    if (record.verified_at<now-reviewWindow) conflict('A conferência expirou. Consulte a NF-e novamente antes de dar entrada.')
    const settings=await one(db,'SELECT updated_at FROM fiscal_settings WHERE company_id=?',company.id)
    if (settings?.updated_at!==record.settings_updated_at) conflict('A configuração fiscal mudou. Consulte a NF-e novamente.')
    if (form.get('verified_at')!==String(record.verified_at)) conflict('A nota foi consultada novamente. Reabra a conferência antes de dar entrada.')
    if (form.get('confirm_receipt')!=='1') bad('Confirme que conferiu os produtos e as quantidades recebidas.')
    const products=new Map((await all(db,"SELECT id,sku FROM products WHERE company_id=? AND item_type='goods'",company.id)).map(p=>[p.sku,p]))
    const invoice=JSON.parse(record.invoice)
    const allocations=invoice.items.map(item=>{
      const sku=value(form,'sku_'+item.index,32,true).toUpperCase()
      const product=products.get(sku)
      const unitsText=value(form,'units_'+item.index,8,true)
      const units=Number(unitsText)
      if (!product||!/^\d{1,8}$/.test(unitsText)||units<1) bad('Informe uma mercadoria cadastrada e uma quantidade inteira para o item '+item.index+'.')
      return {index:item.index,sku,productId:product.id,units}
    })
    const changes=new Map()
    for (const {productId,units} of allocations) changes.set(productId,(changes.get(productId)||0)+units)
    for (const [productId,units] of changes) {
      if (units>maxStock||!(await run(db,`UPDATE products SET stock=stock+?
        WHERE company_id=? AND id=? AND item_type='goods' AND stock<=?`,units,company.id,productId,maxStock-units)).changes)
        conflict('O recebimento excede o limite de saldo de um produto.')
      await run(db,'INSERT INTO stock_movements(company_id,product_id,delta,description,created_at) VALUES (?,?,?,?,?)',
        company.id,productId,units,'Entrada por NF-e '+invoice.number+' · série '+invoice.series+' · '+invoice.issuer,now)
    }
    await run(db,`UPDATE stock_invoice_receipts SET received_at=?,received_by=?,allocations=?
      WHERE company_id=? AND id=?`,now,user.id,JSON.stringify(allocations),company.id,id)
    await audit(db,company.id,user.id,'Entrada de estoque por NF-e confirmada',id)
  })
}
