import { randomInt, timingSafeEqual } from 'node:crypto'
import { all, audit, insertId, one, run, transaction } from './db.js'
import { digest, token } from './auth.js'
import { allowsCareKind, allowsDutyService, canOperateCash, functionOf, serviceDepartment } from './staff-functions.js'
import { retailModule, subscriptionActive, subscriptionColumns } from './plans.js'

const timeZone='America/Sao_Paulo'
export const visitDay=(instant=Date.now())=>new Intl.DateTimeFormat('sv-SE',{timeZone}).format(instant)
export const visitRoot=ctx=>ctx.base+'/empresa/'+ctx.company.slug
export const mobilityRoot=ctx=>visitRoot(ctx)+'/mobilidade'
export const hasReception=ctx=>['owner','reception'].includes(functionOf(ctx.company))
export const retailCase=kind=>kind==='grooming'||kind==='boarding'
export const passPattern=/^[\w-]{43}$/
const retailService={grooming:'Banho e tosa',boarding:'Hospedagem'}
const minute=60000
const time=value=>+new Date(value+'-03:00')
export const displayTicket=id=>'A'+String(id).padStart(4,'0')
export const validArrival=appointment=>appointment?.status==='Agendado'&&!appointment.partner_hold_until&&appointment.starts_at.slice(0,10)===visitDay()

const contextQuery=`SELECT t.*,p.name AS pet,p.client_id,c.kind,c.stage,c.finished_at,c.outcome,
  a.service,a.status,a.starts_at,a.billing_ready,a.partner_hold_until,a.booked_client_id,
  x.id AS checkin_id,x.arrived_at,x.called_at,pu.collected_at,pu.delegate,pu.belongings,
  s.cart_id,s2.closed_at AS sold_at,s2.operator_id
  FROM visit_tags t JOIN pets p ON p.company_id=t.company_id AND p.id=t.pet_id
  LEFT JOIN care_cases c ON c.company_id=t.company_id AND c.id=t.case_id
  LEFT JOIN appointments a ON a.company_id=t.company_id AND a.id=t.appointment_id
  LEFT JOIN visit_checkins x ON x.company_id=a.company_id AND x.appointment_id=a.id
  LEFT JOIN visit_pickups pu ON pu.company_id=c.company_id AND pu.case_id=c.id AND pu.client_id=p.client_id
  LEFT JOIN appointment_sales s ON s.company_id=a.company_id AND s.appointment_id=a.id AND s.released_at IS NULL
  LEFT JOIN sales_carts s2 ON s2.company_id=s.company_id AND s2.id=s.cart_id`

function allowsVisit(ctx,row) {
  if (!row||ctx.company.role==='tutor') return false
  if (row.kind&&allowsCareKind(ctx.company,row.kind)) return true
  return Boolean(row.appointment_id&&allowsDutyService(ctx.company,row.service))
}
export async function visitByCode(ctx,code,errors) {
  if (!passPattern.test(code)) errors.missing()
  const row=await one(ctx.db,contextQuery+' WHERE t.company_id=? AND t.code=?',ctx.company.id,code)
  if (!allowsVisit(ctx,row)) errors.missing()
  return row
}

