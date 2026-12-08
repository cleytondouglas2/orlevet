import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { all, audit, one, run, transaction } from './db.js'
import { token } from './auth.js'
import { careRoot, dateKey, displayTime } from './care.js'
import { appointmentConflict, availableSlots, normalizeText } from './appointment-assistant.js'
import { allowsService, subscriptionActive, subscriptionColumns } from './plans.js'
import { canOperateCash, memberFunction } from './staff-functions.js'
import { expireHolds, waitAction, waitlistData } from './partner-care.js'
import { dateTime } from './view.js'

const minute=60000, hour=60*minute, day=24*hour
const states=['queued','sending','sent','failed','review','cancelled']
const callbackId=/^[A-Za-z0-9_-]{43}:[crads][0-2]?$/
export const whatsappPath=ctx=>careRoot(ctx)+'/whatsapp'
export const appointmentTime=time=>Date.parse(time+'-03:00')
export function phoneNumber(value) {
  const digits=String(value||'').replace(/\D/g,'')
  return /^[1-9]\d{9,10}$/.test(digits)?'55'+digits:/^55[1-9]\d{9,10}$/.test(digits)?digits:null
}
const safeEqual=(left,right)=>{
  const a=Buffer.from(left||''), b=Buffer.from(right||'')
  return a.length===b.length&&timingSafeEqual(a,b)
}
const secretContext=(id,phone)=>Buffer.from('orlevet/whatsapp/v1:'+id+':'+phone)
function pack(key,id,phone,secrets) {
  const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',key,iv)
  cipher.setAAD(secretContext(id,phone))
  const cipherText=Buffer.concat([cipher.update(JSON.stringify(secrets)),cipher.final()])
  return Buffer.concat([iv,cipher.getAuthTag(),cipherText]).toString('base64url')
}
function unpack(key,row) {
  const data=Buffer.from(row.credentials,'base64url'), cipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12))
  cipher.setAAD(secretContext(row.company_id,row.phone_id))
  cipher.setAuthTag(data.subarray(12,28))
  return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]))
}
export const whatsappSettings=(db,id)=>one(db,'SELECT * FROM whatsapp_settings WHERE company_id=?',id)
const loadCompany=(db,id)=>one(db,`SELECT c.*,${subscriptionColumns} FROM companies c LEFT JOIN platform_subscriptions s ON s.company_id=c.id WHERE c.id=?`,id)

