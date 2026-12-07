import { all, audit, one } from './db.js'
import { careRoot, dateKey, displayDate, displayTime, preventionQueue } from './care.js'
import { extensionAssets, startForm } from './care-pages.js'
import { categories, clinicalLocal, clinicalPet, contextSearch, doseQuery, flagKinds, inOneHour, medicationQueue, routes, settings, veterinaryRoot, visitContext } from './veterinary.js'
import { appointmentChip, button, card, chip, dataTable, dateTime, e, empty, field, flash, headline, icon, link, shell } from './view.js'

const assets=extensionAssets
const options=Object.entries
const fmt=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:3})
const nowMessage=ctx=>flash(ctx.url.searchParams.has('salvo')?'Registro clínico salvo.':'')
const patientLink=(ctx,pet)=>veterinaryRoot(ctx)+'/paciente/'+pet
const planLink=(ctx,pet,plan)=>patientLink(ctx,pet)+'/medicacao/'+plan
const fld=(label,name,opts={})=>field(label,name,{...opts})
const anchors=(pairs)=>`<nav class="vet-anchor-nav" aria-label="Navegação clínica">${pairs.map(([id,label])=>`<a href="#${id}">${label}</a>`).join('')}</nav>`
const wrap=(id,body)=>`<section id="${id}" class="vet-anchor">${body}</section>`

function doseStatus(row,now) {
  if (row.outcome==='given') return chip(row.setting==='home'?'Informada como administrada':'Administrada','green')
  if (row.outcome==='omitted') return chip('Não administrada','gray')
  if (row.stopped_at) return chip('Suspensa','gray')
  if (row.scheduled_at<now) return chip('Atrasada','rose')
  if (row.scheduled_at<=now+inOneHour) return chip('Próxima hora','amber')
  return chip('Programada','blue')
}
function doseRows(ctx,rows,now) {
  return rows.map(row=>[
    `<strong>${e(row.pet)}</strong><small>${settings[row.setting]}</small>`,
    `<strong>${e(row.name)}</strong><small>${e(row.dose)} · ${e(routes[row.administration_route])}</small>`,
    e(displayTime(row.scheduled_at)),doseStatus(row,now),
    link('Abrir dose',planLink(ctx,row.pet_id,row.plan_id)+'?dose='+row.id+'#dose','arrow')
  ])
}

export async function veterinaryAlerts(ctx) {
  const {late,next,counts,now}=await medicationQueue(ctx)
  const sections=[
    ['Atrasadas',late,'Nenhuma dose atrasada','As doses sem registro após o horário prescrito aparecem nesta fila.'],
    ['Próximas 24 horas',next,'Nenhuma dose programada','As próximas doses aparecem quando há horários registrados pelo veterinário.']
  ]
  return `<div class="vet-alert-heading" data-vet-late="${counts.late}" data-vet-soon="${counts.soon}"><div><h2>Horários de medicação</h2><p>Horário de Brasília · Atualizado às ${e(clinicalLocal(now).slice(11))}</p></div></div>
    <div class="ext-cards vet-metrics">
      ${[['Doses atrasadas',counts.late,'rose','alert'],['Na próxima hora',counts.soon,'amber','clock'],['Próximas 24 horas',counts.upcoming,'blue','calendar']].map(([caption,n,accent,symbol])=>
        `<article class="vet-metric vet-${accent}"><span class="vet-icon">${icon(symbol)}</span><div><strong>${fmt.format(n)}</strong><span>${caption}</span></div></article>`).join('')}
    </div>
    <div class="vet-dual">${sections.map(([title,rows,none,help])=>card(title,rows.length?
      dataTable(['Paciente','Prescrição','Horário','Situação',''],doseRows(ctx,rows,now)):empty('clock',none,help))).join('')}</div>`
}

