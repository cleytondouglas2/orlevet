import { all, one } from './db.js'
import { appointmentChip, button, card, chip, csrf, dataTable, dateTime, e, empty, field, flash, headline, icon, link, shell } from './view.js'

export const kinds = ['Clínica veterinária','Hospital veterinário','Pet shop','Banho e tosa','Hotel e creche','Atendimento domiciliar','Outro']
export const species = ['Canina','Felina','Ave','Equina','Roedor','Réptil','Outra']
export const services = ['Consulta','Retorno','Vacinação','Exame','Cirurgia','Banho e tosa','Hospedagem','Atendimento domiciliar']
const choices = items => items.map(item=>[item,item])
const companyPath = ctx => `${ctx.base}/empresa/${ctx.company.slug}`
const labels = {owner:'Administrador da empresa',staff:'Equipe',tutor:'Tutor'}
const ptDate = (d, options) => new Intl.DateTimeFormat('pt-BR', {timeZone:'America/Sao_Paulo', ...options}).format(d)
export const dayKey = (d = new Date()) => new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Sao_Paulo'}).format(d)
export function siteStatus(company) {
  if (company.published_at) return chip(company.submitted_at?'Publicado · revisão pendente':'Publicado','green')
  return company.submitted_at ? chip('Em análise','amber') : chip('Rascunho','gray')
}

export async function dashboard(ctx) {
  const {company:{id,name},db,user} = ctx
  const root = companyPath(ctx)
  const today = dayKey()
  const now = new Date()
  const hour = Number(ptDate(now, {hour:'2-digit',hourCycle:'h23'}))
  const greeting = hour<12?'Bom dia':hour<18?'Boa tarde':'Boa noite'
  const appointments = await all(db, `SELECT a.*, p.name AS pet, c.name AS client FROM appointments a
    JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id
    JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id
    WHERE a.company_id=? AND a.starts_at>=? AND a.starts_at<? ORDER BY a.starts_at`, id, today+'T00:00', today+'T24:00')
  const totals = await one(db,`SELECT (SELECT count(*) FROM clients WHERE company_id=?) AS clients,
    (SELECT count(*) FROM pets WHERE company_id=?) AS pets`,id,id)
  const metrics = [
    ['Agendamentos do dia',appointments.length,'calendar','lilac','Agenda de hoje',root+'/agenda'],
    ['Tutores cadastrados',totals.clients,'users','mint','Base de clientes',root+'/tutores'],
    ['Pacientes registrados',totals.pets,'paw','peach','Cadastro de animais',root+'/pacientes'],
    ['Atendimentos concluídos',appointments.filter(x=>x.status==='Concluído').length,'check','blue','Concluídos hoje',root+'/agenda']
  ]
  const days = Array.from({length:7},(_,i)=> {
    const date = new Date(now.getTime() - (6-i)*86400000)
    return {key:dayKey(date),label:ptDate(date,{weekday:'short'}).replace('.',''), total:0,done:0}
  })
  for (const row of await all(db,`SELECT substr(starts_at,1,10) AS day, count(*) AS total,
    sum(CASE WHEN status='Concluído' THEN 1 ELSE 0 END) AS done FROM appointments WHERE company_id=? AND starts_at>=? AND starts_at<?
    GROUP BY day`,id,days[0].key+'T00:00',today+'T24:00')) {
    Object.assign(days.find(item=>item.key===row.day),row)
  }
  const max = Math.max(4, ...days.map(d=>d.total))
  const bars = days.map(d=>`<div class="bar-group"><div class="bar-pair" title="${e(d.key)} · ${d.total} agendados, ${d.done} concluídos">
    <div class="bar total" style="--bar:${d.total/max*100}%"></div><div class="bar completed" style="--bar:${d.done/max*100}%"></div></div><small>${e(d.label)}</small></div>`).join('')
  const rows = appointments.slice(0,6).map(a=>`<a class="day-row" href="${root}/agenda?dia=${today}"><span class="time">${e(a.starts_at.slice(11,16))}</span><span class="row-avatar">${icon('paw')}</span><div><strong>${e(a.pet)}</strong><small>${e(a.service)} · ${e(a.client)}</small></div>${appointmentChip(a.status)}</a>`).join('')
  return shell(ctx,'Visão geral',`
  <div class="page-heading"><div><h1>Visão geral</h1><p>Acompanhe a operação da sua empresa em um só lugar.</p></div><span class="calendar-date">${icon('calendar')}${e(ptDate(now,{day:'numeric',month:'long',year:'numeric'}))}</span></div>
  <section class="welcome"><div class="welcome-copy"><span class="welcome-label">${icon('spark')} ${e(name)}</span><h2>${greeting}, ${e(user.name.split(' ')[0])}!</h2><p>Veja como está a rotina da sua equipe e organize os próximos atendimentos.</p>
    ${link('Abrir agenda',root+'/agenda','arrow','primary')}</div><div class="welcome-photo" role="img" aria-label="Cão olhando para a câmera"></div><div class="ripple"></div></section>
  <section aria-label="Indicadores" class="metrics">${metrics.map(([label,value,symbol,color,note,path])=>`<a href="${path}" class="card metric"><div class="metric-top"><span class="tile ${color}">${icon(symbol)}</span>${icon('diagonal')}</div><p>${e(label)}</p><strong>${value}</strong><small>${e(note)}</small></a>`).join('')}</section>
  <div class="dashboard-grid"><section class="card dashboard-card"><div class="card-heading"><div><h2>Atividade da agenda</h2><p>Volume de atendimentos por dia</p></div><span class="range">Últimos 7 dias</span></div>
    <div class="legend"><span><i></i> Agendamentos</span><span><i></i> Concluídos</span></div>
    <div class="chart" role="img" aria-label="${e(days.map(d=>d.key+': '+d.total+' agendados, '+d.done+' concluídos').join('; '))}"><div class="grid-lines"></div>${bars}</div></section>
    <section class="card dashboard-card"><div class="card-heading"><div><h2>Agenda de hoje</h2><p>${appointments.length} registro(s) para hoje</p></div><a class="text-link" href="${root}/agenda">Ver agenda ${icon('arrow')}</a></div>
    ${rows || empty('calendar','Agenda livre','Os agendamentos de hoje aparecem aqui.')}</section>
  </div>`)
}