export async function saveWhatsapp(ctx,errors) {
  const {db,company,user,form,billingKey,demo}=ctx
  if (company.role!=='owner'||demo) errors.forbidden()
  if (!billingKey) errors.conflict('A chave de criptografia da plataforma precisa estar configurada.')
  const read=(field,size,required=false)=>errors.value(form,field,size,required)
  const phone=read('phone_id',25,true), version=read('graph_version',12,true), language=read('language',10,true)
  const confirmation=read('confirmation_template',100,true), invitation=read('invitation_template',100)
  const automatic=form.get('automatic_invites')==='1'
  const days=form.getAll('work_days')
  const from=read('opens_at',2,true), to=read('closes_at',2,true)
  if (!days.length||days.length>7||days.some(value=>!(/^[0-6]$/).test(value))||!/^([01]?\d|2[0-3])$/.test(from)||
    !/^([01]?\d|2[0-4])$/.test(to)||Number(from)>=Number(to)) errors.bad('Informe dias e horas de atendimento válidos para remarcar.')
  const schedule={days:[...new Set(days.map(Number))],from:Number(from),to:Number(to)}
  if (!/^\d{7,25}$/.test(phone)||!/^v[1-9]\d?\.0$/.test(version)||!/^pt(?:_BR)?$/.test(language)||
    !/^[a-z][a-z0-9_]*$/.test(confirmation)||invitation&&!/^[a-z][a-z0-9_]*$/.test(invitation)||automatic&&!invitation)
    errors.bad('Confira o ID do número, a versão da API, o idioma e os nomes dos modelos aprovados.')
  await transaction(db,async()=>{
    const current=await whatsappSettings(db,company.id)
    const previous=current?unpack(billingKey,current):{}
    const secrets={access:read('access_token',2000)||previous.access,app:read('app_secret',160)||previous.app,
      verify:read('verify_token',160)||previous.verify}
    if (!secrets.access||secrets.access.length<20||!secrets.app||!/^[a-fA-F\d]{32,128}$/.test(secrets.app)||
      !secrets.verify||!/^[A-Za-z0-9_-]{16,160}$/.test(secrets.verify))
      errors.bad('Informe o token de acesso, o segredo hexadecimal do aplicativo e um token de verificação com pelo menos 16 caracteres.')
    if (await one(db,'SELECT 1 FROM whatsapp_settings WHERE phone_id=? AND company_id<>?',phone,company.id)) errors.conflict('Este número já está vinculado.')
    if (current&&(current.phone_id!==phone||current.confirmation_template!==confirmation||current.invitation_template!==invitation)) {
      await run(db,`UPDATE whatsapp_outbox SET status='cancelled',updated_at=?,note='Canal ou modelo alterado'
        WHERE company_id=? AND status='queued'`,Date.now(),company.id)
    }
    await run(db,`INSERT INTO whatsapp_settings(company_id,phone_id,graph_version,language,confirmation_template,invitation_template,schedule,credentials,
      enabled,automatic_invites,configured_by,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(company_id) DO UPDATE SET phone_id=excluded.phone_id,graph_version=excluded.graph_version,
      language=excluded.language,confirmation_template=excluded.confirmation_template,invitation_template=excluded.invitation_template,schedule=excluded.schedule,
      credentials=excluded.credentials,enabled=excluded.enabled,automatic_invites=excluded.automatic_invites,
      configured_by=excluded.configured_by,updated_at=excluded.updated_at`,company.id,phone,version,language,confirmation,invitation,
    JSON.stringify(schedule),pack(billingKey,company.id,phone,secrets),Number(form.get('enabled')==='1'),Number(automatic),user.id,Date.now())
    await audit(db,company.id,user.id,'Configuração do WhatsApp atualizada',company.id)
  })
}

const visitsQuery=`SELECT a.*,p.name AS pet,p.client_id,c.phone,c.whatsapp_consent,
  EXISTS(SELECT 1 FROM visit_checkins z WHERE z.company_id=a.company_id AND z.appointment_id=a.id) AS has_arrived FROM appointments a
  JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id
  JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id`