export async function veterinaryPage(ctx,errors) {
  const {db,company,url}=ctx
  const root=veterinaryRoot(ctx)
  const query=(url.searchParams.get('q')||'').trim()
  if (query.length>90) errors.bad('Use até 90 caracteres na pesquisa.')
  const search='%'+query.toLowerCase().replace(/[!%_]/g,x=>'!'+x)+'%'
  const day=dateKey()
  const [alerts,pets,visits,hospital,doses]=await Promise.all([
    veterinaryAlerts(ctx),
    all(db,`SELECT p.id,p.name,p.species,p.breed,c.name AS tutor,
      (SELECT COUNT(*) FROM clinical_flags f WHERE f.company_id=p.company_id AND f.pet_id=p.id AND f.resolved_at IS NULL) AS flags
      FROM pets p JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id WHERE p.company_id=?
        AND (LOWER(p.name) LIKE ? ESCAPE '!' OR LOWER(c.name) LIKE ? ESCAPE '!') ORDER BY p.name,p.id LIMIT 40`,company.id,search,search),
    all(db,`SELECT a.id,a.pet_id,a.service,a.starts_at,a.status,p.name AS pet FROM appointments a
      JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id
      WHERE a.company_id=? AND a.starts_at>=? AND a.starts_at<? AND a.status IN ('Agendado','Em atendimento','Concluído')
      ORDER BY a.starts_at,a.id LIMIT 40`,company.id,day+'T00:00',day+'T24:00'),
    all(db,`SELECT h.id,h.pet_id,p.name AS pet,s.name AS bed,h.title FROM care_cases h
      JOIN pets p ON p.company_id=h.company_id AND p.id=h.pet_id JOIN care_spaces s ON s.company_id=h.company_id AND s.id=h.space_id
      WHERE h.company_id=? AND h.kind='hospital' AND h.finished_at IS NULL ORDER BY s.name,h.id LIMIT 40`,company.id),
    preventionQueue(ctx)
  ])
  await audit(db,company.id,ctx.user.id,'Central veterinária consultada',company.id)
  const find=`<form action="${root}#pacientes" method="get" class="ext-patient-selector">
    ${field('Nome do paciente ou tutor','q',{value:query,max:90,placeholder:'Buscar paciente ou tutor'})}${button('Buscar','search')}</form>`
  const list=pets.length?dataTable(['Paciente','Tutor','Alertas',''],pets.map(p=>[
    `<strong>${e(p.name)}</strong><small>${e(p.species)}${p.breed?' · '+e(p.breed):''}</small>`,e(p.tutor),p.flags?chip(String(p.flags)+' em aberto','amber'):'—',
    link('Abrir ficha',patientLink(ctx,p.id),'paw')
  ])):empty('paw','Nenhum paciente encontrado','Pesquise pelo nome do animal ou do tutor.')
  const visitList=visits.length?dataTable(['Hora','Paciente e serviço','Situação',''],visits.map(v=>[
    e(v.starts_at.slice(11)),`<strong>${e(v.pet)}</strong><small>${e(v.service)}</small>`,appointmentChip(v.status),link('Abrir consulta',patientLink(ctx,v.pet_id)+'?consulta='+v.id,'arrow')
  ])):empty('calendar','Sem consultas hoje','As consultas da agenda aparecem aqui.')
  const inpatientList=hospital.length?dataTable(['Leito','Paciente e atendimento',''],hospital.map(h=>[
    e(h.bed),`<strong>${e(h.pet)}</strong><small>${e(h.title)}</small>`,link('Abrir internação',patientLink(ctx,h.pet_id)+'?internacao='+h.id,'arrow')
  ])):empty('activity','Sem internações ativas','O painel apresenta os pacientes atualmente internados.')
  const vaccines=doses.length?dataTable(['Paciente','Vacina','Próximo reforço'],doses.map(d=>[link(d.pet,patientLink(ctx,d.pet_id)+'#vacinas','paw'),
    e(d.name),chip(displayDate(d.due_on),d.due_on<day?'rose':'amber')])):empty('shield','Sem reforços nesta janela','As datas registradas na carteira alimentam a fila de sete dias.')
  return shell(ctx,'Central veterinária',`<div class="vet-center">
    <header class="vet-hero"><div><span class="vet-hero-tag">${icon('activity')} Área clínica</span><h1>Central veterinária</h1>
      <p>Consultas, internações e horários de medicação com acesso ao histórico de cada paciente.</p></div>
      ${link('Encontrar paciente','#pacientes','search','primary')}</header>
    ${anchors([['medicacoes','Horários de medicação'],['pacientes','Pacientes'],['atendimentos','Consultas e internações'],['vacinas','Próximas vacinas']])}
    <section class="vet-anchor" id="medicacoes" data-vet-alert="${root}/alertas"><div data-vet-alert-content>${alerts}</div><p class="vet-live-status" data-vet-live-status role="status"></p></section>
    ${wrap('pacientes',card('Pacientes',find+list))}
    ${wrap('atendimentos',`<div class="vet-dual">${card('Consultas de hoje',visitList)}${card('Internações ativas',inpatientList)}</div>`)}
    ${wrap('vacinas',card('Vacinas vencidas ou nos próximos sete dias',vaccines))}
  </div>`,assets)
}

