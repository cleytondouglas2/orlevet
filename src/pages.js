import {agendaFields,agendaScript,returnConfig,returnLimit} from './agenda-detail.js'
import { breedField, breedScript } from './pet-breeds.js'
import { pixServer } from './argus-pay.js'
import { clinicalModule, localDate, plans, retailModule, subscriptionActive, subscriptionColumns } from './plans.js'
import { all, one } from './db.js'
import { isClinicalVisit, veterinaryMembers } from './veterinary-agenda.js'
import { appointmentChip, billingControl, button, card, chip, csrf, dataTable, dateTime, e, empty, field, flash, headline, icon, link, shell } from './view.js'
import { petPhotoField, photoScript, photoStyle } from './photo-field.js'
import { allowsDutyService, canOperateCash, functionChoices, functionJoins, functionLabels, functionOf, serviceDepartment, staffFunctionColumn } from './staff-functions.js'

export const kinds = ['Clínica veterinária','Hospital veterinário','Pet shop','Banho e tosa','Hotel e creche','Atendimento domiciliar','Outro']
export const species = ['Canina','Felina','Ave','Equina','Roedor','Coelho','Furão','Réptil','Outra']
export const services = ['Consulta','Retorno','Vacinação','Exame','Cirurgia','Banho e tosa','Hospedagem','Atendimento domiciliar']
const choices = items => items.map(item=>[item,item])
const companyPath = ctx => `${ctx.base}/empresa/${ctx.company.slug}`
const ptDate = (d, options) => new Intl.DateTimeFormat('pt-BR', {timeZone:'America/Sao_Paulo', ...options}).format(d)
export const dayKey = (d = new Date()) => new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Sao_Paulo'}).format(d)
export function siteStatus(company) {
  if (company.published_at) return chip(company.submitted_at?'Publicado · revisão pendente':'Publicado','green')
  return company.submitted_at ? chip('Em análise','amber') : chip('Rascunho','gray')
}

