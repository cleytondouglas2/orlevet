import { all, audit, insertId, one, run, transaction } from './db.js'
import { requireClinicalIdentity } from './auth.js'
import { careKinds, patientCases } from './care.js'
import { allowsService, clinicalModule, retailAppointmentServices, subscriptionActive, subscriptionColumns } from './plans.js'
import { epoch, integer, localDay } from './partner-finance.js'

function serviceScope(company) {
  if (allowsService(company,'Consulta')&&allowsService(company,'Banho e tosa')) return {sql:'',args:[]}
  return {sql:` AND a.service ${clinicalModule(company)?'NOT IN':'IN'} (?,?)`,args:retailAppointmentServices}
}

export async function expireHolds(ctx) {
  const {db,company:{id}}=ctx
  const now=Date.now()
  if (!await one(db,`SELECT 1 FROM partner_invitations WHERE company_id=? AND status='offered' AND expires_at<=? LIMIT 1`,id,now)) return
  await transaction(db,async()=>{
    await run(db,`UPDATE appointments SET status='Cancelado',partner_hold_until=NULL WHERE company_id=? AND partner_hold_until<=? AND
      id IN (SELECT appointment_id FROM partner_invitations WHERE company_id=? AND status='offered' AND expires_at<=?)`,id,now,id,now)
    await run(db,`UPDATE partner_invitations SET status='expired' WHERE company_id=? AND status='offered' AND expires_at<=?`,id,now)
  })
}

export async function liveOperation(ctx) {
  const {db,company}=ctx
  const today=localDay()
  const scope=serviceScope(company)
  const kinds=careKinds(company)
  const [appointments,spaces,cases,rooms]=await Promise.all([
    all(db,`SELECT a.id,a.starts_at,a.status,a.service,a.professional,a.partner_hold_until,p.name AS pet FROM appointments a
      JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id WHERE a.company_id=? AND a.starts_at>=? AND a.starts_at<?
      AND a.status IN ('Agendado','Em atendimento')${scope.sql} ORDER BY a.starts_at LIMIT 150`,
      company.id,today+'T00:00',today+'T24:00',...scope.args),
    all(db,`SELECT s.name,s.kind,c.id AS case_id,p.name AS pet FROM care_spaces s
      LEFT JOIN care_cases c ON c.company_id=s.company_id AND c.space_id=s.id AND c.finished_at IS NULL
      LEFT JOIN pets p ON p.company_id=c.company_id AND p.id=c.pet_id WHERE s.company_id=? AND s.active=1 ORDER BY s.kind,s.name LIMIT 150`,company.id),
    all(db,patientCases+' WHERE b.company_id=? AND b.finished_at IS NULL ORDER BY b.id DESC LIMIT 100',company.id),
    all(db,`SELECT r.id,r.name,a.id AS visit_id,a.service,p.name AS pet FROM partner_rooms r
      LEFT JOIN partner_room_visits v ON v.company_id=r.company_id AND v.room_id=r.id AND EXISTS (
        SELECT 1 FROM appointments active WHERE active.company_id=v.company_id AND active.id=v.appointment_id AND active.status='Em atendimento')
      LEFT JOIN appointments a ON a.company_id=v.company_id AND a.id=v.appointment_id LEFT JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id
      WHERE r.company_id=? ORDER BY r.name LIMIT 120`,company.id)
  ])
  const delayed=new Set(appointments.filter(a=>!a.partner_hold_until&&a.status==='Agendado'&&epoch(a.starts_at)+15*60000<Date.now())
    .map(a=>a.professional.toLowerCase()))
  return {appointments:appointments.map(a=>({...a,late:a.status==='Agendado'&&!a.partner_hold_until&&epoch(a.starts_at)+15*60000<Date.now(),
    risk:a.status==='Agendado'&&!a.partner_hold_until&&epoch(a.starts_at)>=Date.now()&&delayed.has(a.professional.toLowerCase())})),
    spaces:spaces.filter(s=>kinds.includes(s.kind)),cases:cases.filter(c=>kinds.includes(c.kind)),
    rooms:rooms.map(row=>row.visit_id&&!allowsService(company,row.service)?{id:row.id,name:row.name,visit_id:row.visit_id}:row),at:Date.now()}
}

