import { requireClinicalIdentity } from './auth.js'
import { all, audit, one, run, transaction } from './db.js'
import { dateKey, once } from './care.js'
import { startForm } from './care-pages.js'
import { veterinaryRoot } from './veterinary.js'
import { appointmentChip, button, card, e, empty, field, icon, link } from './view.js'

export const veterinaryMembers=ctx=>all(ctx.db,`SELECT u.id,u.name,v.crmv FROM veterinarians v JOIN users u ON u.id=v.user_id
  WHERE v.company_id=? AND v.enabled=1 ORDER BY u.name,u.id`,ctx.company.id)

export async function assignedProfessional(ctx,errors) {
  const id=ctx.form.get('veterinarian')
  if (!id) return { id:null,name:errors.value(ctx.form,'professional',90,true).replace(/\s+/g,' ') }
  const result=await one(ctx.db,`SELECT u.id,u.name FROM veterinarians v JOIN users u ON u.id=v.user_id
    WHERE v.company_id=? AND v.user_id=? AND v.enabled=1`,ctx.company.id,errors.numeric(id))
  if (!result) errors.bad('Selecione um veterinário ativo nesta empresa.')
  return result
}

const active=['Agendado','Em atendimento']
const outcomes={iniciar:['Agendado','Em atendimento','started'],concluir:['Em atendimento','Concluído','completed'],
  faltar:['Agendado','Faltou','no_show'],cancelar:[active,'Cancelado','cancelled']}
const dayHref=(root,day,scope)=>root+'?aba=agenda&dia='+day+(scope==='equipe'?'&agenda=equipe':'')

export async function veterinaryAgenda(ctx,day,scope) {
  const {db,company,user}=ctx
  const root=veterinaryRoot(ctx)
  const mine=scope!=='equipe'
  const userFilter=mine?' AND a.veterinarian_id=?':''
  const rows=await all(db,`SELECT a.*,p.name AS pet,p.species,c.name AS tutor,u.name AS assigned_name
    FROM appointments a JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id
    JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id LEFT JOIN users u ON u.id=a.veterinarian_id
    WHERE a.company_id=? AND a.starts_at>=? AND a.starts_at<?${userFilter} ORDER BY a.starts_at,a.id LIMIT 200`,
    company.id,day+'T00:00',day+'T24:00',...(mine?[user.id]:[]))
  const legacy=mine?await one(db,`SELECT COUNT(*) AS total FROM appointments WHERE company_id=? AND veterinarian_id IS NULL
    AND starts_at>=? AND starts_at<? AND status IN ('Agendado','Em atendimento')`,company.id,day+'T00:00',day+'T24:00'):null
  const metrics=[
    ['Agendados',rows.filter(row=>row.status==='Agendado').length,'blue','calendar'],
    ['Em atendimento',rows.filter(row=>row.status==='Em atendimento').length,'amber','activity'],
    ['Concluídos',rows.filter(row=>row.status==='Concluído').length,'violet','check']
  ]
  const shift=n=>new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10)
  const members=company.role==='owner'&&!mine?await veterinaryMembers(ctx):[]
  const toolbar=`<div class="vet-agenda-tools"><div class="ext-filters" aria-label="Filtrar agenda">
    ${link('Minha agenda',dayHref(root,day,'minha'),'calendar',mine?'primary':'secondary')}
    ${link('Agenda da equipe',dayHref(root,day,'equipe'),'users',mine?'secondary':'primary')}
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
    const controls=canManage&&active.includes(row.status)?`<div class="vet-visit-actions">
      ${row.status==='Agendado'?form('iniciar',button('Iniciar','activity')):form('concluir',button('Concluir','check'))}
      ${!assigned&&row.veterinarian_id===null?form('atribuir',button('Assumir','users')):''}
      </div><details class="vet-visit-options"><summary>${row.status==='Agendado'?'Remarcar e outras opções':'Opções do atendimento'}</summary>
      ${row.status==='Agendado'?form('remarcar',field('Novo horário (Brasília)','starts_at',{type:'datetime-local',required:true,value:row.starts_at})+
        field('Motivo da remarcação','reason',{required:true,max:450})+button('Salvar novo horário','calendar')):''}
      ${!mine&&members.length&&row.status==='Agendado'?form('atribuir',field('Veterinário','veterinarian',{choices:members.map(item=>[item.id,item.name]),required:true,value:row.veterinarian_id||''})+button('Vincular veterinário','users')):''}
      ${row.status==='Agendado'?form('faltar',field('Observação de ausência','reason',{max:450})+button('Registrar ausência','clock')):''}
      ${form('cancelar',field('Motivo do cancelamento','reason',{required:true,max:450})+button('Cancelar atendimento','x'))}</details>`:''
    return `<article class="vet-visit"><div class="vet-visit-time"><span>${icon('clock')}</span><strong>${e(row.starts_at.slice(11))}</strong></div>
      <div class="vet-visit-info"><h3>${e(row.pet)}</h3><p>${e(row.service)} · ${e(row.species)} · ${e(row.tutor)}</p>
      <p>${e(row.assigned_name||row.professional)}${!row.veterinarian_id?' · Sem vínculo à agenda individual':''}</p>
      ${controls}</div><div class="vet-visit-end">${appointmentChip(row.status)}
      ${link('Abrir ficha',root+'/paciente/'+row.pet_id+'?consulta='+row.id,'arrow')}</div></article>`
  }).join('')
  return toolbar+`<div class="ext-cards vet-metrics vet-agenda-metrics">${metrics.map(([label,n,accent,symbol])=>`<article class="vet-metric vet-${accent}"><span class="vet-icon">${icon(symbol)}</span><div><strong>${n}</strong><span>${label}</span></div></article>`).join('')}</div>`+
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
    if (!item) missing()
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
    await run(db,`UPDATE appointments SET starts_at=?,professional=?,veterinarian_id=?,status=?,billing_ready=? WHERE company_id=? AND id=?`,
      starts,professional,owner,status,Number(status==='Concluído'),company.id,id)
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
