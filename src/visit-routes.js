import { attempt } from './auth.js'
import { transaction } from './db.js'
import { once } from './care.js'
import { isClinicalOperator, serviceDepartment } from './staff-functions.js'
import { addClinicalPhoto, bedsideAction, clinicalPhotoFile, saveVoiceConsent, voiceDraft } from './clinical-toolkit.js'
import { callVisit, collectPet, ensureVisit, hasReception, lobbyTickets, makePickup, mobilityRoot, passPattern, privateArrival, publicArrival,
  setLobby, staffArrive, visitByCode, visitLobby } from './connected-visits.js'
import { arrivalPage, bedsidePage, identityPath, lobbyPage, mobilityHome, offlinePublicPage, photosPage, privatePassPage, visitPage } from './visit-pages.js'
import { offlineSnapshot, syncOffline } from './visit-offline.js'

const publicMatch=/^\/(?:recepcao\/([\w-]{43})(?:\/(totem|ler|chamadas))?|chegada\/([\w-]{43})|offline\/orlevet)$/
const offlineAllowed=ctx=>Boolean(hasReception(ctx)||serviceDepartment(ctx.company))
function readCode(raw,type,origin,errors) {
  if (passPattern.test(raw||'')) return raw
  let url
  try { url=new URL(raw) } catch { errors.bad('Leia o QR Code ou digite o código informado.') }
  const rule=type==='arrival'?/^\/chegada\/([\w-]{43})$/:/^\/(?:demo\/)?empresa\/[a-z0-9-]+\/mobilidade\/visita\/([\w-]{43})$/
  const match=rule.exec(url.pathname)
  if (url.origin!==origin||!match||url.search||url.hash) errors.bad('Use uma identificação válida da Orlevet.')
  return match[1]
}
export function isPublicVisitPath(path) { return publicMatch.test(path) }
export async function publicVisitRoute(ctx,errors) {
  const [,board,mode,pass]=publicMatch.exec(ctx.route)
  const get=ctx.method==='GET'
  if (ctx.route==='/offline/orlevet'&&get) return {html:offlinePublicPage(),offlineShell:true}
  if (pass&&(get||ctx.method==='POST')) {
    const station=ctx.url.searchParams.get('totem')
    if (station&&!passPattern.test(station)) errors.missing()
    return {html:arrivalPage(await publicArrival(ctx.db,pass,!get,errors,station),station)}
  }
  if (board&&get) {
    const lobby=await visitLobby(ctx.db,board,errors)
    if (mode==='ler') return {redirect:'/chegada/'+readCode(ctx.url.searchParams.get('code'),'arrival',ctx.origin,errors)+'?totem='+board}
    if (mode==='chamadas') return {json:{tickets:await lobbyTickets(ctx.db,lobby.id)}}
    return {html:lobbyPage(lobby,board,mode)}
  }
  errors.missing()
}
export async function connectedRoute(ctx,path,errors) {
  const {db,company,form,method}=ctx
  const tutor=company.role==='tutor'
  const get=method==='GET'
  const base=mobilityRoot(ctx)
  if (get&&path==='mobilidade') return {html:await mobilityHome(ctx,errors)}
  if (path==='mobilidade/offline'||path==='mobilidade/offline/fila') {
    if (!offlineAllowed(ctx)||ctx.demo) errors.forbidden()
    if (path==='mobilidade/offline'&&get) return {html:offlinePublicPage(ctx)}
    if (get) return {json:await offlineSnapshot(ctx)}
    if (method==='POST'&&path.endsWith('/fila')) return {json:await syncOffline(ctx,errors)}
    errors.missing()
  }
  if (get&&!tutor&&path==='mobilidade/ler') {
    const code=readCode(ctx.url.searchParams.get('code'),'visit',ctx.origin,errors)
    await visitByCode(ctx,code,errors)
    return {redirect:identityPath(ctx,code)}
  }
  const tag=path.match(/^mobilidade\/visita\/([\w-]{43})$/)
  if (tag&&get) return {html:await visitPage(ctx,await visitByCode(ctx,tag[1],errors))}
  const bedside=path.match(/^mobilidade\/leito\/(\d+)(?:\/(\d+))?$/)
  if (bedside&&get) return {html:await bedsidePage(ctx,errors.numeric(bedside[1]),bedside[2]?errors.numeric(bedside[2]):null,errors)}
  const photos=path.match(/^mobilidade\/fotos\/(\d+)(?:\/(\d+))?$/)
  if (photos&&get) {
    const pet=errors.numeric(photos[1])
    if (photos[2]) return {jpeg:await clinicalPhotoFile(ctx,pet,errors.numeric(photos[2]),errors)}
    return {html:await photosPage(ctx,pet,errors)}
  }
  const voice=path.match(/^mobilidade\/voz\/(\d+)\/(consentir|organizar)$/)
  if (voice&&method==='POST') {
    if (!isClinicalOperator(company)) errors.forbidden()
    if (!await attempt(db,'voice:'+company.id+':'+ctx.user.id,40,3600000)) errors.limited()
    const pet=errors.numeric(voice[1])
    return {json:voice[2]==='consentir'?await transaction(db,()=>saveVoiceConsent(ctx,pet,errors)):await voiceDraft(ctx,pet,errors)}
  }
  const action=path.match(/^mobilidade\/acao\/([a-z-]+)$/)?.[1]
  if (!action||method!=='POST') errors.missing()
  const tutorActions=['chegar-tutor','passe-chegada','codigo-retirada']
  if (tutor!==tutorActions.includes(action)) errors.forbidden()
  const idActions=['emitir-qr','chegar','chamar','retirar',...tutorActions]
  const id=idActions.includes(action)?errors.numeric(form.get('id')):null
  if (action==='retirar') {
    if (!await attempt(db,'pickup:'+company.id+':'+id+':'+ctx.user.id,10,15*60000)) errors.limited()
  }
  const result=await transaction(db,async()=>{
    if (!await once(ctx,errors)) return {redirect:base}
    if (action==='emitir-qr') {
      const kind=errors.select(form,'kind',['appointment','case'])
      return {redirect:identityPath(ctx,await ensureVisit(ctx,kind,id,errors))}
    }
    if (action==='chegar') await staffArrive(ctx,id,errors)
    else if (action==='chamar') await callVisit(ctx,id,errors)
    else if (['ativar-painel','renovar-painel','desativar-painel'].includes(action)) await setLobby(ctx,action,errors)
    else if (action==='retirar') {
      await collectPet(ctx,id,errors)
      return {redirect:ctx.base+'/empresa/'+company.slug+'/cuidados/atendimento/'+id+'?salvo'}
    } else if (action==='codigo-retirada') return {pass:await makePickup(ctx,id,errors)}
    else if (tutorActions.includes(action)) return {pass:await privateArrival(ctx,id,action,errors)}
    else if (['lote-leito','desativar-lote-leito','conferir-leito'].includes(action)) {
      const saved=await bedsideAction(ctx,action,errors)
      return {redirect:base+'/leito/'+saved.plan+(saved.slot?'/'+saved.slot:'')+'?salvo'}
    } else if (action==='adicionar-foto') {
      const pet=errors.numeric(form.get('pet'))
      const saved=await addClinicalPhoto(ctx,pet,errors)
      return {redirect:base+'/fotos/'+pet+'?depois='+saved.photo+'&salvo'}
    } else errors.missing()
    return {redirect:base+'?salvo'}
  })
  if (result.pass) return {html:await privatePassPage(ctx,result.pass)}
  return result
}