export async function operationAction(ctx,action,errors) {
  const {db,form,company,user}=ctx
  const {value,numeric,conflict,forbidden,missing}=errors
  const id=company.id
  if (action==='sala') {
    if (company.role!=='owner') forbidden()
    const name=value(form,'name',80,true)
    if (!(await run(db,'INSERT INTO partner_rooms(company_id,name) VALUES (?,?) ON CONFLICT DO NOTHING',id,name)).changes) conflict('Esta sala já está no mapa.')
    await audit(db,id,user.id,'Sala cadastrada no Portal do Parceiro',name)
    return
  }
  const appointment=await one(db,`SELECT a.*,p.client_id FROM appointments a JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id
    WHERE a.company_id=? AND a.id=? AND a.partner_hold_until IS NULL`,id,numeric(form.get('visit')))
  if (!appointment||!allowsService(company,appointment.service)) missing()
  if (action==='ocupar-sala') {
    if (appointment.status!=='Em atendimento') conflict('A sala só pode ser vinculada a um atendimento em andamento.')
    const room=numeric(form.get('room'))
    if (!await one(db,'SELECT 1 FROM partner_rooms WHERE company_id=? AND id=?',id,room)) missing()
    if (await one(db,`SELECT 1 FROM partner_room_visits v JOIN appointments a ON a.company_id=v.company_id AND a.id=v.appointment_id
      WHERE v.company_id=? AND v.room_id=? AND a.status='Em atendimento' AND a.id<>?`,id,room,appointment.id)) conflict('A sala já está ocupada.')
    await run(db,`INSERT INTO partner_room_visits VALUES (?,?,?,?) ON CONFLICT(company_id,appointment_id)
      DO UPDATE SET room_id=excluded.room_id,assigned_at=excluded.assigned_at`,id,appointment.id,room,Date.now())
  } else {
    if (appointment.status!=='Agendado'||appointment.booked_client_id&&appointment.booked_client_id!==appointment.client_id) {
      conflict('Confira se a consulta ainda está agendada para o responsável atual.')
    }
    if (!await one(db,'SELECT 1 FROM client_accounts WHERE company_id=? AND client_id=?',id,appointment.client_id)) conflict('O tutor precisa ter acesso ao portal.')
    await run(db,`INSERT INTO partner_notices(company_id,appointment_id,pet_id,client_id,message,created_at) VALUES (?,?,?,?,?,?)
      ON CONFLICT(company_id,appointment_id,client_id) DO UPDATE SET message=excluded.message,created_at=excluded.created_at`,
      id,appointment.id,appointment.pet_id,appointment.client_id,value(form,'message',450,true),Date.now())
  }
  await audit(db,id,user.id,'Mapa de operação · '+action,appointment.id)
}

export async function tutorClient(ctx,errors) {
  const account=await one(ctx.db,'SELECT client_id FROM client_accounts WHERE company_id=? AND user_id=?',ctx.company.id,ctx.user.id)
  if (ctx.company.role!=='tutor'||!account) errors.forbidden()
  return account.client_id
}
async function currentPet(ctx,id,errors,holder=null) {
  const pet=await one(ctx.db,'SELECT id,client_id,name FROM pets WHERE company_id=? AND id=?',ctx.company.id,id)
  if (!pet||holder!==null&&holder!==pet.client_id) errors.missing()
  return pet
}
export function companyPets(ctx,{consent=false}={}) {
  return all(ctx.db,`SELECT p.id,p.client_id,p.name,c.name AS tutor FROM pets p JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id
    WHERE p.company_id=? ${consent?'AND c.consent=1':''} AND EXISTS (SELECT 1 FROM client_accounts ca WHERE ca.company_id=p.company_id AND ca.client_id=p.client_id)
    ORDER BY p.name LIMIT 500`,ctx.company.id)
}

