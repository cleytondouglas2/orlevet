import { all, audit, insertId, one, run, transaction } from './db.js'
import { careRoot, dateKey, once } from './care.js'
import { extensionAssets, startForm } from './care-pages.js'
import { appointmentChip, button, card, chip, dataTable, dateTime, e, empty, field, flash, headline, link, shell } from './view.js'
import { assignedProfessional, isClinicalVisit, veterinaryMembers } from './veterinary-agenda.js'
import { appointmentConflict } from './appointment-assistant.js'

const requestStatus={pending:['Aguardando confirmação','amber'],accepted:['Confirmado','green'],declined:['Recusado','rose'],cancelled:['Cancelado','gray']}
const statusChip=status=>chip(...requestStatus[status])
const rootOf=ctx=>careRoot(ctx)+'/solicitacoes'
const choices=services=>services.map(item=>[item,item])
const dateField=(label,value)=>field(label,'starts_at',{type:'datetime-local',required:true,value})
const message=ctx=>flash(ctx.url.searchParams.has('salvo')?'Solicitação atualizada.':'')
const baseQuery=`SELECT r.*,p.name AS pet,c.name AS tutor,p.client_id AS current_client,a.starts_at AS scheduled_at,a.status AS appointment_status
  FROM booking_requests r JOIN pets p ON p.company_id=r.company_id AND p.id=r.pet_id
  JOIN clients c ON c.company_id=r.company_id AND c.id=r.client_id
  LEFT JOIN appointments a ON a.company_id=r.company_id AND a.id=r.appointment_id`
const tutorAccount=(ctx)=>one(ctx.db,'SELECT client_id FROM client_accounts WHERE company_id=? AND user_id=?',ctx.company.id,ctx.user.id)

export async function bookingPage(ctx,services,errors) {
  const {db,company}=ctx
  const root=rootOf(ctx)
  const tutor=company.role==='tutor'
  if (tutor) {
    const account=await tutorAccount(ctx)
    if (!account) errors.forbidden()
    const [pets,items]=await Promise.all([
      all(db,'SELECT id,name FROM pets WHERE company_id=? AND client_id=? ORDER BY name',company.id,account.client_id),
      all(db,baseQuery+` WHERE r.company_id=? AND r.client_id=? AND p.client_id=r.client_id ORDER BY r.id DESC LIMIT 40`,company.id,account.client_id)
    ])
    const form=pets.length?startForm(ctx,root,`
      ${field('Animal','pet',{required:true,choices:pets.map(pet=>[pet.id,pet.name])})}
      ${field('Serviço','service',{required:true,choices:choices(services)})}
      ${dateField('Horário de preferência (Brasília)',dateKey()+'T09:00')}
      ${field('Observação para a equipe','note',{max:500,multiline:true})}
      ${button('Solicitar atendimento','calendar')}`):empty('paw','Nenhum animal vinculado','A empresa precisa vincular o animal à sua conta.');
    const table=items.length?dataTable(['Animal e serviço','Preferência','Situação','Resposta da equipe'],items.map(item=>[
      `<strong>${e(item.pet)}</strong><small>${e(item.service)}</small>`,e(dateTime(item.preferred_at)),
      statusChip(item.status)+(item.appointment_status?appointmentChip(item.appointment_status):'')+(item.source_appointment_id?chip('Remarcação','violet'):''),
      (item.scheduled_at?`<strong>${e(dateTime(item.scheduled_at))}</strong><br>`:'')+e(item.decision_note)+
        (item.status==='pending'?startForm(ctx,root+'/'+item.id+'/cancelar',button('Cancelar solicitação','x')):'')
    ])):empty('calendar','Nenhuma solicitação','Envie uma preferência de data para a equipe confirmar o horário.')
    return shell(ctx,'Solicitar atendimento',headline('Solicitar atendimento','O horário só entra na agenda depois de confirmado pela equipe.')+message(ctx)+
      `<div class="ext-split"><div>${card('Minhas solicitações',table)}</div>${card('Novo pedido de horário',form)}</div>`,extensionAssets)
  }
  const [recent,veterinarians]=await Promise.all([
    services.length?all(db,baseQuery+` WHERE r.company_id=? ${company.role==='staff'?'AND r.service IN ('+services.map(()=>'?').join(',')+')':''}
      ORDER BY CASE WHEN r.status='pending' THEN 0 ELSE 1 END,r.id DESC LIMIT 70`,company.id,...(company.role==='staff'?services:[])):[],
    services.some(isClinicalVisit)?veterinaryMembers(ctx):[]
  ])
  const cards=recent.map(item=>{
    const included=services.includes(item.service)
    const enabled=item.status==='pending'&&item.client_id===item.current_client&&included
    const clinicians=isClinicalVisit(item.service)?veterinarians:[]
    const details=item.status==='pending'?`<details><summary>${enabled?'Responder solicitação':!included?'Serviço fora do plano atual':'Solicitação de responsável anterior'}</summary>
      ${enabled?startForm(ctx,root+'/'+item.id+'/confirmar',
        dateField('Horário confirmado (Brasília)',item.preferred_at)+
        (clinicians.length?field('Vincular à agenda do veterinário','veterinarian',{choices:clinicians.map(v=>[v.id,v.name])}):'')+
        field('Profissional (se não vinculado)','professional',{max:90,required:!clinicians.length})+
        field('Orientação ao tutor','decision_note',{max:500,multiline:true})+button('Confirmar na agenda','calendar')):''}
      ${startForm(ctx,root+'/'+item.id+'/recusar',field('Motivo para o tutor','decision_note',{max:500,multiline:true,required:true})+button('Recusar solicitação','x'))}</details>`:
      `<p>${e(item.decision_note)}${item.scheduled_at?' · '+e(dateTime(item.scheduled_at)):''}</p>`
    return `<article class="card section ext-request"><div class="ext-request-title"><h2>${e(item.pet)} · ${e(item.service)}</h2>${statusChip(item.status)}${item.source_appointment_id?chip('Remarcação','violet'):''}</div>
      <p>${e(item.tutor)} · Preferência em ${e(dateTime(item.preferred_at))}</p>${item.note?`<p>${e(item.note)}</p>`:''}${details}</article>`
  }).join('')
  return shell(ctx,'Solicitações de agenda',headline('Solicitações de agenda','Confirme horários do portal diretamente na agenda da equipe.',link('Abrir agenda',careRoot(ctx)+'/agenda','calendar'))+
    message(ctx)+(cards?`<div class="ext-requests">${cards}</div>`:card('Pedidos recebidos',empty('calendar','Fila vazia','As solicitações dos tutores aparecem aqui.'))),extensionAssets)
}

