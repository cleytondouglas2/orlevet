import { audit, transaction } from './db.js'
import { once } from './care.js'
import { retailModule } from './plans.js'
import { expireHolds, journeyAction, liveOperation, operationAction, recoveryAction, recoveryData, waitAction, waitlistData } from './partner-care.js'
import { cash, financeAction, moneyAlerts, partnerRoot, stockData } from './partner-finance.js'
import { preferencesAction, referralAction, referralPdf } from './partner-network.js'
import { money, operationMarkup, partnerPage, partnerSections, partnerTutorPage } from './partner-pages.js'

const actions=new Map()
const add=(names,section,fn,tutor=false)=>names.split(' ').forEach(name=>actions.set(name,{section,fn,tutor}))
add('importar conciliar vincular-venda','caixa',financeAction)
add('custo','margem',financeAction)
add('sala ocupar-sala avisar-atraso','visao',operationAction)
add('lote pedido material aprovar-estoque receber-estoque cancelar-estoque transferir','estoque',financeAction)
add('convidar','agenda',waitAction)
add('entrar-lista sair-lista aceitar-encaixe recusar-encaixe','agenda',waitAction,true)
add('criar-jornada revisar-jornada','jornadas',journeyAction)
add('responder-jornada','jornadas',journeyAction,true)
add('comparar','comparativo',preferencesAction)
add('publicar-rede','rede',preferencesAction)
add('encaminhar aceitar-rede recusar-rede concluir-rede','rede',referralAction)
add('autorizar-rede revogar-rede','rede',referralAction,true)
add('rascunho-contato enviar-contato cancelar-contato','recuperacao',recoveryAction)
add('responder-contato','recuperacao',recoveryAction,true)

export async function partnerAction(ctx,action,services,errors) {
  const details=actions.get(action)
  if (!details) errors.missing()
  const tutor=ctx.company.role==='tutor'
  if (details.tutor!==tutor) errors.forbidden()
  if (!tutor&&!partnerSections(ctx).some(section=>section[0]===details.section)) errors.forbidden()
  await expireHolds(ctx)
  await transaction(ctx.db,async()=>{
    if (!await once(ctx,errors)) return
    if (details.fn===waitAction||details.fn===recoveryAction) await details.fn(ctx,action,services,errors)
    else await details.fn(ctx,action,errors)
    if (details.tutor&&details.fn===waitAction) await audit(ctx.db,ctx.company.id,ctx.user.id,'Portal tutor · '+action,'')
  })
  return partnerRoot(ctx)+'?salvo'+(tutor?'':'&aba='+details.section)
}

export async function partnerCopilot(ctx,services,question,errors) {
  if (ctx.company.role==='tutor') errors.forbidden()
  const q=String(question||'').trim().slice(0,180).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  const finance=cash(ctx)&&retailModule(ctx.company)
  const root=partnerRoot(ctx)
  const result=(text,label,tab)=>({text:'Au! '+text,label,url:root+'?aba='+tab})
  if (/pix|caixa|concili|dinheiro|cobran/.test(q)) {
    if (!finance) return result('Esta conta não tem acesso ao radar financeiro. Posso consultar a operação de hoje.','Ver operação','visao')
    const d=await moneyAlerts(ctx)
    const pending=d.receipts.filter(r=>!/pix/.test(q)||r.method==='Pix')
    const total=pending.reduce((sum,r)=>sum+r.cents,0)
    return result(pending.length?pending.length+' recebimento(s) importado(s) aguardam conciliação, somando '+money(total)+'.':
      'A fila de recebimentos importados está em dia. Veja o radar para revisar atendimentos, caixas e documentos fiscais.','Ver registros no radar','caixa')
  }
  if (/estoque|lote|vencim|repos/.test(q)) {
    if (!finance) return result('Esta conta não tem acesso ao estoque gerencial. Posso consultar a operação do dia.','Ver operação','visao')
    const d=await stockData(ctx)
    return result(d.lots.length+' lote(s) registrado(s) vencem em até 45 dias ou já venceram. Há '+d.suggestions.length+' sugestão(ões) exibidas de reposição.',
      'Revisar lotes e pedidos','estoque')
  }
  if (/encaix|cancel|espera|vag[ao]/.test(q)) {
    const d=await waitlistData(ctx,services)
    return result(d.cancellations.filter(slot=>slot.matches.length).length+' horário(s) cancelado(s) têm alguém compatível na lista. Você pode escolher o tutor e aprovar o convite.',
      'Revisar convites de encaixe','agenda')
  }
  if (/mensage|recuper|contat|rascunh/.test(q)) {
    const data=await recoveryData(ctx)
    const candidate=data.candidates[0]
    if (!candidate) return result('Nenhum contato elegível apareceu no histórico recente. Você pode preparar uma mensagem no painel para um tutor com consentimento.',
      'Abrir recuperação','recuperacao')
    return {text:'Au! Separei uma sugestão de retorno. Abra o rascunho para revisar a mensagem antes de aprovar o envio.',
      label:'Revisar mensagem sugerida',url:root+'?aba=recuperacao&pet='+candidate.id+'&servico='+encodeURIComponent(candidate.service)+'#rascunho'}
  }
  if (/resum|hoje|atras|operac|agenda/.test(q)) {
    const d=await liveOperation(ctx)
    const awaiting=d.appointments.filter(a=>a.status==='Agendado'&&!a.partner_hold_until).length
    const late=d.appointments.filter(a=>a.late).length
    return result(awaiting+' atendimento(s) estão na fila de hoje e '+late+' já passaram 15 minutos do horário. Há '+d.cases.length+' cuidado(s) em andamento visíveis para sua conta.',
      'Acompanhar fila ao vivo','visao')
  }
  return result('Posso consultar a agenda e os encaixes ou preparar um contato de retorno. Administradores de varejo também podem perguntar por Pix, caixa e lotes.',
    'Abrir opções do Tico','tico')
}

export async function partnerRoute(ctx,path,services,errors) {
  const tutor=ctx.company.role==='tutor'
  const permit=section=>partnerSections(ctx).some(item=>item[0]===section)
  if (ctx.method==='GET'&&path==='parceiro') {
    await expireHolds(ctx)
    return {html:tutor?await partnerTutorPage(ctx,services,errors):await partnerPage(ctx,services,errors)}
  }
  if (ctx.method==='GET'&&path==='parceiro/ao-vivo') {
    if (!permit('visao')) errors.forbidden()
    await expireHolds(ctx)
    return {html:operationMarkup(ctx,await liveOperation(ctx))}
  }
  if (ctx.method==='GET'&&path==='parceiro/tico') {
    if (!permit('tico')) errors.forbidden()
    await expireHolds(ctx)
    return {json:await partnerCopilot(ctx,services,ctx.url.searchParams.get('q'),errors)}
  }
  const attachment=path.match(/^parceiro\/anexo\/(\d+)$/)
  if (ctx.method==='GET'&&attachment) return {pdf:await referralPdf(ctx,errors.numeric(attachment[1]),errors)}
  const action=path.match(/^parceiro\/acao\/([a-z-]+)$/)
  if (ctx.method==='POST'&&action) return {redirect:await partnerAction(ctx,action[1],services,errors)}
  errors.missing()
}
