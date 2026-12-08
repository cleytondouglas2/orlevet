import {agendaScript} from './agenda-detail.js'
import { all, audit, one } from './db.js'
import { careRoot, dateKey, displayDate, displayTime, preventionQueue } from './care.js'
import { extensionAssets, startForm } from './care-pages.js'
import { categories, clinicalLocal, clinicalPet, contextSearch, doseQuery, flagKinds, inOneHour, medicationCounts, medicationQueue, routes, settings, veterinaryRoot, visitContext } from './veterinary.js'
import { appointmentChip, button, card, chip, dataTable, dateTime, e, empty, field, flash, headline, icon, link, shell, veterinarySections } from './view.js'

import { veterinaryAgenda, veterinaryToday, veterinaryVisitTimeline } from './veterinary-agenda.js'
import { clinicalAnamnesis } from './anamnesis.js'
import { vaccineBlocks, vaccineDoses, vaccinationScripts, vaccinationStyles } from './vaccine-presentation.js'
import { issueTag, scaleControl, visitAssets } from './visit-pages.js'

const assets=extensionAssets
const options=Object.entries
const fmt=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:3})
const nowMessage=ctx=>flash(ctx.url.searchParams.has('salvo')?'Registro clínico salvo.':'')
const patientLink=(ctx,pet)=>veterinaryRoot(ctx)+'/paciente/'+pet
const planLink=(ctx,pet,plan)=>patientLink(ctx,pet)+'/medicacao/'+plan
const fld=(label,name,opts={})=>field(label,name,{...opts})
const wrap=(id,body)=>`<section id="${id}" class="vet-anchor">${body}</section>`
const patientTabs=[['alertas','Alergias e alertas','alert'],['medicacoes','Medicações','clock'],['evolucao','Evolução','activity'],
  ['anamnese','Anamnese','file'],['vacinas','Vacinas e carteira','shield'],['prontuarios','Prontuários e exames','file']]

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

const clinicDate=new Intl.DateTimeFormat('pt-BR',{weekday:'long',day:'numeric',month:'long',timeZone:'America/Sao_Paulo'})