export async function waitlistData(ctx,services) {
  const {db,company:{id}}=ctx
  const [cancellations,waitlist,invitations]=await Promise.all([
    all(db,`SELECT a.id,a.starts_at,a.professional,a.service FROM appointments a WHERE a.company_id=? AND a.status='Cancelado'
      AND a.starts_at>? AND NOT EXISTS (SELECT 1 FROM partner_invitations i WHERE i.company_id=a.company_id AND i.appointment_id=a.id)
      AND NOT EXISTS (SELECT 1 FROM partner_invitations i WHERE i.company_id=a.company_id AND i.cancelled_id=a.id AND i.status IN ('offered','accepted'))
      AND NOT EXISTS (SELECT 1 FROM appointments busy WHERE busy.company_id=a.company_id AND busy.starts_at=a.starts_at
        AND (LOWER(busy.professional)=LOWER(a.professional) OR busy.veterinarian_id=a.veterinarian_id)
        AND busy.status IN ('Agendado','Em atendimento'))
      ORDER BY a.starts_at,a.id LIMIT 80`,id,localDay()+'T00:00'),
    all(db,`SELECT w.*,p.name AS pet FROM partner_waitlist w JOIN pets p ON p.company_id=w.company_id AND p.id=w.pet_id AND p.client_id=w.client_id
      WHERE w.company_id=? AND w.closed_at IS NULL AND w.to_day>=? AND NOT EXISTS (SELECT 1 FROM partner_invitations i
        WHERE i.company_id=w.company_id AND i.wait_id=w.id AND i.status='offered') ORDER BY w.created_at LIMIT 320`,id,localDay()),
    all(db,`SELECT i.*,a.service,a.starts_at,p.name AS pet FROM partner_invitations i JOIN appointments a ON a.company_id=i.company_id AND a.id=i.appointment_id
      JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id WHERE i.company_id=? ORDER BY i.id DESC LIMIT 45`,id)
  ])
  return {waitlist,cancellations:cancellations.filter(a=>services.includes(a.service)&&epoch(a.starts_at)>Date.now())
    .map(slot=>({...slot,matches:waitlist.filter(item=>fitSlot(slot,item)).slice(0,12)})),invitations}
}

function fitSlot(slot,item,now=Date.now()) {
  const [date,time]=slot.starts_at.split('T')
  return slot.service===item.service&&date>=item.from_day&&date<=item.to_day&&time>=item.from_time&&time<=item.to_time&&
    epoch(slot.starts_at)-item.notice_min*60000>now+60000
}