function visitLink(ctx,context) {
  const root=careRoot(ctx)
  if (context.hospital) return link('Mapa de internação',root+'/cuidados/atendimento/'+context.hospital.id,'activity')
  if (context.appointment) return link('Voltar à agenda',root+'/agenda?dia='+context.appointment.starts_at.slice(0,10),'calendar')
  return ''
}
const hiddenVisit=context=>context.appointment?`<input type="hidden" name="appointment" value="${context.appointment.id}">`:
  context.hospital?`<input type="hidden" name="hospital" value="${context.hospital.id}">`:''

function contextTitle(context) {
  if (context.hospital) return (context.hospital.finished_at?'Internação encerrada':'Internação ativa')+' · '+context.hospital.bed+' · '+context.hospital.title
  if (context.appointment) return context.appointment.service+' · '+dateTime(context.appointment.starts_at)+' · '+context.appointment.professional
  return 'Ficha veterinária'
}

function observations(ctx,pet,context,rows) {
  const fieldSet=[
    ['temperature','Temperatura (°C)','decimal'],['heart_rate','Frequência cardíaca (bpm)','numeric'],['respiratory_rate','Frequência respiratória (rpm)','numeric'],
    ['systolic','Pressão sistólica (mmHg)','numeric'],['diastolic','Pressão diastólica (mmHg)','numeric'],['oxygen','Saturação (%)','numeric'],
    ['pain','Dor (0 a 10)','numeric'],['weight','Peso (kg)','decimal']
  ]
  const val=(number,unit,divisor=1)=>number==null?'—':fmt.format(number/divisor)+' '+unit
  const list=rows.length?`<ol class="ext-history">${rows.map(row=>{
    const record=[
      ['Temperatura',val(row.temp_tenths,'°C',10)],['Batimentos',val(row.heart_rate,'bpm')],['Respiração',val(row.respiratory_rate,'rpm')],
      ['Pressão',row.systolic!=null?`${row.systolic}/${row.diastolic} mmHg`:'—'],['Saturação',val(row.oxygen_pct,'%')],
      ['Dor',val(row.pain_score,'/10')],['Peso',val(row.weight_grams,'kg',1000)]
    ]
    return `<li><strong>${e(displayTime(row.observed_at))}</strong><span>${e(row.author)} · CRMV ${e(row.crmv)}${row.hospital_id?' · Internação':row.appointment_id?' · Consulta':''}</span>
      <dl class="vet-readings">${record.filter(([,value])=>value!=='—').map(([name,value])=>`<div><dt>${name}</dt><dd>${e(value)}</dd></div>`).join('')}</dl>
      ${row.notes?`<p>${e(row.notes)}</p>`:''}</li>`
  }).join('')}</ol>`:empty('activity','Sem evolução clínica registrada','Registre sinais vitais, pesagem ou anotações de acompanhamento.')
  const form=context.hospital?.finished_at?'':`<details class="vet-form"><summary>Registrar evolução e sinais vitais</summary>${startForm(ctx,patientLink(ctx,pet.id)+'/evolucao',
    hiddenVisit(context)+field('Horário da aferição (Brasília)','observed_at',{type:'datetime-local',value:clinicalLocal(),required:true})+
    `<div class="vet-field-grid">${fieldSet.map(([key,label,inputmode])=>fld(label,key,{inputmode,max:10})).join('')}</div>`+
    field('Observação clínica','notes',{multiline:true,max:1700})+button('Registrar evolução','check'))}</details>`
  return card('Evolução e sinais vitais',form+list)
}

