import {petCatalogRoute} from './pet-catalog.js'
import { reportsRoute } from './reports.js'
import { sectorDetails } from './sector-design.js'
import { createServer } from 'node:http'
import { readFileSync, readdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { all, audit, one, openDatabase, openPostgres, run, transaction, insertId } from './db.js'
import { attempt, bootstrapAdmin, digest, findSession, hashPassword, hour, isEmail, issueClaim, newSession, normalizeEmail, redeemClaim, requireClinicalIdentity, verifyPassword } from './auth.js'
import { admin, adminCompany, agenda, auditPage, brandSettings, clients, dayKey, help, kinds, pets, services, spaces, species, team, transitions, tutorPortal } from './pages.js'
import { e, layout, link, login, publicSite, shell } from './view.js'
import { seedDemo } from './seed.js'
import { clinicalFields, recordsPage } from './records.js'
import { commerceAction, commercePage, editProductPage } from './commerce.js'
import { pdvProducts, pendingDiscounts, salesAction, salesPage } from './sales.js'
import { checkFiscalRegistration, checkFiscalService, fiscalAction, fiscalDownload, fiscalPage, fiscalPreviewPage, fiscalXmlView, pdvFiscalStatus } from './fiscal.js'
import { focusProvider } from './fiscal-provider.js'
import { fiscalLabFile, fiscalLabPage } from './fiscal-lab.js'
import { inspectCompanyCertificate, sefazDistribution } from './sefaz-distribution.js'
import { sefazIssuer } from './sefaz-soap.js'
import { receiveStockInvoice, stockInvoice, stockInvoicePath, verifyStockInvoice } from './stock-invoices.js'
import { stockInvoiceReview, stockInvoicesPage } from './stock-invoice-pages.js'
import { landingPage } from './landing.js'
import { findNcm } from './ncm.js'
import { dashboard, operationsLive, intelligencePage } from './operations.js'
import { receptionPage } from './reception.js'
import { connectedRoute, isPublicVisitPath, publicVisitRoute } from './visit-routes.js'
import { allowsCompanyRoute, allowsDutyService, canOperateCash, checkedCrmv, functionChoices, functionHome,
  functionJoins, functionOf, isClinicalOperator, memberFunction, saveStaffFunction, serviceDepartment, staffFunctionColumn } from './staff-functions.js'
import { partnerRoute } from './partner.js'
import { expireHolds } from './partner-care.js'
import { lookupProduct } from './product-lookup.js'
import { lookupPublicProduct } from './public-product.js'
import { isValidGtin } from './catalog-text.js'
import { cashAction, cashPage, grantCashPermissions, requireCash } from './cash-register.js'
import { careAction, once } from './care.js'
import { carePage, casePage, patientCarePage } from './care-pages.js'
import { bookingAction, bookingPage } from './booking.js'
import { billAction, billsPage } from './bills.js'
import { hasCatalog, publicCatalog, storeAction, storePage } from './storefront.js'
import { medicationCounts, veterinaryAction, veterinaryRoot, visitContext } from './veterinary.js'
import { veterinaryAlerts, veterinaryPage, veterinaryPatientPage, veterinaryPlanPage } from './veterinary-pages.js'
import { bookAppointment, veterinaryAgendaAction } from './veterinary-agenda.js'
import { attachVaccineLabel, clinicVaccineCardPage, previewCard, revokeCard, signCard, standardCardSigner, tutorVaccineCardPage, vaccineCardFile, vaccineLabelPhoto, vetCardPath } from './vaccine-cards.js'
import { validCpf } from './vaccine-signature.js'
import { anamnesisPage, newPatientPage, readAnamnesis, storeAnamnesis, updateAnamnesis } from './anamnesis.js'
import { clinicalModule, listPlans, retailModule, subscriptionActive, subscriptionColumns } from './plans.js'
import { argusPay } from './argus-pay.js'
import { billingKey, cancelPayment, createPayment, registerCompany, saveGateway, savePrice, startPaymentReconciliation, verifyPayment } from './subscriptions.js'
import { registrationPage, subscriptionAdmin, subscriptionBlocked, subscriptionPage } from './subscription-pages.js'
import { clinicDocuments, documentEditor, tutorDocumentsPage } from './document-pages.js'
import { answerDocument, documentsPath, issueDocument, issuedDocumentFile, printPreview, saveDocument, tutorDocumentsPath, withdrawDocument } from './clinical-documents.js'
import { standardDocumentSigner } from './document-pdf.js'
import { documentTemplates } from './document-templates.js'
import { readPhoto } from './vaccine-label.js'
import { appointmentAssistant } from './appointment-assistant.js'
import { handoffRoute } from './hospital-handoffs.js'
import { automationRoute } from './operation-rules.js'
import { handleWhatsappWebhook, metaWhatsApp, phoneNumber } from './whatsapp.js'
import { whatsappRoute } from './whatsapp-pages.js'
import { startOperationalWorker } from './operational-worker.js'
import { ticoConversation } from './tico-conversation.js'
import { createTicoEngine } from './tico-runtime.js'

const slugs = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const colorPattern = /^#[\da-f]{6}$/i
const validToken = /^[A-Za-z0-9_-]{43}$/
const fixtureTypes = new Map([
  ['/assets/app.css','text/css; charset=utf-8'], ['/assets/app.js','text/javascript; charset=utf-8'],
  ['/assets/loading.css','text/css; charset=utf-8'], ['/assets/loading.js','text/javascript; charset=utf-8'],
  ['/assets/subscriptions.css','text/css; charset=utf-8'], ['/assets/subscriptions.js','text/javascript; charset=utf-8'],
  ['/assets/dog.jpg','image/jpeg'], ['/assets/icon.svg','image/svg+xml'],
  ['/assets/icon-192.png','image/png'], ['/assets/icon-512.png','image/png'],
  ['/assets/orlevet-par-pet.webp','image/webp'], ['/assets/pet-breeds.js','text/javascript; charset=utf-8'],
  ['/assets/sector-design.css','text/css; charset=utf-8'],
  ...Object.keys(sectorDetails).map(sector=>['/assets/sector-'+sector+'.webp','image/webp']),
  ['/assets/reports.css','text/css; charset=utf-8'], ['/assets/reports.js','text/javascript; charset=utf-8'],
  ['/assets/landing.js','text/javascript; charset=utf-8'],
  ['/assets/landing.css','text/css; charset=utf-8'], ['/assets/orlevet-veterinaria.webp','image/webp'],
  ['/assets/orlevet-cuidado.webp','image/webp'],
  ['/assets/landing-display.woff2','font/woff2'], ['/assets/landing-body.woff2','font/woff2'],
  ['/assets/product-catalog.css','text/css; charset=utf-8'], ['/assets/product-catalog.js','text/javascript; charset=utf-8'],
  ['/assets/pdv.css','text/css; charset=utf-8'], ['/assets/pdv.js','text/javascript; charset=utf-8'],
  ['/assets/operations.css','text/css; charset=utf-8'], ['/assets/operations.js','text/javascript; charset=utf-8'],
  ['/assets/partner.css','text/css; charset=utf-8'], ['/assets/partner.js','text/javascript; charset=utf-8'],
  ['/assets/workflows.css','text/css; charset=utf-8'], ['/assets/workflows.js','text/javascript; charset=utf-8'],
  ['/assets/team.js','text/javascript; charset=utf-8'],
  ['/assets/fieldwork.css','text/css; charset=utf-8'], ['/assets/fieldwork.js','text/javascript; charset=utf-8'],
  ['/assets/fieldwork-offline.js','application/javascript; charset=utf-8'],
  ['/assets/operacao-veterinaria.webp','image/webp'],
  ['/assets/operacao-grooming.webp','image/webp'], ['/assets/operacao-boarding.webp','image/webp'],
  ['/assets/agenda-detail.js','text/javascript; charset=utf-8'],
  ['/assets/operacao-estoque.webp','image/webp'], ['/assets/service-panels.css','text/css; charset=utf-8'],
  ['/assets/extension.css','text/css; charset=utf-8'],
  ['/assets/veterinary.css','text/css; charset=utf-8'], ['/assets/veterinary.js','text/javascript; charset=utf-8'],
  ['/assets/vaccination.css','text/css; charset=utf-8'], ['/assets/vaccine-label.js','text/javascript; charset=utf-8'],
  ['/assets/vaccination-sticker.js','text/javascript; charset=utf-8'],
  ['/assets/clinical-documents.css','text/css; charset=utf-8'], ['/assets/clinical-documents.js','text/javascript; charset=utf-8'],
  ['/assets/fiscal-workspace.css','text/css; charset=utf-8'], ['/assets/fiscal-workspace.js','text/javascript; charset=utf-8'],
  ['/assets/anamnesis.css','text/css; charset=utf-8'],
  ['/assets/tico.css','text/css; charset=utf-8'], ['/assets/tico.js','text/javascript; charset=utf-8'], ['/assets/tico.webp','image/webp'],
  ['/assets/tico-idle.webp','image/webp'], ['/assets/tico-sit.webp','image/webp'], ['/assets/tico-jump.webp','image/webp'],
  ['/assets/tico-scratch.webp','image/webp'], ['/assets/tico-bark.webp','image/webp'],
  ['/manifest.webmanifest','application/manifest+json'], ['/sw.js','text/javascript; charset=utf-8']
])
const assets = new Map([...fixtureTypes].map(([path,type])=>[
  path, [readFileSync(new URL('../public/'+path.split('/').at(-1),import.meta.url)),type]
]))
const jsqrDirectory=new URL('../node_modules/jsqr/',import.meta.url)
const qrReader=readFileSync(new URL('dist/jsQR.js',jsqrDirectory),'utf8')
const qrLicense=readFileSync(new URL('LICENSE',jsqrDirectory),'utf8')
const breedCatalog=readFileSync(new URL('./catalog/breeds.json',import.meta.url),'utf8')
assets.set('/assets/pet-breed-catalog.js',[`window.orlevetPetBreeds = ${breedCatalog.trim()};\n`,'text/javascript; charset=utf-8'])
assets.set('/assets/jsqr.js',[`/* jsQR · Apache-2.0\n${qrLicense}\n*/\n${qrReader}`,'text/javascript; charset=utf-8'])
const ticoAudioDir=new URL('../public/tico-audio/',import.meta.url)
const ticoVoice=JSON.parse(readFileSync(new URL('./catalog/tico-voice.json',import.meta.url),'utf8'))
assets.set('/assets/tico-voice.js',[`window.orlevetTicoVoice = Object.freeze(${JSON.stringify(ticoVoice)});\n`,'text/javascript; charset=utf-8'])
const ticoAudio=new Map(readdirSync(ticoAudioDir).filter(name=>/^[a-z-]+\.mp3$/.test(name)).map(name=>[
  '/assets/tico-audio/'+name, readFileSync(new URL(name,ticoAudioDir))
]))

class RequestError extends Error {
  constructor(status, text) { super(text); this.status = status }
}
const bad = text => { throw new RequestError(400,text) }
const missing = () => { throw new RequestError(404,'A página solicitada não está disponível.') }
const forbidden = () => { throw new RequestError(403,'Seu perfil não tem permissão para esta ação.') }
const conflict = text => { throw new RequestError(409,text) }
function value(form,key,max,required=false) {
  const text = (form.get(key) || '').trim()
  if (text.length > max || (required && !text)) bad('Preencha os campos obrigatórios e revise o tamanho das informações.')
  return text
}
function select(form,key,values) {
  const item = form.get(key)
  if (!values.includes(item)) bad('Selecione uma opção válida.')
  return item
}
function emailValue(form, required=true) {
  const email = normalizeEmail(value(form,'email',254,required))
  if ((required || email) && !isEmail(email)) bad('Informe um e-mail válido.')
  return email
}
function numeric(value) {
  if (!/^\d{1,12}$/.test(value || '') || Number(value)<1) bad('Identificador inválido.')
  return Number(value)
}
function validDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const converted = new Date(date+'T00:00:00Z')
  return Number.isFinite(+converted) && converted.toISOString().slice(0,10)===date
}
function startsAt(form) {
  const date=value(form,'starts_at',16,true)
  if (!validDate(date.slice(0,10))||!/^T(?:[01]\d|2[0-3]):[0-5]\d$/.test(date.slice(10))) bad('Informe um horário válido.')
  return date
}
const loginDestination = route =>
  /^\/(?:laboratorio-fiscal(?:\?modelo=(?:nfe|nfce))?|empresa\/[a-z0-9-]+\/(?:parceiro|solicitacoes|compras(?:\?produto=\d{1,12})?|mobilidade(?:\/offline|\/visita\/[\w-]{43})?))$/.test(route||'')?route:null