export async function admin(ctx) {
  const companies = await all(ctx.db,'SELECT id,name,slug,kind,submitted_at,published_at FROM companies ORDER BY id DESC')
  return shell(ctx,'Empresas',headline('Empresas','Cadastre novos espaços e gerencie a publicação dos sites.') +
    `<div class="admin-summary"><article class="card"><span class="tile lilac">${icon('building')}</span><strong>${companies.length}</strong><p>Empresas cadastradas</p></article>
    <article class="card"><span class="tile peach">${icon('clock')}</span><strong>${companies.filter(c=>c.submitted_at).length}</strong><p>Aguardando revisão</p></article>
    <article class="card"><span class="tile mint">${icon('globe')}</span><strong>${companies.filter(c=>c.published_at).length}</strong><p>Sites publicados</p></article></div>
    <div class="form-grid">${card('Empresas cadastradas',companies.length ? dataTable(['Empresa','Categoria','Site',''],companies.map(c=>[
      `<strong>${e(c.name)}</strong><small>/site/${e(c.slug)}</small>`,e(c.kind),siteStatus(c),link('Gerenciar',ctx.base+'/admin/'+c.slug,'chevron')
    ])):empty('building','Nenhuma empresa cadastrada','Cadastre a primeira empresa para configurar seu espaço.'))}
    ${card('Nova empresa', `<form method="post" class="stack">${csrf(ctx)}
    ${field('Nome da empresa','name',{required:true,max:90,placeholder:'Ex.: Clínica Patas & Cia'})}
    ${field('Endereço do site','slug',{required:true,max:48,placeholder:'ex.: clinica-patas'})}
    ${field('Segmento','kind',{required:true,choices:choices(kinds)})}
    ${field('Nome do responsável','owner_name',{required:true,max:90})}
    ${field('E-mail do responsável','email',{type:'email',required:true,max:254})}
    ${button('Cadastrar empresa')}</form>`, 'Gere um convite individual para o responsável configurar o espaço.')}</div>`)
}