function flagPanel(ctx,pet,active,history) {
  const base=patientLink(ctx,pet.id)
  const display=flag=>`<li><strong>${e(flagKinds[flag.kind])} · ${e(flag.title)}</strong><span>${e(flag.author)} · CRMV ${e(flag.crmv)}</span>
    ${flag.details?`<p>${e(flag.details)}</p>`:''}
    ${flag.resolved_at?`<p>Encerrado em ${e(displayTime(flag.resolved_at))} · ${e(flag.resolution)}</p>`:
      `<details><summary>Encerrar alerta</summary>${startForm(ctx,base+'/alerta/'+flag.id+'/encerrar',
        field('Motivo do encerramento','reason',{required:true,max:600,multiline:true})+button('Encerrar alerta','check'))}</details>`}</li>`
  const form=`<details class="vet-form"><summary>Adicionar alerta clínico</summary>${startForm(ctx,base+'/alerta',
    field('Tipo de alerta','kind',{required:true,choices:options(flagKinds)})+field('Identificação','title',{max:100,required:true})+
    field('Informações registradas','details',{max:1300,multiline:true})+button('Salvar alerta','shield'))}</details>`
  return card('Alergias e alertas do paciente',
    (active.length?`<div class="vet-critical">${icon('shield')} <strong>${active.length} ${active.length===1?'alerta ativo':'alertas ativos'}</strong></div><ol class="ext-history">${active.map(display).join('')}</ol>`:
      '<p>Sem alertas clínicos ativos registrados.</p>')+form+
    (history.length?`<details><summary>Alertas encerrados</summary><ol class="ext-history">${history.map(display).join('')}</ol></details>`:''))
}

function orderForm(ctx,pet,context) {
  const choices=context.hospital?[['hospital','Internação']]:[['clinic','Clínica'],['home','Em casa']]
  return startForm(ctx,patientLink(ctx,pet.id)+'/prescricao',hiddenVisit(context)+`
    <div class="vet-field-grid">${field('Categoria','category',{choices:options(categories),required:true})}
    ${field('Local do cuidado','setting',{choices,required:true,value:context.hospital?'hospital':''})}
    ${field('Nome do produto ou medicamento','name',{required:true,max:120})}
    ${field('Dose e unidade conforme decisão profissional','dose',{required:true,max:120})}
    ${field('Via','route',{choices:options(routes),required:true})}</div>
    ${field('Orientações do médico-veterinário','instructions',{multiline:true,max:1600})}
    <fieldset class="stack vet-schedule"><legend>Horários prescritos</legend>
    ${field('Programação','schedule',{choices:[['single','Dose única'],['interval','Intervalo fixo'],['specific','Horários específicos']],required:true,value:'single'})}
    <div data-vet-plan-fields="single interval">${field('Primeiro horário (Brasília)','first_at',{type:'datetime-local'})}</div>
    <div class="vet-field-grid" data-vet-plan-fields="interval">${field('Intervalo em horas','hours',{type:'number'})}${field('Total de doses','count',{type:'number'})}</div>
    <div data-vet-plan-fields="specific">${field('Um horário por linha (AAAA-MM-DD HH:MM)','times',{max:3000,multiline:true,placeholder:'2027-01-10 08:00'})}</div></fieldset>
    ${button('Registrar programação','calendar')}`)
}
function plansPanel(ctx,pet,context,plans) {
  const table=plans.length?dataTable(['Medicação','Local','Próximo horário','Situação',''],plans.map(plan=>[
    `<strong>${e(plan.name)}</strong><small>${e(categories[plan.category])} · ${e(plan.dose)} · ${e(routes[plan.administration_route])}</small>`,
    settings[plan.setting],plan.stopped_at||plan.next_at===null?'—':e(displayTime(plan.next_at)),
    plan.stopped_at?chip('Suspenso','gray'):plan.next_at===null?chip('Encerrado','green'):plan.next_at<Date.now()?chip('Doses atrasadas','rose'):chip('Em acompanhamento','blue'),
    link('Horários e registros',planLink(ctx,pet.id,plan.id),'arrow')
  ])):empty('calendar','Nenhum plano de medicação','Registre o que foi prescrito e defina os horários para montar a fila de acompanhamento.')
  return card('Medicações e administração',table+
    (!context.hospital?.finished_at?`<details class="vet-form"><summary>Programar medicação</summary>${orderForm(ctx,pet,context)}</details>`:''))
}