async function veterinaryOverview(ctx) {
  const {db,company,user}=ctx
  const now=new Date()
  const day=dateKey(now)
  const dateLabel=clinicDate.format(now).replace(/^./,first=>first.toLocaleUpperCase('pt-BR'))
  const root=veterinaryRoot(ctx)
  const [agenda,doses,reforcos,work,drafts,documents]=await Promise.all([
    veterinaryToday(ctx,day),medicationCounts(ctx,+now),preventionQueue(ctx,true),
    one(db,`SELECT COUNT(CASE WHEN kind='hospital' THEN 1 END) AS stays,COUNT(CASE WHEN kind='lab' THEN 1 END) AS tests
      FROM care_cases WHERE company_id=? AND finished_at IS NULL AND kind IN ('hospital','lab')`,company.id),
    one(db,'SELECT COUNT(*) AS total FROM records WHERE company_id=? AND author_id=? AND finalized_at IS NULL',company.id,user.id),
    one(db,`SELECT COUNT(*) AS total FROM clinical_documents d JOIN pets p ON p.company_id=d.company_id AND p.id=d.pet_id AND p.client_id=d.client_id
      LEFT JOIN clinical_document_decisions a ON a.company_id=d.company_id AND a.document_id=d.id
      WHERE d.company_id=? AND d.kind<>'receita' AND d.status='issued' AND a.document_id IS NULL`,company.id)
  ])
  const blocks={
    agenda:['cobalt',agenda.total,'Meus atendimentos hoje','Ver agenda'],
    internacoes:['jade',work.stays,'Internações ativas','Ver pacientes internados'],
    medicacoes:['orange',doses.late,'Doses atrasadas',doses.soon?`${fmt.format(doses.soon)} na próxima hora`:'Ver horários'],
    prontuarios:['violet',drafts.total,'Meus rascunhos','Buscar ou criar prontuário'],
    vacinas:['rose',reforcos.total,'Reforços vencidos ou em sete dias','Ver carteiras digitais'],
    exames:['teal',work.tests,'Exames em andamento','Ver central de exames'],
    documentos:['violet',documents.total,'Termos aguardando o tutor','Abrir central de documentos']
  }
  const tiles=veterinarySections.map(([key,label,symbol,url])=>{
    const [tone,value,description,cta]=blocks[key]
    return `<a class="vet-block vet-block-${tone}" data-vet-block="${key}" href="${careRoot(ctx)+url}">
      <span class="vet-block-top"><span class="vet-block-icon">${icon(symbol)}</span>${icon('diagonal')}</span>
      <span class="vet-block-title">${label}</span>
      <span class="vet-block-status"><strong${key==='medicacoes'?' data-vet-overview-late':''}>${fmt.format(value)}</strong><span>${description}</span></span>
      <span class="vet-block-link"${key==='medicacoes'?' data-vet-overview-soon':''}>${cta}</span></a>`
  }).join('')
  const upcoming=agenda.rows.map(item=>`<li><time datetime="${item.starts_at}-03:00">${e(item.starts_at.slice(11,16))}</time>
    <div class="vet-next-patient"><a href="${patientLink(ctx,item.pet_id)}?consulta=${item.id}">${e(item.pet)}</a><span>${e(item.service)}</span></div>
    ${appointmentChip(item.status)}<a class="icon-button" aria-label="Gerenciar atendimento de ${e(item.pet)}" title="Gerenciar atendimento"
      href="${root}?aba=agenda&dia=${day}#consulta-${item.id}">${icon('chevron')}</a></li>`).join('')
  return `<header class="vet-overview-hero"><div><p class="vet-overview-date">${icon('calendar')} <time datetime="${day}">${e(dateLabel)}</time></p>
    <h1>Central veterinária</h1><p>${e(user.name)} <span aria-hidden="true">·</span> CRMV ${e(company.crmv)}</p></div>
    <form class="vet-overview-search" action="${root}" method="get"><input type="hidden" name="aba" value="prontuarios">
      <label for="vet-patient-query">Encontrar paciente</label><div><input id="vet-patient-query" name="q" type="search" maxlength="90" placeholder="Nome do pet ou tutor">
      <button type="submit" class="button" aria-label="Buscar paciente">${icon('search')}</button></div></form></header>
    <div class="vet-overview-grid"><section class="vet-blocks" aria-label="Áreas do atendimento clínico">${tiles}</section>
    <section class="vet-schedule-preview"><header><div><h2>Meus atendimentos de hoje</h2><p>${agenda.in_progress?fmt.format(agenda.in_progress)+' em atendimento':'Horário de Brasília'}</p></div>
      <span class="vet-preview-icon" aria-hidden="true">${icon('calendar')}</span></header>
      ${upcoming?`<ul>${upcoming}</ul>`:empty('calendar','Sem atendimentos vinculados','Consulte a agenda da equipe para ver os demais horários.')}
      <div class="vet-preview-links">${link('Abrir minha agenda',root+'?aba=agenda','arrow','primary')}${link('Agenda da equipe',root+'?aba=agenda&agenda=equipe','users')}</div></section></div>`
}

async function clinicalDirectory(ctx,query,vaccineOnly) {
  const {db,company}=ctx
  const root=veterinaryRoot(ctx)
  const term='%'+query.toLowerCase().replace(/[!%_]/g,x=>'!'+x)+'%'
  const pets=await all(db,`SELECT p.id,p.name,p.species,p.breed,c.name AS tutor FROM pets p
    JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id WHERE p.company_id=?
    AND (LOWER(p.name) LIKE ? ESCAPE '!' OR LOWER(c.name) LIKE ? ESCAPE '!') ORDER BY p.name,p.id LIMIT 40`,company.id,term,term)
  const find=`<form action="${root}" method="get" class="ext-patient-selector"><input type="hidden" name="aba" value="${vaccineOnly?'vacinas':'prontuarios'}">
    ${field('Nome do paciente ou tutor','q',{value:query,max:90,placeholder:'Buscar paciente ou tutor'})}${button('Buscar','search')}</form>`
  const list=pets.length?dataTable(['Paciente','Tutor',''],pets.map(p=>[
    `<strong>${e(p.name)}</strong><small>${e(p.species)}${p.breed?' · '+e(p.breed):''}</small>`,e(p.tutor),
    vaccineOnly?link('Abrir carteira de vacinação',patientLink(ctx,p.id)+'/carteira','shield'):
      `<div class="vet-actions">${link('Abrir ficha',patientLink(ctx,p.id),'paw')}${link('Novo prontuário',careRoot(ctx)+'/prontuario/'+p.id,'plus')}</div>`
  ])):empty('paw','Nenhum paciente encontrado','Pesquise pelo nome do animal ou do tutor.')
  return card(vaccineOnly?'Carteiras digitais por paciente':'Encontrar paciente e abrir prontuário',find+list)
}