export function adminCompany(ctx, company, invite = '') {
  const root = ctx.base+'/admin/'+company.slug
  const requested = Boolean(company.submitted_at)
  return shell(ctx,'Gerenciar empresa',headline(company.name,company.kind,link('Voltar às empresas',ctx.base+'/admin','building')) +
    (invite ? invitation(invite) : '') +
    `<div class="form-grid">${card('Publicação do site',`<div class="stack">${siteStatus(company)}
    ${requested?link('Revisar rascunho',root+'/revisar','diagonal'):''}
    ${company.published_at?link('Acessar site publicado',ctx.base+'/site/'+company.slug,'diagonal'):''}
    ${requested?`<form class="stack" method="post" action="${root}/publicar">${csrf(ctx)}
    <input type="hidden" name="revision" value="${company.submitted_at}">${button('Liberar site','check')}</form>`:''}
    ${company.published_at?`<form method="post" action="${root}/retirar">${csrf(ctx)}<button class="button secondary">Retirar site do ar</button></form>`:''}
    ${!requested&&!company.published_at?'<p>O site fica disponível para liberação quando a empresa envia o rascunho para análise.</p>':''}</div>`)}
    ${card('Configurações da empresa',`<form method="post" action="${root}/configurar" class="stack">${csrf(ctx)}
    ${field('Nome','name',{value:company.name,required:true,max:90})}
    ${field('Segmento','kind',{value:company.kind,required:true,choices:choices(kinds)})}
    ${button('Salvar configurações','check')}</form>`)}</div>`)
}

export function brandSettings(ctx, message) {
  const {company,base} = ctx
  const root = companyPath(ctx)
  return shell(ctx,'Site e identidade',headline('Site e identidade','Personalize a marca da sua empresa e prepare seu site institucional.') + flash(message) +
    `<div class="form-grid">${card('Personalização',`<form class="stack" method="post" data-logo-form>${csrf(ctx)}
    <div class="logo-field"><div id="logo-preview">${company.logo?`<img src="${root}/logo" alt="Logomarca da empresa">`:icon('paw')}</div><div><label for="logo-file">Logomarca da empresa</label><input type="file" id="logo-file" accept="image/png,image/jpeg,image/webp"><small>PNG, JPG ou WebP, até 5 MB.</small></div></div>
    <input type="hidden" name="logo" id="logo-data">
    ${company.logo?'<label class="check-field"><input type="checkbox" name="remove_logo" value="1"> Remover logomarca atual</label>':''}
    ${field('Cor da marca','color',{type:'color',value:company.color,required:true})}
    ${field('Título do site','headline',{value:company.headline,max:100,placeholder:'Ex.: Cuidado próximo em cada fase da vida'})}
    ${field('Sobre a empresa','description',{value:company.description,multiline:true,max:1200})}
    ${field('Serviços, um por linha','services',{value:company.services,multiline:true,max:1000})}
    ${field('Telefone','phone',{value:company.phone,type:'tel',max:25})}
    ${field('Endereço','address',{value:company.address,max:200})}
    ${button('Salvar rascunho','check')}</form>`)}
    ${card('Publicação',`<div class="stack">${siteStatus(company)}
    <p>Salve as alterações e envie o rascunho para o superadministrador. Cada nova versão passa por revisão antes de entrar no ar.</p>
    ${link('Visualizar rascunho',root+'/rascunho','diagonal')}
    <form method="post" action="${root}/enviar">${csrf(ctx)}${button('Enviar para análise','arrow')}</form>
    ${company.published_at?link('Abrir site publicado',base+'/site/'+company.slug,'diagonal'):''}</div>`)}</div>`)
}
export function invitation(url) {
  return `<div class="notice good" role="status"><strong>Convite individual criado</strong><p>Compartilhe este link diretamente com o responsável. O convite tem uso único e expira em 48 horas.</p><input class="invite" readonly aria-label="Link do convite" value="${e(url)}"></div>`
}
export async function team(ctx, invite = '', message = '') {
  const {company,db} = ctx
  const members = await all(db,`SELECT u.id,u.name,u.email,m.role,v.crmv,sr.user_id AS reviewer_id FROM members m JOIN users u ON u.id=m.user_id
    LEFT JOIN veterinarians v ON v.company_id=m.company_id AND v.user_id=m.user_id
    LEFT JOIN sales_reviewers sr ON sr.company_id=m.company_id AND sr.user_id=m.user_id
    WHERE m.company_id=? ORDER BY u.name`,company.id)
  return shell(ctx,'Equipe e acessos',headline('Equipe e acessos','Gerencie os perfis que podem acessar este espaço.') + flash(message) + (invite ? invitation(invite) : '') +
    `<div class="form-grid">${card('Pessoas com acesso',dataTable(['Pessoa','E-mail','Perfil','CRMV','Retaguarda'],members.map(m=>[
      e(m.name),e(m.email),e(labels[m.role]),e(m.crmv||'—'),
      m.role==='staff'? `<form method="post" action="${companyPath(ctx)}/equipe/retaguarda">${csrf(ctx)}
        <input type="hidden" name="member" value="${m.id}">
        <button class="button secondary" name="access" value="${m.reviewer_id?'revoke':'grant'}">${m.reviewer_id?'Revogar acesso':'Autorizar acesso'}</button>
      </form>`:m.role==='owner'?'Administrador':'—'
    ])))}${card('Adicionar profissional',`
    <form method="post" class="stack">${csrf(ctx)}
    ${field('Nome','name',{required:true,max:90})}
    ${field('E-mail','email',{required:true,type:'email',max:254})}
    ${field('Perfil','role',{required:true,choices:[['owner',labels.owner],['staff',labels.staff]]})}
    ${field('CRMV · UF e número (opcional)','crmv',{max:24,placeholder:'SP-12345'})}
    ${button('Adicionar à equipe')}</form>`)}</div>`)
}