function logoValue(form) {
  const data = form.get('logo')
  if (!data) return null
  if (data.length>1100000 || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(data)) bad('Envie uma imagem válida.')
  const bytes = Buffer.from(data.slice(22),'base64')
  if (bytes.length<45 || bytes.length>800000 || bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a' ||
      bytes.subarray(12,16).toString()!=='IHDR' || ![16,20].every(offset=>bytes.readUInt32BE(offset)>0&&bytes.readUInt32BE(offset)<=384)) {
    bad('Envie uma imagem de até 384 × 384 pixels pelo seletor de logomarca.')
  }
  return bytes
}
async function webhookBody(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new RequestError(415,'Formato de notificação inválido.')
  const chunks=[]
  let size=0
  for await (const chunk of req) {
    size+=chunk.length
    if (size>320000) {
      req.resume()
      throw new RequestError(413,'Notificação acima do limite permitido.')
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
async function formBody(req,limit=1500000) {
  if (!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded')) throw new RequestError(415,'Formato de formulário inválido.')
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size>limit) {
      req.resume()
      throw new RequestError(413,'Envio acima do limite permitido.')
    }
    chunks.push(chunk)
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'))
}
async function member(ctx,name,email,role) {
  if (ctx.demo && !email.endsWith('@example.test')) bad('Utilize um e-mail fictício no domínio example.test na demonstração.')
  const {db,company}=ctx
  let user = await one(db,'SELECT id,superadmin FROM users WHERE email=?',email)
  let invite = ''
  if (user?.superadmin) conflict('Use um e-mail de empresa diferente da conta de superadmin.')
  if (user&&!ctx.demo&&await one(db,'SELECT 1 FROM platform_subscriptions WHERE registered_by=?',user.id)) {
    conflict('Para convidar uma conta criada no cadastro público, use outro e-mail do destinatário.')
  }
  if (!user) {
    const id=await insertId(db,'INSERT INTO users(name,email) VALUES (?,?)',name,email)
    user={id}
    if (!ctx.demo) invite=ctx.origin+'/ativar/'+await issueClaim(db,id)
  }
  if (await one(db,'SELECT 1 FROM members WHERE company_id=? AND user_id=?',company.id,user.id)) conflict('Este e-mail já possui um perfil nesta empresa.')
  await run(db,'INSERT INTO members VALUES (?,?,?)',company.id,user.id,role)
  return { id:user.id, invite }
}
const siteProfile = c => Object.fromEntries(['name','kind','color','headline','description','services','phone','address'].map(key=>[key,c[key]]))
function reply(ctx,status,body,type='text/html; charset=utf-8',headers={}) {
  ctx.res.writeHead(status, {'Content-Type':type,...headers})
  ctx.res.end(body)
}
function sendConnected(ctx,result) {
  if (result.redirect) return redirect(ctx,result.redirect)
  if (result.json) return reply(ctx,200,JSON.stringify(result.json),'application/json; charset=utf-8')
  if (result.jpeg) return reply(ctx,200,result.jpeg,'image/jpeg')
  if (result.offlineShell) return reply(ctx,200,result.html,'text/html; charset=utf-8',{'Cache-Control':'public, max-age=300'})
  return html(ctx,result.html)
}
async function sendTico(ctx,action) {
  try {
    const result=await ctx.ticoRequest(ctx,action,{bad,missing})
    if (result.audio) return reply(ctx,200,result.audio,'audio/wav',{'Content-Length':result.audio.length})
    return reply(ctx,200,JSON.stringify(result.json),'application/json; charset=utf-8')
  } catch (error) {
    if (ctx.res.destroyed) return
    if (!error.status) throw error
    return reply(ctx,error.status,JSON.stringify({error:error.message}),'application/json; charset=utf-8')
  }
}
function replyAudio(ctx,file) {
  const type='audio/mpeg'
  const headers={'Cache-Control':'public, max-age=3600','Accept-Ranges':'bytes'}
  if (ctx.method==='HEAD') return reply(ctx,200,undefined,type,{...headers,'Content-Length':file.length})
  const range=ctx.req.headers.range?.match(/^bytes=(\d*)-(\d*)$/i)
  if (!range||!(range[1]||range[2])) return reply(ctx,200,file,type,{...headers,'Content-Length':file.length})
  const start=range[1]?Number(range[1]):Math.max(0,file.length-Number(range[2]))
  const end=range[1]&&range[2]?Math.min(file.length-1,Number(range[2])):file.length-1
  if (start>end) return reply(ctx,416,'',type,{...headers,'Content-Range':`bytes */${file.length}`})
  const body=file.subarray(start,end+1)
  return reply(ctx,206,body,type,{...headers,'Content-Length':body.length,'Content-Range':`bytes ${start}-${end}/${file.length}`})
}
const redirect = (ctx,path,headers={}) => reply(ctx,303,'','text/plain',{Location:path,...headers})
const html = (ctx,body) => reply(ctx,200,body)
function sessionCookie(ctx,value,expires=43200) {
  return { 'Set-Cookie':`${ctx.cookieName}=${value}; Path=${ctx.base || '/'}; HttpOnly; SameSite=Lax; Max-Age=${expires}${ctx.origin.startsWith('https:')?'; Secure':''}` }
}
const scope = ctx => ctx.base+'/empresa/'+ctx.company.slug
const publicPath = (ctx,company) => ctx.base+'/site/'+company.slug

async function routes(ctx) {
  const {db,route,method,req,base,demo,user}=ctx
  if (route==='/healthz' && method==='GET') {
    await one(db,'SELECT 1 FROM migrations LIMIT 1')
    return reply(ctx,200,'{"status":"ok"}','application/json')
  }
  const webhook=!demo&&route.match(/^\/integracoes\/whatsapp\/([a-z0-9-]{1,100})$/)
  if (webhook) return reply(ctx,200,await handleWhatsappWebhook(ctx,webhook[1],method==='POST'?await webhookBody(req):null,{missing,forbidden,bad,conflict,numeric}),
    'text/plain; charset=utf-8')
  if (!base && (method==='GET'||method==='HEAD') && ticoAudio.has(route)) return replyAudio(ctx,ticoAudio.get(route))
  if (method==='GET' && !base && assets.has(route)) {
    const [file,type]=assets.get(route)
    return reply(ctx,200,file,type,{'Cache-Control':route==='/sw.js'?'no-cache':'public, max-age=3600'})
  }
  if (demo && method==='GET' && ['/como-admin','/como-empresa'].includes(route)) {
    const admin=route==='/como-admin'
    const account=await one(db,'SELECT id FROM users WHERE email=?',admin?'superadmin@example.test':'marina@example.test')
    return redirect(ctx,base+(admin?'/admin':'/empresa/patasecompanhia'),sessionCookie(ctx,await newSession(db,account.id,ctx.session)))
  }
  if (!demo && method==='GET' && route==='/divulgacao') return html(ctx,landingPage(ctx.origin,await listPlans(db)))
  if (route==='/' && method==='GET') {
    if (demo) {
      const target=base+'/empresa/patasecompanhia'
      if (user) return redirect(ctx,user.superadmin?base+'/admin':target)
      const id=(await one(db,"SELECT id FROM users WHERE email='marina@example.test'")).id
      return redirect(ctx,target,sessionCookie(ctx,await newSession(db,id,ctx.session)))
    }
    return user ? redirect(ctx,user.superadmin?'/admin':'/espacos') : html(ctx,landingPage(ctx.origin,await listPlans(db)))
  }
  const publicMatch = route.match(/^\/site\/([a-z0-9-]+)(?:\/(logo|loja))?$/)
  if (publicMatch && method==='GET') {
    const company=await one(db,`SELECT c.*,${subscriptionColumns} FROM companies c LEFT JOIN platform_subscriptions s ON s.company_id=c.id WHERE c.slug=? AND c.published_at IS NOT NULL`,publicMatch[1])
    if (!company) missing()
    if (publicMatch[2]==='logo') {
      if (!company.published_logo) missing()
      return reply(ctx,200,company.published_logo,'image/png')
    }
    const profile=JSON.parse(company.publication)
    const active=subscriptionActive(company)
    const catalog=active&&retailModule(company)&&Boolean(await hasCatalog(db,company.id))
    if (publicMatch[2]==='loja') {
      if (!catalog) missing()
      return html(ctx,await publicCatalog(ctx,company,profile))
    }
    return html(ctx,publicSite(ctx,profile,company.published_logo&&publicPath(ctx,company)+'/logo',{
      booking:active?base+'/empresa/'+company.slug+'/solicitacoes':null, catalog:catalog?publicPath(ctx,company)+'/loja':null
    }))
  }

  if (method==='POST') {
    if (req.headers.origin!==ctx.origin && !(ctx.allowLoopback && req.headers.origin===ctx.internalOrigin)) forbidden()
    ctx.form=await formBody(req,/\/tico\/(conversa|voz)$/.test(route)?14000:1500000)
  }
  const publicTico=!demo&&method==='POST'&&route.match(/^\/tico\/(conversa|voz)$/)
  if (publicTico) return sendTico(ctx,publicTico[1])
  if (!demo&&isPublicVisitPath(route)) return sendConnected(ctx,await publicVisitRoute(ctx,{bad,conflict,missing}))

  if (!demo && route==='/cadastro') {
    if (user?.superadmin) return redirect(ctx,'/admin')
    if (method==='GET') return html(ctx,await registrationPage(ctx))
    if (user&&ctx.form.get('csrf')!==user.csrf) forbidden()
    let registered
    try {
      registered=await registerCompany(ctx,{value,select,emailValue,bad,conflict,
        limited:()=>{throw new RequestError(429,'Muitas tentativas. Tente novamente mais tarde.')}})
    } catch (error) {
      if (!(error instanceof RequestError)) throw error
      return reply(ctx,error.status,await registrationPage(ctx,{message:error.message,form:ctx.form}))
    }
    return redirect(ctx,'/empresa/'+registered.slug,sessionCookie(ctx,await newSession(db,registered.ownerId,ctx.session)))
  }

  const activation = route.match(/^\/ativar\/([A-Za-z\d_-]+)$/)
  if (!demo && activation) {
    const key = activation[1]
    const row = validToken.test(key) && await one(db,`SELECT u.email FROM claims c JOIN users u ON u.id=c.user_id WHERE hash=? AND expires_at>?`,digest(key),Date.now())
    if (!row) return reply(ctx,404,login(ctx,{activation:true,invalid:true,error:'Convite inválido, expirado ou já utilizado.'}))
    if (method==='GET') return html(ctx,login(ctx,{activation:true,email:row.email}))
    if (!await attempt(db,'activation:'+digest(key),10,hour)) throw new RequestError(429,'Muitas tentativas. Tente novamente mais tarde.')
    const password = ctx.form.get('password') || ''
    if (password.length<12 || password.length>128 || password!==ctx.form.get('confirmation')) {
      return reply(ctx,400,login(ctx,{activation:true,email:row.email,error:'Use de 12 a 128 caracteres e confirme a mesma senha.'}))
    }
    const id = await redeemClaim(db,digest(key),await hashPassword(password))
    if (!id) conflict('Convite já utilizado.')
    await audit(db,null,id,'Conta ativada',id)
    return redirect(ctx,'/',sessionCookie(ctx,await newSession(db,id,ctx.session)))
  }
  if (!demo && route==='/login') {
    const target=loginDestination(ctx.url.searchParams.get('continuar'))||'/'
    if (method==='GET') return user?redirect(ctx,target):html(ctx,login(ctx))
    const email = emailValue(ctx.form)
    const password = ctx.form.get('password') || ''
    const address = req.socket.remoteAddress || 'unknown'
    if (!await attempt(db,'login:'+digest(email),12,15*60000) || !await attempt(db,'network:'+address,180,15*60000)) {
      throw new RequestError(429,'Muitas tentativas. Tente novamente em 15 minutos.')
    }
    const account = await one(db,'SELECT id,password FROM users WHERE email=?',email)
    if (password.length>128 || !(await verifyPassword(password,account?.password))) {
      return reply(ctx,401,login(ctx,{error:'E-mail ou senha incorretos.'}))
    }
    await run(db,'DELETE FROM login_attempts WHERE key=?','login:'+digest(email))
    await audit(db,null,account.id,'Login realizado',account.id)
    return redirect(ctx,target,sessionCookie(ctx,await newSession(db,account.id,ctx.session)))
  }

  if (!user) {
    const next=method==='GET'&&loginDestination(route+ctx.url.search)
    return redirect(ctx,base||(next?'/login?continuar='+encodeURIComponent(next):'/login'))
  }
  if (method==='POST' && ctx.form.get('csrf')!==user.csrf) forbidden()
  if (route==='/sair' && method==='POST') {
    await run(db,'DELETE FROM sessions WHERE hash=?',digest(ctx.session))
    return redirect(ctx,'/login',sessionCookie(ctx,'',0))
  }
  if (route==='/espacos' && method==='GET') return html(ctx,await spaces(ctx))
  const lab=route.match(/^\/laboratorio-fiscal(?:\/(nfe|nfce)\/(pdf|xml))?$/)
  if (lab&&method==='GET') {
    if (demo||!user.fiscal_lab) forbidden()
    if (!lab[1]) return html(ctx,await fiscalLabPage(ctx,ctx.url.searchParams.get('modelo'),{missing}))
    const file=await fiscalLabFile(lab[1],lab[2])
    const disposition=lab[2]==='pdf'&&!ctx.url.searchParams.has('baixar')?'inline':'attachment'
    return reply(ctx,200,file.blob,file.type,{'Content-Disposition':`${disposition}; filename="${file.name}"`})
  }
  if (route==='/ajuda' && method==='GET') return html(ctx,help(ctx))
  if (route==='/auditoria' && method==='GET') {
    if (!user.superadmin) forbidden()
    return html(ctx,await auditPage(ctx))
  }
  if (route==='/admin' || route.startsWith('/admin/')) {
    if (!user.superadmin) forbidden()
    return adminRoutes(ctx)
  }
  const match = route.match(/^\/empresa\/([a-z0-9-]+)(?:\/(.*))?$/)
  if (match) {
    ctx.company = await one(db,`SELECT c.*,m.role,${staffFunctionColumn},CASE WHEN v.enabled=1 THEN v.crmv END AS crmv,sr.user_id AS reviewer_id,${subscriptionColumns}
      FROM companies c JOIN members m ON m.company_id=c.id
      LEFT JOIN platform_subscriptions s ON s.company_id=c.id
      ${functionJoins}
      LEFT JOIN sales_reviewers sr ON sr.company_id=m.company_id AND sr.user_id=m.user_id
      WHERE c.slug=? AND m.user_id=?`,match[1],user.id)
    if (!ctx.company) missing()
    const path=match[2]||''
    const company=ctx.company
    if (/^assinatura(?:\/|$)/.test(path)) {
      if (demo||company.role!=='owner') forbidden()
      return subscriptionRoutes(ctx,path)
    }
    const tutorDocuments=company.role==='tutor'&&method==='GET'&&(!path||/^meus-animais\/\d+\/(?:carteira|documentos)(?:\/|$)/.test(path))
    const blocked=!subscriptionActive(company)
    ctx.subscriptionLocked=blocked
    if (blocked && !(path==='logo'&&method==='GET') && !tutorDocuments) {
      return company.role==='owner'?redirect(ctx,scope(ctx)+'/assinatura'):reply(ctx,403,subscriptionBlocked(ctx))
    }
    if (!retailModule(company)&&/^(pdv|estoque|vendas|retaguarda|fiscal|compras|pedidos|equipe\/(caixa|retaguarda))(?:\/|$)/.test(path)) forbidden()
    if (!clinicalModule(company)) {
      if (/^(veterinaria|prontuario|equipe\/crmv)(?:\/|$)/.test(path)) forbidden()
      company.crmv=null
    }
    if (!isClinicalOperator(company)) company.crmv=null
    if (!canOperateCash(company)) company.reviewer_id=null
    if (!allowsCompanyRoute(company,path,ctx.url.searchParams.get('area'))) forbidden()
    return companyRoutes(ctx,path)
  }
  missing()
}

async function subscriptionRoutes(ctx,path) {
  ctx.subscriptionLocked=!subscriptionActive(ctx.company)
  if (path==='assinatura'&&ctx.method==='GET') return html(ctx,await subscriptionPage(ctx,{result:ctx.url.searchParams.get('estado')}))
  if (ctx.method!=='POST'||!['assinatura/pix','assinatura/verificar','assinatura/cancelar-pix'].includes(path)) missing()
  const verifying=path==='assinatura/verificar'
  const cancelling=path==='assinatura/cancelar-pix'
  let result
  try {
    const selected=ctx.form.get('invoice')
    if (verifying) result=await verifyPayment(ctx,selected?numeric(selected):null)
    else if (cancelling) result=await cancelPayment(ctx,numeric(selected))
    else result=await createPayment(ctx,{value,bad,conflict})
  } catch (error) {
    if (!(error instanceof RequestError)) throw error
    return reply(ctx,error.status,await subscriptionPage(ctx,{message:error.message}))
  }
  if (verifying&&ctx.req.headers.accept==='application/json') {
    return reply(ctx,200,JSON.stringify({result}),'application/json; charset=utf-8')
  }
  const choice=ctx.form.get('plan')
  return redirect(ctx,scope(ctx)+'/assinatura?estado='+result+
    (!verifying&&choice?'&plano='+encodeURIComponent(choice):'')+(result==='cancelado'?'#compare-plans':result==='pago'?'':'#pagamento'))
}

async function adminRoutes(ctx) {
  const {route,base,method,db,user,form}=ctx
  if (!ctx.demo&&route==='/admin/assinaturas'&&method==='GET') return html(ctx,await subscriptionAdmin(ctx))
  if (!ctx.demo&&method==='POST'&&['/admin/assinaturas/gateway','/admin/assinaturas/plano'].includes(route)) {
    try {
      if (route.endsWith('/gateway')) await saveGateway(ctx,{value,bad})
      else await savePrice(ctx,{select,value,bad})
    } catch (error) {
      if (!(error instanceof RequestError)) throw error
      return reply(ctx,error.status,await subscriptionAdmin(ctx,{message:error.message}))
    }
    return redirect(ctx,'/admin/assinaturas?salvo')
  }
  if (route==='/admin') {
    if (method==='GET') return html(ctx,await admin(ctx))
    const name=value(form,'name',90,true)
    const slug=value(form,'slug',48,true).toLowerCase()
    if (!slugs.test(slug) || slug.length<3) bad('Use um endereço de 3 a 48 caracteres com letras, números ou hífens.')
    const kind=select(form,'kind',kinds)
    const ownerName=value(form,'owner_name',90,true)
    const email=emailValue(form)
    const created = await transaction(db,async ()=>{
      if (await one(db,'SELECT 1 FROM companies WHERE slug=?',slug)) conflict('O endereço escolhido já está em uso.')
      const id=await insertId(db,'INSERT INTO companies(name,slug,kind,created_at) VALUES (?,?,?,?)',name,slug,kind,Date.now())
      const company=await one(db,'SELECT * FROM companies WHERE id=?',id)
      const {invite}=await member({...ctx,company},ownerName,email,'owner')
      await audit(db,id,user.id,'Empresa criada',id)
      return {company,invite}
    })
    return html(ctx,adminCompany(ctx,created.company,created.invite))
  }
  const match=route.match(/^\/admin\/([a-z0-9-]+)(?:\/(publicar|revisar|retirar|configurar))?(\/logo)?$/)
  if (!match) missing()
  const company=await one(db,'SELECT * FROM companies WHERE slug=?',match[1])
  if (!company) missing()
  const root=base+'/admin/'+company.slug
  if (method==='GET') {
    if (!match[2] && !match[3]) return html(ctx,adminCompany(ctx,company))
    if (match[2]==='revisar' && company.submitted_at) {
      if (match[3]) {
        if (!company.logo) missing()
        return reply(ctx,200,company.logo,'image/png')
      }
      return html(ctx,publicSite(ctx,siteProfile(company),company.logo&&root+'/revisar/logo'))
    }
    missing()
  }
  const action=match[2]
  if (match[3] || !['publicar','retirar','configurar'].includes(action)) missing()
  await transaction(db,async ()=>{
    if (action==='publicar') {
      const draft = await one(db,'SELECT * FROM companies WHERE id=?',company.id)
      if (!draft?.submitted_at || String(draft.submitted_at)!==form.get('revision')) conflict('O rascunho mudou. Revise a versão atual antes de liberar.')
      await run(db,'UPDATE companies SET published_at=?,publication=?,published_logo=logo,submitted_at=NULL WHERE id=?',Date.now(),JSON.stringify(siteProfile(draft)),company.id)
    }
    if (action==='retirar') await run(db,'UPDATE companies SET published_at=NULL,publication=NULL,published_logo=NULL WHERE id=?',company.id)
    if (action==='configurar') {
      await run(db,'UPDATE companies SET name=?,kind=?,submitted_at=NULL WHERE id=?',value(form,'name',90,true),select(form,'kind',kinds),company.id)
    }
    await audit(db,company.id,user.id,({publicar:'Site publicado',retirar:'Site retirado do ar',configurar:'Empresa configurada'})[action],company.id)
  })
  return redirect(ctx,root)
}

async function companyRoutes(ctx,path) {
  const {company,method,user,db,form,url}=ctx
  const {id,role}=company
  const planServices=services.filter(service=>allowsDutyService(company,service))
  const root=scope(ctx)
  const duty=functionOf(company)
  if (!path&&method==='GET'&&role==='staff') {
    const home=functionHome(company)
    if (home) return redirect(ctx,root+home)
    if (duty!=='reception') return html(ctx,shell(ctx,'Ambiente de trabalho',
      `<section class="card section"><h1>Ambiente temporariamente indisponível</h1><p>${duty==='veterinary'&&clinicalModule(company)?
        'Peça ao proprietário para conferir o CRMV e a permissão clínica em Equipe e acessos.':
        'Seu ambiente precisa estar incluído no plano da empresa. Peça ao proprietário para conferir o plano e a sua função.'}</p></section>`))
  }
  if (path==='logo' && method==='GET') {
    if (!company.logo) missing()
    return reply(ctx,200,company.logo,'image/png')
  }
  const errors={value,select,bad,missing,conflict,forbidden,numeric,validDate,startsAt}
  if (method==='GET'&&path==='relatorios') {
    const report=await reportsRoute(ctx,root+'/relatorios',errors)
    if (report.file) return reply(ctx,200,report.file,report.type,
      {'Content-Disposition':`attachment; filename="${report.filename}"`,'Cache-Control':'private, no-store'})
    return html(ctx,report.html)
  }
  if (method==='POST'&&path==='agenda/configurar-retornos') {
    if (role!=='owner'||!clinicalModule(company)) forbidden()
    const limit=Number(select(form,'return_limit',['1','2']))
    await run(db,`INSERT INTO appointment_preferences(company_id,return_limit) VALUES (?,?)
      ON CONFLICT(company_id) DO UPDATE SET return_limit=excluded.return_limit`,id,limit)
    await audit(db,id,user.id,'Limite de retornos atualizado',limit)
    return redirect(ctx,root+'/agenda?salvo')
  }
  const tico=method==='POST'&&path.match(/^tico\/(conversa|voz)$/)
  if (tico) {
    ctx.ticoServices=planServices
    return sendTico(ctx,tico[1])
  }
  const ticoAgenda=path.match(/^parceiro\/tico\/agendar(?:\/(buscar|confirmar))?$/)
  if (ticoAgenda&&method===(ticoAgenda[1]?'POST':'GET')) {
    const action={buscar:'preview',confirmar:'commit'}[ticoAgenda[1]]
    if (action==='commit') await expireHolds(ctx)
    return sendConnected(ctx,await appointmentAssistant(ctx,planServices,action,errors))
  }
  const automation=path.match(/^automacoes(?:\/(criar|desativar|concluir|atualizar))?$/)
  if (automation&&method===(automation[1]?'POST':'GET')) return sendConnected(ctx,await automationRoute(ctx,automation[1],errors))
  const whatsapp=path.match(/^whatsapp(?:\/(configurar|confirmar|retentar|sincronizar))?$/)
  if (whatsapp&&method===(whatsapp[1]?'POST':'GET')) return sendConnected(ctx,await whatsappRoute(ctx,whatsapp[1],planServices,errors))
  if (path==='mobilidade'||path.startsWith('mobilidade/')) return sendConnected(ctx,await connectedRoute(ctx,path,{
    ...errors,limited:()=>{throw new RequestError(429,'Muitas tentativas. Aguarde antes de repetir.')}}))
  if (path==='parceiro'||path.startsWith('parceiro/')) {
    const result=await partnerRoute(ctx,path,planServices,errors)
    if (result.redirect) return redirect(ctx,result.redirect)
    if (result.pdf) return serveClinicalPdf(ctx,result.pdf,'encaminhamento-orlevet')
    if (result.json) return reply(ctx,200,JSON.stringify(result.json),'application/json')
    return html(ctx,result.html)
  }
  if (!path||/^(?:agenda|solicitacoes|veterinaria(?:\/agenda)?)(?:\/|$)/.test(path)) await expireHolds(ctx)
  const portrait=path.match(/^pacientes\/(\d+)\/foto$/)
  if (portrait&&method==='GET') {
    const tutor=role==='tutor'
    const holder=tutor?' JOIN client_accounts a ON a.company_id=p.company_id AND a.client_id=p.client_id AND a.user_id=?':''
    const pet=await one(db,`SELECT p.photo FROM pets p${holder} WHERE p.company_id=? AND p.id=?`,...(tutor?[user.id]:[]),id,numeric(portrait[1]))
    if (!pet?.photo) missing()
    return reply(ctx,200,pet.photo,'image/jpeg')
  }
  if (path==='veterinaria'||path.startsWith('veterinaria/')) {
    if (!company.crmv||role==='tutor') forbidden()
    const shift=path.match(/^veterinaria\/plantao(?:\/(\d+)(?:\/(registrar|confirmar))?)?$/)
    if (shift&&method===(shift[2]?'POST':'GET')) return sendConnected(ctx,await handoffRoute(ctx,shift[1]?numeric(shift[1]):null,shift[2],errors))
    if (method==='GET'&&path==='veterinaria') return html(ctx,await veterinaryPage(ctx,errors,planServices))
    if (method==='GET'&&path==='veterinaria/documentos') return html(ctx,await clinicDocuments(ctx,null,errors))
    if (method==='GET'&&path==='veterinaria/alertas') return html(ctx,await veterinaryAlerts(ctx))
    if (method==='GET'&&path==='veterinaria/contagem') return reply(ctx,200,JSON.stringify(await medicationCounts(ctx)),'application/json')
    if (method==='POST'&&path==='veterinaria/agenda/agendar') {
      const day=await bookAppointment(ctx,errors,planServices,{clinical:true})
      return redirect(ctx,veterinaryRoot(ctx)+'?aba=agenda&dia='+day+'&salvo')
    }
    const appointment=path.match(/^veterinaria\/agenda\/(\d+)\/(atribuir|remarcar|iniciar|concluir|faltar|cancelar)$/)
    if (appointment&&method==='POST') return redirect(ctx,await veterinaryAgendaAction(ctx,numeric(appointment[1]),appointment[2],errors))
    const match=path.match(/^veterinaria\/paciente\/(\d+)(?:\/(.*))?$/)
    if (!match) missing()
    const pet=numeric(match[1])
    const tail=match[2]||''
    const base=veterinaryRoot(ctx)+'/paciente/'+pet
    const clinicalFiles=tail.match(/^documentos(?:\/(novo|\d+)(?:\/(pdf|previa\.pdf|comprovante\.pdf|assinar|cancelar))?)?$/)
    if (clinicalFiles) return clinicalDocumentRoutes(ctx,pet,clinicalFiles,errors)
    const document=tail.match(/^carteira\/(\d+)\/(pdf|retirar)$/)
    const label=tail.match(/^carteira\/rotulo\/(\d+)$/)
    const plan=tail.match(/^medicacao\/(\d+)(?:\/(suspender|dose\/(\d+)))?$/)
    const flag=tail.match(/^alerta\/(\d+)\/encerrar$/)
    if (method==='GET') {
      if (!tail) return html(ctx,await veterinaryPatientPage(ctx,pet,errors))
      if (tail==='carteira') return html(ctx,await clinicVaccineCardPage(ctx,pet,errors))
      if (tail==='carteira/previa.pdf') {
        const pdf=await previewCard(ctx,pet,errors)
        return reply(ctx,200,pdf,'application/pdf',{'Content-Disposition':'attachment; filename="carteira-vacinacao-previa.pdf"'})
      }
      if (document?.[2]==='pdf') {
        const id=numeric(document[1])
        return serveVaccineCard(ctx,pet,id,errors)
      }
      if (label) return serveVaccineLabel(ctx,pet,numeric(label[1]),errors)
      if (plan&&!plan[2]) return html(ctx,await veterinaryPlanPage(ctx,pet,numeric(plan[1]),errors))
    }
    if (method==='POST') {
      if (label) {
        const dose=numeric(label[1])
        await attachVaccineLabel(ctx,pet,dose,errors)
        return redirect(ctx,vetCardPath(ctx,pet)+'?foto-salva#dose-'+dose)
      }
      if (tail==='carteira/vacina') {
        await careAction(ctx,'dose',pet,errors)
        return redirect(ctx,vetCardPath(ctx,pet)+'?vacina-registrada')
      }
      if (tail==='carteira/assinar') {
        await signCard(ctx,pet,errors)
        return redirect(ctx,vetCardPath(ctx,pet)+'?assinada')
      }
      if (document?.[2]==='retirar') {
        await revokeCard(ctx,pet,numeric(document[1]),errors)
        return redirect(ctx,vetCardPath(ctx,pet)+'?retirada')
      }
      const entries={evolucao:['observe','evolucao'],prescricao:['plan','medicacoes'],alerta:['flag','alertas']}
      if (Object.hasOwn(entries,tail)) {
        const [action,tab]=entries[tail]
        const suffix=await veterinaryAction(ctx,pet,action,null,errors)
        return redirect(ctx,base+(suffix?suffix+'&':'?')+'aba='+tab+'&salvo#abas-ficha')
      }
      if (flag) {
        const suffix=await veterinaryAction(ctx,pet,'resolve',numeric(flag[1]),errors)
        return redirect(ctx,base+(suffix?suffix+'&':'?')+'aba=alertas&salvo#abas-ficha')
      }
      if (plan?.[2]) {
        const id=numeric(plan[1])
        const slot=plan[3]?numeric(plan[3]):null
        await veterinaryAction(ctx,pet,slot?'dose':'stop',slot||id,errors,id)
        return redirect(ctx,base+'/medicacao/'+id+'?salvo'+(slot?'&dose='+slot+'#dose':''))
      }
    }
    missing()
  }
  const booking=path.match(/^solicitacoes(?:\/(\d+)\/(confirmar|recusar|cancelar))?$/)
  if (booking) {
    if (method==='GET'&&!booking[1]) return html(ctx,await bookingPage(ctx,planServices,errors))
    if (method==='POST') {
      const action=booking[2]?({confirmar:'accept',recusar:'decline',cancelar:'cancel'})[booking[2]]:'request'
      await bookingAction(ctx,planServices,action,booking[1]?numeric(booking[1]):null,errors)
      return redirect(ctx,root+'/solicitacoes?salvo')
    }
    missing()
  }
  const store=path.match(/^(compras|pedidos)(?:\/(catalogo)\/(\d+)|\/(\d+)\/(cancelar|cobrar|entregar))?$/)
  if (store) {
    const [,,catalog,productId,orderId,orderAction]=store
    if ((role==='tutor')!==(store[1]==='compras')) forbidden()
    if (method==='GET'&&!catalog&&!orderId) return html(ctx,await storePage(ctx,errors))
    if (method==='POST') {
      if (role==='tutor'&&(catalog||orderAction&&orderAction!=='cancelar')) forbidden()
      if (!catalog&&!orderId&&role!=='tutor') missing()
      const action=catalog?'publish':orderAction?({cancelar:'cancel',cobrar:'charge',entregar:'deliver'})[orderAction]:'request'
      return redirect(ctx,await storeAction(ctx,action,productId||orderId?numeric(productId||orderId):null,errors))
    }
    missing()
  }
  if (role==='tutor') {
    if (!path && method==='GET') return html(ctx,await tutorPortal(ctx))
    const privateDocuments=path.match(/^meus-animais\/(\d+)\/documentos(?:\/(\d+)(?:\/(pdf|comprovante\.pdf|responder))?)?$/)
    if (privateDocuments) return tutorDocumentRoutes(ctx,privateDocuments,errors)
    const animal=path.match(/^meus-animais\/(\d+)(?:\/(carteira)(?:\/(\d+)\/pdf|\/rotulo\/(\d+))?)?$/)
    if (animal&&method==='GET') {
      const pet=numeric(animal[1])
      if (animal[4]) return serveVaccineLabel(ctx,pet,numeric(animal[4]),errors)
      if (animal[3]) return serveVaccineCard(ctx,pet,numeric(animal[3]),errors)
      if (animal[2]) return html(ctx,await tutorVaccineCardPage(ctx,pet,errors))
      return html(ctx,await patientCarePage(ctx,pet,errors))
    }
    forbidden()
  }
  const billing=path.match(/^financeiro\/contas(?:\/(\d+)\/(liquidar|cancelar))?$/)
  if (billing) {
    if (role!=='owner') forbidden()
    if (method==='GET'&&!billing[1]) return html(ctx,await billsPage(ctx))
    if (method==='POST') {
      const action=billing[2]?billing[2]==='liquidar'?'settle':'cancel':'create'
      await billAction(ctx,action,billing[1]?numeric(billing[1]):null,errors)
      return redirect(ctx,root+'/financeiro/contas?salvo')
    }
    missing()
  }
  const petCatalog=path.match(/^catalogo-pet\/(grooming|boarding|produtos)$/)
  if (petCatalog) return sendConnected(ctx,await petCatalogRoute(ctx,petCatalog[1],errors))
  const care=path.match(/^cuidados\/(paciente|atendimento|espacos)(?:\/(\d+)(?:\/(pesagem|vacina|avancar|anotar|cancelar))?)?$/)
  if (path==='cuidados'&&method==='GET') {
    const area=url.searchParams.get('area')
    if (!area&&serviceDepartment(company)) return redirect(ctx,root+functionHome(company))
    if (['grooming','boarding'].includes(area)&&!retailModule(company)||
        ['lab','hospital'].includes(area)&&!clinicalModule(company)) forbidden()
    return html(ctx,await carePage(ctx))
  }
  if (path==='cuidados/abrir'&&method==='POST') return redirect(ctx,await careAction(ctx,'start',null,errors))
  if (care) {
    const [,section,target,operation]=care
    const key=target?numeric(target):null
    if (method==='GET'&&section==='paciente'&&!key) return redirect(ctx,root+'/cuidados/paciente/'+numeric(url.searchParams.get('patient')))
    if (method==='GET'&&key&&!operation) {
      if (section==='paciente') return html(ctx,await patientCarePage(ctx,key,errors))
      if (section==='atendimento') return html(ctx,await casePage(ctx,key,errors))
    }
    if (method==='POST') {
      const action=section==='paciente'?({pesagem:'weight',vacina:'dose'})[operation]:
        section==='atendimento'?({avancar:'advance',anotar:'note',cancelar:'cancel'})[operation]:
        !operation?(key?'space-toggle':'space'):null
      if (action&&(key||action==='space')) return redirect(ctx,await careAction(ctx,action,key,errors))
    }
    missing()
  }
  if (method==='GET' && path==='operacao/ao-vivo') return reply(ctx,200,JSON.stringify(await operationsLive(ctx)),'application/json')
  if (method==='GET' && path==='inteligencia') return html(ctx,await intelligencePage(ctx))
  if (path==='estoque/ncm' && method==='GET') {
    if (role!=='owner'||ctx.demo) forbidden()
    const query=(url.searchParams.get('q')||'').trim()
    if (query.length<2 || query.length>100) return reply(ctx,400,'{}','application/json')
    return reply(ctx,200,JSON.stringify(findNcm(query)),'application/json')
  }
  if (path==='estoque/consulta-fiscal' && method==='GET') {
    if (role!=='owner'||ctx.demo) forbidden()
    const kind=url.searchParams.get('tipo')
    const query=(url.searchParams.get('q')||'').trim()
    const code=kind==='ncm'?query.replaceAll('.',''):query
    if (!['barcode','name','ncm'].includes(kind)||code.length<3||code.length>90||
        (kind==='barcode'&&!isValidGtin(code))||(kind==='ncm'&&!/^\d{8}$/.test(code))) {
      return reply(ctx,400,JSON.stringify({error:kind==='barcode'?'Confira o tamanho e o dígito verificador do código de barras.':'Informe um nome ou NCM válido.'}),'application/json')
    }
    const result=await lookupProduct(ctx,kind,code,url.searchParams.get('publico')==='1',ctx.publicProductLookup)
    return reply(ctx,200,JSON.stringify(result),'application/json')
  }
  const productEdit=path.match(/^estoque\/produto\/(\d+)$/)
  if (productEdit) {
    if (role!=='owner') forbidden()
    const key=numeric(productEdit[1])
    if (method==='GET') return html(ctx,await editProductPage(ctx,key,errors))
    await commerceAction(ctx,'estoque',errors,key)
    return redirect(ctx,root+'/'+path+'?salvo')
  }
  if (method==='GET' && ['vendas','pdv','retaguarda'].includes(path)) return html(ctx,await salesPage(ctx,path,null,errors))
  if (path==='pdv/status-sefaz'&&method==='GET') {
    if (!['owner','staff'].includes(role)) forbidden()
    return reply(ctx,200,JSON.stringify(await pdvFiscalStatus(ctx)),'application/json')
  }
  if (path==='pdv/caixa'&&method==='GET') return html(ctx,await cashPage(ctx))
  const closeCash=path.match(/^pdv\/caixa\/(\d+)\/fechar$/)
  if (method==='POST'&&(path==='pdv/caixa/abrir'||closeCash)) {
    try { return redirect(ctx,await cashAction(ctx,closeCash?'close':'open',closeCash?numeric(closeCash[1]):null,errors)) }
    catch (error) {
      if (!(error instanceof RequestError)||![400,409].includes(error.status)) throw error
      return reply(ctx,error.status,await cashPage(ctx,error.message))
    }
  }
  if (path==='pdv/produtos' && method==='GET') {
    await requireCash(ctx,errors)
    const query=(url.searchParams.get('q')||'').trim()
    const kind=url.searchParams.get('tipo')||''
    if (query.length>90 || !['','goods','service'].includes(kind)) return reply(ctx,400,'[]','application/json')
    return reply(ctx,200,JSON.stringify(await pdvProducts(ctx,query,kind)),'application/json')
  }
  const cartStatus=path.match(/^pdv\/carrinho\/(\d+)\/estado$/)
  if (method==='GET'&&cartStatus) return reply(ctx,200,JSON.stringify(await pendingDiscounts(ctx,numeric(cartStatus[1]),errors)),'application/json')
  const cart=path.match(/^pdv\/carrinho\/(\d+)$/)
  if (cart) {
    const key=numeric(cart[1])
    if (method==='GET') return html(ctx,await salesPage(ctx,'pdv',key,errors))
    try { return redirect(ctx,await salesAction(ctx,'cart',key,errors)) }
    catch (error) {
      if (!(error instanceof RequestError) || ![400,409].includes(error.status)) throw error
      return reply(ctx,error.status,await salesPage(ctx,'pdv',key,errors,error.message))
    }
  }
  const review=path.match(/^retaguarda\/(configurar|\d+)$/)
  const checkoutAppointment=path.match(/^pdv\/atendimento\/(\d+)$/)
  const checkoutCare=path.match(/^pdv\/servico-pet\/(\d+)$/)
  if (method==='POST' && (path==='pdv/novo'||checkoutAppointment||checkoutCare)) {
    try { return redirect(ctx,await salesAction(ctx,checkoutCare?'case':'novo',checkoutCare?numeric(checkoutCare[1]):checkoutAppointment?numeric(checkoutAppointment[1]):null,errors)) }
    catch (error) {
      if (!(error instanceof RequestError) || error.status!==409) throw error
      return reply(ctx,409,await salesPage(ctx,'pdv',null,errors,error.message))
    }
  }
  if (method==='POST' && review) {
    const preferences=review[1]==='configurar'
    return redirect(ctx,await salesAction(ctx,preferences?'preferences':'review',preferences?null:numeric(review[1]),errors))
  }
  if (path==='equipe/retaguarda' && method==='POST') {
    if (role!=='owner') forbidden()
    const target=numeric(form.get('member'))
    const access=select(form,'access',['grant','revoke'])
    await transaction(db,async()=>{
      const current=await memberFunction(db,id,target)
      if (!current||functionOf(current)!=='reception') missing()
      if (access==='grant') await run(db,'INSERT INTO sales_reviewers VALUES (?,?) ON CONFLICT DO NOTHING',id,target)
      else await run(db,'DELETE FROM sales_reviewers WHERE company_id=? AND user_id=?',id,target)
      await audit(db,id,user.id,access==='grant'?'Acesso à retaguarda concedido':'Acesso à retaguarda revogado',target)
    })
    return redirect(ctx,root+'/equipe?salvo')
  }
  if (path==='equipe/caixa'&&method==='POST') {
    await grantCashPermissions(ctx,errors)
    return redirect(ctx,root+'/equipe?salvo')
  }
  if (path==='equipe/funcao'&&method==='POST') {
    if (role!=='owner') forbidden()
    const target=numeric(form.get('member'))
    const next=select(form,'function',functionChoices(company))
    const crmv=value(form,'crmv',24)
    await transaction(db,async()=>{
      const current=await memberFunction(db,id,target)
      if (!current||current.role!=='staff') missing()
      await saveStaffFunction(ctx,target,current,next,crmv,errors)
    })
    return redirect(ctx,root+'/equipe?salvo')
  }
  if (path==='equipe/crmv'&&method==='POST') {
    if (role!=='owner') forbidden()
    const target=numeric(form.get('member'))
    const enabled=select(form,'enabled',['1','0'])==='1'
    const crmv=checkedCrmv(value(form,'crmv',24,enabled),errors,enabled)
    const cpf=value(form,'certificate_cpf',14)
    if (cpf&&!validCpf(cpf)) bad('Informe um CPF válido para vincular a assinatura digital.')
    const proof=enabled&&cpf?await hashPassword(cpf.replace(/[.-]/g,'')):null
    await transaction(db,async()=>{
      const current=await memberFunction(db,id,target)
      if (!current) missing()
      if (!['owner','veterinary'].includes(functionOf(current))) forbidden()
      if (enabled) {
        await run(db,`INSERT INTO veterinarians(company_id,user_id,crmv,enabled,certificate_cpf_proof) VALUES (?,?,?,1,?)
          ON CONFLICT(company_id,user_id) DO UPDATE SET crmv=excluded.crmv,enabled=1,
          certificate_cpf_proof=COALESCE(excluded.certificate_cpf_proof,veterinarians.certificate_cpf_proof)`,id,target,crmv,proof)
      } else await run(db,'UPDATE veterinarians SET enabled=0 WHERE company_id=? AND user_id=?',id,target)
      await audit(db,id,user.id,enabled?'Acesso veterinário habilitado':'Acesso veterinário suspenso',target)
    })
    return redirect(ctx,root+'/equipe?salvo')
  }
  const incoming=path.match(/^estoque\/notas(?:\/(validar|\d+)(?:\/(conferir|confirmar|xml))?)?$/)
  if (incoming) {
    if (role!=='owner'||ctx.demo) forbidden()
    const [,target,action]=incoming
    const notes=stockInvoicePath(ctx)
    if (method==='GET'&&!target) return html(ctx,await stockInvoicesPage(ctx))
    if (method==='POST'&&target==='validar'&&!action) {
      try { return redirect(ctx,notes+'/'+await verifyStockInvoice(ctx,errors)) }
      catch (error) {
        if (![400,409].includes(error.status)) throw error
        return reply(ctx,error.status,await stockInvoicesPage(ctx,error.message))
      }
    }
    if (!target||target==='validar') missing()
    const receipt=numeric(target)
    if (method==='GET'&&!action) return html(ctx,await stockInvoiceReview(ctx,receipt,errors))
    if (method==='GET'&&action==='xml') {
      const row=await stockInvoice(ctx,receipt)
      if (!row?.received_at) missing()
      return reply(ctx,200,row.xml,'application/xml',{'Content-Disposition':`attachment; filename="NFe-${row.access_key}.xml"`})
    }
    if (method==='POST'&&action==='conferir') return html(ctx,await stockInvoiceReview(ctx,receipt,errors))
    if (method==='POST'&&action==='confirmar') {
      try { await receiveStockInvoice(ctx,receipt,errors) }
      catch (error) {
        if (![400,409].includes(error.status)) throw error
        return reply(ctx,error.status,await stockInvoiceReview(ctx,receipt,errors,error.message))
      }
      return redirect(ctx,notes+'/'+receipt+'?recebida')
    }
    missing()
  }
  const fiscal=path.match(/^fiscal(?:\/(configurar|verificar-servico|consultar-ie|consultar|reenviar|reconstruir|produto|venda|previa|visualizar|arquivo)(?:\/(\d+)(?:\/(xml|danfe))?)?)?$/)
  if (fiscal) {
    if (role!=='owner' || ctx.demo) forbidden()
    const [,action,target,kind]=fiscal
    const key=target?numeric(target):null
    if (method==='GET' && action==='arquivo' && key && kind) {
      const file=await fiscalDownload(ctx,key,kind,errors)
      const disposition=kind==='danfe'&&url.searchParams.has('visualizar')?'inline':'attachment'
      return reply(ctx,200,file.blob,file.type,{'Content-Disposition':`${disposition}; filename="${file.name}"`})
    }
    if (method==='GET'&&action==='visualizar'&&key&&!kind) return html(ctx,await fiscalXmlView(ctx,key,errors))
    if (method==='GET' && (!action || (['produto','venda'].includes(action) && key && !kind))) {
      return html(ctx,await fiscalPage(ctx,action,key,errors))
    }
    if (method==='POST'&&action==='verificar-servico'&&!key&&!kind) {
      return html(ctx,await fiscalPage(ctx,null,null,errors,{serviceCheck:await checkFiscalService(ctx,errors)}))
    }
    if (method==='POST'&&action==='consultar-ie'&&!key&&!kind) {
      return html(ctx,await fiscalPage(ctx,null,null,errors,{registryCheck:await checkFiscalRegistration(ctx,errors)}))
    }
    if (method==='POST'&&action==='previa'&&key&&!kind) {
      const preview=await fiscalPreviewPage(ctx,key,errors)
      return reply(ctx,preview.status,preview.body)
    }
    if (method==='POST' && !kind && ((action==='configurar' && !key) ||
      (['consultar','reenviar','reconstruir','produto','venda'].includes(action) && key))) {
      return redirect(ctx,await fiscalAction(ctx,action,key,errors))
    }
    missing()
  }
  if (['estoque','pdv','financeiro'].includes(path)) {
    if (path==='financeiro' && role!=='owner') forbidden()
    if (method==='GET') return html(ctx,await commercePage(ctx,path))
    await commerceAction(ctx,path,errors)
    return redirect(ctx,root+'/'+path+'?salvo')
  }
  const patientIntake=path.match(/^pacientes\/(\d+)\/anamnese$/)
  if (patientIntake) {
    const pet=numeric(patientIntake[1])
    if (method==='GET') return html(ctx,await anamnesisPage(ctx,pet,errors))
    try {
      await updateAnamnesis(ctx,pet,errors)
    } catch (error) {
      if (!(error instanceof RequestError)||![400,409].includes(error.status)) throw error
      const page=await anamnesisPage(ctx,pet,errors,{form:error.status===400?form:undefined,message:error.message})
      return reply(ctx,error.status,page)
    }
    return redirect(ctx,root+'/pacientes/'+pet+'/anamnese?salvo')
  }
  const clinical=path.match(/^prontuario\/(\d+)(?:\/(\d+)(\/complementar)?)?$/)
  if (clinical) {
    if (!company.crmv) forbidden()
    return clinicalRoutes(ctx,clinical)
  }
  const clientMatch=path.match(/^tutores\/(\d+)(\/convidar)?$/)
  const petMatch=path.match(/^pacientes\/(\d+)(\/transferir)?$/)
  const appointmentMatch=path.match(/^agenda\/(\d+)$/)
  if (method==='GET') {
    const message=url.searchParams.has('salvo')?'Alterações salvas.':''
    const edit=url.searchParams.get('editar')
    if (!path||path==='operacao') return html(ctx,duty==='reception'?await receptionPage(ctx):await dashboard(ctx))
    if (path==='tutores') {
      const selected=edit?await one(db,'SELECT * FROM clients WHERE company_id=? AND id=?',id,numeric(edit)):undefined
      if (edit&&!selected) missing()
      return html(ctx,await clients(ctx,{message,selected}))
    }
    if (path==='pacientes') {
      const selected=edit?await one(db,'SELECT id,client_id,name,species,breed,birth_date,photo IS NOT NULL AS has_photo FROM pets WHERE company_id=? AND id=?',id,numeric(edit)):undefined
      if (edit&&!selected) missing()
      return html(ctx,await pets(ctx,message,selected))
    }
    if (path==='pacientes/novo') return html(ctx,await newPatientPage(ctx,species))
    if (path==='agenda') {
      const day=url.searchParams.get('dia') || dayKey()
      if (!validDate(day)) bad('Data inválida.')
      return html(ctx,await agenda(ctx,day,message))
    }
    if (['marca','equipe','rascunho'].includes(path)) {
      if (role!=='owner') forbidden()
      if (path==='equipe') return html(ctx,await team(ctx,'',message))
      if (path==='rascunho') return html(ctx,publicSite(ctx,siteProfile(company),company.logo&&root+'/logo'))
      return html(ctx,brandSettings(ctx,message))
    }
    missing()
  }

  if (['marca','enviar','equipe'].includes(path) || clientMatch?.[2]) {
    if (role!=='owner') forbidden()
  }
  if (path==='marca') {
    const color=value(form,'color',7,true)
    if (!colorPattern.test(color)) bad('Escolha uma cor válida.')
    const logo=logoValue(form)
    const remove=form.get('remove_logo')==='1'
    const fields=['headline','description','services','phone','address'].map((key,index)=>value(form,key,[100,1200,1000,25,200][index]))
    await transaction(db,async ()=>{
      await run(db,`UPDATE companies SET color=?,headline=?,description=?,services=?,phone=?,address=?,logo=CASE
        WHEN ?=1 THEN ? WHEN ?=1 THEN NULL ELSE logo END,submitted_at=NULL WHERE id=?`,
        color,...fields,Number(Boolean(logo)),logo,Number(remove),id)
      await audit(db,id,user.id,'Identidade e rascunho atualizados',id)
    })
    return redirect(ctx,root+'/marca?salvo')
  }
  if (path==='enviar') {
    await transaction(db,async ()=>{
      await run(db,'UPDATE companies SET submitted_at=? WHERE id=?',Date.now(),id)
      await audit(db,id,user.id,'Site enviado para revisão',id)
    })
    return redirect(ctx,root+'/marca?salvo')
  }
  if (path==='equipe') {
    const duty=select(form,'role',functionChoices(company,true))
    const email=emailValue(form)
    const name=value(form,'name',90,true)
    const crmv=value(form,'crmv',24)
    if (crmv&&!clinicalModule(company)) forbidden()
    const access=await transaction(db,async ()=>{
      const result=await member(ctx,name,email,duty==='owner'?'owner':'staff')
      if (duty==='owner') {
        if (crmv) await run(db,'INSERT INTO veterinarians(company_id,user_id,crmv) VALUES (?,?,?)',id,result.id,checkedCrmv(crmv,errors))
      } else await saveStaffFunction(ctx,result.id,null,duty,crmv,errors)
      await audit(db,id,user.id,'Acesso de equipe concedido',result.id)
      return result
    })
    return html(ctx,await team(ctx,access.invite,'Acesso concedido.'))
  }
  if (clientMatch?.[2]) {
    const client=await one(db,'SELECT * FROM clients WHERE company_id=? AND id=?',id,numeric(clientMatch[1]))
    if (!client) missing()
    if (!client.email) bad('Cadastre o e-mail do tutor antes de liberar o portal.')
    const access=await transaction(db,async ()=>{
      if (await one(db,'SELECT 1 FROM client_accounts WHERE company_id=? AND client_id=?',id,client.id)) conflict('Este tutor já tem acesso ao portal.')
      const result=await member(ctx,client.name,client.email,'tutor')
      await run(db,'INSERT INTO client_accounts VALUES (?,?,?)',id,client.id,result.id)
      await audit(db,id,user.id,'Portal do tutor liberado',client.id)
      return result
    })
    return html(ctx,await clients(ctx,{invite:access.invite,message:'Portal liberado.'}))
  }
  if (path==='tutores' || clientMatch) {
    const doc=value(form,'document',18).replace(/[.\-/\s]/g,'')
    if (doc && !/^(\d{11}|\d{14})$/.test(doc)) bad('Informe um CPF ou CNPJ com o número de dígitos correspondente.')
    const email=emailValue(form,false)
    const phone=value(form,'phone',25)
    const consent=Number(form.get('whatsapp_consent')==='1')
    if (consent&&!phoneNumber(phone)) bad('Informe um telefone brasileiro com DDD para o WhatsApp.')
    const fields=[value(form,'name',90,true),email,phone,doc,Number(form.get('consent')==='1')]
    await transaction(db,async ()=>{
      let target
      if (clientMatch) {
        target=numeric(clientMatch[1])
        const current=await one(db,'SELECT email,phone,whatsapp_consent FROM clients WHERE company_id=? AND id=?',id,target)
        if (!current) missing()
        if (current.email!==email && await one(db,'SELECT 1 FROM client_accounts WHERE company_id=? AND client_id=?',id,target)) {
          conflict('O e-mail de uma conta com portal ativo precisa ser alterado com suporte.')
        }
        const confirmed=consent&&!(current.whatsapp_consent&&phoneNumber(current.phone)!==phoneNumber(phone))?1:0
        await run(db,'UPDATE clients SET name=?,email=?,phone=?,document=?,consent=?,whatsapp_consent=? WHERE company_id=? AND id=?',...fields,confirmed,id,target)
      } else {
        target=await insertId(db,'INSERT INTO clients(company_id,name,email,phone,document,consent,whatsapp_consent,created_at) VALUES (?,?,?,?,?,?,?,?)',id,...fields,consent,Date.now())
      }
      await audit(db,id,user.id,clientMatch?'Tutor atualizado':'Tutor cadastrado',target)
    })
    return redirect(ctx,root+'/tutores?salvo')
  }
  if (petMatch?.[2]) {
    if (role!=='owner') forbidden()
    const target=numeric(petMatch[1])
    const client=numeric(form.get('client'))
    const reason=value(form,'reason',500,true)
    await transaction(db,async ()=>{
      const pet=await one(db,'SELECT client_id FROM pets WHERE company_id=? AND id=?',id,target)
      if (!pet || !await one(db,'SELECT id FROM clients WHERE company_id=? AND id=?',id,client)) missing()
      if (pet.client_id===client) bad('Selecione um novo responsável.')
      const event=await insertId(db,`INSERT INTO tutor_transfers(company_id,pet_id,previous_client_id,new_client_id,user_id,reason,created_at)
        VALUES (?,?,?,?,?,?,?)`,id,target,pet.client_id,client,user.id,reason,Date.now())
      await run(db,'UPDATE pets SET client_id=? WHERE company_id=? AND id=?',client,id,target)
      await run(db,`UPDATE booking_requests SET status='cancelled',reviewed_by=?,decided_at=?,decision_note='Responsável pelo animal alterado.'
        WHERE company_id=? AND pet_id=? AND status='pending'`,user.id,Date.now(),id,target)
      await audit(db,id,user.id,'Responsabilidade do paciente transferida',event)
    })
    return redirect(ctx,root+'/pacientes?salvo')
  }
  if (path==='pacientes' || petMatch) {
    const hasAnamnesis=!petMatch&&form.get('anamnese_no_cadastro')==='1'
    try {
      const birth=value(form,'birth_date',10)
      if (birth && (!validDate(birth) || birth>dayKey())) bad('Informe uma data de nascimento válida.')
      const fields=[value(form,'name',90,true),select(form,'species',species),value(form,'breed',70),birth]
      const data=hasAnamnesis?readAnamnesis(form,errors):null
      const photo=await readPhoto(form,errors,'pet_photo')
      const target=await transaction(db,async ()=>{
        if (data&&!await once(ctx,errors)) return null
        let pet
        if (petMatch) {
          pet=numeric(petMatch[1])
          const remove=Number(!photo&&form.get('remover_foto')==='1')
          const result=await run(db,'UPDATE pets SET name=?,species=?,breed=?,birth_date=?,photo=CASE WHEN ?=1 THEN NULL ELSE COALESCE(?,photo) END WHERE company_id=? AND id=?',...fields,remove,photo,id,pet)
          if (!result.changes) missing()
        } else {
          const client=numeric(form.get('client'))
          if (!await one(db,'SELECT 1 FROM clients WHERE company_id=? AND id=?',id,client)) missing()
          pet=await insertId(db,'INSERT INTO pets(company_id,client_id,name,species,breed,birth_date,photo) VALUES (?,?,?,?,?,?,?)',id,client,...fields,photo)
          if (data) await storeAnamnesis(ctx,pet,data)
        }
        await audit(db,id,user.id,petMatch?'Paciente atualizado':'Paciente cadastrado',pet)
        return pet
      })
      return redirect(ctx,root+'/pacientes'+(data&&target?'/'+target+'/anamnese':'')+'?salvo')
    } catch (error) {
      if (!hasAnamnesis||!(error instanceof RequestError)||error.status!==400) throw error
      return reply(ctx,400,await newPatientPage(ctx,species,{form,message:error.message}))
    }
  }
  if (path==='agenda') {
    const day=await bookAppointment(ctx,errors,planServices)
    return redirect(ctx,root+'/agenda?dia='+day+'&salvo')
  }
  if (appointmentMatch) {
    const target=numeric(appointmentMatch[1])
    const date=await transaction(db,async ()=>{
      const appointment=await one(db,'SELECT status,starts_at,service,partner_hold_until FROM appointments WHERE company_id=? AND id=?',id,target)
      if (!appointment) missing()
      if (appointment.partner_hold_until) conflict('O horário está reservado até o tutor responder ao convite de encaixe.')
      if (!allowsDutyService(company,appointment.service)) forbidden()
      const status=select(form,'status',transitions[appointment.status])
      await run(db,'UPDATE appointments SET status=?,billing_ready=? WHERE company_id=? AND id=?',status,Number(status==='Concluído'),id,target)
      await audit(db,id,user.id,'Atendimento: '+status,target)
      return appointment.starts_at.slice(0,10)
    })
    return redirect(ctx,root+'/agenda?dia='+date+'&salvo')
  }
  missing()
}

function serveClinicalPdf(ctx,pdf,filename) {
  return reply(ctx,200,pdf,'application/pdf',{'Content-Disposition':'inline; filename="'+filename+'.pdf"'})
}

async function clinicalDocumentRoutes(ctx,pet,[,item,action],errors) {
  const root=documentsPath(ctx,pet)
  const id=item&&item!=='novo'?numeric(item):null
  const path=id?root+'/'+id:root
  if (ctx.method==='GET') {
    if (!item) return html(ctx,await clinicDocuments(ctx,pet,errors))
    if (!action) return html(ctx,await documentEditor(ctx,pet,id,ctx.url.searchParams.get('tipo'),errors))
    if (!id) missing()
    if (action==='previa.pdf') return serveClinicalPdf(ctx,await printPreview(ctx,pet,id,errors),'previa-orlevet-'+id)
    if (action==='pdf'||action==='comprovante.pdf') {
      const receipt=action==='comprovante.pdf'
      return serveClinicalPdf(ctx,await issuedDocumentFile(ctx,pet,id,errors,{receipt}),(receipt?'decisao':'orlevet')+'-'+id)
    }
    missing()
  }
  try {
    if (item&&!action) {
      const saved=await saveDocument(ctx,pet,id,errors)
      return redirect(ctx,saved?root+'/'+saved+'?status=salvo':root)
    }
    if (id&&action==='assinar') {
      await issueDocument(ctx,pet,id,errors)
      return redirect(ctx,path+'?status=assinado')
    }
    if (id&&action==='cancelar') {
      await withdrawDocument(ctx,pet,id,errors)
      return redirect(ctx,path+'?status=cancelado')
    }
  } catch (error) {
    const kind=ctx.form.get('kind')
    if (!(error instanceof RequestError)||![400,409].includes(error.status)||!id&&!Object.hasOwn(documentTemplates,kind)) throw error
    return reply(ctx,error.status,await documentEditor(ctx,pet,id,kind,errors,{message:error.message,
      form:!action&&error.status===400?ctx.form:undefined}))
  }
  missing()
}

async function tutorDocumentRoutes(ctx,[,patient,item,action],errors) {
  const pet=numeric(patient)
  const id=item?numeric(item):null
  if (ctx.method==='GET') {
    if (!action) return html(ctx,await tutorDocumentsPage(ctx,pet,id,errors))
    if (action==='pdf'||action==='comprovante.pdf') {
      const receipt=action==='comprovante.pdf'
      return serveClinicalPdf(ctx,await issuedDocumentFile(ctx,pet,id,errors,{receipt}),(receipt?'decisao':'orlevet')+'-'+id)
    }
  }
  if (ctx.method==='POST'&&id&&action==='responder') {
    if (!clinicalModule(ctx.company)) forbidden()
    try {
      await answerDocument(ctx,pet,id,errors)
    } catch (error) {
      if (!(error instanceof RequestError)||![400,409].includes(error.status)) throw error
      return reply(ctx,error.status,await tutorDocumentsPage(ctx,pet,id,errors,{message:error.message}))
    }
    return redirect(ctx,tutorDocumentsPath(ctx,pet)+'/'+id+'?status=registrado')
  }
  missing()
}

async function clinicalRoutes(ctx,match) {
  const {company,db,user,form,method}=ctx
  const errors={numeric,missing,bad,forbidden}
  const pet=await one(db,'SELECT id,name,species FROM pets WHERE company_id=? AND id=?',company.id,numeric(match[1]))
  if (!pet) missing()
  const record=match[2]?await one(db,`SELECT r.*,u.name AS author FROM records r JOIN users u ON u.id=r.author_id
    WHERE r.company_id=? AND r.pet_id=? AND r.id=?`,company.id,pet.id,numeric(match[2])):null
  if (match[2]&&!record) missing()
  const root=scope(ctx)+'/prontuario/'+pet.id
  if (method==='GET' && !match[3]) {
    const linked=record?await one(db,`SELECT appointment_id,hospital_id FROM clinical_record_contexts WHERE company_id=? AND record_id=?`,company.id,record.id):null
    const context=await visitContext(ctx,pet.id,{appointment:record?linked?.appointment_id:ctx.url.searchParams.get('consulta'),
      hospital:record?linked?.hospital_id:ctx.url.searchParams.get('internacao')},errors)
    await audit(db,company.id,user.id,record?'Registro clínico consultado':'Histórico clínico consultado',record?.id||pet.id)
    return html(ctx,await recordsPage(ctx,pet,record,context))
  }
  if (method!=='POST') missing()
  const target=await transaction(db,async ()=>{
    await requireClinicalIdentity(ctx,errors)
    const now=Date.now()
    if (match[3]) {
      if (!record.finalized_at) conflict('A complementação exige um registro finalizado.')
      await run(db,'INSERT INTO addenda(company_id,record_id,author_id,crmv,content,created_at) VALUES (?,?,?,?,?,?)',
        company.id,record.id,user.id,company.crmv,value(form,'content',4500,true),now)
      await audit(db,company.id,user.id,'Registro clínico complementado',record.id)
      return record.id
    }
    const fields=clinicalFields.map(([key],i)=>value(form,key,i===0?500:4500,i===0))
    if (!record) {
      const context=await visitContext(ctx,pet.id,{appointment:form.get('appointment'),hospital:form.get('hospital')},errors)
      const id=await insertId(db,`INSERT INTO records(company_id,pet_id,author_id,crmv,complaint,history,examination,assessment,plan,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`,company.id,pet.id,user.id,company.crmv,...fields,now,now)
      if (context.appointment||context.hospital) await run(db,`INSERT INTO clinical_record_contexts(company_id,pet_id,record_id,appointment_id,hospital_id)
        VALUES (?,?,?,?,?)`,company.id,pet.id,id,context.appointment?.id||null,context.hospital?.id||null)
      await audit(db,company.id,user.id,'Rascunho clínico registrado',id)
      return id
    }
    if (record.finalized_at) conflict('O registro clínico já foi finalizado.')
    if (record.author_id!==user.id) forbidden()
    const finalize=form.get('finalizar')==='1'
    await run(db,`UPDATE records SET complaint=?,history=?,examination=?,assessment=?,plan=?,updated_at=?,finalized_at=?
      WHERE company_id=? AND id=?`,...fields,now,finalize?now:null,company.id,record.id)
    await audit(db,company.id,user.id,finalize?'Registro clínico finalizado':'Rascunho clínico atualizado',record.id)
    return record.id
  })
  return redirect(ctx,root+'/'+target)
}

async function serveVaccineCard(ctx,pet,id,errors) {
  const file=await vaccineCardFile(ctx,pet,id,errors)
  return reply(ctx,200,file,'application/pdf',{'Content-Disposition':`attachment; filename="carteira-vacinacao-${id}.pdf"`})
}

async function serveVaccineLabel(ctx,pet,id,errors) {
  return reply(ctx,200,await vaccineLabelPhoto(ctx,pet,id,errors),'image/jpeg')
}

export function createApp({ db, demoDb, origin, allowLoopback=false, fiscalProvider=focusProvider(), publicProductLookup=lookupPublicProduct,
  cardSigner=standardCardSigner, documentSigner=standardDocumentSigner, argusGateway=argusPay(), paymentKey=billingKey(),
  distribution={...sefazDistribution(),inspect:inspectCompanyCertificate}, sefaz=sefazIssuer(), whatsappGateway=metaWhatsApp(),
  ticoEngine=createTicoEngine() }) {
  const ticoRequest=ticoConversation(ticoEngine)
  const server=createServer(async (req,res)=>{
    res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'")
    res.setHeader('X-Content-Type-Options','nosniff')
    // Keep invitation paths out of referrers without suppressing Origin on form POSTs.
    res.setHeader('Referrer-Policy','strict-origin')
    const toolRoute=/^(?:\/demo)?\/empresa\/[a-z0-9-]+\/(?:mobilidade(?:[/?]|$)|prontuario\/|veterinaria\/paciente\/|cuidados\/(?:paciente|atendimento)\/)/.test(req.url||'')
    const camera=toolRoute||/^\/recepcao\/[\w-]{43}\/totem(?:\?|$)/.test(req.url||'')
    const microphone=toolRoute||/^\/(?:demo\/)?empresa\/[a-z0-9-]+\/parceiro\/tico\/agendar(?:\/buscar)?(?:\?|$)/.test(req.url||'')
    res.setHeader('Permissions-Policy',`camera=${camera?'(self)':'()'}, microphone=${microphone?'(self)':'()'}, serial=${toolRoute?'(self)':'()'}, geolocation=()`)
    res.setHeader('Cache-Control','no-store')
    const url=new URL('http://localhost'+(req.url?.startsWith('/')?req.url:'/'))
    const wantsDemo=url.pathname==='/demo'||url.pathname.startsWith('/demo/')
    if (wantsDemo && !demoDb) { res.writeHead(404);return res.end('Demonstração indisponível.') }
    const base=wantsDemo?'/demo':''
    const database=wantsDemo?demoDb:db
    const cookieName=wantsDemo?'orlevet_demo':'orlevet_session'
    const session=req.headers.cookie?.split(/;\s*/).find(item=>item.startsWith(cookieName+'='))?.slice(cookieName.length+1)
    const ctx={ req,res,url,method:req.method,route:url.pathname.slice(base.length)||'/',db:database,demo:wantsDemo,base,origin,cardSigner,documentSigner,
      demoEnabled:Boolean(demoDb),allowLoopback,internalOrigin:'http://localhost:'+server.address()?.port,
      cookieName,session,fiscalProvider,publicProductLookup,argusGateway,billingKey:paymentKey,distribution,sefaz,whatsappGateway,ticoRequest,user:null }
    try {
      if (validToken.test(session||'')) ctx.user=await findSession(database,session)
      if (!['GET','POST'].includes(req.method) && !(req.method==='HEAD'&&!base&&ticoAudio.has(ctx.route))) throw new RequestError(405,'Método inválido.')
      await routes(ctx)
    } catch (error) {
      if (res.headersSent) return res.end()
      let status=error.status||500
      let message=error.status?error.message:'Não foi possível concluir a solicitação.'
      if (['appointments_slot','appointments_veterinarian_slot'].includes(error.constraint) || error.message?.includes('UNIQUE constraint failed: appointments.')) {
        status=409; message='Já existe um atendimento ativo para este profissional nesse horário.'
      } else if (error.constraint==='clients_document' || error.message?.includes('UNIQUE constraint failed: clients.')) {
        status=409; message='Já existe um tutor com este CPF ou CNPJ na empresa.'
      }
      if (status===500) console.error('request_error',req.method,error.code||error.name)
      const page=`<section class="card section error-page"><h1>${e(message)}</h1>${link('Voltar ao início',base||'/')}</section>`
      reply(ctx,status,ctx.user?shell(ctx,'Solicitação',page):layout('Solicitação',page))
    }
  })
  server.once('close',()=>ticoEngine?.close?.())
  server.requestTimeout=15000
  server.headersTimeout=10000
  return server
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  process.umask(0o077)
  const port=Number(process.env.PORT||3000)
  const origin=new URL(process.env.APP_ORIGIN||process.env.RENDER_EXTERNAL_URL||'http://localhost:'+port).origin
  const connectionString=process.env.DATABASE_URL
  if (!connectionString && process.env.REQUIRE_PERSISTENT_DATABASE==='1') {
    throw new Error('Configure DATABASE_URL para ativar o armazenamento de produção.')
  }
  const db=connectionString ? await openPostgres(connectionString) : openDatabase(process.env.DATABASE_PATH||'data/orlevet.sqlite')
  await bootstrapAdmin(db,process.env.BOOTSTRAP_ADMIN_INVITE)
  const demoDb=process.env.ENABLE_DEMO==='1'?openDatabase(process.env.DEMO_DATABASE_PATH||'data/demo.sqlite'):null
  if (demoDb) await seedDemo(demoDb)
  const argusGateway=argusPay()
  const paymentKey=billingKey()
  const whatsappGateway=metaWhatsApp()
  const server = createApp({db,demoDb,origin,allowLoopback:process.env.ALLOW_LOOPBACK==='1',argusGateway,paymentKey,whatsappGateway})
  const stopReconciliation=startPaymentReconciliation({db,argusGateway,billingKey:paymentKey})
  const stopOperations=startOperationalWorker({db,billingKey:paymentKey,whatsappGateway},services,
    {value,select,bad,missing,conflict,forbidden,numeric,validDate,startsAt})
  server.listen(port,'0.0.0.0',()=>console.log('Orlevet disponível na porta '+port))
  process.once('SIGTERM', () => {
    const reconciliation=stopReconciliation()
    const operations=stopOperations()
    server.close(async () => {
      await Promise.all([reconciliation,operations])
      await db.close()
      await demoDb?.close()
    })
  })
}