async function veterinaryHospital(ctx) {
  const rows=await all(ctx.db,`SELECT h.id,h.pet_id,p.name AS pet,s.name AS bed,h.title,
    (SELECT COUNT(*) FROM medication_slots d JOIN medication_plans m ON m.company_id=d.company_id AND m.id=d.plan_id
      LEFT JOIN medication_outcomes o ON o.company_id=d.company_id AND o.slot_id=d.id
      WHERE m.company_id=h.company_id AND m.hospital_id=h.id AND m.stopped_at IS NULL AND o.slot_id IS NULL) AS doses
    FROM care_cases h JOIN pets p ON p.company_id=h.company_id AND p.id=h.pet_id
    JOIN care_spaces s ON s.company_id=h.company_id AND s.id=h.space_id
    WHERE h.company_id=? AND h.kind='hospital' AND h.finished_at IS NULL ORDER BY s.name,h.id LIMIT 80`,ctx.company.id)
  return card('Pacientes internados',rows.length?`<div class="ext-cards vet-bed-grid">${rows.map(h=>`<article class="ext-space vet-bed">
    <span>${icon('activity')} ${e(h.bed)}</span><h3>${e(h.pet)}</h3><p>${e(h.title)}</p>
    ${chip(h.doses===1?'1 dose pendente':h.doses+' doses pendentes',h.doses?'amber':'green')}
    ${link('Abrir internação',patientLink(ctx,h.pet_id)+'?internacao='+h.id,'arrow','primary')}
    ${link('Plantão do paciente',veterinaryRoot(ctx)+'/plantao/'+h.id,'clock')}</article>`).join('')}</div>`:
    empty('activity','Sem internações ativas','Os pacientes internados aparecem com seu leito e suas doses pendentes.'))+
    link('Mapa de leitos e admissões',careRoot(ctx)+'/cuidados?area=hospital','activity')+
    link('Abrir passagem de plantão',veterinaryRoot(ctx)+'/plantao','clock')
}

async function veterinaryVaccines(ctx) {
  const doses=await preventionQueue(ctx)
  const day=dateKey()
  return card('Vacinas vencidas ou nos próximos sete dias',doses.length?
    dataTable(['Paciente','Vacina','Próximo reforço'],doses.map(d=>[link(d.pet,patientLink(ctx,d.pet_id)+'/carteira','shield'),
      e(d.name),chip(displayDate(d.due_on),d.due_on<day?'rose':'amber')])):
    empty('shield','Sem reforços nesta janela','As datas registradas na carteira alimentam a fila de sete dias.'))
}

async function recentRecords(ctx) {
  const rows=await all(ctx.db,`SELECT r.id,r.pet_id,r.complaint,r.finalized_at,r.updated_at,p.name AS pet,u.name AS author FROM records r
    JOIN pets p ON p.company_id=r.company_id AND p.id=r.pet_id JOIN users u ON u.id=r.author_id
    WHERE r.company_id=? ORDER BY r.updated_at DESC,r.id DESC LIMIT 20`,ctx.company.id)
  return card('Prontuários recentes',rows.length?dataTable(['Paciente e registro','Profissional','Atualização','Situação',''],rows.map(r=>[
    `<strong>${e(r.pet)}</strong><small>${e(r.complaint)}</small>`,e(r.author),e(displayTime(r.updated_at)),
    r.finalized_at?chip('Finalizado','green'):chip('Rascunho','gray'),link('Abrir',careRoot(ctx)+'/prontuario/'+r.pet_id+'/'+r.id,'file')
  ])):empty('file','Sem prontuários registrados','Busque um paciente para abrir o primeiro registro.'))
}