export async function clients(ctx, {invite='', message='', selected} = {}) {
  const {company,db} = ctx
  const root = companyPath(ctx)
  const list = await all(db,`SELECT c.*, count(p.id) AS pets, EXISTS(
    SELECT 1 FROM client_accounts ca WHERE ca.company_id=c.company_id AND ca.client_id=c.id) AS linked
    FROM clients c LEFT JOIN pets p ON p.company_id=c.company_id AND p.client_id=c.id
    WHERE c.company_id=? GROUP BY c.id ORDER BY c.name`,company.id)
  const rows = list.map(c=>[
    `<strong>${e(c.name)}</strong><small>${e(c.email || 'E-mail pendente')}</small>`,e(c.phone || '—'), c.pets,
    ctx.company.role==='owner' && c.email && !c.linked
      ? `<form method="post" action="${root}/tutores/${c.id}/convidar">${csrf(ctx)}<button class="button secondary">Liberar portal</button></form>`
      : c.linked ? chip('Portal liberado','green') : '—',
    `<a class="text-link" href="${root}/tutores?editar=${c.id}">Editar</a>`
  ])
  return shell(ctx,'Tutores',headline('Tutores','Gerencie os responsáveis pelos pacientes cadastrados.') + flash(message) + (invite?invitation(invite):'') +
    `<div class="form-grid">${card('Tutores cadastrados',rows.length?dataTable(['Tutor','Telefone','Pets','Portal',''],rows):empty('users','Nenhum tutor','Cadastre um tutor para vincular os animais ao responsável.'))}
    ${card(selected?'Editar tutor':'Cadastrar tutor',`<form method="post" class="stack" action="${root}/tutores${selected?'/'+selected.id:''}">${csrf(ctx)}
    ${field('Nome completo ou razão social','name',{required:true,max:90,value:selected?.name})}
    ${field('E-mail','email',{type:'email',max:254,value:selected?.email})}
    ${field('Telefone','phone',{type:'tel',max:25,value:selected?.phone})}
    ${field('CPF ou CNPJ','document',{max:18,value:selected?.document})}
    <label class="check-field"><input type="checkbox" name="consent" value="1" ${selected?.consent?'checked':''}> Consentimento para comunicação registrado</label>
    ${button(selected?'Salvar tutor':'Cadastrar tutor',selected?'check':'plus')}</form>`)}</div>`)
}
export async function pets(ctx, message='', selected) {
  const {company,db} = ctx
  const root = companyPath(ctx)
  const list = await all(db,`SELECT p.*,c.name AS client FROM pets p JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id WHERE p.company_id=? ORDER BY p.name`,company.id)
  const tutors = await all(db,'SELECT id,name FROM clients WHERE company_id=? ORDER BY name',company.id)
  return shell(ctx,'Pacientes',headline('Pacientes','Cadastre os animais e identifique seus responsáveis.') + flash(message) +
    `<div class="form-grid">${card('Animais cadastrados',list.length?dataTable(['Paciente','Espécie','Raça','Tutor','Nasc.',''],list.map(p=>[
      `<strong>${e(p.name)}</strong>`,e(p.species),e(p.breed||'—'),e(p.client),e(p.birth_date?p.birth_date.split('-').reverse().join('/'):'—'),
      `<a class="text-link" href="${root}/pacientes?editar=${p.id}">Editar</a>${company.crmv?` · <a class="text-link" href="${root}/prontuario/${p.id}">Prontuário</a>`:''}`
    ])):empty('paw','Nenhum paciente','Os animais cadastrados aparecem aqui.'))}
    ${card(selected?'Editar paciente':'Cadastrar paciente',tutors.length?`<form class="stack" method="post" action="${root}/pacientes${selected?'/'+selected.id:''}">
      ${csrf(ctx)}${field('Nome','name',{required:true,max:90,value:selected?.name})}
      ${selected?'':field('Tutor','client',{required:true,choices:tutors.map(t=>[t.id,t.name])})}
      ${field('Espécie','species',{required:true,choices:choices(species),value:selected?.species})}
      ${field('Raça','breed',{max:70,value:selected?.breed})}${field('Data de nascimento','birth_date',{type:'date',value:selected?.birth_date})}
      ${button(selected?'Salvar paciente':'Cadastrar paciente',selected?'check':'plus')}</form>`:link('Cadastrar tutor primeiro',root+'/tutores','users'))}</div>
    ${selected && company.role==='owner' && tutors.length>1?card('Transferir responsabilidade',`<form class="stack" method="post" action="${root}/pacientes/${selected.id}/transferir">
      ${csrf(ctx)}${field('Novo tutor','client',{required:true,choices:tutors.filter(t=>t.id!==selected.client_id).map(t=>[t.id,t.name])})}
      ${field('Motivo ou referência ao documento','reason',{required:true,max:500,multiline:true})}
      ${button('Registrar transferência','arrow')}</form>`):''}`)
}

