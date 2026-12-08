import {agendaFields,saveAppointmentDetail,checkReturn} from './agenda-detail.js'
import { clinicalModule, retailAppointmentServices } from './plans.js'
import { requireClinicalIdentity } from './auth.js'
import { all, audit, insertId, one, run, transaction } from './db.js'
import { dateKey, once } from './care.js'
import { startForm } from './care-pages.js'
import { veterinaryRoot } from './veterinary.js'
import { appointmentChip, button, card, chip, e, empty, field, icon, link } from './view.js'

export const veterinaryMembers=ctx=>clinicalModule(ctx.company)?all(ctx.db,`SELECT u.id,u.name,v.crmv FROM veterinarians v JOIN users u ON u.id=v.user_id
  WHERE v.company_id=? AND v.enabled=1 ORDER BY u.name,u.id`,ctx.company.id):[]

export async function assignedProfessional(ctx,errors,service) {
  const id=ctx.form.get('veterinarian')
  if (!id) return { id:null,name:errors.value(ctx.form,'professional',90,true).replace(/\s+/g,' ') }
  if (!clinicalModule(ctx.company)||!isClinicalVisit(service)) errors.forbidden()
  const result=await one(ctx.db,`SELECT u.id,u.name FROM veterinarians v JOIN users u ON u.id=v.user_id
    WHERE v.company_id=? AND v.user_id=? AND v.enabled=1`,ctx.company.id,errors.numeric(id))
  if (!result) errors.bad('Selecione um veterinário ativo nesta empresa.')
  return result
}

const active=['Agendado','Em atendimento']
const nonClinicalServices=retailAppointmentServices
export const isClinicalVisit=service=>!nonClinicalServices.includes(service)
const medicalServices='a.service NOT IN (?,?)'
const outcomes={iniciar:['Agendado','Em atendimento','started'],concluir:['Em atendimento','Concluído','completed'],
  faltar:['Agendado','Faltou','no_show'],cancelar:[active,'Cancelado','cancelled']}
const dayHref=(root,day,scope)=>root+'?aba=agenda&dia='+day+(scope==='equipe'?'&agenda=equipe':'')

export async function bookAppointment(ctx,errors,services,{clinical=false}={}) {
  const {db,company,user,form}=ctx
  const pet=errors.numeric(form.get('pet'))
  const date=errors.startsAt(form)
  await transaction(db,async()=>{
    if (clinical) {
      await requireClinicalIdentity(ctx,errors)
      if (!await once(ctx,errors)) return
    }
    const patient=await one(db,'SELECT id,species,breed,client_id FROM pets WHERE company_id=? AND id=?',company.id,pet)
    if (!patient) errors.missing()
    const service=errors.select(form,'service',clinical?services.filter(isClinicalVisit):services)
    const professional=clinical?user:await assignedProfessional(ctx,errors,service)
    const id=await insertId(db,'INSERT INTO appointments(company_id,pet_id,service,professional,starts_at,veterinarian_id,booked_client_id) VALUES (?,?,?,?,?,?,?)',
      company.id,pet,service,professional.name,date,professional.id,patient.client_id)
    await saveAppointmentDetail(ctx,id,service,patient,date,errors)
    await audit(db,company.id,user.id,'Atendimento agendado',id)
  })
  return date.slice(0,10)
}

export async function veterinaryToday(ctx,day) {
  const {db,company,user}=ctx
  const parameters=[company.id,user.id,day+'T00:00',day+'T24:00',...nonClinicalServices]
  const where=`WHERE a.company_id=? AND a.veterinarian_id=? AND a.starts_at>=? AND a.starts_at<? AND ${medicalServices}
    AND a.status IN ('Agendado','Em atendimento','Concluído') AND a.partner_hold_until IS NULL`
  const [count,rows]=await Promise.all([
    one(db,`SELECT COUNT(*) AS total,COUNT(CASE WHEN a.status='Em atendimento' THEN 1 END) AS in_progress FROM appointments a ${where}`,...parameters),
    all(db,`SELECT a.id,a.pet_id,a.starts_at,a.service,a.status,p.name AS pet FROM appointments a
      JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id ${where}
      ORDER BY CASE a.status WHEN 'Em atendimento' THEN 0 WHEN 'Agendado' THEN 1 ELSE 2 END,a.starts_at,a.id LIMIT 5`,...parameters)
  ])
  return {...count,rows}
}