export async function admin(ctx) {
  const companies = await all(ctx.db,`SELECT c.id,c.name,c.slug,c.kind,c.submitted_at,c.published_at,${subscriptionColumns} FROM companies c LEFT JOIN platform_subscriptions s ON s.company_id=c.id ORDER BY c.id DESC`)
  return shell(ctx,'Empresas',headline('Empresas','Cadastre novos espaços e gerencie a publicação dos sites.') +
    `<div class="admin-summary"><article class="card"><span class="tile lilac">${icon('building')}</span><strong>${companies.length}</strong><p>Empresas cadastradas</p></article>
    <article class="card"><span class="tile peach">${icon('clock')}</span><strong>${companies.filter(c=>c.submitted_at).length}</strong><p>Aguardando revisão</p></article>
    <article class="card"><span class="tile mint">${icon('globe')}</span><strong>${companies.filter(c=>c.published_at).length}</strong><p>Sites publicados</p></article></div>
    <div class="form-grid">${card('Empresas cadastradas',companies.length ? dataTable(['Empresa','Categoria','Site','Assinatura',''],companies.map(c=>[
      `<strong>${e(c.name)}</strong><small>/site/${e(c.slug)}</small>`,e(c.kind),siteStatus(c),c.subscription_plan?
        `${e(plans[c.subscription_plan].name)}<small>${subscriptionActive(c)?(c.paid_until>Date.now()?'Ativa':'Em teste'):'Expirada'}</small>`:e('Cadastro administrativo'),link('Gerenciar',ctx.base+'/admin/'+c.slug,'chevron')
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
  const retail=retailModule(company)
  const clinical=clinicalModule(company)
  const root=companyPath(ctx)
  const functions=includeOwner=>functionChoices(company,includeOwner).map(code=>[code,functionLabels[code]])
  const members = await all(db,`SELECT u.id,u.name,u.email,m.role,${staffFunctionColumn},v.crmv,v.enabled AS clinical_enabled,
    v.certificate_cpf_proof IS NOT NULL AS signature_ready,sr.user_id AS reviewer_id,cp.open_allowed,cp.close_allowed
    FROM members m JOIN users u ON u.id=m.user_id
    ${functionJoins}
    LEFT JOIN sales_reviewers sr ON sr.company_id=m.company_id AND sr.user_id=m.user_id
    LEFT JOIN cash_permissions cp ON cp.company_id=m.company_id AND cp.user_id=m.user_id
    WHERE m.company_id=? ORDER BY u.name`,company.id)
  const reception=members.filter(m=>functionOf(m)==='reception')
  const showCrmv=clinical?`<div data-team-crmv>${field('CRMV · UF e número','crmv',{max:24,placeholder:'SP-12345'})}</div>`:''
  const change=m=>m.role!=='staff'?'':`<details><summary>Alterar função</summary>
    <form method="post" action="${root}/equipe/funcao" class="stack" data-team-function="function">${csrf(ctx)}
      <input type="hidden" name="member" value="${m.id}">
      ${field('Função','function',{required:true,choices:functions(false),value:m.function_code})}${showCrmv}
      ${button('Salvar função','shield')}</form></details>`
  return shell(ctx,'Equipe e acessos',headline('Equipe e acessos','Escolha o ambiente de trabalho de cada pessoa e configure suas permissões.') + flash(message) + (invite ? invitation(invite) : '') +
    `<div class="form-grid">${card('Pessoas com acesso',dataTable(['Pessoa','E-mail','Função',''],members.map(m=>[
      e(m.name),e(m.email),e(functionLabels[m.function_code]),change(m)
    ])))}${card('Adicionar profissional',`
    <form method="post" class="stack" data-team-function="role">${csrf(ctx)}
    ${field('Nome','name',{required:true,max:90})}
    ${field('E-mail','email',{required:true,type:'email',max:254})}
    ${field('Função','role',{required:true,choices:functions(true)})}
    ${showCrmv}
    ${button('Adicionar à equipe')}</form>`)}</div>`+
    (retail?card('Permissões da recepção',reception.length?dataTable(['Operador','Caixa','Retaguarda'],reception.map(m=>[
      e(m.name),`<form method="post" class="inline" action="${root}/equipe/caixa">${csrf(ctx)}
        <input type="hidden" name="member" value="${m.id}">
        <label class="check-field"><input type="checkbox" name="open_allowed" value="1" ${m.open_allowed?'checked':''}> Abrir caixa</label>
        <label class="check-field"><input type="checkbox" name="close_allowed" value="1" ${m.close_allowed?'checked':''}> Fechar caixa</label>
        <button class="button secondary">Salvar permissões</button></form>`,
      `<form method="post" action="${root}/equipe/retaguarda">${csrf(ctx)}<input type="hidden" name="member" value="${m.id}">
        <button class="button secondary" name="access" value="${m.reviewer_id?'revoke':'grant'}">${m.reviewer_id?'Revogar descontos':'Autorizar descontos'}</button></form>`
    ])):empty('users','Nenhum operador de equipe','Adicione um operador para conceder permissões individuais.')):'')+
    (clinical?`<div id="acesso-veterinario">`+card('Acesso veterinário',dataTable(['Profissional','CRMV e acesso clínico'],members.filter(m=>['veterinary','owner'].includes(functionOf(m))).map(m=>[
      e(m.name),`<details><summary>${m.clinical_enabled?'CRMV '+e(m.crmv):'Configurar acesso'}</summary>
      <form method="post" class="stack" action="${companyPath(ctx)}/equipe/crmv">${csrf(ctx)}
        <input type="hidden" name="member" value="${m.id}">
        ${field('CRMV · UF e número','crmv',{max:24,value:m.crmv||'',placeholder:'SP-12345'})}
        ${field('Permissão clínica','enabled',{required:true,value:m.clinical_enabled?'1':'0',choices:[['1','Habilitada'],['0','Suspensa']]})}
        ${field('CPF do titular do e-CPF (para assinar carteiras)','certificate_cpf',{max:14,inputmode:'numeric',placeholder:m.signature_ready?'CPF já vinculado':'Somente se usar assinatura digital'})}
        ${button('Salvar acesso veterinário','shield')}</form></details>`
    ])))+'</div>':''),{scripts:['/assets/team.js']})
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
    <label class="check-field"><input type="checkbox" name="whatsapp_consent" value="1" ${selected?.whatsapp_consent?'checked':''}> Autorizou confirmações, remarcações e convites pelo WhatsApp neste telefone</label>
    <small>Ao trocar um telefone autorizado, confira a autorização para o novo número e registre-a depois de salvar.</small>
    ${button(selected?'Salvar tutor':'Cadastrar tutor',selected?'check':'plus')}</form>`)}</div>`)
}
export async function pets(ctx, message='', selected) {
  const {company,db} = ctx
  const root = companyPath(ctx)
  const list = await all(db,`SELECT p.id,p.name,p.species,p.breed,p.birth_date,c.name AS client FROM pets p JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id WHERE p.company_id=? ORDER BY p.name`,company.id)
  const tutors = await all(db,'SELECT id,name FROM clients WHERE company_id=? ORDER BY name',company.id)
  return shell(ctx,'Pacientes',headline('Pacientes','Cadastre os animais e identifique seus responsáveis.',
    tutors.length?link('Novo paciente',root+'/pacientes/novo','plus','primary'):link('Cadastrar tutor primeiro',root+'/tutores','users','primary')) + flash(message) +
    `<div${selected?' class="form-grid"':''}>${card('Animais cadastrados',list.length?dataTable(['Paciente','Espécie','Raça','Tutor','Nasc.',''],list.map(p=>[
      `<strong>${e(p.name)}</strong>`,e(p.species),e(p.breed||'—'),e(p.client),e(p.birth_date?p.birth_date.split('-').reverse().join('/'):'—'),
      `<a class="text-link" href="${root}/pacientes/${p.id}/anamnese">Anamnese</a> · <a class="text-link" href="${root}/cuidados/paciente/${p.id}">Acompanhamento</a> · <a class="text-link" href="${root}/pacientes?editar=${p.id}">Editar</a>${company.crmv?` · <a class="text-link" href="${root}/veterinaria/paciente/${p.id}">Ficha veterinária</a>`:''}`
    ])):empty('paw','Nenhum paciente','Os animais cadastrados aparecem aqui.'))}
    ${selected?card('Editar paciente',`<form class="stack" method="post" action="${root}/pacientes/${selected.id}">
      ${csrf(ctx)}${field('Nome','name',{required:true,max:90,value:selected.name})}
      ${field('Espécie','species',{required:true,choices:choices(species),value:selected.species})}
      ${breedField(selected.breed)}${field('Data de nascimento','birth_date',{type:'date',value:selected.birth_date})}
      ${petPhotoField(selected.has_photo?root+'/pacientes/'+selected.id+'/foto':'')}
      ${selected.has_photo?'<label class="check-field"><input type="checkbox" name="remover_foto" value="1"> Remover foto atual</label>':''}
      <div class="inline">${link('Cancelar',root+'/pacientes','x')}${button('Salvar paciente','check')}</div></form>`):''}</div>
    ${selected && company.role==='owner' && tutors.length>1?card('Transferir responsabilidade',`<form class="stack" method="post" action="${root}/pacientes/${selected.id}/transferir">
      ${csrf(ctx)}${field('Novo tutor','client',{required:true,choices:tutors.filter(t=>t.id!==selected.client_id).map(t=>[t.id,t.name])})}
      ${field('Motivo ou referência ao documento','reason',{required:true,max:500,multiline:true})}
      ${button('Registrar transferência','arrow')}</form>`):''}`,selected?{styles:[photoStyle],scripts:['/assets/pet-breed-catalog.js',breedScript,photoScript]}:undefined)
}

export const transitions = {
  Agendado:['Em atendimento','Cancelado','Faltou'],
  'Em atendimento':['Concluído','Cancelado'],
  Concluído:[], Cancelado:[], Faltou:[]
}
const asUtc=day=>new Date(day+'T00:00:00Z')
const plusDays=(day,n)=>new Date(+asUtc(day)+n*86400000).toISOString().slice(0,10)
const dayViewFormat=new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'short',timeZone:'UTC'})
const weekDayFormat=new Intl.DateTimeFormat('pt-BR',{weekday:'short',timeZone:'UTC'})
const calendarMode=(root,mode,day)=>`<nav class="ext-filters" aria-label="Visualização da agenda">${[['dia','Dia'],['semana','Semana'],['mes','Mês']].map(([key,label])=>
  link(label,root+'/agenda?visao='+key+'&dia='+day,'calendar',key===mode?'primary':'secondary')).join('')}</nav>`

async function calendarPeriod(ctx,root,day,mode) {
  const monthly=mode==='mes'
  const monthFirst=day.slice(0,8)+'01'
  const startOfWeek=key=>plusDays(key,-((asUtc(key).getUTCDay()+6)%7))
  const first=startOfWeek(monthly?monthFirst:day)
  const nextMonth=n=>new Date(Date.UTC(asUtc(day).getUTCFullYear(),asUtc(day).getUTCMonth()+n,1)).toISOString().slice(0,10)
  const end=monthly?plusDays(nextMonth(1),(7-((asUtc(nextMonth(1)).getUTCDay()+6)%7))%7):plusDays(first,7)
  const count=Math.round((+asUtc(end)-+asUtc(first))/86400000)
  const rows=await all(ctx.db,`SELECT a.starts_at,a.service,a.status,p.name AS pet FROM appointments a
    JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id WHERE a.company_id=? AND a.starts_at>=? AND a.starts_at<?
    ORDER BY a.starts_at,a.id`,ctx.company.id,first+'T00:00',end+'T00:00')
  const days=new Map()
  for(const entry of rows) {
    if (!allowsDutyService(ctx.company,entry.service)) continue
    const key=entry.starts_at.slice(0,10)
    if(!days.has(key)) days.set(key,[])
    days.get(key).push(entry)
  }
  const periodNav=`<div class="ext-filters">${link(monthly?'Mês anterior':'Semana anterior',root+'/agenda?visao='+mode+'&dia='+(monthly?nextMonth(-1):plusDays(first,-7)),'calendar')}
    ${link('Hoje',root+'/agenda?visao='+mode+'&dia='+dayKey(),'clock')}
    ${link(monthly?'Próximo mês':'Próxima semana',root+'/agenda?visao='+mode+'&dia='+(monthly?nextMonth(1):end),'arrow')}</div>`
  const cells=Array.from({length:count},(_,index)=>{
    const key=plusDays(first,index)
    const date=asUtc(key)
    const items=days.get(key)||[]
    return `<a class="ext-calendar-day${key===dayKey()?' today':''}${monthly&&!key.startsWith(day.slice(0,7))?' outside':''}" href="${root}/agenda?dia=${key}">
      <strong>${e(weekDayFormat.format(date))} ${e(dayViewFormat.format(date))}</strong>
      ${items.slice(0,3).map(a=>`<span>${e(a.starts_at.slice(11,16))} · ${e(a.pet)}<small>${e(a.service)} · ${e(a.status)}</small></span>`).join('')}
      ${items.length>3?`<small>+${items.length-3} no dia</small>`:''}</a>`
  }).join('')
  const title=monthly?new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}).format(asUtc(monthFirst)):
    dayViewFormat.format(asUtc(first))+' a '+dayViewFormat.format(asUtc(plusDays(end,-1)))
  return shell(ctx,'Agenda',headline('Agenda',title,link('Solicitações do portal',root+'/solicitacoes','clock'))+
    calendarMode(root,mode,day)+periodNav+`<div class="ext-calendar" aria-label="${e(title)}">${cells}</div>`,{styles:['/assets/extension.css?v=1']})
}

export async function agenda(ctx, day, message='') {
  const {company,db} = ctx
  const root = companyPath(ctx)
  const billing=retailModule(company)&&canOperateCash(company)&&ctx.url.searchParams.has('cobrancas')
  const department=serviceDepartment(company)
  const mode=ctx.url.searchParams.get('visao')
  if(!billing&&['semana','mes'].includes(mode)) return calendarPeriod(ctx,root,day,mode)
  if (billing) day=dayKey()
  const first=billing?dayKey(new Date(Date.parse(day+'T00:00:00-03:00')-6*86400000)):day
  const appointments = await all(db,`SELECT a.*,p.name AS pet,c.id AS cart_id,c.closed_at,c.operator_id,d.item AS agenda_item FROM appointments a
    LEFT JOIN appointment_detail d ON d.company_id=a.company_id AND d.appointment_id=a.id
    JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id
    LEFT JOIN appointment_sales l ON l.company_id=a.company_id AND l.appointment_id=a.id AND l.released_at IS NULL
    LEFT JOIN sales_carts c ON c.company_id=l.company_id AND c.id=l.cart_id
    WHERE a.company_id=? AND a.starts_at>=? AND a.starts_at<? AND (?=0 OR (a.billing_ready=1 AND a.status='Concluído' AND l.cart_id IS NULL))
    ORDER BY a.starts_at`,company.id,first+'T00:00',day+'T24:00',billing?1:0)
  const list=appointments.filter(a=>allowsDutyService(company,a.service))
  const animals = await all(db,'SELECT id,name,species,breed FROM pets WHERE company_id=? ORDER BY name',company.id)
  const veterinarians=billing||department?[]:await veterinaryMembers(ctx)
  const available=services.filter(service=>allowsDutyService(company,service))
  const details=!billing&&animals.length?await agendaFields(ctx,animals,available,day):''
  const settings=!billing&&available.includes('Retorno')&&company.role==='owner'?returnConfig(ctx,root,await returnLimit(ctx)):''
  return shell(ctx,'Agenda',headline(billing?'Atendimentos para cobrar':'Agenda',billing?'Atendimentos concluídos nos últimos sete dias e disponíveis para o caixa.':
    'Organize os atendimentos e acompanhe o status dos pacientes.',billing?link('Voltar à agenda',root+'/agenda','calendar'):link('Solicitações do portal',root+'/solicitacoes','clock')) + flash(message) +
    (billing?'':calendarMode(root,'dia',day))+
    `<div class="${billing?'':'form-grid'}">${card('Atendimentos',(billing?'':`<form class="date-filter" method="get">${field('Selecionar dia','dia',{type:'date',value:day,required:true})}<button class="button secondary">Consultar</button></form>`) +
    (list.length?dataTable(['Horário','Paciente','Serviço','Profissional','Status',''],list.map(a=>[
    `<strong>${e(billing?dateTime(a.starts_at):a.starts_at.slice(11))}</strong>`,
    company.crmv&&!billing&&isClinicalVisit(a.service)?`<a class="text-link" href="${root}/veterinaria/paciente/${a.pet_id}?consulta=${a.id}">${e(a.pet)}</a>`:e(a.pet),
    e(a.service)+(a.agenda_item?'<br><small>'+e(a.agenda_item)+'</small>':''),e(a.professional),a.partner_hold_until?chip('Reserva de encaixe','amber'):appointmentChip(a.status)+
      (a.status==='Agendado'&&a.tutor_confirmed_at?chip('Tutor confirmou','green'):''),
    (!billing&&!a.partner_hold_until&&!a.cart_id&&['Agendado','Em atendimento'].includes(a.status)&&['Banho e tosa','Hospedagem'].includes(a.service)
      &&(company.role==='owner'||department)?link('Receber pet',root+'/cuidados?area='+(a.service==='Hospedagem'?'boarding':'grooming')+'&agendamento='+a.id+'&patient='+a.pet_id+'#recepcao','paw'):'')+
    (a.partner_hold_until?(department?'Aguardando tutor':link('Ver convite',root+'/parceiro?aba=agenda','clock')):transitions[a.status].length?`<form class="inline" method="post" action="${root}/agenda/${a.id}">
    ${csrf(ctx)}<label class="sr-only" for="status-${a.id}">Novo status para ${e(a.pet)}</label>
    <select id="status-${a.id}" name="status" required><option value="">Alterar status</option>${transitions[a.status].map(s=>`<option>${e(s)}</option>`).join('')}</select><button class="icon-button" title="Salvar status" aria-label="Salvar status">${icon('check')}</button></form>`:(billingControl(ctx,root,a)||'—'))
    ])):billing?empty('wallet','Nenhum atendimento para cobrar','Os atendimentos disponíveis para o caixa aparecem aqui.'):
      empty('calendar','Nenhum atendimento no dia','Selecione outra data ou agende um novo atendimento.')))}
    ${billing?'':card('Novo agendamento',animals.length?`<form class="stack" method="post">${csrf(ctx)}
    ${field('Paciente','pet',{required:true,choices:animals.map(p=>[p.id,p.name])})}
    ${field('Serviço','service',{required:true,choices:choices(available)})}${details}
    ${veterinarians.length?field('Vincular à agenda do veterinário','veterinarian',{choices:veterinarians.map(v=>[v.id,v.name])}):''}
    ${field('Profissional (se não vinculado)','professional',{required:!veterinarians.length,max:90})}
    ${field('Data e horário de Brasília','starts_at',{type:'datetime-local',required:true,value:day+'T09:00'})}
    ${button('Agendar atendimento','calendar')}</form>`:department?'<p>Peça à recepção para cadastrar o paciente.</p>':link('Cadastrar paciente primeiro',root+'/pacientes','paw'))}</div>`+settings,{styles:['/assets/extension.css?v=1'],scripts:[agendaScript]})
}

export async function tutorPortal(ctx) {
  const {db,company,user} = ctx
  const root=companyPath(ctx)
  const pets = await all(db,`SELECT p.id,p.name,p.species,p.breed,p.birth_date FROM pets p JOIN client_accounts a ON a.company_id=p.company_id AND a.client_id=p.client_id
    WHERE p.company_id=? AND a.user_id=? ORDER BY p.name`,company.id,user.id)
  if (ctx.subscriptionLocked) {
    return shell(ctx,'Documentos dos pets',headline('Documentos dos pets','Acesse os documentos já disponibilizados pela clínica.')+
      (pets.length?`<div class="pet-cards">${pets.map(p=>card(p.name,link('Abrir carteira',root+'/meus-animais/'+p.id+'/carteira','shield')+
        link('Receitas e termos',root+'/meus-animais/'+p.id+'/documentos','file'))).join('')}</div>`:
        card('Pacientes',empty('paw','Nenhum animal vinculado','Peça à equipe para vincular seu animal à sua conta.'))))
  }
  const appointments = await all(db,`SELECT x.*,p.name AS pet FROM appointments x
    JOIN pets p ON p.company_id=x.company_id AND p.id=x.pet_id
    JOIN client_accounts a ON a.company_id=p.company_id AND a.client_id=p.client_id
    WHERE a.company_id=? AND a.user_id=? AND x.booked_client_id=a.client_id AND x.partner_hold_until IS NULL
    AND NOT EXISTS (SELECT 1 FROM partner_invitations i WHERE i.company_id=x.company_id AND i.appointment_id=x.id AND i.status<>'accepted')
    ORDER BY x.starts_at DESC LIMIT 30`,company.id,user.id)
  return shell(ctx,'Meus animais',headline('Meus animais','Veja vacinas, pesagens e atualizações compartilhadas pela equipe.',link('Solicitar atendimento',root+'/solicitacoes','calendar','primary')) +
    `<p class="notice">${link('Acompanhamentos e convites',root+'/parceiro','activity')}</p>`+
    (pets.length?`<div class="pet-cards">${pets.map(p=>`<article class="card section ext-portal-pet"><span class="tile lilac">${icon('paw')}</span><h2>${e(p.name)}</h2><p>${e(p.species)}${p.breed?' · '+e(p.breed):''}</p>
      <div class="ext-heading-actions">${link('Acompanhar meu pet',root+'/meus-animais/'+p.id,'arrow')}
      ${clinicalModule(company)?link('Receitas e termos',root+'/meus-animais/'+p.id+'/documentos','file'):''}</div></article>`).join('')}</div>`:card('Pacientes',empty('paw','Nenhum animal vinculado','Peça à equipe para vincular seu animal à sua conta.'))) +
    card('Atendimentos',appointments.length?dataTable(['Animal','Serviço','Horário','Status'],appointments.map(a=>[
      e(a.pet),e(a.service),e(dateTime(a.starts_at)),appointmentChip(a.status)
    ])):empty('calendar','Sem atendimentos','Os atendimentos dos seus animais aparecem aqui.')),{styles:['/assets/extension.css?v=1']})
}

export async function spaces(ctx) {
  const memberships = await all(ctx.db,`SELECT c.name,c.slug,c.kind,m.role,${staffFunctionColumn},${subscriptionColumns}
    FROM members m JOIN companies c ON c.id=m.company_id ${functionJoins} LEFT JOIN platform_subscriptions s ON s.company_id=c.id
    WHERE m.user_id=? ORDER BY c.name`,ctx.user.id)
  return shell(ctx,'Meus espaços',headline('Meus espaços','Escolha uma empresa para entrar com o perfil vinculado à sua conta.',
    !ctx.demo&&!ctx.user.superadmin&&!memberships.some(m=>m.role==='owner'&&m.subscription_plan)?link('Cadastrar empresa','/cadastro','plus'):'') +
    (ctx.user.superadmin?card('Administração da plataforma',link('Gerenciar empresas',ctx.base+'/admin','shield')):'') +
    (ctx.user.fiscal_lab&&!ctx.demo?card('Laboratório fiscal',link('Abrir laboratório','/laboratorio-fiscal','file','primary'),
      'Gere modelos de NF-e e NFC-e para apresentações.'):'') +
    (memberships.length?`<div class="pet-cards">${memberships.map(m=>card(m.name,`<p>${e(m.kind)} · ${e(functionLabels[m.function_code])}</p>
      ${m.subscription_plan&&m.role==='owner'?`<p>${e(plans[m.subscription_plan].name)} · ${subscriptionActive(m)?(m.paid_until>Date.now()?'Ativo até ':'Teste até ')+e(localDate(Math.max(m.trial_ends_at,m.paid_until||0))):'Acesso bloqueado'}</p>`:''}
      ${link(m.role==='owner'&&!subscriptionActive(m)?'Renovar assinatura':'Acessar',ctx.base+'/empresa/'+m.slug)}`)).join('')}</div>`:empty('building','Nenhuma empresa vinculada','O responsável pela empresa pode liberar o acesso para seu e-mail.')))
}
export async function auditPage(ctx) {
  const events = await all(ctx.db,`SELECT a.*, u.name AS actor, c.name AS company FROM audit a
    JOIN users u ON a.user_id=u.id LEFT JOIN companies c ON a.company_id=c.id ORDER BY a.id DESC LIMIT 100`)
  return shell(ctx,'Auditoria',headline('Auditoria','Consulte as 100 atividades administrativas e operacionais mais recentes.') +
    card('Atividades registradas',events.length?dataTable(['Data','Responsável','Empresa','Ação','Referência'],events.map(a=>{
      const paymentSettings=['Credenciais ArgusPay atualizadas','Credenciais Pix atualizadas'].includes(a.action)
      return [
        e(ptDate(a.created_at,{dateStyle:'short',timeStyle:'short'})),e(a.actor),e(a.company||'Plataforma'),e(paymentSettings?'Credenciais Pix atualizadas':a.action),
        e(paymentSettings?(pixServer(a.target)?.label||'Servidor Pix'):a.target)
      ]
    })):empty('shield','Sem atividades','Os eventos auditados aparecem aqui.')))
}

export function help(ctx) {
  return shell(ctx,'Ajuda', headline('Central de ajuda','Encontre o caminho para as tarefas do dia a dia.') + card('Primeiros passos',`
    <div class="help-list"><details><summary>Como publicar o site da empresa?</summary><p>Em Site e identidade, configure a cor, envie a logomarca, preencha o conteúdo e salve o rascunho. Depois, envie para análise. A liberação é feita no painel de superadmin.</p></details>
    <details><summary>Como iniciar a operação?</summary><p>Cadastre um tutor e um paciente. Depois, vá em Agenda para marcar o atendimento e atualizar o andamento.</p></details>
    <details><summary>Como liberar o portal do tutor?</summary><p>O administrador da empresa pode liberar o acesso na lista de tutores. Copie o convite e envie diretamente ao responsável.</p></details></div>`))
}