export const transitions = {
  Agendado:['Em atendimento','Cancelado','Faltou'],
  'Em atendimento':['Concluído','Cancelado'],
  Concluído:[], Cancelado:[], Faltou:[]
}
export async function agenda(ctx, day, message='') {
  const {company,db} = ctx
  const root = companyPath(ctx)
  const list = await all(db,`SELECT a.*,p.name AS pet FROM appointments a JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id
    WHERE a.company_id=? AND a.starts_at>=? AND a.starts_at<? ORDER BY a.starts_at`,company.id,day+'T00:00',day+'T24:00')
  const animals = await all(db,'SELECT id,name FROM pets WHERE company_id=? ORDER BY name',company.id)
  return shell(ctx,'Agenda',headline('Agenda','Organize os atendimentos e acompanhe o status dos pacientes.') + flash(message) +
    `<div class="form-grid">${card('Atendimentos',`<form class="date-filter" method="get">${field('Selecionar dia','dia',{type:'date',value:day,required:true})}<button class="button secondary">Consultar</button></form>` +
    (list.length?dataTable(['Horário','Paciente','Serviço','Profissional','Status',''],list.map(a=>[
    `<strong>${e(a.starts_at.slice(11))}</strong>`,e(a.pet),e(a.service),e(a.professional),appointmentChip(a.status),
    transitions[a.status].length?`<form class="inline" method="post" action="${root}/agenda/${a.id}">
    ${csrf(ctx)}<label class="sr-only" for="status-${a.id}">Novo status para ${e(a.pet)}</label>
    <select id="status-${a.id}" name="status" required><option value="">Alterar status</option>${transitions[a.status].map(s=>`<option>${e(s)}</option>`).join('')}</select><button class="icon-button" title="Salvar status" aria-label="Salvar status">${icon('check')}</button></form>`:'—'
    ])):empty('calendar','Nenhum atendimento no dia','Selecione outra data ou agende um novo atendimento.')))}
    ${card('Novo agendamento',animals.length?`<form class="stack" method="post">${csrf(ctx)}
    ${field('Paciente','pet',{required:true,choices:animals.map(p=>[p.id,p.name])})}
    ${field('Serviço','service',{required:true,choices:choices(services)})}
    ${field('Profissional','professional',{required:true,max:90})}
    ${field('Data e horário de Brasília','starts_at',{type:'datetime-local',required:true,value:day+'T09:00'})}
    ${button('Agendar atendimento','calendar')}</form>`:link('Cadastrar paciente primeiro',root+'/pacientes','paw'))}</div>`)
}