export async function veterinaryAgenda(ctx,day,scope,services) {
  const {db,company,user}=ctx
  const root=veterinaryRoot(ctx)
  const mine=scope!=='equipe'
  const userFilter=mine?' AND a.veterinarian_id=?':''
  const rows=await all(db,`SELECT a.*,p.name AS pet,p.species,c.name AS tutor,u.name AS assigned_name,d.item AS agenda_item,d.complaint,d.address,d.origin_id,d.dose_id
    FROM appointments a LEFT JOIN appointment_detail d ON d.company_id=a.company_id AND d.appointment_id=a.id JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id
    JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id LEFT JOIN users u ON u.id=a.veterinarian_id
    WHERE a.company_id=? AND a.starts_at>=? AND a.starts_at<? AND ${medicalServices}${userFilter} ORDER BY a.starts_at,a.id LIMIT 200`,
    company.id,day+'T00:00',day+'T24:00',...nonClinicalServices,...(mine?[user.id]:[]))
  const legacy=mine?await one(db,`SELECT COUNT(*) AS total FROM appointments a WHERE a.company_id=? AND a.veterinarian_id IS NULL
    AND a.starts_at>=? AND a.starts_at<? AND ${medicalServices} AND a.status IN ('Agendado','Em atendimento')`,company.id,day+'T00:00',day+'T24:00',...nonClinicalServices):null
  const metrics=[
    ['Agendados',rows.filter(row=>row.status==='Agendado').length,'blue','calendar'],
    ['Em atendimento',rows.filter(row=>row.status==='Em atendimento').length,'amber','activity'],
    ['Concluídos',rows.filter(row=>row.status==='Concluído').length,'violet','check']
  ]
  const shift=n=>new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10)
  const members=company.role==='owner'&&!mine?await veterinaryMembers(ctx):[]
  const dateUrl=dayHref(root,day,scope)
  const toolbar=`<div class="vet-agenda-tools"><div class="ext-filters" aria-label="Filtrar agenda">
    ${link('Minha agenda',dayHref(root,day,'minha'),'calendar',mine?'primary':'secondary')}
    ${link('Agenda da equipe',dayHref(root,day,'equipe'),'users',mine?'secondary':'primary')}
    ${link('Novo agendamento',dateUrl+'&novo#novo-agendamento','plus')}
    </div><form action="${root}" method="get" class="ext-patient-selector"><input type="hidden" name="aba" value="agenda">
    <input type="hidden" name="agenda" value="${mine?'minha':'equipe'}">${field('Data','dia',{value:day,type:'date',required:true})}${button('Consultar','search')}</form></div>
    <nav class="ext-filters" aria-label="Dias da agenda">${link('Anterior',dayHref(root,shift(-1),scope),'chevron')}
    ${link('Hoje',dayHref(root,dateKey(),scope),'clock')}${link('Próximo',dayHref(root,shift(1),scope),'arrow')}</nav>`
  const timeline=rows.map(row=>{
    const assigned=row.veterinarian_id===user.id
    const canManage=assigned||company.role==='owner'||row.veterinarian_id===null
    const actionsRoot=root+'/agenda/'+row.id
    const form=(action,fields)=>startForm(ctx,actionsRoot+'/'+action,
      `<input type="hidden" name="agenda" value="${mine?'minha':'equipe'}">`+fields)
    const controls=canManage&&!row.partner_hold_until&&active.includes(row.status)?`<div class="vet-visit-actions">
      ${row.status==='Agendado'?form('iniciar',button('Iniciar','activity')):form('concluir',button('Concluir','check'))}
      ${!assigned&&row.veterinarian_id===null?form('atribuir',button('Assumir','users')):''}
      </div><details class="vet-visit-options"><summary>${row.status==='Agendado'?'Remarcar e outras opções':'Opções do atendimento'}</summary>
      ${row.status==='Agendado'?form('remarcar',field('Novo horário (Brasília)','starts_at',{type:'datetime-local',required:true,value:row.starts_at})+
        field('Motivo da remarcação','reason',{required:true,max:450})+button('Salvar novo horário','calendar')):''}
      ${!mine&&members.length&&row.status==='Agendado'?form('atribuir',field('Veterinário','veterinarian',{choices:members.map(item=>[item.id,item.name]),required:true,value:row.veterinarian_id||''})+button('Vincular veterinário','users')):''}
      ${row.status==='Agendado'?form('faltar',field('Observação de ausência','reason',{max:450})+button('Registrar ausência','clock')):''}
      ${form('cancelar',field('Motivo do cancelamento','reason',{required:true,max:450})+button('Cancelar atendimento','x'))}</details>`:''
    return `<article id="consulta-${row.id}" class="vet-visit"><div class="vet-visit-time"><span>${icon('clock')}</span><strong>${e(row.starts_at.slice(11))}</strong></div>
      <div class="vet-visit-info"><h3>${e(row.pet)}</h3><p>${e(row.service)}${row.agenda_item?' · '+e(row.agenda_item):''} · ${e(row.species)} · ${e(row.tutor)}</p>
      <p>${e(row.assigned_name||row.professional)}${!row.veterinarian_id?' · Sem vínculo à agenda individual':''}</p>
      ${(assigned||company.role==='owner')&&row.complaint?`<p>Queixa: ${e(row.complaint)}</p>`:''}
      ${(assigned||company.role==='owner')&&row.address?`<p>Endereço: ${e(row.address)}</p>`:''}
      ${row.origin_id?`<p>Retorno da consulta #${row.origin_id}</p>`:''}
      ${row.service==='Vacinação'&&canManage&&!row.dose_id&&row.status==='Em atendimento'?link('Registrar aplicação',root+'/paciente/'+row.pet_id+'/carteira?registrar&agenda='+row.id+'#registrar-vacina','shield'):''}
      ${row.service==='Exame'&&canManage&&active.includes(row.status)?link('Abrir no setor de exames',ctx.base+'/empresa/'+company.slug+'/cuidados?area=lab&agendamento='+row.id,'file'):''}
      ${controls}</div><div class="vet-visit-end">${row.partner_hold_until?chip('Reserva de encaixe','amber'):appointmentChip(row.status)}
      ${row.status==='Agendado'&&row.tutor_confirmed_at?chip('Tutor confirmou','green'):''}
      ${link('Abrir ficha',root+'/paciente/'+row.pet_id+'?consulta='+row.id,'arrow')}</div></article>`
  }).join('')
  let creation=''
  if (ctx.url.searchParams.has('novo')) {
    const patients=await all(db,`SELECT p.id,p.name,p.species,p.breed,c.name AS tutor FROM pets p JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id
      WHERE p.company_id=? ORDER BY p.name,p.id`,company.id)
    const form=patients.length?startForm(ctx,root+'/agenda/agendar',
      field('Paciente','pet',{choices:patients.map(p=>[p.id,p.name+' · '+p.tutor]),required:true})+
      field('Serviço clínico','service',{choices:services.filter(isClinicalVisit).map(service=>[service,service]),required:true})+
      await agendaFields(ctx,patients,services.filter(isClinicalVisit),day)+
      field('Data e horário de Brasília','starts_at',{value:day+'T09:00',type:'datetime-local',required:true})+
      button('Agendar na minha agenda','calendar')):empty('paw','Sem pacientes cadastrados','A recepção pode cadastrar o paciente no painel da empresa.')
    creation=`<section id="novo-agendamento" class="vet-anchor">${card('Novo agendamento clínico',form)}</section>`
  }
  return toolbar+creation+`<div class="ext-cards vet-metrics vet-agenda-metrics">${metrics.map(([label,n,accent,symbol])=>`<article class="vet-metric vet-${accent}"><span class="vet-icon">${icon(symbol)}</span><div><strong>${n}</strong><span>${label}</span></div></article>`).join('')}</div>`+
    (legacy?.total?`<p class="notice">Há ${legacy.total} atendimento(s) sem veterinário vinculado. ${link('Ver agenda da equipe',dayHref(root,day,'equipe'),'arrow')}</p>`:'')+
    card(mine?'Meus agendamentos':'Agendamentos da equipe',timeline||empty('calendar','Sem agendamentos nesta data',
      mine?'Atendimentos vinculados à sua conta aparecem aqui.':'Consulte outro dia ou cadastre um atendimento na agenda.'))
}

export function veterinaryAgendaAction(ctx,id,action,errors) {
  const {db,company,user,form}=ctx
  const {missing,forbidden,bad,conflict,value,startsAt,numeric}=errors
  return transaction(db,async()=>{
    await requireClinicalIdentity(ctx,errors)
    const item=await one(db,'SELECT * FROM appointments WHERE company_id=? AND id=?',company.id,id)
    if (!item||!isClinicalVisit(item.service)) missing()
    if (item.partner_hold_until) conflict('Aguarde a resposta do tutor ao convite de encaixe.')
    if (item.veterinarian_id&&item.veterinarian_id!==user.id&&company.role!=='owner') forbidden()
    const scope=form.get('agenda')==='equipe'?'equipe':'minha'
    const root=veterinaryRoot(ctx)
    if (!await once(ctx,errors)) return dayHref(root,item.starts_at.slice(0,10),scope)+'&salvo'
    let starts=item.starts_at, owner=item.veterinarian_id||user.id, professional=item.professional, status=item.status, kind, reason=''
    if (action==='remarcar') {
      if (item.status!=='Agendado') conflict('A remarcação está disponível para atendimentos agendados.')
      starts=startsAt(form)
      if (+new Date(starts+'-03:00')<=Date.now()) bad('Selecione um novo horário futuro.')
      if (starts===item.starts_at) bad('Escolha um horário diferente do original.')
      const detail=item.service==='Retorno'?await one(db,'SELECT origin_id FROM appointment_detail WHERE company_id=? AND appointment_id=?',company.id,id):null
      if (detail?.origin_id) await checkReturn(ctx,item.pet_id,detail.origin_id,starts,errors,id)
      reason=value(form,'reason',450,true)
      kind='rescheduled'
    } else if (action==='atribuir') {
      if (!active.includes(item.status)) conflict('O atendimento está encerrado.')
      const selected=form.get('veterinarian')?numeric(form.get('veterinarian')):user.id
      if (selected!==user.id&&company.role!=='owner') forbidden()
      const doctor=await one(db,`SELECT u.id,u.name FROM veterinarians v JOIN users u ON u.id=v.user_id
        WHERE v.company_id=? AND v.enabled=1 AND u.id=?`,company.id,selected)
      if (!doctor) bad('Selecione um veterinário ativo.')
      owner=doctor.id
      professional=doctor.name
      kind='assigned'
    } else {
      const [from,to,event]=outcomes[action]
      if (!(Array.isArray(from)?from:[from]).includes(item.status)) conflict('O atendimento já mudou de situação.')
      status=to
      kind=event
      reason=value(form,'reason',450,action==='cancelar')
    }
    if (item.veterinarian_id===null&&action!=='atribuir') professional=user.name
    if (active.includes(status)&&await one(db,`SELECT id FROM appointments WHERE company_id=? AND id<>? AND starts_at=?
      AND status IN ('Agendado','Em atendimento') AND (veterinarian_id=? OR LOWER(professional)=LOWER(?)) LIMIT 1`,
      company.id,id,starts,owner,professional)) conflict('Já existe um atendimento ativo para este profissional nesse horário.')
    await run(db,`UPDATE appointments SET starts_at=?,professional=?,veterinarian_id=?,status=?,billing_ready=?,
      tutor_confirmed_at=CASE WHEN starts_at<>? THEN NULL ELSE tutor_confirmed_at END WHERE company_id=? AND id=?`,
      starts,professional,owner,status,Number(status==='Concluído'),starts,company.id,id)
    await run(db,`INSERT INTO veterinary_appointment_events(company_id,appointment_id,actor_id,kind,previous_at,starts_at,reason,created_at)
      VALUES (?,?,?,?,?,?,?,?)`,company.id,id,user.id,kind,item.starts_at,starts,reason,Date.now())
    await audit(db,company.id,user.id,action==='remarcar'?'Atendimento remarcado':action==='atribuir'?'Veterinário vinculado ao atendimento':'Atendimento: '+status,id)
    return dayHref(root,starts.slice(0,10),scope)+'&salvo'
  })
}

export async function veterinaryVisitTimeline(ctx,visit) {
  const kinds={assigned:'Veterinário vinculado',rescheduled:'Remarcado',started:'Iniciado',completed:'Concluído',cancelled:'Cancelado',no_show:'Ausência registrada'}
  const rows=await all(ctx.db,`SELECT e.*,u.name FROM veterinary_appointment_events e JOIN users u ON u.id=e.actor_id
    WHERE e.company_id=? AND e.appointment_id=? ORDER BY e.id DESC LIMIT 25`,ctx.company.id,visit.id)
  return rows.length?card('Histórico da agenda',`<ol class="ext-history">${rows.map(row=>`<li><strong>${kinds[row.kind]} · ${e(row.name)}</strong>
    ${row.kind==='rescheduled'?`<p>${e(row.previous_at.replace('T',' '))} → ${e(row.starts_at.replace('T',' '))}</p>`:''}
    ${row.reason?`<p>${e(row.reason)}</p>`:''}</li>`).join('')}</ol>`):''
}