export async function veterinaryPatientPage(ctx,id,errors) {
  const {db,company,user,url}=ctx
  const pet=await clinicalPet(ctx,id,errors)
  const context=await visitContext(ctx,id,{appointment:url.searchParams.get('consulta'),hospital:url.searchParams.get('internacao')},errors)
  const params=[company.id,id]
  const [flags,vitals,plans,vaccines,records,services,weights]=await Promise.all([
    all(db,`SELECT f.*,u.name AS author FROM clinical_flags f JOIN users u ON u.id=f.author_id
      WHERE f.company_id=? AND f.pet_id=? ORDER BY CASE WHEN f.resolved_at IS NULL THEN 0 ELSE 1 END,f.id DESC LIMIT 100`,...params),
    all(db,`SELECT o.*,u.name AS author FROM clinical_observations o JOIN users u ON u.id=o.author_id WHERE o.company_id=? AND o.pet_id=?
      ORDER BY o.observed_at DESC,o.id DESC LIMIT 70`,...params),
    all(db,`SELECT p.*, (SELECT MIN(s.scheduled_at) FROM medication_slots s LEFT JOIN medication_outcomes o ON o.company_id=s.company_id AND o.slot_id=s.id
      WHERE s.company_id=p.company_id AND s.plan_id=p.id AND o.slot_id IS NULL) AS next_at FROM medication_plans p
      WHERE p.company_id=? AND p.pet_id=? ORDER BY CASE WHEN p.stopped_at IS NULL THEN 0 ELSE 1 END,p.id DESC LIMIT 80`,...params),
    all(db,`SELECT v.*,CASE WHEN EXISTS (SELECT 1 FROM preventive_doses newer WHERE newer.company_id=v.company_id AND newer.pet_id=v.pet_id AND newer.vaccine_key=v.vaccine_key
      AND (newer.applied_on>v.applied_on OR (newer.applied_on=v.applied_on AND newer.id>v.id))) THEN 0 ELSE 1 END AS latest
      FROM preventive_doses v WHERE v.company_id=? AND v.pet_id=? ORDER BY v.applied_on DESC,v.id DESC LIMIT 60`,...params),
    all(db,`SELECT r.id,r.complaint,r.created_at,r.finalized_at,u.name AS author FROM records r JOIN users u ON u.id=r.author_id
      WHERE r.company_id=? AND r.pet_id=? ORDER BY r.id DESC LIMIT 30`,...params),
    all(db,`SELECT b.id,b.title,b.kind,b.outcome,b.created_at FROM care_cases b WHERE b.company_id=? AND b.pet_id=? AND b.kind IN ('lab','hospital')
      ORDER BY b.id DESC LIMIT 25`,...params),
    all(db,'SELECT grams,measured_on FROM patient_weights WHERE company_id=? AND pet_id=? ORDER BY measured_on DESC,id DESC LIMIT 14',...params)
  ])
  await audit(db,company.id,user.id,'Ficha veterinária consultada',id)
  const root=careRoot(ctx)
  const vac=vaccines.length?dataTable(['Vacina','Aplicada em','Lote e fabricante','Validade','Reforço'],vaccines.map(v=>[
    e(v.name),displayDate(v.applied_on),`${e(v.batch)}<small>${e(v.manufacturer)}</small>`,displayDate(v.expires_on),
    v.due_on&&v.latest?chip(displayDate(v.due_on),v.due_on<dateKey()?'rose':'blue'):'—'
  ])):empty('shield','Sem vacinas registradas','A carteira mostra aplicações e próximos reforços.')
  const vaccineLink=link('Registrar aplicação',root+'/cuidados/paciente/'+id+'#vacinas','shield')
  const prontuario=card('Prontuários',records.length?dataTable(['Data','Queixa','Profissional','Status',''],records.map(row=>[
    e(displayTime(row.created_at)),e(row.complaint),e(row.author),row.finalized_at?chip('Finalizado','green'):chip('Rascunho','gray'),
    link('Abrir',root+'/prontuario/'+id+'/'+row.id,'file')
  ])):empty('file','Sem prontuários','Abra um registro para documentar um atendimento.'))+
    (services.length?card('Exames e internações',dataTable(['Data','Atendimento','Situação',''],services.map(row=>[
      e(displayTime(row.created_at)),e(row.title),row.outcome?chip(row.outcome==='completed'?'Encerrado':'Cancelado','gray'):chip('Em andamento','blue'),
      link('Abrir',root+'/cuidados/atendimento/'+row.id,'arrow')
    ]))):'')
  const update=weights[0]
  const current=vitals.find(item=>[item.temp_tenths,item.heart_rate,item.respiratory_rate,item.oxygen_pct].some(value=>value!==null))
  const currentMeasures=current?[
    ['Temperatura',current.temp_tenths,'°C',10],['Frequência cardíaca',current.heart_rate,'bpm',1],
    ['Frequência respiratória',current.respiratory_rate,'rpm',1],['Saturação',current.oxygen_pct,'%',1]
  ].filter(([,value])=>value!==null):[]
  const recentVitals=currentMeasures.length?`<section aria-label="Últimas medidas registradas" class="vet-current">
    <p>Última aferição · ${e(displayTime(current.observed_at))}</p><dl class="vet-readings">${currentMeasures.map(([name,value,unit,divisor])=>
      `<div><dt>${name}</dt><dd>${fmt.format(value/divisor)} ${unit}</dd></div>`).join('')}</dl></section>`:''
  const weighCard=weights.length?card('Histórico recente de peso',dataTable(['Data','Peso'],weights.map(w=>[displayDate(w.measured_on),fmt.format(w.grams/1000)+' kg']))):''
  return shell(ctx,'Ficha veterinária',`<div class="vet-center">
    <header class="vet-hero"><div><span class="vet-hero-tag">${icon('paw')} ${e(contextTitle(context))}</span>
      <h1>${e(pet.name)}</h1><p>${e([pet.species,pet.breed,pet.tutor,pet.birth_date&&'Nascimento '+displayDate(pet.birth_date)].filter(Boolean).join(' · '))}</p>
      ${update?`<p>Último peso · ${fmt.format(update.grams/1000)} kg em ${displayDate(update.measured_on)}</p>`:''}</div>
      <div class="vet-actions">${link('Central veterinária',veterinaryRoot(ctx),'activity')}${visitLink(ctx,context)}
      ${context.hospital||context.appointment?link('Ficha geral',patientLink(ctx,id),'paw'):''}
      ${link('Novo prontuário',root+'/prontuario/'+id+contextSearch(context),'file','primary')}</div></header>
    ${nowMessage(ctx)}${recentVitals}
    ${anchors([['alertas','Alergias e alertas'],['medicacoes','Medicações'],['evolucao','Evolução'],['vacinas','Vacinas'],['prontuarios','Prontuários e exames']])}
    ${wrap('alertas',flagPanel(ctx,pet,flags.filter(x=>!x.resolved_at),flags.filter(x=>x.resolved_at)))}
    ${wrap('medicacoes',plansPanel(ctx,pet,context,plans))}
    ${wrap('evolucao',observations(ctx,pet,context,vitals)+weighCard)}
    ${wrap('vacinas',card('Carteira de vacinação',vac+vaccineLink))}
    ${wrap('prontuarios',prontuario)}</div>`,assets)
}

