import { publicSector, sectorDetails, workspaceSector } from './sector-design.js'
import { allowsService, retailModule } from './plans.js'
import { ticoAssets, ticoContext, ticoWidget } from './tico.js'
import { canOperateCash, functionHome, functionLabels, functionOf, isClinicalOperator, serviceDepartment } from './staff-functions.js'

const icons = {
  box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4m-9 4v10M8 5l9 4"/>',
  cart: '<circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/><path d="M2 4h3l3 12h11l2-8H6"/>',
  barcode: '<path d="M3 9V5h4m10 0h4v4m0 6v4h-4m-10 0H3v-4M7 9v6m3-6v6m4-6v6m3-6v6"/>',
  minus: '<path d="M5 12h14"/>',
  trash: '<path d="M4 7h16m-10 0V4h4v3m4 0-1 13H7L6 7m4 4v5m4-5v5"/>',
  credit: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18m-14 5h3"/>',
  wallet: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 8h16m2 4h-5a2 2 0 1 0 0 4h5"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.3"/><rect x="14" y="3" width="7" height="7" rx="1.3"/><rect x="3" y="14" width="7" height="7" rx="1.3"/><rect x="14" y="14" width="7" height="7" rx="1.3"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 15h2m4 0h2"/>',
  file: '<path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Zm0 0v7h7M8 14h8m-8 3h5"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.9"/><circle cx="9" cy="7" r="4"/><path d="M16 3.2a4 4 0 0 1 0 7.6"/>',
  paw: '<path d="M7.3 15.7c2-1 2.1-4 4.7-4s2.7 3 4.7 4c3 1.6 2.4 5.3-.2 5.3-1.5 0-2.5-1.2-4.5-1.2S9 21 7.5 21c-2.6 0-3.2-3.7-.2-5.3Z"/><ellipse cx="4.8" cy="10.5" rx="1.6" ry="2.2"/><ellipse cx="9" cy="5.8" rx="1.6" ry="2.2"/><ellipse cx="15" cy="5.8" rx="1.6" ry="2.2"/><ellipse cx="19.2" cy="10.5" rx="1.6" ry="2.2"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18m-9-9a14 14 0 0 1 0 18m0-18a14 14 0 0 0 0 18"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m10 3-.7 2.3-2 .9L5 5.4 3.4 8l1.7 1.8v2.4l-1.7 1.9L5 17l2.3-.7 2 .9L10 20h4l.7-2.8 2-.9 2.3.7 1.6-2.9-1.7-1.9V9.8L20.6 8 19 5.4l-2.3.8-2-.9L14 3Z"/>',
  shield: '<path d="M12 22s7-3 7-9V5l-7-3-7 3v8c0 6 7 9 7 9Z"/><path d="m9 12 2 2 4-4"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  diagonal: '<path d="M7 17 17 7M7 7h10v10"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  logout: '<path d="M10 17l5-5-5-5m5 5H3m9-8h7a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-7"/>',
  moon: '<path d="M20.9 13.3A9 9 0 0 1 10.7 3.1 9 9 0 1 0 20.9 13.3Z"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  spark: '<path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5Z"/>',
  activity: '<path d="M2 13h5l3-8 4 14 3-6h5"/>',
  alert: '<path d="M12 3 2 20h20L12 3Zm0 6v4m0 3h.01"/>',
  trend: '<path d="m3 17 6-6 4 4 7-8m-6 0h6v6"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  building: '<path d="M4 21V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16M2 21h20M9 21v-5h6v5M8 7h1m6 0h1m-8 4h1m6 0h1"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 2.8c-1 .5-1 1.2-1 2.2m0 3h.01"/>'
}
export const e = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char])
export const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`
export const brand = `<span class="mark">${icon('paw')}</span><span class="wordmark">orle<span>vet</span></span>`
const monogram = name => e(name.split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase())
export const dateTime = date => `${date.slice(8,10)}/${date.slice(5,7)} · ${date.slice(11,16)}`
export const csrf = ctx => `<input type="hidden" name="csrf" value="${e(ctx.user.csrf)}">`
export const field = (label, name, options = {}) => {
  const {type='text', value='', required=false, placeholder='', max=150, choices, multiline=false, autocomplete='off', inputmode, list} = options
  return `<label class="field"><span>${e(label)}</span>${choices
    ? `<select name="${name}" ${required?'required':''}><option value="">Selecione</option>${choices.map(([key,text])=>`<option value="${e(key)}" ${String(key)===String(value)?'selected':''}>${e(text)}</option>`).join('')}</select>`
    : multiline ? `<textarea name="${name}" maxlength="${max}" placeholder="${e(placeholder)}" ${required?'required':''}>${e(value)}</textarea>`
    : `<input name="${name}" type="${type}" value="${e(value)}" maxlength="${max}" placeholder="${e(placeholder)}" autocomplete="${autocomplete}" ${inputmode?`inputmode="${e(inputmode)}"`:''} ${list?`list="${e(list)}"`:''} ${required?'required':''}>`}</label>`
}
export const button = (label, symbol='plus') => `<button class="button primary">${icon(symbol)}${e(label)}</button>`
export const link = (label, url, symbol='arrow', cls='secondary') => `<a class="button ${cls}" href="${e(url)}">${icon(symbol)}${e(label)}</a>`
export const headline = (title, description, action='') => `<div class="page-heading"><div><h1>${e(title)}</h1><p>${e(description)}</p></div>${action}</div>`
export const empty = (symbol, title, description) => `<div class="empty"><span class="tile lilac">${icon(symbol)}</span><strong>${e(title)}</strong><p>${e(description)}</p></div>`
export const chip = (text, hue='purple') => `<span class="chip ${hue}"><i></i>${e(text)}</span>`
export const appointmentChip = status => chip(status, ({Agendado:'purple','Em atendimento':'amber','Concluído':'green',Cancelado:'gray',Faltou:'rose'})[status])
export const card = (title, inside, subtitle='') => `<section class="card section"><h2>${e(title)}</h2>${subtitle?`<p class="section-subtitle">${e(subtitle)}</p>`:''}${inside}</section>`
export const dataTable = (heads, rows) => `<div class="table-scroll"><table><thead><tr>${heads.map(h=>`<th scope="col">${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
export const flash = (message, cls='good') => message ? `<div class="notice ${cls}" role="status">${e(message)}</div>` : ''

export function billingControl(ctx,root,appointment) {
  if (!canOperateCash(ctx.company)||!retailModule(ctx.company)||!allowsService(ctx.company,appointment.service)) return ''
  if (appointment.status!=='Concluído'||!appointment.billing_ready) return ''
  if (!appointment.cart_id) return `<form method="post" action="${e(root)}/pdv/atendimento/${appointment.id}">${csrf(ctx)}
    <button type="submit" class="button secondary">${icon('wallet')} Cobrar no PDV</button></form>`
  const visible=appointment.operator_id===ctx.user.id || (appointment.closed_at && (ctx.company.role==='owner'||ctx.company.reviewer_id))
  const label=appointment.closed_at?'Recebido':'Em cobrança'
  return visible?link(label,root+'/pdv/carrinho/'+appointment.cart_id,'chevron'):chip(label,appointment.closed_at?'green':'amber')
}

export const loadingAssets='<link rel="stylesheet" href="/assets/loading.css"><script defer src="/assets/loading.js"></script>'
export const navigationLoader=`<div class="orlevet-loader" data-navigation-loader hidden><div class="orlevet-loader-card" role="status" aria-live="polite">
  <img src="/assets/icon.svg" alt="" width="48" height="48"><strong>Orlevet</strong>
  <span class="orlevet-loader-progress" aria-hidden="true"></span><span>Carregando página…</span></div></div>`

export function layout(title, inside, { publicPage = false, styles = [], scripts = [], assistant } = {}) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#6448d6"><link rel="icon" href="/assets/icon.svg"><link rel="stylesheet" href="/assets/app.css?v=3">
  ${styles.map(path=>`<link rel="stylesheet" href="${e(path)}">`).join('')}
  ${publicPage?'':'<link rel="manifest" href="/manifest.webmanifest">'}<script defer src="/assets/app.js?v=3"></script>
  ${scripts.map(path=>`<script defer src="${e(path)}"></script>`).join('')}${loadingAssets}${ticoAssets}<title>${e(title)} · Orlevet</title></head><body>${inside}${ticoWidget(assistant)}${navigationLoader}</body></html>`
}

export const veterinarySections=[
  ['agenda','Agenda clínica','calendar','/veterinaria?aba=agenda'],
  ['internacoes','Internações','activity','/veterinaria?aba=internacoes'],
  ['medicacoes','Medicações','clock','/veterinaria?aba=medicacoes'],
  ['prontuarios','Prontuários','file','/veterinaria?aba=prontuarios'],
  ['vacinas','Vacinação','shield','/veterinaria?aba=vacinas'],
  ['exames','Exames','search','/cuidados?area=lab'],
  ['documentos','Receitas e termos','file','/veterinaria/documentos']
]

const navItem = (label, symbol, href, ctx, active) => {
  const here=ctx.url.pathname===href
  const nested=!['Central de operação','Meus animais','Financeiro'].includes(label) && ctx.url.pathname.startsWith(href+'/')&&!(label==='PDV'&&ctx.url.pathname.startsWith(href+'/caixa'))
  return `<a title="${e(label)}" ${(active??(here||nested))?'class="active" aria-current="page"':''} href="${e(href)}">${icon(symbol)}<span>${e(label)}</span></a>`
}

function staffNavigation(ctx,root) {
  const company=ctx.company
  const duty=functionOf(company)
  const department=serviceDepartment(company)
  const item=(label,symbol,path='',active)=>navItem(label,symbol,root+path,ctx,active)
  if (department&&retailModule(company)) return `<div class="nav-group"><span class="group-label">MEU AMBIENTE</span>
    ${item(functionLabels[duty],department==='grooming'?'paw':'building',functionHome(company),ctx.url.pathname.startsWith(root+'/cuidados'))}
    ${item('Agenda do setor','calendar','/agenda')}${item('Agendar com o Tico','spark','/parceiro/tico/agendar')}
    ${item('Solicitações de agenda','clock','/solicitacoes')}${item('Ler visita','barcode','/mobilidade')}</div>`
  if (duty!=='reception') return ''
  return `<div class="nav-group"><span class="group-label">RECEPÇÃO</span>
    ${item('Visão da recepção','grid','',ctx.url.pathname===root||ctx.url.pathname===root+'/operacao')}
    ${item('Agenda','calendar','/agenda')}${item('Solicitações de agenda','clock','/solicitacoes')}
    ${item('Agendar com o Tico','spark','/parceiro/tico/agendar')}
    ${ctx.demo?'':item('Recepção no WhatsApp','users','/whatsapp')}
    ${item('Minhas tarefas','check','/automacoes')}
    ${item('Chegadas e chamadas','barcode','/mobilidade')}
    ${item('Encaixes e avisos','spark','/parceiro?aba=agenda',ctx.url.pathname===root+'/parceiro')}
    ${item('Pacientes','paw','/pacientes')}${item('Tutores','users','/tutores')}</div>
    ${retailModule(company)?`<div class="nav-group"><span class="group-label">RECEBIMENTOS</span>
    ${item('PDV','cart','/pdv')}${item('Meu caixa','wallet','/pdv/caixa')}${item('Minhas vendas','file','/vendas')}
    ${item('Pedidos para retirada','box','/pedidos')}${company.reviewer_id?item('Retaguarda','shield','/retaguarda'):''}</div>`:''}`
}

export function shell(ctx, title, content, assets) {
  const {base, company, user} = ctx
  const root = company ? `${base}/empresa/${company.slug}` : base
  const operational=company&&company.role!=='tutor'
  const retail=company&&retailModule(company)
  const duty=company&&functionOf(company)
  const clinical=!ctx.subscriptionLocked&&operational&&isClinicalOperator(company)
  const vetRoot=root+'/veterinaria'
  const path=ctx.url.pathname
  const vetSpace=clinical&&(duty==='veterinary'||path===vetRoot||path.startsWith(vetRoot+'/')||path.startsWith(root+'/prontuario/')||assets?.clinicalSection)
  const section=assets?.clinicalSection||(path.startsWith(root+'/prontuario/')?'prontuarios':null)
  const serviceArea=assets?.serviceArea
  const sector=workspaceSector(ctx,root,{vetSpace,serviceArea,duty})
  const design=sectorDetails[sector]
  const layoutAssets={...assets,assistant:ticoContext(ctx,Boolean(vetSpace)),
    styles:[...(operational?['/assets/operations.css?v=2']:[]),...(assets?.styles||[]),...(clinical?['/assets/veterinary.css?v=4']:[]),'/assets/sector-design.css?v=1'],
    scripts:[...(assets?.scripts||[]),...(clinical?['/assets/veterinary.js?v=4']:[])]}
  const settings = company && company.role === 'owner' ? `${root}/marca` : null
  const home=vetSpace?vetRoot:company?root+functionHome(company):base+(user.superadmin?'/admin':'/espacos')
  const subscription=company?.role==='owner'&&!ctx.demo?navItem('Assinatura','wallet',root+'/assinatura',ctx):''
  const reports=operational&&!ctx.subscriptionLocked&&(duty!=='veterinary'||clinical)?navItem('Relatórios','trend',root+'/relatorios',ctx):''
  const nav = ctx.subscriptionLocked
    ? (subscription||navItem('Meus espaços','building',base+'/espacos',ctx))
    : company?.role === 'tutor'
    ? `<div class="nav-group"><span class="group-label">MEU PORTAL</span>
        ${navItem('Meus animais','paw',root,ctx)}
        ${navItem('Acompanhamentos e convites','activity',root+'/parceiro',ctx)}
        ${navItem('Chegada e retirada','barcode',root+'/mobilidade',ctx)}
        ${navItem('Solicitar atendimento','calendar',root+'/solicitacoes',ctx)}
        ${retail?navItem('Pedidos para retirada','cart',root+'/compras',ctx):''}</div>`
    : vetSpace
      ? `<div class="nav-group"><span class="group-label">CENTRAL VETERINÁRIA</span>
        ${navItem('Visão clínica','grid',vetRoot,ctx,section==='painel')}
        ${navItem('Ler visita','barcode',root+'/mobilidade',ctx)}
        ${navItem('Agendar com o Tico','spark',root+'/parceiro/tico/agendar',ctx)}
        ${navItem('Passagem de plantão','clock',vetRoot+'/plantao',ctx)}
        ${navItem('Tarefas da equipe','check',root+'/automacoes',ctx)}
        ${duty==='veterinary'?navItem('Jornadas e encaminhamentos','shield',root+'/parceiro?aba=jornadas',ctx,path===root+'/parceiro'):
          navItem('Portal do Parceiro','spark',root+'/parceiro',ctx)}
        ${veterinarySections.map(([key,label,symbol,url])=>navItem(label,symbol,root+url,ctx,section===key)).join('')}</div>`
    : company?.role==='staff' ? staffNavigation(ctx,root)
    : company
      ? `<div class="nav-group"><span class="group-label">OPERAÇÃO</span>
        ${clinical?navItem('Central veterinária','activity',vetRoot,ctx):''}
        ${navItem('Central de operação','grid',root,ctx)}
        ${navItem('Portal do Parceiro','spark',root+'/parceiro',ctx)}
        ${navItem('Visitas conectadas','barcode',root+'/mobilidade',ctx)}
        ${navItem('Agenda','calendar',root+'/agenda',ctx)}
        ${navItem('Solicitações de agenda','clock',root+'/solicitacoes',ctx)}
        ${navItem('Agendar com o Tico','spark',root+'/parceiro/tico/agendar',ctx)}
        ${ctx.demo?'':navItem('Recepção no WhatsApp','users',root+'/whatsapp',ctx)}
        ${navItem('Automações e tarefas','check',root+'/automacoes',ctx)}
        ${navItem('Central de cuidados','activity',root+'/cuidados',ctx,serviceArea?false:undefined)}
        ${retail?navItem('Banho e tosa','paw',root+'/cuidados?area=grooming',ctx,serviceArea==='grooming')+
          navItem('Hotel e creche','building',root+'/cuidados?area=boarding',ctx,serviceArea==='boarding'):''}
        ${navItem('Pacientes','paw',root+'/pacientes',ctx)}
        ${navItem('Tutores','users',root+'/tutores',ctx)}</div>
        ${retail?`<div class="nav-group"><span class="group-label">COMERCIAL</span>
        ${navItem('PDV','cart',root+'/pdv',ctx)}${navItem('Controle de caixa','shield',root+'/pdv/caixa',ctx)}
        ${navItem('Vendas','wallet',root+'/vendas',ctx)}${navItem('Estoque e serviços','box',root+'/estoque',ctx)}
        ${navItem('Pedidos e loja','cart',root+'/pedidos',ctx)}
        ${company.role==='owner'||company.reviewer_id?navItem('Retaguarda','shield',root+'/retaguarda',ctx):''}
        </div>`:''}<div class="nav-group"><span class="group-label">GESTÃO</span>
        ${navItem('Inteligência','spark',root+'/inteligencia',ctx)}
        ${company.role==='owner'?navItem('Financeiro','wallet',root+'/financeiro',ctx)+navItem('Contas a pagar e receber','clock',root+'/financeiro/contas',ctx):''}
        ${retail&&company.role==='owner'&&!ctx.demo?navItem('NF-e e NFC-e','file',root+'/fiscal',ctx):''}
        ${subscription}
        ${settings?`
        ${navItem('Site e identidade','globe',settings,ctx)}
        ${navItem('Equipe e acessos','settings',root+'/equipe',ctx)}`:''}</div>`
      : user.superadmin
        ? `<div class="nav-group"><span class="group-label">PLATAFORMA</span>${navItem('Empresas','building',base+'/admin',ctx)}${!ctx.demo?navItem('Planos e pagamentos','wallet',base+'/admin/assinaturas',ctx):''}${navItem('Auditoria','shield',base+'/auditoria',ctx)}</div>`
        : navItem('Meus espaços','building',base+'/espacos',ctx)
  return layout(title,`<a class="skip" href="#main">Ir para o conteúdo</a><div class="workspace${operational?' tenant-workspace':''}${vetSpace?' veterinary-workspace':''}" data-sector="${sector}" ${company?`style="--tenant:${e(company.color)}"`:''}>
    <header class="topbar"><div class="toolbar topbar-leading">
      <button class="nav-toggle" type="button" aria-controls="sidebar" aria-expanded="false" aria-label="Abrir menu" title="Abrir menu">
        <span class="nav-glyph" aria-hidden="true"><i></i><i></i><i></i></span><span class="nav-caption">Menu</span></button>
      <a class="brand topbar-brand" href="${e(home)}" aria-label="Orlevet, início">${brand}</a></div>
    <div class="topbar-sector">${icon(design.icon)}<span>${e(design.label)}</span></div>
    <div class="toolbar topbar-tools">${clinical?`<a class="icon-button vet-badge" href="${e(root)}/veterinaria?aba=medicacoes" aria-label="Horários de medicação" title="Horários de medicação" data-vet-badge="${e(root)}/veterinaria/contagem">${icon('clock')}<span data-vet-number hidden></span></a>`:''}<button class="search-trigger" type="button" data-search aria-label="Buscar páginas">${icon('search')}<span>Buscar páginas</span><kbd>Ctrl K</kbd></button><button class="icon-button theme-toggle" type="button" aria-label="Alternar tema" title="Alternar tema">${icon('moon')}</button></div></header>
    <aside class="sidebar" id="sidebar">
    <div class="space-picker"><span class="space-icon">${company?.logo?`<img src="${root}/logo" alt="">`:icon(vetSpace?'activity':company?'building':'shield')}</span><div><strong>${e(company?.name || (user.superadmin?'Administração':'Meus espaços'))}</strong><small>${e(vetSpace?'Área clínica':functionLabels[duty] || (user.superadmin?'Plataforma Orlevet':'Área de acesso'))}</small></div></div>
    <nav aria-label="Menu principal">${nav}${reports?`<div class="nav-group sector-report-link">${reports}</div>`:''}
      ${user.fiscal_lab&&!ctx.demo&&(!company||duty==='owner')?`<div class="nav-group">${navItem('Laboratório fiscal','file','/laboratorio-fiscal',ctx)}</div>`:''}</nav>
    <div class="sidebar-bottom">${vetSpace&&duty==='owner'?navItem('Painel da empresa','building',root+'/operacao',ctx):''}${company&&!ctx.demo?navItem('Trocar espaço','building',base+'/espacos',ctx):''}
      ${navItem('Ajuda','help',base+'/ajuda',ctx)}
      <div class="profile"><span class="avatar">${monogram(user.name)}</span><div><strong>${e(user.name)}</strong><small>${e(vetSpace?'CRMV '+company.crmv:functionLabels[duty] || (user.superadmin?'Superadministrador':'Minha conta'))}</small></div>
      <form action="${base}/sair" method="post">${csrf(ctx)}<button class="icon-button logout" aria-label="Sair" title="Sair">${icon('logout')}</button></form></div>
    </div></aside>
    <div class="menu-scrim" aria-hidden="true"></div>
    <div class="workspace-main"><main id="main" class="content">${ctx.demo?`<div class="demo-label"><span><i></i> Modo demonstração · dados fictícios</span><div class="demo-actions"><a href="${ctx.base+(user.superadmin?'/como-empresa':'/como-admin')}">${user.superadmin?'Ver painel da empresa':'Ver superadmin'} ${icon('diagonal')}</a><a href="/">Acessar minha conta ${icon('diagonal')}</a></div></div>`:''}${content}<footer>Orlevet <span>${vetSpace?'Central veterinária':'Gestão veterinária e pet shop'}</span></footer></main></div>
    <dialog id="quick-search"><form method="dialog"><button class="icon-button" aria-label="Fechar busca">×</button></form><label class="field"><span>Buscar páginas</span><input type="search" placeholder="Ex.: agenda, tutores…" id="quick-input"></label><div id="quick-results"></div></dialog>
  </div>`,layoutAssets)
}

export function login(ctx, { activation = false, error = '', invalid = false, email = '' } = {}) {
  return layout(activation?'Ativar acesso':'Entrar', `<div class="login-layout"><section class="login-main">
    <a class="brand" href="/">${brand}</a>
    <div class="login-inner"><div class="tile lilac">${icon(activation?'shield':'paw')}</div>
    <h1>${activation?'Ative seu acesso':'Bem-vindo à Orlevet'}</h1>
    <p>${activation?'Defina sua senha para acessar a plataforma.':'Acesse a operação da sua clínica ou pet shop.'}</p>
    ${flash(error,'bad')}
    ${invalid ? link('Ir para o login','/login') : `<form class="stack" method="post">
      ${activation?`<div class="account-email">${e(email)}</div>`:field('E-mail','email',{type:'email',required:true,placeholder:'voce@empresa.com.br',max:254,autocomplete:'username'})}
      ${field('Senha','password',{type:'password',required:true,max:128,placeholder:activation?'Pelo menos 12 caracteres':'Sua senha',autocomplete:activation?'new-password':'current-password'})}
      ${activation?field('Confirme a senha','confirmation',{type:'password',required:true,max:128,autocomplete:'new-password'}):''}
      ${button(activation?'Ativar conta':'Entrar','arrow')}
    </form>`}
    ${!activation?'<a class="demo-link" href="/cadastro">Cadastrar empresa · 7 dias grátis</a>':''}
    ${activation||!ctx.demoEnabled?'':`<a class="demo-link" href="/demo">Explorar demonstração ${icon('diagonal')}</a>`}
    </div><div class="login-foot">© ${new Date().getFullYear()} Orlevet</div></section>
    <aside class="login-art"><div class="login-art-label"><span class="mark">${icon('paw')}</span><span>Gestão veterinária<br>e pet shop</span></div><div><strong>Mais tempo para<br>cuidar de quem importa.</strong></div></aside>
  </div>`)
}

export function publicSite(ctx, profile, logo, { booking, catalog } = {}) {
  const name = e(profile.name)
  const sector=publicSector(profile.kind)
  const design=sectorDetails[sector]
  const services = profile.services.split('\n').map(s=>s.trim()).filter(Boolean)
  const digits = profile.phone.replace(/\D/g,'')
  return layout(profile.name, `<div class="public-site ext-tenant-site" data-sector="${sector}" style="--tenant:${e(profile.color)}">
    <header>${logo?`<img src="${e(logo)}" alt="">`:icon('paw')}<strong>${name}</strong>${catalog?link('Loja',catalog,'cart'):''}${link('Área do tutor',booking||'/login','users')}</header>
    <section class="public-hero"><div><span>${e(profile.kind)}</span><h1>${e(profile.headline || profile.name)}</h1><p>${e(profile.description)}</p>
      <div class="ext-site-actions">${booking?link('Solicitar atendimento',booking,'calendar','primary'):''}
      ${digits?link('Ligar para a empresa','tel:+'+(digits.length<=11?'55':'')+digits,'arrow',booking?'secondary':'primary'):''}</div></div>
      <div class="tenant-hero-art"><img class="ext-site-hero-photo" src="/assets/${design.photo}" width="960" height="610" alt="" fetchpriority="high">
      ${logo?`<div class="site-emblem"><img src="${e(logo)}" alt=""></div>`:''}</div></section>
    ${services.length?`<section class="public-section" id="servicos"><h2>Serviços</h2><div class="public-services">${services.map(s=>`<div class="card">${icon('check')}${e(s)}</div>`).join('')}</div></section>`:''}
    ${profile.address||profile.phone?`<section class="public-section" id="contato"><h2>Contato</h2><p>${e(profile.address)}</p><p>${e(profile.phone)}</p></section>`:''}
    <footer>${name} <span>Site gerenciado com Orlevet</span></footer></div>`,{publicPage:true,styles:['/assets/extension.css?v=1','/assets/sector-design.css?v=1'],assistant:{
      kind:'site',company:profile.name,services:Boolean(services.length),contact:Boolean(profile.address||profile.phone)
    }})
}