const currentVisit=(db,company,id)=>one(db,visitsQuery+' WHERE a.company_id=? AND a.id=?',company,id)
function eligible(visit,now) {
  return visit&&visit.status==='Agendado'&&!visit.has_arrived&&visit.whatsapp_consent&&phoneNumber(visit.phone)&&
    (!visit.booked_client_id||visit.booked_client_id===visit.client_id)&&appointmentTime(visit.starts_at)>now
}
const messageKey=(kind,visit)=>kind+':'+visit.id+':'+visit.starts_at+':'+visit.client_id+':'+phoneNumber(visit.phone)
async function queue(db,company,visit,kind,key,payload,expires,now,invite=null) {
  return (await run(db,`INSERT INTO whatsapp_outbox(company_id,client_id,appointment_id,invite_id,kind,dedupe_key,code,contact,
    appointment_time,payload,expires_at,next_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,company,visit.client_id,visit.id,
  invite,kind,key,token(),phoneNumber(visit.phone),visit.starts_at,JSON.stringify(payload),expires,now,now)).changes
}

async function queueConfirmation(db,company,visit,now) {
  if (!eligible(visit,now)||visit.partner_hold_until||visit.tutor_confirmed_at||!allowsService(company,visit.service)) return 0
  return queue(db,company.id,visit,'confirmation',messageKey('confirmation',visit),{},
    Math.min(appointmentTime(visit.starts_at),now+2*day),now)
}

export async function manualConfirmation(ctx,errors) {
  if (!canOperateCash(ctx.company)||ctx.demo||!ctx.billingKey) errors.forbidden()
  const {db,company,user}=ctx
  return transaction(db,async()=>{
    const settings=await whatsappSettings(db,company.id)
    if (!settings?.enabled) errors.conflict('Ative a integração do WhatsApp para enfileirar confirmações.')
    const visit=await currentVisit(db,company.id,errors.numeric(ctx.form.get('visit')))
    if (!eligible(visit,Date.now())||visit.partner_hold_until||!allowsService(company,visit.service))
      errors.conflict('O atendimento precisa estar agendado e o tutor deve ter telefone válido e consentimento para WhatsApp.')
    if (!await queueConfirmation(db,company,visit,Date.now())) errors.conflict('A confirmação já está registrada ou foi enfileirada para este horário.')
    await audit(db,company.id,user.id,'Confirmação de agenda enfileirada para WhatsApp',visit.id)
  })
}

export async function retryWhatsapp(ctx,errors) {
  const {db,company,user}=ctx
  if (!canOperateCash(company)||ctx.demo||!ctx.billingKey) errors.forbidden()
  await transaction(db,async()=>{
    const settings=await whatsappSettings(db,company.id)
    if (!settings?.enabled) errors.conflict('Ative a integração antes de repetir o envio.')
    const id=errors.numeric(ctx.form.get('id'))
    const now=Date.now()
    const job=await one(db,'SELECT * FROM whatsapp_outbox WHERE company_id=? AND id=?',company.id,id)
    if (!job) errors.missing()
    if (job.status!=='failed'||job.used_at||job.expires_at<=now) errors.conflict('Só é possível repetir falhas confirmadas ainda dentro do prazo.')
    await run(db,`UPDATE whatsapp_outbox SET status='queued',attempts=0,provider_id=NULL,next_at=?,updated_at=?,
      note='Nova tentativa solicitada pela equipe.' WHERE company_id=? AND id=?`,now,now,company.id,id)
    await audit(db,company.id,user.id,'Nova tentativa de WhatsApp autorizada após falha confirmada',id)
  })
}

async function offerWaitlist(ctx,settings,services,errors,now) {
  const {db,company}=ctx
  const owner=await memberFunction(db,company.id,settings.configured_by)
  if (owner?.role!=='owner') return
  await expireHolds(ctx)
  const data=await waitlistData(ctx,services)
  for (const slot of data.cancellations.filter(item=>item.matches.length).slice(0,5)) {
    await transaction(db,async()=>{
      const permitted=await one(db,"SELECT 1 FROM whatsapp_settings WHERE company_id=? AND enabled=1 AND automatic_invites=1",company.id)
      if (!permitted||await one(db,`SELECT 1 FROM partner_invitations WHERE company_id=? AND cancelled_id=? AND status IN ('offered','accepted')`,company.id,slot.id)) return
      for (const item of slot.matches) {
        const client=await one(db,`SELECT c.phone FROM clients c JOIN client_accounts a ON a.company_id=c.company_id AND a.client_id=c.id
          WHERE c.company_id=? AND c.id=? AND c.whatsapp_consent=1 AND NOT EXISTS (
            SELECT 1 FROM partner_invitations i WHERE i.company_id=c.company_id AND i.cancelled_id=? AND i.wait_id=?
          ) LIMIT 1`,company.id,item.client_id,slot.id,item.id)
        if (!client||!phoneNumber(client.phone)) continue
        if (await appointmentConflict(db,company.id,item.pet_id,{id:null,name:slot.professional},slot.starts_at)) continue
        try {
          await waitAction({...ctx,user:{id:settings.configured_by},company:{...company,role:'owner'},
            form:new URLSearchParams({slot:slot.id,wait:item.id})},'convidar',services,errors)
        } catch(error) {
          if (error.status===409||error.status===404) continue
          throw error
        }
        const invite=await one(db,`SELECT id,appointment_id,expires_at FROM partner_invitations WHERE company_id=? AND cancelled_id=?
          AND wait_id=? AND status='offered'`,company.id,slot.id,item.id)
        const visit=invite&&await currentVisit(db,company.id,invite.appointment_id)
        if (eligible(visit,now)) await queue(db,company.id,visit,'invitation','invitation:'+invite.id,{},invite.expires_at,now,invite.id)
        return
      }
    })
  }
}

export function metaWhatsApp({fetcher=fetch}={}) {
  return {
    async send(settings,access,payload) {
      const response=await fetcher('https://graph.facebook.com/'+settings.graph_version+'/'+settings.phone_id+'/messages',{
        method:'POST',signal:AbortSignal.timeout(7000),headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},
        body:JSON.stringify(payload)
      })
      let data
      try { data=await response.json() } catch {}
      const id=data?.messages?.[0]?.id
      if (response.ok&&typeof id==='string'&&id.length<=220) return {id}
      const code=Number(data?.error?.code)
      return {status:response.status,code:Number.isSafeInteger(code)&&code>0?code:null}
    }
  }
}

function bodyFor(settings,job,visit) {
  const common={messaging_product:'whatsapp',recipient_type:'individual',to:job.contact}
  const data=JSON.parse(job.payload)
  if (job.kind==='notice') return {...common,type:'text',text:{body:data.text}}
  if (job.kind==='options') return {...common,type:'interactive',interactive:{type:'button',
    body:{text:'Escolha um horário para '+visit.pet+'. Seu horário atual continua marcado até confirmar a troca.'},
    action:{buttons:data.times.map((time,i)=>({type:'reply',reply:{id:job.code+':s'+i,title:dateTime(time).replace(' · ',' ')}}))}}}
  const template=job.kind==='confirmation'?settings.confirmation_template:settings.invitation_template
  const actions=job.kind==='confirmation'?['c','r']:['a','d']
  return {...common,type:'template',template:{name:template,language:{code:settings.language},components:[
    {type:'body',parameters:[visit.pet,visit.service,dateTime(visit.starts_at)].map(text=>({type:'text',text}))},
    ...actions.map((action,i)=>({type:'button',sub_type:'quick_reply',index:String(i),parameters:[{type:'payload',payload:job.code+':'+action}]}))
  ]}}
}

export async function processWhatsapp(ctx,settings,services,errors,{automatic=true,limit=5}={}) {
  const {db,company,billingKey:encryption,whatsappGateway}=ctx
  if (!encryption||!settings.enabled||!subscriptionActive(company)) return
  const now=Date.now()
  const secrets=unpack(encryption,settings)
  if (automatic) {
    const cutoff=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}).format(new Date(now+day)).replace(' ','T')
    const candidates=await all(db,visitsQuery+` WHERE a.company_id=? AND a.status='Agendado' AND a.partner_hold_until IS NULL
      AND a.tutor_confirmed_at IS NULL AND a.starts_at>=? AND a.starts_at<=? AND c.whatsapp_consent=1 AND NOT EXISTS (
        SELECT 1 FROM whatsapp_outbox w WHERE w.company_id=a.company_id AND w.appointment_id=a.id AND w.kind='confirmation'
        AND w.appointment_time=a.starts_at AND w.client_id=p.client_id) ORDER BY a.starts_at,a.id LIMIT 35`,company.id,dateKey()+'T00:00',cutoff)
    for (const candidate of candidates) await queueConfirmation(db,company,candidate,now)
    if (settings.automatic_invites) await offerWaitlist(ctx,settings,services,errors,now)
  }
  await run(db,`UPDATE whatsapp_outbox SET status='review',note='Resultado do envio precisa ser conferido na Meta.',updated_at=?
    WHERE company_id=? AND status='sending' AND updated_at<?`,now,company.id,now-2*minute)
  const jobs=await all(db,`SELECT * FROM whatsapp_outbox WHERE company_id=? AND status='queued' AND next_at<=? ORDER BY next_at,id LIMIT ${limit}`,company.id,now)
  for (const job of jobs) {
    const visit=await transaction(db,async()=>{
      const live=await whatsappSettings(db,company.id)
      if (!live?.enabled||live.updated_at!==settings.updated_at) return null
      const current=await currentVisit(db,company.id,job.appointment_id)
      const invite=job.invite_id&&await one(db,'SELECT status FROM partner_invitations WHERE company_id=? AND id=?',company.id,job.invite_id)
      const bound=current&&current.client_id===job.client_id&&current.whatsapp_consent&&phoneNumber(current.phone)===job.contact
      const valid=bound&&allowsService(company,current.service)&&(job.kind==='notice'||
        eligible(current,Date.now())&&current.starts_at===job.appointment_time&&
        (invite?invite.status==='offered':!current.partner_hold_until&&!current.tutor_confirmed_at))
      if (!valid||job.expires_at<=Date.now()) {
        await run(db,"UPDATE whatsapp_outbox SET status='cancelled',note='Prazo ou dados do atendimento mudaram.',updated_at=? WHERE company_id=? AND id=? AND status='queued'",
          Date.now(),company.id,job.id)
        return null
      }
      const claim=await run(db,"UPDATE whatsapp_outbox SET status='sending',attempts=attempts+1,updated_at=? WHERE company_id=? AND id=? AND status='queued'",
        Date.now(),company.id,job.id)
      return claim.changes?current:null
    })
    if (!visit) continue
    let result
    try { result=await whatsappGateway.send(settings,secrets.access,bodyFor(settings,job,visit)) }
    catch { result={} }
    const retry=result.status===429&&job.attempts<2&&job.expires_at>Date.now()+minute
    const status=result.id?'sent':retry?'queued':result.status>=400&&result.status<500?'failed':'review'
    const note=result.id?'Aceita pela Meta.':retry?'Limite da Meta. Nova tentativa agendada.':status==='failed'?
      'A Meta recusou o envio'+(result.code?' · código '+result.code:'')+'.':'Resultado do envio incerto. Confira na Meta.'
    await run(db,`UPDATE whatsapp_outbox SET status=?,provider_id=?,note=?,updated_at=?,next_at=?
      WHERE company_id=? AND id=? AND status='sending'`,status,result.id||null,note,Date.now(),Date.now()+minute,company.id,job.id)
  }
}

async function replyToAction(ctx,settings,visit,job,action,providerId,now,errors) {
  const {db,company}=ctx
  const id=company.id
  const account=await one(db,`SELECT a.user_id FROM client_accounts a JOIN members m ON m.company_id=a.company_id AND m.user_id=a.user_id
    WHERE a.company_id=? AND a.client_id=? AND m.role='tutor' ORDER BY a.user_id LIMIT 1`,id,visit.client_id)
  const actor=account?.user_id||settings.configured_by
  const notice=text=>queue(db,id,visit,'notice','notice:'+providerId,{text},now+hour,now)
  if (job.kind==='invitation'&&['a','d'].includes(action)) {
    if (!account) return notice('O convite precisa ser conferido pela recepção. Procure sua clínica ou pet shop.')
    try {
      await waitAction({...ctx,user:{id:account.user_id},company:{...company,role:'tutor'},
        form:new URLSearchParams({id:job.invite_id})},action==='a'?'aceitar-encaixe':'recusar-encaixe',[visit.service],errors)
    } catch(error) {
      if (error.status===404||error.status===409) return notice('Esse encaixe já expirou. Fale com a recepção para ver outras opções.')
      throw error
    }
    if (action==='a') await run(db,'UPDATE appointments SET tutor_confirmed_at=? WHERE company_id=? AND id=?',now,id,visit.id)
    await notice(action==='a'?'Encaixe confirmado para '+dateTime(visit.starts_at)+'.':'Encaixe recusado. Você pode continuar na lista de espera.')
  } else if (job.kind==='confirmation'&&action==='c') {
    await run(db,'UPDATE appointments SET tutor_confirmed_at=? WHERE company_id=? AND id=?',now,id,visit.id)
    await audit(db,id,actor,'WhatsApp · confirmação recebida do tutor',visit.id)
    await notice('Atendimento confirmado para '+dateTime(visit.starts_at)+'.')
  } else if (job.kind==='confirmation'&&action==='r') {
    const schedule=JSON.parse(settings.schedule)
    const days=[0,1,2,3,4,5,6].map(i=>dateKey(new Date(now+i*day))).filter(date=>schedule.days.includes(new Date(date+'T12:00:00Z').getUTCDay()))
    const credential=!visit.veterinarian_id||await one(db,'SELECT 1 FROM veterinarians WHERE company_id=? AND user_id=? AND enabled=1',id,visit.veterinarian_id)
    const times=credential?await availableSlots(db,id,visit.pet_id,{id:visit.veterinarian_id,name:visit.professional},days,
      {limit:3,range:[schedule.from,schedule.to]}):[]
    if (times.length) await queue(db,id,visit,'options','options:'+job.id,{times},Math.min(now+2*hour,appointmentTime(visit.starts_at)),now)
    else {
      if (!await one(db,"SELECT 1 FROM booking_requests WHERE company_id=? AND pet_id=? AND service=? AND status='pending'",id,visit.pet_id,visit.service))
        await run(db,`INSERT INTO booking_requests(company_id,client_id,pet_id,service,preferred_at,note,created_at,source_appointment_id)
          VALUES (?,?,?,?,?,?,?,?)`,id,visit.client_id,visit.pet_id,visit.service,visit.starts_at,'Pedido de remarcação pelo WhatsApp · atendimento #'+visit.id,now,visit.id)
      await audit(db,id,actor,'WhatsApp · pedido de remarcação recebido',visit.id)
      await notice('Não encontrei outro horário. A recepção recebeu seu pedido e o horário atual continua marcado.')
    }
  } else if (job.kind==='options'&&/^s[0-2]$/.test(action)) {
    const starts=JSON.parse(job.payload).times[Number(action[1])]
    const professional=visit.veterinarian_id?await one(db,`SELECT u.name FROM veterinarians v JOIN users u ON u.id=v.user_id
      WHERE v.company_id=? AND v.user_id=? AND v.enabled=1`,id,visit.veterinarian_id):{name:visit.professional}
    if (!starts||appointmentTime(starts)<=now||!professional||
      await appointmentConflict(db,id,visit.pet_id,{id:visit.veterinarian_id,name:professional.name},starts,visit.id)) {
      await notice('Esse horário ficou indisponível. Seu horário anterior continua marcado. Procure a recepção para ver outras opções.')
    } else {
      await run(db,'UPDATE appointments SET starts_at=?,tutor_confirmed_at=? WHERE company_id=? AND id=?',starts,now,id,visit.id)
      await audit(db,id,actor,'WhatsApp · horário escolhido pelo tutor · '+visit.starts_at+' → '+starts,visit.id)
      await notice('Atendimento remarcado para '+dateTime(starts)+'.')
    }
  }
}

export async function handleWhatsappWebhook(ctx,slug,body,errors) {
  const {db,method,req,url,billingKey:encryption}=ctx
  const company=await one(db,'SELECT id FROM companies WHERE slug=?',slug)
  if (!company||!encryption) errors.missing()
  const settings=await whatsappSettings(db,company.id)
  if (!settings) errors.missing()
  const secrets=unpack(encryption,settings)
  if (method==='GET') {
    const challenge=url.searchParams.get('hub.challenge')||''
    if (url.searchParams.get('hub.mode')!=='subscribe'||!/^\d{1,30}$/.test(challenge)||
      !safeEqual(url.searchParams.get('hub.verify_token'),secrets.verify)) errors.forbidden()
    return challenge
  }
  if (!safeEqual(req.headers['x-hub-signature-256'],'sha256='+createHmac('sha256',secrets.app).update(body).digest('hex'))) errors.forbidden()
  let data
  try { data=JSON.parse(body) } catch { errors.bad('Notificação inválida.') }
  const current=await loadCompany(db,company.id)
  if (data?.object!=='whatsapp_business_account'||!Array.isArray(data.entry)||!settings.enabled||!subscriptionActive(current)) return 'EVENT_RECEIVED'
  for (const entry of data.entry.slice(0,20)) for (const change of Array.isArray(entry?.changes)?entry.changes.slice(0,20):[]) {
    const info=change?.value
    if (change?.field!=='messages'||info?.metadata?.phone_number_id!==settings.phone_id) continue
    const deliveries=Array.isArray(info.statuses)?info.statuses.slice(0,50):[]
    for (const update of deliveries) {
      if (typeof update?.id!=='string'||update.id.length>220||!['sent','delivered','read','failed'].includes(update.status)) continue
      const note={sent:'Enviada pela Meta.',delivered:'Entregue ao aparelho.',read:'Lida pelo tutor.',failed:'Falha de entrega informada pela Meta.'}[update.status]
      await run(db,`UPDATE whatsapp_outbox SET status=?,note=?,updated_at=? WHERE company_id=? AND provider_id=? AND status IN ('sent','failed')
        AND CASE note WHEN 'Lida pelo tutor.' THEN 3 WHEN 'Entregue ao aparelho.' THEN 2 ELSE 1 END<=?`,
      update.status==='failed'?'failed':'sent',note,Date.now(),company.id,update.id,{sent:1,failed:1,delivered:2,read:3}[update.status])
    }
    for (const message of Array.isArray(info.messages)?info.messages.slice(0,40):[]) {
      const sender=typeof message?.from==='string'?phoneNumber(message.from):null
      const providerId=message?.id
      if (!sender||typeof providerId!=='string'||!providerId||providerId.length>220) continue
      const normalized=typeof message?.text?.body==='string'?normalizeText(message.text.body):''
      const optOut=['parar','sair','cancelar mensagens','descadastrar'].includes(normalized)
      const callback=message?.button?.payload||message?.interactive?.button_reply?.id||''
      if (!optOut&&(typeof callback!=='string'||!callbackId.test(callback))) continue
      await transaction(db,async()=>{
        const now=Date.now(), active=await whatsappSettings(db,company.id)
        if (!active?.enabled||active.updated_at!==settings.updated_at) return
        if (!(await run(db,`INSERT INTO whatsapp_events(company_id,provider_id,created_at) VALUES (?,?,?) ON CONFLICT DO NOTHING`,
          company.id,providerId,now)).changes) return
        if (optOut) {
          const opted=await all(db,'SELECT id,phone FROM clients WHERE company_id=? AND whatsapp_consent=1',company.id)
          for (const client of opted.filter(row=>phoneNumber(row.phone)===sender)) {
            await run(db,'UPDATE clients SET whatsapp_consent=0 WHERE company_id=? AND id=?',company.id,client.id)
            const account=await one(db,'SELECT user_id FROM client_accounts WHERE company_id=? AND client_id=? ORDER BY user_id LIMIT 1',company.id,client.id)
            await audit(db,company.id,account?.user_id||settings.configured_by,'WhatsApp · descadastramento solicitado pelo tutor',client.id)
          }
          return
        }
        const [code,action]=callback.split(':')
        const job=await one(db,`SELECT * FROM whatsapp_outbox WHERE company_id=? AND code=? AND contact=? AND status IN ('sending','sent','review')
          AND expires_at>? AND used_at IS NULL`,company.id,code,sender,now)
        if (!job) return
        const visit=await currentVisit(db,company.id,job.appointment_id)
        const intent=job.kind==='confirmation'?['c','r'].includes(action):job.kind==='invitation'?['a','d'].includes(action):
          job.kind==='options'&&/^s[0-2]$/.test(action)
        if (!intent||!eligible(visit,now)||visit.starts_at!==job.appointment_time||visit.client_id!==job.client_id||
          phoneNumber(visit.phone)!==sender||!allowsService(current,visit.service)) return
        if (job.kind!=='invitation'&&(visit.partner_hold_until||visit.tutor_confirmed_at)) return
        await replyToAction({...ctx,company:current},settings,visit,job,action,providerId,now,errors)
        await run(db,'UPDATE whatsapp_outbox SET used_at=? WHERE company_id=? AND id=?',now,company.id,job.id)
      })
    }
  }
  return 'EVENT_RECEIVED'
}

export async function whatsappCompanies(db) {
  return all(db,`SELECT c.*,${subscriptionColumns} FROM whatsapp_settings w JOIN companies c ON c.id=w.company_id
    LEFT JOIN platform_subscriptions s ON s.company_id=c.id WHERE w.enabled=1 ORDER BY c.id`)
}

export async function whatsappDashboard(ctx) {
  const {db,company}=ctx, now=Date.now()
  const [settings,visits,jobs]=await Promise.all([
    whatsappSettings(db,company.id),
    all(db,visitsQuery+` WHERE a.company_id=? AND a.status='Agendado' AND a.partner_hold_until IS NULL
      AND a.starts_at>=? ORDER BY a.starts_at LIMIT 100`,company.id,dateKey()+'T00:00'),
    all(db,`SELECT w.*,p.name AS pet FROM whatsapp_outbox w JOIN appointments a ON a.company_id=w.company_id AND a.id=w.appointment_id
      JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id WHERE w.company_id=? AND w.status IN (${states.map(()=>'?').join(',')})
      ORDER BY w.id DESC LIMIT 35`,company.id,...states)
  ])
  return {settings,visits:visits.filter(visit=>eligible(visit,now)&&allowsService(company,visit.service)),jobs,checkedAt:displayTime(now)}
}