export async function veterinaryPage(ctx,errors,services) {
  const {db,company,url}=ctx
  const root=veterinaryRoot(ctx)
  const query=(url.searchParams.get('q')||'').trim()
  if (query.length>90) errors.bad('Use até 90 caracteres na pesquisa.')
  const requested=url.searchParams.get('aba')
  const tab=veterinarySections.some(([key])=>key===requested&&!['exames','documentos'].includes(key))?requested:query?'prontuarios':url.searchParams.has('dia')?'agenda':'painel'
  const day=url.searchParams.get('dia')||dateKey()
  if (tab==='agenda'&&!errors.validDate(day)) errors.bad('Informe uma data válida.')
  let content
  if (tab==='agenda') content=await veterinaryAgenda(ctx,day,url.searchParams.get('agenda'),services)
  if (tab==='internacoes') content=await veterinaryHospital(ctx)
  if (tab==='medicacoes') content=`<section class="vet-anchor" id="medicacoes" data-vet-alert="${root}/alertas">
    <div data-vet-alert-content>${await veterinaryAlerts(ctx)}</div><p class="vet-live-status" data-vet-live-status role="status"></p></section>`
  if (tab==='prontuarios') content=await clinicalDirectory(ctx,query,false)+await recentRecords(ctx)
  if (tab==='vacinas') content=await veterinaryVaccines(ctx)+await clinicalDirectory(ctx,query,true)
  await audit(db,company.id,ctx.user.id,'Central veterinária consultada',company.id)
  if (tab==='painel') return shell(ctx,'Central veterinária',`<div class="vet-center">${await veterinaryOverview(ctx)}</div>`,{...assets,clinicalSection:tab})
  const label=veterinarySections.find(([key])=>key===tab)[1]
  return shell(ctx,'Central veterinária',`<div class="vet-center">
    <header class="vet-section-header"><div><a href="${root}">${icon('grid')} Central veterinária</a><h1>${label}</h1></div>
      ${tab==='prontuarios'?'':link('Encontrar paciente',root+'?aba=prontuarios','search')}</header>
    ${flash(url.searchParams.has('salvo')?'Atendimento atualizado.':'')}${content}</div>`,{...assets,clinicalSection:tab,scripts:tab==='agenda'?[...(assets.scripts||[]),agendaScript]:assets.scripts})
}