export async function veterinaryPlanPage(ctx,petId,planId,errors) {
  const {db,company,user,url}=ctx
  const pet=await clinicalPet(ctx,petId,errors)
  const plan=await one(db,`SELECT p.*,u.name AS author FROM medication_plans p JOIN users u ON u.id=p.author_id
    WHERE p.company_id=? AND p.pet_id=? AND p.id=?`,company.id,pet.id,planId)
  if (!plan) errors.missing()
  const rows=await all(db,doseQuery+' WHERE p.company_id=? AND p.pet_id=? AND p.id=? ORDER BY s.scheduled_at,s.id',company.id,pet.id,plan.id)
  const selected=url.searchParams.has('dose')?rows.find(item=>item.id===errors.numeric(url.searchParams.get('dose'))):null
  if (url.searchParams.has('dose')&&!selected) errors.missing()
  const base=planLink(ctx,pet.id,plan.id)
  const context=await visitContext(ctx,pet.id,{appointment:plan.appointment_id?String(plan.appointment_id):null,hospital:plan.hospital_id?String(plan.hospital_id):null},errors)
  const returnUrl=patientLink(ctx,pet.id)+contextSearch(context)+'#medicacoes'
  const now=Date.now()
  await audit(db,company.id,user.id,'Plano de medicação consultado',plan.id)
  const table=dataTable(['Horário prescrito','Situação','Registro',''],rows.map(row=>[
    e(displayTime(row.scheduled_at)),doseStatus(row,now),row.occurred_at?`<strong>${e(displayTime(row.occurred_at))}</strong><small>${e(row.recorder)} · CRMV ${e(row.recorded_crmv)}</small>`:'—',
    !row.stopped_at&&!row.outcome?link('Registrar',base+'?dose='+row.id+'#dose','check'):row.notes?link('Ver observação',base+'?dose='+row.id+'#dose','file'):'—'
  ]))
  const dose=selected?wrap('dose',card('Horário de '+displayTime(selected.scheduled_at),doseStatus(selected,now)+
    (selected.outcome||plan.stopped_at?(selected.notes?`<p>${e(selected.notes)}</p>`:''):
      startForm(ctx,base+'/dose/'+selected.id,field('Registro','outcome',{required:true,choices:[['given',plan.setting==='home'?'Administração informada pelo tutor':'Administrada'],['omitted','Não administrada']]})+
      field('Horário do ocorrido (Brasília)','occurred_at',{type:'datetime-local',value:clinicalLocal(),required:true})+
      field(plan.setting==='home'?'Informe como o tutor confirmou ou o motivo da não administração':'Observação ou motivo da não administração','notes',{multiline:true,max:1000,required:plan.setting==='home'})+
      button('Concluir registro','check'))))):''
  const stop=!plan.stopped_at&&rows.some(row=>!row.outcome)?`<details class="vet-form"><summary>Suspender horários pendentes</summary>${startForm(ctx,base+'/suspender',
    field('Motivo da suspensão','reason',{max:600,required:true,multiline:true})+button('Confirmar suspensão','shield'))}</details>`:''
  return shell(ctx,'Plano de medicação',headline(plan.name,pet.name+' · '+settings[plan.setting],link('Ficha veterinária',returnUrl,'paw'))+nowMessage(ctx)+
    card('Programação prescrita',`<dl class="vet-readings"><div><dt>Dose registrada</dt><dd>${e(plan.dose)}</dd></div><div><dt>Via</dt><dd>${e(routes[plan.administration_route])}</dd></div>
      <div><dt>Categoria</dt><dd>${e(categories[plan.category])}</dd></div><div><dt>Profissional</dt><dd>${e(plan.author)} · CRMV ${e(plan.crmv)}</dd></div></dl>
      ${plan.instructions?`<p class="vet-notes">${e(plan.instructions)}</p>`:''}
      ${plan.stopped_at?`<p>${chip('Suspenso','gray')} ${e(displayTime(plan.stopped_at))} · ${e(plan.stop_reason)}</p>`:''}`)+dose+
    card('Horários e administrações',table+stop),assets)
}