export async function tutorPortal(ctx) {
  const {db,company,user} = ctx
  const pets = await all(db,`SELECT p.* FROM pets p JOIN client_accounts a ON a.company_id=p.company_id AND a.client_id=p.client_id
    WHERE p.company_id=? AND a.user_id=? ORDER BY p.name`,company.id,user.id)
  const appointments = await all(db,`SELECT x.*,p.name AS pet FROM appointments x
    JOIN pets p ON p.company_id=x.company_id AND p.id=x.pet_id
    JOIN client_accounts a ON a.company_id=p.company_id AND a.client_id=p.client_id
    WHERE a.company_id=? AND a.user_id=? AND x.booked_client_id=a.client_id ORDER BY x.starts_at DESC LIMIT 30`,company.id,user.id)
  return shell(ctx,'Meus animais',headline('Meus animais','Acompanhe seus animais e os atendimentos cadastrados pela empresa.') +
    `<div class="pet-cards">${pets.map(p=>`<article class="card section"><span class="tile lilac">${icon('paw')}</span><h2>${e(p.name)}</h2><p>${e(p.species)}${p.breed?' · '+e(p.breed):''}</p></article>`).join('')}</div>` +
    card('Atendimentos',appointments.length?dataTable(['Animal','Serviço','Horário','Status'],appointments.map(a=>[
      e(a.pet),e(a.service),e(dateTime(a.starts_at)),appointmentChip(a.status)
    ])):empty('calendar','Sem atendimentos','Os atendimentos dos seus animais aparecem aqui.')))
}

export async function spaces(ctx) {
  const memberships = await all(ctx.db,`SELECT c.name,c.slug,c.kind,m.role FROM members m JOIN companies c ON c.id=m.company_id
    WHERE m.user_id=? ORDER BY c.name`,ctx.user.id)
  return shell(ctx,'Meus espaços',headline('Meus espaços','Escolha uma empresa para entrar com o perfil vinculado à sua conta.') +
    (ctx.user.superadmin?card('Administração da plataforma',link('Gerenciar empresas',ctx.base+'/admin','shield')):'') +
    (memberships.length?`<div class="pet-cards">${memberships.map(m=>card(m.name,`<p>${e(m.kind)} · ${e(labels[m.role])}</p>${link('Acessar',ctx.base+'/empresa/'+m.slug)}`)).join('')}</div>`:empty('building','Nenhuma empresa vinculada','O responsável pela empresa pode liberar o acesso para seu e-mail.')))
}
export async function auditPage(ctx) {
  const events = await all(ctx.db,`SELECT a.*, u.name AS actor, c.name AS company FROM audit a
    JOIN users u ON a.user_id=u.id LEFT JOIN companies c ON a.company_id=c.id ORDER BY a.id DESC LIMIT 100`)
  return shell(ctx,'Auditoria',headline('Auditoria','Consulte as 100 atividades administrativas e operacionais mais recentes.') +
    card('Atividades registradas',events.length?dataTable(['Data','Responsável','Empresa','Ação','Referência'],events.map(a=>[
      e(ptDate(a.created_at,{dateStyle:'short',timeStyle:'short'})),e(a.actor),e(a.company||'Plataforma'),e(a.action),e(a.target)
    ])):empty('shield','Sem atividades','Os eventos auditados aparecem aqui.')))
}

export function help(ctx) {
  return shell(ctx,'Ajuda', headline('Central de ajuda','Encontre o caminho para as tarefas do dia a dia.') + card('Primeiros passos',`
    <div class="help-list"><details><summary>Como publicar o site da empresa?</summary><p>Em Site e identidade, configure a cor, envie a logomarca, preencha o conteúdo e salve o rascunho. Depois, envie para análise. A liberação é feita no painel de superadmin.</p></details>
    <details><summary>Como iniciar a operação?</summary><p>Cadastre um tutor e um paciente. Depois, vá em Agenda para marcar o atendimento e atualizar o andamento.</p></details>
    <details><summary>Como liberar o portal do tutor?</summary><p>O administrador da empresa pode liberar o acesso na lista de tutores. Copie o convite e envie diretamente ao responsável.</p></details></div>`))
}
