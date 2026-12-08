import { authorityFor, svcType } from './sefaz-soap.js'
import { fiscalDateTime } from './sefaz-invoice.js'

export async function serviceAvailability(ctx,options) {
  const {uf,model,environment,emissionType}=options
  const authority=authorityFor(uf,model,environment,emissionType)
  if (!authority) return {state:'unknown',message:'Autorizador indisponível para a configuração informada.'}
  try {
    const {code,message}=await ctx.sefaz.status(options)
    const state=code==='107'||['6','7'].includes(emissionType)&&code==='113'?'operating':
      ['108','109','114'].includes(code)?'unavailable':'unknown'
    return {state,code,message,uf,authority:authority.name}
  } catch(error) {
    return {state:error.unavailable?'unavailable':'unknown',uf,authority:authority.name,
      message:error.unavailable?'Sem conexão com a SEFAZ.':'A resposta do autorizador não pôde ser confirmada.'}
  }
}

export async function firstEmissionMode(ctx,options,errors) {
  const {uf,model}=options
  const status=await serviceAvailability(ctx,options)
  if (status.state==='operating') return {type:'1'}
  if (status.state!=='unavailable') errors.conflict(
    'A disponibilidade da SEFAZ não foi confirmada. Confira a conexão e o certificado antes de transmitir.'
  )
  const reason=status.code?'Indisponibilidade do autorizador SEFAZ. Retorno '+status.code+'.':
    'Indisponibilidade de comunicação com o autorizador SEFAZ.'
  const at=fiscalDateTime(uf)
  if (model==='nfce') return {type:'9',at,reason}
  const type=svcType(uf)
  if (!type||(await serviceAvailability(ctx,{...options,emissionType:type})).state!=='operating')
    errors.conflict('O autorizador da UF está indisponível e a SVC não está ativa. A NF-e fica aguardando a volta da autorização.')
  return {type,at,reason}
}

export async function requireSefazAvailable(ctx,options,errors) {
  const status=await serviceAvailability(ctx,options)
  if (status.state!=='operating') errors.conflict(
    status.state==='unavailable'?'A SEFAZ está indisponível. A nota continua aguardando autorização.':
      'O sistema não conseguiu confirmar o serviço da SEFAZ. A nota continua aguardando autorização.'
  )
}