function visitLink(ctx,context) {
  const root=careRoot(ctx)
  if (context.hospital) return link('Mapa de internação',root+'/cuidados/atendimento/'+context.hospital.id,'activity')
  if (context.appointment) return link('Voltar à agenda',veterinaryRoot(ctx)+'?aba=agenda&agenda=equipe&dia='+context.appointment.starts_at.slice(0,10),'calendar')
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
    scaleControl()+
    field('Observação clínica','notes',{multiline:true,max:1700})+button('Registrar evolução','check'))}</details>`
  return card('Evolução e sinais vitais',form+list)
}

function flagPanel(ctx,pet,context,active,history) {
  const base=patientLink(ctx,pet.id)
  const display=flag=>`<li><strong>${e(flagKinds[flag.kind])} · ${e(flag.title)}</strong><span>${e(flag.author)} · CRMV ${e(flag.crmv)}</span>
    ${flag.details?`<p>${e(flag.details)}</p>`:''}
    ${flag.resolved_at?`<p>Encerrado em ${e(displayTime(flag.resolved_at))} · ${e(flag.resolution)}</p>`:
      `<details><summary>Encerrar alerta</summary>${startForm(ctx,base+'/alerta/'+flag.id+'/encerrar',
        hiddenVisit(context)+field('Motivo do encerramento','reason',{required:true,max:600,multiline:true})+button('Encerrar alerta','check'))}</details>`}</li>`
  const form=`<details class="vet-form"><summary>Adicionar alerta clínico</summary>${startForm(ctx,base+'/alerta',
    hiddenVisit(context)+field('Tipo de alerta','kind',{required:true,choices:options(flagKinds)})+field('Identificação','title',{max:100,required:true})+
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

async function patientVaccines(ctx,pet) {
  const vaccines=await vaccineDoses(ctx,pet)
  const path=patientLink(ctx,pet.id)+'/carteira'
  const list=vaccineBlocks(vaccines,{photoPath:id=>path+'/rotulo/'+id})
  return card('Carteira de vacinação digital',`<div class="vet-actions vet-card-actions">${link('Abrir carteira digital',path,'shield','primary')}
    ${link('Registrar aplicação',path+'?registrar#registrar-vacina','plus')}</div>`+list)
}

async function patientRecords(ctx,pet,context) {
  const params=[ctx.company.id,pet.id]
  const [records,services,timeline]=await Promise.all([
    all(ctx.db,`SELECT r.id,r.complaint,r.created_at,r.finalized_at,u.name AS author FROM records r JOIN users u ON u.id=r.author_id
      WHERE r.company_id=? AND r.pet_id=? ORDER BY r.id DESC LIMIT 30`,...params),
    all(ctx.db,`SELECT id,title,outcome,created_at FROM care_cases WHERE company_id=? AND pet_id=? AND kind IN ('lab','hospital')
      ORDER BY id DESC LIMIT 25`,...params),
    context.appointment?veterinaryVisitTimeline(ctx,context.appointment):''
  ])
  const root=careRoot(ctx)
  return card('Fotos e evolução visual',link('Comparar fotos do paciente',root+'/mobilidade/fotos/'+pet.id,'file'))+
    card('Prontuários',records.length?dataTable(['Data','Queixa','Profissional','Status',''],records.map(row=>[
    e(displayTime(row.created_at)),e(row.complaint),e(row.author),row.finalized_at?chip('Finalizado','green'):chip('Rascunho','gray'),
    link('Abrir',root+'/prontuario/'+pet.id+'/'+row.id,'file')
  ])):empty('file','Sem prontuários','Abra um registro para documentar um atendimento.'))+
    (services.length?card('Exames e internações',dataTable(['Data','Atendimento','Situação',''],services.map(row=>[
      e(displayTime(row.created_at)),e(row.title),row.outcome?chip(row.outcome==='completed'?'Encerrado':'Cancelado','gray'):chip('Em andamento','blue'),
      link('Abrir',root+'/cuidados/atendimento/'+row.id,'arrow')
    ]))):'')+timeline
}

async function patientEvolution(ctx,pet,context,weights) {
  const vitals=await all(ctx.db,`SELECT o.*,u.name AS author FROM clinical_observations o JOIN users u ON u.id=o.author_id
    WHERE o.company_id=? AND o.pet_id=? ORDER BY o.observed_at DESC,o.id DESC LIMIT 70`,ctx.company.id,pet.id)
  const current=vitals.find(item=>[item.temp_tenths,item.heart_rate,item.respiratory_rate,item.oxygen_pct].some(value=>value!==null))
  const currentMeasures=current?[
    ['Temperatura',current.temp_tenths,'°C',10],['Frequência cardíaca',current.heart_rate,'bpm',1],
    ['Frequência respiratória',current.respiratory_rate,'rpm',1],['Saturação',current.oxygen_pct,'%',1]
  ].filter(([,value])=>value!==null):[]
  const recentVitals=currentMeasures.length?`<section aria-label="Últimas medidas registradas" class="vet-current">
    <p>Última aferição · ${e(displayTime(current.observed_at))}</p><dl class="vet-readings">${currentMeasures.map(([name,value,unit,divisor])=>
      `<div><dt>${name}</dt><dd>${fmt.format(value/divisor)} ${unit}</dd></div>`).join('')}</dl></section>`:''
  const weighCard=weights.length?card('Histórico recente de peso',dataTable(['Data','Peso'],weights.map(w=>[displayDate(w.measured_on),fmt.format(w.grams/1000)+' kg']))):''
  return recentVitals+observations(ctx,pet,context,vitals)+weighCard
}

export async function veterinaryPatientPage(ctx,id,errors) {
  const {db,company,user,url}=ctx
  const pet=await clinicalPet(ctx,id,errors)
  const context=await visitContext(ctx,id,{appointment:url.searchParams.get('consulta'),hospital:url.searchParams.get('internacao')},errors)
  const tab=patientTabs.find(([key])=>key===url.searchParams.get('aba'))?.[0]||'evolucao'
  const params=[company.id,id]
  const weights=await all(db,'SELECT grams,measured_on FROM patient_weights WHERE company_id=? AND pet_id=? ORDER BY measured_on DESC,id DESC LIMIT ?',...params,tab==='evolucao'?14:1)
  const activeAlerts=await one(db,'SELECT COUNT(*) AS total FROM clinical_flags WHERE company_id=? AND pet_id=? AND resolved_at IS NULL',...params)
  let content
  if (tab==='alertas') {
    const flags=await all(db,`SELECT f.*,u.name AS author FROM clinical_flags f JOIN users u ON u.id=f.author_id
      WHERE f.company_id=? AND f.pet_id=? ORDER BY CASE WHEN f.resolved_at IS NULL THEN 0 ELSE 1 END,f.id DESC LIMIT 100`,...params)
    content=flagPanel(ctx,pet,context,flags.filter(flag=>!flag.resolved_at),flags.filter(flag=>flag.resolved_at))
  } else if (tab==='medicacoes') {
    const plans=await all(db,`SELECT p.*, (SELECT MIN(s.scheduled_at) FROM medication_slots s LEFT JOIN medication_outcomes o ON o.company_id=s.company_id AND o.slot_id=s.id
      WHERE s.company_id=p.company_id AND s.plan_id=p.id AND o.slot_id IS NULL) AS next_at FROM medication_plans p
      WHERE p.company_id=? AND p.pet_id=? ORDER BY CASE WHEN p.stopped_at IS NULL THEN 0 ELSE 1 END,p.id DESC LIMIT 80`,...params)
    content=plansPanel(ctx,pet,context,plans)
  } else if (tab==='anamnese') content=await clinicalAnamnesis(ctx,pet)
  else if (tab==='vacinas') content=await patientVaccines(ctx,pet)
  else if (tab==='prontuarios') content=await patientRecords(ctx,pet,context)
  else content=await patientEvolution(ctx,pet,context,weights)
  await audit(db,company.id,user.id,'Ficha veterinária consultada',id)
  const base=patientLink(ctx,id)
  const update=weights[0]
  const nav=`<nav class="vet-patient-tabs" id="abas-ficha" aria-label="Abas da ficha veterinária">${patientTabs.map(([key,label,symbol])=>
    `<a data-patient-tab="${key}" href="${e(base+contextSearch(context,key))}#abas-ficha"${key===tab?' aria-current="page"':''}>
    ${icon(symbol)} ${label}${key==='alertas'&&activeAlerts.total?` <span class="vet-tab-count" aria-label="${activeAlerts.total} alertas ativos">${activeAlerts.total}</span>`:''}</a>`).join('')}</nav>`
  return shell(ctx,'Ficha veterinária',`<div class="vet-center">
    <header class="vet-hero"><div><span class="vet-hero-tag">${icon('paw')} ${e(contextTitle(context))}</span>
      <h1>${e(pet.name)}</h1><p>${e([pet.species,pet.breed,pet.tutor,pet.birth_date&&'Nascimento '+displayDate(pet.birth_date)].filter(Boolean).join(' · '))}</p>
      ${update?`<p>Último peso · ${fmt.format(update.grams/1000)} kg em ${displayDate(update.measured_on)}</p>`:''}</div>
      <div class="vet-actions">${link('Central veterinária',veterinaryRoot(ctx),'activity')}${visitLink(ctx,context)}
      ${context.hospital||context.appointment?link('Ficha geral',base+contextSearch({},tab),'paw'):''}
      ${link('Carteira de vacinação',base+'/carteira','shield','primary')}
      ${link('Receitas e termos',base+'/documentos','file')}
      ${context.hospital?issueTag(ctx,'case',context.hospital.id):context.appointment?issueTag(ctx,'appointment',context.appointment.id):''}
      ${link('Novo prontuário',careRoot(ctx)+'/prontuario/'+id+contextSearch(context),'file')}</div></header>
    ${nav}${nowMessage(ctx)}<section class="vet-patient-panel" id="${tab}" aria-label="${patientTabs.find(([key])=>key===tab)[1]}">${content}</section></div>`,
    {...assets,styles:tab==='anamnese'?[...assets.styles,'/assets/anamnesis.css']:tab==='vacinas'?[...assets.styles,...vaccinationStyles]:
      tab==='evolucao'?[...assets.styles,...visitAssets.styles]:assets.styles,
      scripts:tab==='vacinas'?vaccinationScripts:tab==='evolucao'?visitAssets.scripts:assets.scripts,
      clinicalSection:context.hospital?'internacoes':context.appointment?'agenda':'prontuarios'})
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
  const returnUrl=patientLink(ctx,pet.id)+contextSearch(context,'medicacoes')+'#abas-ficha'
  const now=Date.now()
  await audit(db,company.id,user.id,'Plano de medicação consultado',plan.id)
  const table=dataTable(['Horário prescrito','Situação','Registro',''],rows.map(row=>[
    e(displayTime(row.scheduled_at)),doseStatus(row,now),row.occurred_at?`<strong>${e(displayTime(row.occurred_at))}</strong><small>${e(row.recorder)} · CRMV ${e(row.recorded_crmv)}</small>`:'—',
    !row.stopped_at&&!row.outcome?link('Registrar',base+'?dose='+row.id+'#dose','check'):row.notes?link('Ver observação',base+'?dose='+row.id+'#dose','file'):'—'
  ]))
  const bedside=careRoot(ctx)+'/mobilidade/leito/'+plan.id
  const dose=selected?wrap('dose',card('Horário de '+displayTime(selected.scheduled_at),doseStatus(selected,now)+
    (plan.setting==='hospital'&&!selected.outcome&&!context.hospital?.finished_at?link('Conferir à beira do leito',bedside+'/'+selected.id,'barcode'):'')+
    (selected.outcome||plan.stopped_at?(selected.notes?`<p>${e(selected.notes)}</p>`:''):
      startForm(ctx,base+'/dose/'+selected.id,field('Registro','outcome',{required:true,choices:[['given',plan.setting==='home'?'Administração informada pelo tutor':'Administrada'],['omitted','Não administrada']]})+
      field('Horário do ocorrido (Brasília)','occurred_at',{type:'datetime-local',value:clinicalLocal(),required:true})+
      field(plan.setting==='home'?'Informe como o tutor confirmou ou o motivo da não administração':'Observação ou motivo da não administração','notes',{multiline:true,max:1000,required:plan.setting==='home'})+
      button('Concluir registro','check'))))):''
  const stop=!plan.stopped_at&&rows.some(row=>!row.outcome)?`<details class="vet-form"><summary>Suspender horários pendentes</summary>${startForm(ctx,base+'/suspender',
    field('Motivo da suspensão','reason',{max:600,required:true,multiline:true})+button('Confirmar suspensão','shield'))}</details>`:''
  return shell(ctx,'Plano de medicação',headline(plan.name,pet.name+' · '+settings[plan.setting],`<div class="vet-actions">${link('Ficha veterinária',returnUrl,'paw')}
    ${plan.setting==='hospital'?link('Lotes e conferência',bedside,'barcode'):''}</div>`)+nowMessage(ctx)+
    card('Programação prescrita',`<dl class="vet-readings"><div><dt>Dose registrada</dt><dd>${e(plan.dose)}</dd></div><div><dt>Via</dt><dd>${e(routes[plan.administration_route])}</dd></div>
      <div><dt>Categoria</dt><dd>${e(categories[plan.category])}</dd></div><div><dt>Profissional</dt><dd>${e(plan.author)} · CRMV ${e(plan.crmv)}</dd></div></dl>
      ${plan.instructions?`<p class="vet-notes">${e(plan.instructions)}</p>`:''}
      ${plan.stopped_at?`<p>${chip('Suspenso','gray')} ${e(displayTime(plan.stopped_at))} · ${e(plan.stop_reason)}</p>`:''}`)+dose+
    card('Horários e administrações',table+stop),{...assets,clinicalSection:'medicacoes'})
}