export async function ensureVisit(ctx,kind,target,errors) {
  const {db,company}=ctx
  const appointment=kind==='appointment'
  const subject=await one(db,appointment?`SELECT id,pet_id,service,status,partner_hold_until FROM appointments WHERE company_id=? AND id=?`:
    `SELECT id,pet_id,kind,outcome FROM care_cases WHERE company_id=? AND id=?`,company.id,target)
  if (!subject) errors.missing()
  if (appointment?!allowsDutyService(company,subject.service):!allowsCareKind(company,subject.kind)) errors.forbidden()
  if (appointment&&(subject.partner_hold_until||['Cancelado','Faltou'].includes(subject.status))||subject.outcome==='cancelled') errors.conflict('O atendimento precisa estar ativo ou concluído para identificar a visita.')
  const column=appointment?'appointment_id':'case_id'
  const existing=await one(db,`SELECT code FROM visit_tags WHERE company_id=? AND ${column}=?`,company.id,target)
  if (existing) return existing.code
  const code=token()
  await run(db,`INSERT INTO visit_tags(company_id,pet_id,${column},code,created_at) VALUES (?,?,?,?,?)`,company.id,subject.pet_id,target,code,Date.now())
  await audit(db,company.id,ctx.user.id,'Identificação da visita emitida',target)
  return code
}
export async function attachCareToVisit(ctx,code,record,errors) {
  if (!code) return
  const visit=await visitByCode(ctx,code,errors)
  const service=retailService[record.kind]||(record.kind==='lab'?'Exame':'')
  if (!visit.appointment_id||visit.case_id||visit.pet_id!==record.petId||visit.service!==service||
    !['Agendado','Em atendimento'].includes(visit.status)||visit.partner_hold_until) errors.conflict('A visita não pode ser vinculada a esse atendimento.')
  await run(ctx.db,'UPDATE visit_tags SET case_id=? WHERE company_id=? AND id=?',record.id,ctx.company.id,visit.id)
  await run(ctx.db,`UPDATE appointments SET status='Em atendimento' WHERE company_id=? AND id=? AND status='Agendado'`,
    ctx.company.id,visit.appointment_id)
}
export async function closeLinkedVisit(db,company,caseId,outcome) {
  if (outcome!=='completed') return
  await run(db,`UPDATE appointments SET status='Concluído',billing_ready=1 WHERE company_id=? AND status IN ('Agendado','Em atendimento')
    AND id IN (SELECT appointment_id FROM visit_tags WHERE company_id=? AND case_id=?)`,company,company,caseId)
}

export async function visitQueue(ctx) {
  const day=visitDay()
  const {db,company:{id}}=ctx
  const [visits,lobby]=await Promise.all([
    all(db,`SELECT a.*,p.name AS pet,x.id AS checkin_id,x.arrived_at,x.called_at,t.code FROM appointments a
      JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id LEFT JOIN visit_checkins x ON x.company_id=a.company_id AND x.appointment_id=a.id
      LEFT JOIN visit_tags t ON t.company_id=a.company_id AND t.appointment_id=a.id
      WHERE a.company_id=? AND a.starts_at>=? AND a.starts_at<? AND a.partner_hold_until IS NULL
      AND a.status IN ('Agendado','Em atendimento') ORDER BY CASE WHEN x.arrived_at IS NULL THEN 1 ELSE 0 END,x.arrived_at,a.starts_at LIMIT 100`,id,day+'T00:00',day+'T24:00'),
    one(db,'SELECT code,enabled FROM visit_lobby WHERE company_id=?',id)
  ])
  return {visits:visits.filter(a=>allowsDutyService(ctx.company,a.service)),lobby}
}

export async function arrivalInTransaction(db,companyId,appointment,actor,errors,options={}) {
  const {expectedClient=null}=options
  if (expectedClient!==null&&(appointment.current_client!==expectedClient||appointment.booked_client_id!==expectedClient)) errors.missing()
  if (!validArrival(appointment)) errors.conflict('A chegada só pode ser registrada no dia de um horário confirmado.')
  const existing=await one(db,'SELECT id FROM visit_checkins WHERE company_id=? AND appointment_id=?',companyId,appointment.id)
  if (existing) return existing.id
  const id=await insertId(db,`INSERT INTO visit_checkins(company_id,appointment_id,arrived_at,arrived_by) VALUES (?,?,?,?)`,companyId,appointment.id,Date.now(),actor)
  if (actor) await audit(db,companyId,actor,'Chegada registrada',appointment.id)
  return id
}

const arrivalAppointment=(db,companyId,id)=>one(db,`SELECT a.*,p.client_id AS current_client FROM appointments a
  JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id WHERE a.company_id=? AND a.id=?`,companyId,id)