export async function bookingAction(ctx,services,action,id,errors) {
  const {db,company,user,form}=ctx
  const {bad,missing,forbidden,conflict,value,numeric,select,startsAt}=errors
  const tutor=company.role==='tutor'
  if (tutor!==['request','cancel'].includes(action)) forbidden()
  return transaction(db,async()=>{
    if (!await once(ctx,errors)) return
    const now=Date.now()
    if (action==='request') {
      const account=await tutorAccount(ctx)
      if (!account) forbidden()
      const pet=numeric(form.get('pet'))
      if (!await one(db,'SELECT id FROM pets WHERE company_id=? AND client_id=? AND id=?',company.id,account.client_id,pet)) missing()
      const service=select(form,'service',services)
      const preferred=startsAt(form)
      if (+new Date(preferred+'-03:00')<=now) bad('Escolha um horário futuro.')
      if (await one(db,`SELECT id FROM booking_requests WHERE company_id=? AND pet_id=? AND service=? AND status='pending'`,company.id,pet,service)) {
        conflict('Já existe um pedido em aberto para este animal e serviço.')
      }
      const saved=await insertId(db,`INSERT INTO booking_requests(company_id,client_id,pet_id,service,preferred_at,note,created_at) VALUES (?,?,?,?,?,?,?)`,
        company.id,account.client_id,pet,service,preferred,value(form,'note',500),now)
      await audit(db,company.id,user.id,'Tutor solicitou horário',saved)
      return
    }
    const request=await one(db,baseQuery+' WHERE r.company_id=? AND r.id=?',company.id,id)
    if (!request) missing()
    if (company.role==='staff'&&!services.includes(request.service)) forbidden()
    if (tutor) {
      const account=await tutorAccount(ctx)
      if (request.client_id!==account?.client_id||request.current_client!==account.client_id) missing()
    }
    if (request.status!=='pending') conflict('Esta solicitação já foi respondida.')
    let appointment=null
    if (action==='accept') {
      if (!services.includes(request.service)) forbidden()
      if (request.client_id!==request.current_client) conflict('O responsável pelo animal mudou. Solicite um novo pedido pelo portal.')
      const starts=startsAt(form)
      if (+new Date(starts+'-03:00')<=now) bad('Escolha um horário futuro.')
      const professional=await assignedProfessional(ctx,errors,request.service)
      if (request.source_appointment_id) {
        const original=await one(db,`SELECT id,starts_at,booked_client_id FROM appointments WHERE company_id=? AND id=? AND pet_id=?
          AND service=? AND status='Agendado' AND partner_hold_until IS NULL AND NOT EXISTS (
            SELECT 1 FROM visit_checkins z WHERE z.company_id=appointments.company_id AND z.appointment_id=appointments.id
          )`,company.id,request.source_appointment_id,request.pet_id,request.service)
        if (!original||original.booked_client_id&&original.booked_client_id!==request.client_id) conflict('O horário original mudou. Confira na agenda antes de responder.')
        if (original.starts_at===starts) bad('Escolha um horário diferente do original.')
        if (await appointmentConflict(db,company.id,request.pet_id,professional,starts,original.id))
          conflict('O pet ou o profissional já tem outro atendimento nessa faixa.')
        await run(db,`UPDATE appointments SET starts_at=?,professional=?,veterinarian_id=?,tutor_confirmed_at=NULL WHERE company_id=? AND id=?`,
          starts,professional.name,professional.id,company.id,original.id)
        appointment=original.id
      } else {
        appointment=await insertId(db,`INSERT INTO appointments(company_id,pet_id,service,professional,starts_at,veterinarian_id) VALUES (?,?,?,?,?,?)`,
          company.id,request.pet_id,request.service,professional.name,starts,professional.id)
      }
    }
    const decision=action==='cancel'?'':value(form,'decision_note',500,action==='decline')
    await run(db,`UPDATE booking_requests SET status=?,appointment_id=?,decision_note=?,decided_at=?,reviewed_by=? WHERE company_id=? AND id=?`,
      ({accept:'accepted',decline:'declined',cancel:'cancelled'})[action],appointment,decision,now,user.id,company.id,id)
    await audit(db,company.id,user.id,action==='accept'?'Solicitação confirmada na agenda':action==='decline'?'Solicitação recusada':'Tutor cancelou solicitação',id)
  })
}