export async function waitAction(ctx,action,services,errors) {
  const {db,company,user,form}=ctx
  const {numeric,select,value,validDate,bad,missing,conflict,forbidden}=errors
  const id=company.id
  const tutor=company.role==='tutor'
  const now=Date.now()
  if (action==='entrar-lista') {
    if (!tutor) forbidden()
    const client=await tutorClient(ctx,errors)
    const pet=await currentPet(ctx,numeric(form.get('pet')),errors,client)
    const service=select(form,'service',services)
    const from=value(form,'from',10,true),to=value(form,'to',10,true)
    const start=value(form,'start',5,true),end=value(form,'end',5,true)
    if (!validDate(from)||!validDate(to)||from<localDay()||to<from||to>localDay(90)||start>end||
      ![start,end].every(time=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))) bad('Confira o período e os horários. A lista aceita até 90 dias à frente.')
    const notice=integer(form.get('notice'),15,1440,errors)
    await run(db,'UPDATE partner_waitlist SET closed_at=? WHERE company_id=? AND pet_id=? AND service=? AND closed_at IS NULL AND to_day<?',
      now,id,pet.id,service,localDay())
    if (!(await run(db,`INSERT INTO partner_waitlist(company_id,pet_id,client_id,service,from_day,to_day,from_time,to_time,notice_min,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,id,pet.id,client,service,from,to,start,end,notice,now)).changes) conflict('Esse pet já está na lista para o serviço.')
    return
  }
  if (action==='convidar') {
    if (tutor) forbidden()
    const cancelled=numeric(form.get('slot')),wait=numeric(form.get('wait'))
    const slot=await one(db,`SELECT a.* FROM appointments a WHERE a.company_id=? AND a.id=? AND a.status='Cancelado'
      AND NOT EXISTS (SELECT 1 FROM partner_invitations i WHERE i.company_id=a.company_id AND
        (i.appointment_id=a.id OR (i.cancelled_id=a.id AND i.status IN ('offered','accepted'))))`,id,cancelled)
    const item=await one(db,`SELECT w.* FROM partner_waitlist w JOIN pets p ON p.id=w.pet_id AND p.company_id=w.company_id AND p.client_id=w.client_id
      WHERE w.company_id=? AND w.id=? AND w.closed_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM partner_invitations i WHERE i.company_id=w.company_id AND i.wait_id=w.id AND i.status='offered')`,id,wait)
    if (!slot||!item) missing()
    if (!services.includes(slot.service)||!fitSlot(slot,item,now)) conflict('O horário saiu da janela de disponibilidade do tutor.')
    if (await one(db,`SELECT id FROM appointments WHERE company_id=? AND starts_at=? AND
      (LOWER(professional)=LOWER(?) OR veterinarian_id=? OR pet_id=?) AND status IN ('Agendado','Em atendimento')`,
      id,slot.starts_at,slot.professional,slot.veterinarian_id,item.pet_id)) conflict('O profissional ou o pet já tem um atendimento nesse horário.')
    const expires=Math.min(now+45*60000,epoch(slot.starts_at)-item.notice_min*60000)
    const appointment=await insertId(db,`INSERT INTO appointments(company_id,pet_id,booked_client_id,service,professional,starts_at,veterinarian_id,partner_hold_until)
      VALUES (?,?,?,?,?,?,?,?)`,id,item.pet_id,item.client_id,item.service,slot.professional,slot.starts_at,slot.veterinarian_id,expires)
    const invite=await insertId(db,`INSERT INTO partner_invitations(company_id,wait_id,cancelled_id,appointment_id,expires_at,created_at)
      VALUES (?,?,?,?,?,?)`,id,wait,cancelled,appointment,expires,now)
    await audit(db,id,user.id,'Convite de encaixe reservado',invite)
    return
  }
  const client=await tutorClient(ctx,errors)
  const key=numeric(form.get('id'))
  if (action==='sair-lista') {
    const row=await one(db,`SELECT w.id FROM partner_waitlist w JOIN pets p ON p.company_id=w.company_id AND p.id=w.pet_id AND p.client_id=w.client_id
      WHERE w.company_id=? AND w.id=? AND w.client_id=? AND w.closed_at IS NULL`,id,key,client)
    if (!row) missing()
    await run(db,`UPDATE appointments SET status='Cancelado',partner_hold_until=NULL WHERE company_id=? AND id IN
      (SELECT appointment_id FROM partner_invitations WHERE company_id=? AND wait_id=? AND status='offered')`,id,id,key)
    await run(db,"UPDATE partner_invitations SET status='cancelled' WHERE company_id=? AND wait_id=? AND status='offered'",id,key)
    await run(db,'UPDATE partner_waitlist SET closed_at=? WHERE company_id=? AND id=?',now,id,key)
    return
  }
  const invite=await one(db,`SELECT i.*,w.service FROM partner_invitations i JOIN partner_waitlist w ON w.company_id=i.company_id AND w.id=i.wait_id
    JOIN pets p ON p.company_id=w.company_id AND p.id=w.pet_id AND p.client_id=w.client_id
    WHERE i.company_id=? AND i.id=? AND w.client_id=? AND w.closed_at IS NULL AND i.status='offered'`,id,key,client)
  if (!invite) missing()
  if (invite.expires_at<=now||!services.includes(invite.service)) conflict('O convite expirou ou o serviço está indisponível.')
  const accepted=action==='aceitar-encaixe'
  if (!(await run(db,`UPDATE appointments SET partner_hold_until=NULL,status=? WHERE company_id=? AND id=? AND partner_hold_until>?`,
    accepted?'Agendado':'Cancelado',id,invite.appointment_id,now)).changes) conflict('A reserva já não está disponível.')
  await run(db,'UPDATE partner_invitations SET status=? WHERE company_id=? AND id=?',accepted?'accepted':'declined',id,key)
  if (accepted) await run(db,'UPDATE partner_waitlist SET closed_at=? WHERE company_id=? AND id=?',now,id,invite.wait_id)
  await audit(db,id,user.id,accepted?'Encaixe confirmado pelo tutor':'Encaixe recusado pelo tutor',key)
}

export async function journeys(ctx) {
  return all(ctx.db,`SELECT j.*,p.name AS pet FROM partner_journeys j JOIN pets p
    ON p.company_id=j.company_id AND p.id=j.pet_id AND p.client_id=j.client_id WHERE j.company_id=?
    ORDER BY CASE WHEN j.attention=1 AND j.reviewed_at IS NULL THEN 0 ELSE 1 END,j.due_at,j.id DESC LIMIT 80`,ctx.company.id)
}

export async function journeyAction(ctx,action,errors) {
  const {db,company:{id},user,form}=ctx
  const {numeric,value,select,startsAt,missing,bad,conflict}=errors
  if (!clinicalModule(ctx.company)) errors.forbidden()
  const now=Date.now()
  if (action==='criar-jornada') {
    await requireClinicalIdentity(ctx,errors)
    const pet=await currentPet(ctx,numeric(form.get('pet')),errors)
    if (!await one(db,'SELECT 1 FROM client_accounts WHERE company_id=? AND client_id=?',id,pet.client_id)) conflict('Libere primeiro o portal do tutor.')
    const steps=form.getAll('due').map((value,index)=>({due:value,question:form.getAll('question')[index]})).filter(step=>step.due||step.question)
    if (!steps.length||steps.length>3) bad('Cadastre de um a três acompanhamentos.')
    const kind=select(form,'kind',['Consulta','Cirurgia','Alta hospitalar'])
    const instructions=value(form,'instructions',1800,true)
    for (const step of steps) {
      const due=startsAt(new URLSearchParams({starts_at:step.due}))
      if (epoch(due)<=now||epoch(due)>now+90*86400000) bad('Escolha uma data futura dentro de 90 dias.')
      if (!step.question?.trim()||step.question.length>350) bad('Informe uma pergunta de até 350 caracteres para cada acompanhamento.')
      const saved=await insertId(db,`INSERT INTO partner_journeys(company_id,pet_id,client_id,author_id,kind,instructions,question,due_at,created_at)
        VALUES (?,?,?,?,?,?,?,?,?)`,id,pet.id,pet.client_id,user.id,kind,instructions,step.question.trim(),due,now)
      await audit(db,id,user.id,'Etapa de acompanhamento publicada pelo veterinário',saved)
    }
    return
  }
  const key=numeric(form.get('id'))
  const row=await one(db,`SELECT j.* FROM partner_journeys j JOIN pets p ON p.company_id=j.company_id AND p.id=j.pet_id AND p.client_id=j.client_id
    WHERE j.company_id=? AND j.id=?`,id,key)
  if (!row) missing()
  if (action==='revisar-jornada') {
    await requireClinicalIdentity(ctx,errors)
    if (!row.answered_at||row.reviewed_at) conflict('A etapa já foi revisada ou ainda aguarda resposta.')
    await run(db,'UPDATE partner_journeys SET reviewed_at=? WHERE company_id=? AND id=?',now,id,key)
  } else {
    if (row.client_id!==await tutorClient(ctx,errors)) missing()
    if (row.answered_at||epoch(row.due_at)>now) conflict('Esta etapa já recebeu uma resposta ou ainda não está disponível.')
    const attention=Number(select(form,'attention',['0','1']))
    await run(db,'UPDATE partner_journeys SET answer=?,attention=?,answered_at=? WHERE company_id=? AND id=?',
      value(form,'answer',600,true),attention,now,id,key)
  }
  await audit(db,id,user.id,'Acompanhamento · '+action,key)
}

export async function recoveryData(ctx) {
  const {db,company:{id}}=ctx
  const [rows,candidates]=await Promise.all([
    all(db,`SELECT r.*,p.name AS pet,b.status AS booking_status,a.status AS visit_status FROM partner_recoveries r
      JOIN pets p ON p.company_id=r.company_id AND p.id=r.pet_id AND p.client_id=r.client_id
      LEFT JOIN booking_requests b ON b.company_id=r.company_id AND b.id=r.booking_id
      LEFT JOIN appointments a ON a.company_id=b.company_id AND a.id=b.appointment_id
      WHERE r.company_id=? ORDER BY r.id DESC LIMIT 100`,id),
    all(db,`SELECT p.id,p.name AS pet,a.service,MAX(a.starts_at) AS last_visit FROM appointments a
      JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id AND (a.booked_client_id IS NULL OR a.booked_client_id=p.client_id)
      JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id AND c.consent=1
      WHERE a.company_id=? AND a.partner_hold_until IS NULL AND a.status IN ('Concluído','Faltou')
      AND (a.service IN ('Retorno','Banho e tosa') OR a.status='Faltou')
      AND EXISTS (SELECT 1 FROM client_accounts ca WHERE ca.company_id=p.company_id AND ca.client_id=p.client_id)
      AND NOT EXISTS (SELECT 1 FROM appointments future WHERE future.company_id=a.company_id AND future.pet_id=a.pet_id
        AND future.service=a.service AND future.status IN ('Agendado','Em atendimento') AND future.starts_at>=?)
      AND NOT EXISTS (SELECT 1 FROM partner_recoveries r WHERE r.company_id=a.company_id AND r.pet_id=a.pet_id AND r.service=a.service
        AND r.created_at>=?)
      GROUP BY p.id,p.name,a.service HAVING MAX(a.starts_at) BETWEEN ? AND ?
      ORDER BY last_visit DESC LIMIT 100`,id,localDay()+'T00:00',Date.now()-30*86400000,localDay(-120)+'T00:00',localDay(-30)+'T24:00')
  ])
  return {rows:rows.filter(r=>allowsService(ctx.company,r.service)),candidates:candidates.filter(r=>allowsService(ctx.company,r.service))}
}

export async function recoveryAction(ctx,action,services,errors) {
  const {db,form,company,user}=ctx
  const {numeric,value,select,startsAt,bad,missing,forbidden,conflict}=errors
  const id=company.id,now=Date.now()
  if (action==='rascunho-contato') {
    if (company.role==='tutor') forbidden()
    const pet=await currentPet(ctx,numeric(form.get('pet')),errors)
    if (!await one(db,`SELECT c.id FROM clients c JOIN client_accounts ca ON ca.company_id=c.company_id AND ca.client_id=c.id
      WHERE c.company_id=? AND c.id=? AND c.consent=1`,id,pet.client_id)) conflict('O tutor precisa ter portal ativo e consentimento para comunicações.')
    const service=select(form,'service',services)
    const kind=select(form,'kind',['return','grooming','quote'])
    if (!(await run(db,`INSERT INTO partner_recoveries(company_id,pet_id,client_id,service,kind,message,created_at)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,id,pet.id,pet.client_id,service,kind,value(form,'message',650,true),now)).changes) {
      conflict('Já existe um contato em andamento para o pet e o serviço.')
    }
    await audit(db,id,user.id,'Rascunho de recuperação registrado',pet.id)
    return
  }
  const key=numeric(form.get('id'))
  const row=await one(db,`SELECT r.*,c.consent FROM partner_recoveries r JOIN pets p ON p.company_id=r.company_id AND p.id=r.pet_id AND p.client_id=r.client_id
    JOIN clients c ON c.company_id=r.company_id AND c.id=r.client_id WHERE r.company_id=? AND r.id=?`,id,key)
  if (!row||!services.includes(row.service)) missing()
  if (action==='responder-contato') {
    if (row.client_id!==await tutorClient(ctx,errors)) missing()
    if (row.status!=='sent'||!row.consent) conflict('O convite não está disponível.')
    const when=startsAt(form)
    if (epoch(when)<=now) bad('Informe um horário futuro.')
    if (await one(db,"SELECT 1 FROM booking_requests WHERE company_id=? AND pet_id=? AND service=? AND status='pending'",id,row.pet_id,row.service)) {
      conflict('Já há um pedido deste serviço aguardando a equipe.')
    }
    const booking=await insertId(db,`INSERT INTO booking_requests(company_id,client_id,pet_id,service,preferred_at,note,created_at)
      VALUES (?,?,?,?,?,?,?)`,id,row.client_id,row.pet_id,row.service,when,'Retorno pelo convite da equipe',now)
    await run(db,"UPDATE partner_recoveries SET status='responded',booking_id=? WHERE company_id=? AND id=?",booking,id,key)
  } else {
    if (company.role==='tutor') forbidden()
    const send=action==='enviar-contato'
    if (row.status!=='draft'&&(send||row.status!=='sent')) conflict('O contato já mudou de situação.')
    if (send&&(!row.consent||!await one(db,'SELECT 1 FROM client_accounts WHERE company_id=? AND client_id=?',id,row.client_id))) {
      conflict('O consentimento ou acesso do tutor não está ativo.')
    }
    await run(db,'UPDATE partner_recoveries SET status=?,sent_at=? WHERE company_id=? AND id=?',
      send?'sent':'cancelled',send?now:row.sent_at,id,key)
  }
  await audit(db,id,user.id,'Recuperação · '+action,key)
}