export async function staffArrive(ctx,id,errors) {
  if (!hasReception(ctx)) errors.forbidden()
  const row=await arrivalAppointment(ctx.db,ctx.company.id,id)
  if (!row||!allowsDutyService(ctx.company,row.service)) errors.missing()
  return arrivalInTransaction(ctx.db,ctx.company.id,row,ctx.user.id,errors)
}
export async function callVisit(ctx,id,errors) {
  if (!hasReception(ctx)) errors.forbidden()
  const row=await arrivalAppointment(ctx.db,ctx.company.id,id)
  if (!row||!allowsDutyService(ctx.company,row.service)) errors.missing()
  if (!validArrival(row)||!(await run(ctx.db,`UPDATE visit_checkins SET called_at=?,called_by=? WHERE company_id=? AND appointment_id=?`,
    Date.now(),ctx.user.id,ctx.company.id,id)).changes) errors.conflict('Confirme a chegada antes de chamar esse atendimento.')
  await audit(ctx.db,ctx.company.id,ctx.user.id,'Senha chamada na recepção',id)
}
export async function setLobby(ctx,action,errors) {
  if (ctx.company.role!=='owner'||ctx.demo) errors.forbidden()
  const enabled=action!=='desativar-painel'
  await run(ctx.db,`INSERT INTO visit_lobby(company_id,code,enabled,updated_at) VALUES (?,?,?,?) ON CONFLICT(company_id)
    DO UPDATE SET code=${action==='renovar-painel'?'excluded.code':'visit_lobby.code'},enabled=excluded.enabled,updated_at=excluded.updated_at`,
    ctx.company.id,token(),Number(enabled),Date.now())
  await audit(ctx.db,ctx.company.id,ctx.user.id,'Painel da recepção atualizado',ctx.company.id)
}

export async function visitLobby(db,code,errors) {
  const lobby=await one(db,`SELECT c.id,c.name,${subscriptionColumns} FROM visit_lobby l
    JOIN companies c ON c.id=l.company_id LEFT JOIN platform_subscriptions s ON s.company_id=c.id
    WHERE l.code=? AND l.enabled=1`,code)
  if (!lobby||!subscriptionActive(lobby)) errors.missing()
  return lobby
}
export async function lobbyTickets(db,company) {
  const rows=await all(db,`SELECT x.id FROM visit_checkins x JOIN appointments a ON a.company_id=x.company_id AND a.id=x.appointment_id
    WHERE x.company_id=? AND x.called_at>? AND a.status='Agendado' ORDER BY x.called_at DESC,x.id DESC LIMIT 5`,company,Date.now()-20*minute)
  return rows.map(row=>displayTicket(row.id))
}

async function tutorId(ctx,errors) {
  if (ctx.company.role!=='tutor') errors.forbidden()
  const row=await one(ctx.db,'SELECT client_id FROM client_accounts WHERE company_id=? AND user_id=?',ctx.company.id,ctx.user.id)
  if (!row) errors.forbidden()
  return row.client_id
}
export async function tutorVisitData(ctx,errors) {
  const client=await tutorId(ctx,errors)
  const id=ctx.company.id
  const [today,pickups,lobby]=await Promise.all([
    all(ctx.db,`SELECT a.*,p.name AS pet,x.id AS checkin_id FROM appointments a
      JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id AND p.client_id=a.booked_client_id
      LEFT JOIN visit_checkins x ON x.company_id=a.company_id AND x.appointment_id=a.id
      WHERE a.company_id=? AND a.booked_client_id=? AND a.starts_at>=? AND a.starts_at<? AND a.status IN ('Agendado','Em atendimento') AND a.partner_hold_until IS NULL
      ORDER BY a.starts_at LIMIT 60`,id,client,visitDay()+'T00:00',visitDay()+'T24:00'),
    retailModule(ctx.company)?all(ctx.db,`SELECT c.id,c.kind,c.stage,c.finished_at,p.name AS pet,pu.collected_at,pu.expires_at,pu.delegate FROM care_cases c
      JOIN pets p ON p.company_id=c.company_id AND p.id=c.pet_id AND p.client_id=c.client_id LEFT JOIN visit_pickups pu ON pu.company_id=c.company_id AND pu.case_id=c.id
      WHERE c.company_id=? AND c.client_id=? AND c.kind IN ('grooming','boarding') AND (c.finished_at IS NULL OR (c.outcome='completed' AND c.finished_at>?))
      ORDER BY c.id DESC LIMIT 40`,id,client,Date.now()-7*86400000):[],
    one(ctx.db,'SELECT enabled FROM visit_lobby WHERE company_id=?',id)
  ])
  return {today:today.filter(a=>allowsDutyService(ctx.company,a.service)),pickups,lobby:lobby?.enabled&&!ctx.demo}
}
export async function privateArrival(ctx,appointmentId,mode,errors) {
  const client=await tutorId(ctx,errors)
  const row=await arrivalAppointment(ctx.db,ctx.company.id,appointmentId)
  if (!row||row.current_client!==client||row.booked_client_id!==client||!allowsDutyService(ctx.company,row.service)) errors.missing()
  if (!validArrival(row)) errors.conflict('Confira se o atendimento está confirmado para hoje.')
  if (mode==='chegar-tutor') return {ticket:await arrivalInTransaction(ctx.db,ctx.company.id,row,ctx.user.id,errors,{expectedClient:client})}
  if (ctx.demo||!await one(ctx.db,'SELECT 1 FROM visit_lobby WHERE company_id=? AND enabled=1',ctx.company.id)) errors.forbidden()
  if (await one(ctx.db,'SELECT 1 FROM visit_checkins WHERE company_id=? AND appointment_id=?',ctx.company.id,appointmentId)) {
    errors.conflict('A chegada já foi registrada.')
  }
  const code=token()
  await run(ctx.db,`INSERT INTO visit_arrival_passes(company_id,appointment_id,client_id,digest,expires_at) VALUES (?,?,?,?,?)
    ON CONFLICT(company_id,appointment_id) DO UPDATE SET client_id=excluded.client_id,digest=excluded.digest,expires_at=excluded.expires_at,used_at=NULL`,
    ctx.company.id,appointmentId,client,digest(code),Date.now()+30*minute)
  await audit(ctx.db,ctx.company.id,ctx.user.id,'Passe temporário de chegada emitido',appointmentId)
  return {arrival:ctx.origin+'/chegada/'+code}
}
export async function publicArrival(db,code,confirm,errors,board=null) {
  async function getPass() {
    const row=await one(db,`SELECT p.*,l.code AS board,${subscriptionColumns} FROM visit_arrival_passes p JOIN visit_lobby l ON l.company_id=p.company_id
      LEFT JOIN platform_subscriptions s ON s.company_id=p.company_id WHERE p.digest=? AND l.enabled=1 AND p.expires_at>?`,
      digest(code),Date.now())
    if (!row||board&&board!==row.board||!subscriptionActive(row)) errors.missing()
    return row
  }
  if (!confirm) { await getPass(); return null }
  return transaction(db,async()=>{
    const pass=await getPass()
    const appt=await arrivalAppointment(db,pass.company_id,pass.appointment_id)
    if (!appt||!allowsDutyService({...pass,role:'tutor'},appt.service)||appt.current_client!==pass.client_id||appt.booked_client_id!==pass.client_id) errors.missing()
    if (pass.used_at) errors.conflict('Este passe já foi utilizado. Confira a senha no portal do tutor.')
    const ticket=await arrivalInTransaction(db,pass.company_id,appt,null,errors,{expectedClient:pass.client_id})
    await run(db,'UPDATE visit_arrival_passes SET used_at=? WHERE company_id=? AND appointment_id=?',Date.now(),pass.company_id,pass.appointment_id)
    return ticket
  })
}
const pickupDigest=(company,caseId,code)=>digest(['visit-pickup',company,caseId,code].join(':'))
export async function makePickup(ctx,id,errors) {
  if (!retailModule(ctx.company)) errors.forbidden()
  const client=await tutorId(ctx,errors)
  const row=await one(ctx.db,`SELECT c.*,p.client_id AS current_client,pu.collected_at,pu.digest AS previous_code FROM care_cases c
    JOIN pets p ON p.company_id=c.company_id AND p.id=c.pet_id LEFT JOIN visit_pickups pu ON pu.company_id=c.company_id AND pu.case_id=c.id
    WHERE c.company_id=? AND c.id=?`,ctx.company.id,id)
  if (!row||row.current_client!==client||row.client_id!==client||!retailCase(row.kind)) errors.missing()
  if (row.collected_at||row.outcome==='cancelled'||row.finished_at&&row.finished_at<Date.now()-7*86400000) errors.conflict('Esta retirada não está disponível para autorizar.')
  let code
  do { code=String(randomInt(10000000,100000000)) } while (row.previous_code===pickupDigest(ctx.company.id,id,code))
  const delegate=errors.value(ctx.form,'delegate',90,true)
  await run(ctx.db,`INSERT INTO visit_pickups(company_id,case_id,client_id,delegate,digest,expires_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(company_id,case_id) DO UPDATE SET client_id=excluded.client_id,delegate=excluded.delegate,digest=excluded.digest,expires_at=excluded.expires_at`,
    ctx.company.id,id,client,delegate,pickupDigest(ctx.company.id,id,code),Date.now()+120*minute)
  await audit(ctx.db,ctx.company.id,ctx.user.id,'Retirada autorizada pelo tutor',id)
  return {pickup:code,delegate}
}
export async function collectPet(ctx,id,errors) {
  if (!retailModule(ctx.company)) errors.forbidden()
  const {db,company,user,form}=ctx
  const row=await one(db,`SELECT pu.*,c.kind,c.outcome,c.stage,c.finished_at,p.client_id AS current_client FROM visit_pickups pu JOIN care_cases c
    ON c.company_id=pu.company_id AND c.id=pu.case_id JOIN pets p ON p.company_id=c.company_id AND p.id=c.pet_id
    WHERE pu.company_id=? AND pu.case_id=? AND pu.client_id=c.client_id`,company.id,id)
  if (!row||!allowsCareKind(company,row.kind)||!retailCase(row.kind)||row.current_client!==row.client_id) errors.missing()
  const ready=row.outcome==='completed'||row.kind==='grooming'&&row.stage===5&&row.outcome===null||row.kind==='boarding'&&row.stage===1&&row.outcome===null
  if (!ready) errors.conflict('O pet ainda não está marcado como pronto para a entrega.')
  if (row.collected_at||row.expires_at<=Date.now()) errors.conflict('O código foi usado ou expirou. Consulte a autorização do tutor.')
  const code=errors.value(form,'pickup_code',8,true)
  if (!/^\d{8}$/.test(code)||!timingSafeEqual(Buffer.from(row.digest),Buffer.from(pickupDigest(company.id,id,code)))) errors.bad('Código de retirada incorreto.')
  if (form.get('identity')!=='1') errors.bad('Confira a identidade da pessoa autorizada antes de confirmar a retirada.')
  const belongings=errors.value(form,'belongings',300,true)
  const now=Date.now()
  if (!row.finished_at) {
    const final=row.kind==='grooming'?6:2
    await run(db,`UPDATE care_cases SET stage=?,finished_at=?,outcome='completed' WHERE company_id=? AND id=?`,final,now,company.id,id)
    await run(db,`INSERT INTO care_events(company_id,case_id,author_id,stage,shared_note,created_at)
      VALUES (?,?,?,?,?,?)`,company.id,id,user.id,final,'Retirada confirmada pela equipe.',now)
    await closeLinkedVisit(db,company.id,id,'completed')
  }
  await run(db,`UPDATE visit_pickups SET collected_at=?,collected_by=?,belongings=? WHERE company_id=? AND case_id=?`,now,user.id,belongings,company.id,id)
  await audit(db,company.id,user.id,'Retirada identificada e conferida',id)
}

export function canVisitCash(ctx) {
  return canOperateCash(ctx.company)&&retailModule(ctx.company)
}
