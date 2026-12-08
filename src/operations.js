import { clinicalModule, localDate as subscriptionDate, retailAppointmentServices, retailModule } from './plans.js'
import { all, one } from './db.js'
import { dayKey } from './pages.js'
import { money } from './pdv.js'
import { appointmentChip, billingControl, e, icon, link, shell } from './view.js'
import { forecastWeek } from './forecast.js'
import { preventionQueue } from './care.js'
import { functionOf } from './staff-functions.js'

const dayMs=86400000
const zone='America/Sao_Paulo'
const href=ctx=>ctx.base+'/empresa/'+ctx.company.slug
const pt=(date,options)=>new Intl.DateTimeFormat('pt-BR',{timeZone:zone,...options}).format(date)
const localDate=(day,hour='00:00:00')=>new Date(day+'T'+hour+'-03:00')
const owner=ctx=>ctx.company.role==='owner'
const reviewer=ctx=>retailModule(ctx.company)&&(owner(ctx)||Boolean(ctx.company.reviewer_id))
const minutes=now=>pt(now,{hour:'2-digit',minute:'2-digit'})

function serviceFilter(company) {
  const clinic=clinicalModule(company)
  const retail=retailModule(company)
  if (clinic&&retail) return {sql:'',args:[]}
  if (!clinic&&!retail) return {sql:' AND 1=0',args:[]}
  const qualifiers=retailAppointmentServices.map(()=>'?').join(',')
  return {sql:` AND service ${clinic?'NOT IN':'IN'} (${qualifiers})`,args:retailAppointmentServices}
}

async function counts(ctx,today) {
  const id=ctx.company.id
  const begin=+localDate(today)
  const scope=serviceFilter(ctx.company)
  const data=await one(ctx.db,`SELECT
    (SELECT count(*) FROM appointments WHERE company_id=? AND starts_at>=? AND starts_at<? AND status<>'Cancelado'${scope.sql}) AS booked,
    (SELECT count(*) FROM appointments WHERE company_id=? AND starts_at>=? AND starts_at<? AND status='Em atendimento'${scope.sql}) AS active,
    (SELECT count(*) FROM appointments a WHERE a.company_id=? AND a.billing_ready=1 AND a.status='Concluído'
      AND a.starts_at>=? AND a.starts_at<?${scope.sql} AND NOT EXISTS (
        SELECT 1 FROM appointment_sales l WHERE l.company_id=a.company_id AND l.appointment_id=a.id AND l.released_at IS NULL)) AS unbilled,
    (SELECT count(*) FROM products WHERE company_id=? AND item_type='goods' AND stock<=3) AS low,
    (SELECT count(*) FROM sales_carts WHERE company_id=? AND closed_at>=? AND closed_at<?) AS orders,
    (SELECT count(*) FROM booking_requests WHERE company_id=? AND status='pending'${scope.sql}) AS requests,
    (SELECT count(*) FROM care_cases WHERE company_id=? AND kind='grooming' AND finished_at IS NULL) AS grooming,
    (SELECT count(*) FROM store_orders WHERE company_id=? AND delivered_at IS NULL AND cancelled_at IS NULL) AS pickups`,
    id,today+'T00:00',today+'T24:00',...scope.args,id,today+'T00:00',today+'T24:00',...scope.args,
    id,dayKey(new Date(begin-6*dayMs))+'T00:00',today+'T24:00',...scope.args,id,id,begin,begin+dayMs,id,...scope.args,id,id)
  if (!retailModule(ctx.company)) {
    for (const field of ['unbilled','low','orders','grooming','pickups']) delete data[field]
  }
  if (ctx.company.crmv) data.preventive=(await preventionQueue(ctx,true)).total
  if (owner(ctx)&&retailModule(ctx.company)) {
    const row=await one(ctx.db,`SELECT COALESCE(sum(quantity*CAST(unit_price AS BIGINT)-discount),0) AS revenue
      FROM sales WHERE company_id=? AND created_at>=? AND created_at<?`,id,begin,begin+dayMs)
    data.revenue=money(row.revenue)
  }
  if (reviewer(ctx)) {
    const row=await one(ctx.db,`SELECT count(*) AS pending FROM sales_discounts d
      JOIN sales_cart_items i ON i.company_id=d.company_id AND i.id=d.item_id
      JOIN sales_carts c ON c.company_id=i.company_id AND c.id=i.cart_id
      WHERE d.company_id=? AND d.decision IS NULL AND i.removed_at IS NULL AND c.closed_at IS NULL AND c.cancelled_at IS NULL`,id)
    data.pending=row.pending
  }
  return data
}

export async function operationsLive(ctx) {
  const now=new Date()
  const today=dayKey(now)
  const values=await counts(ctx,today)
  if (functionOf(ctx.company)==='reception') {
    for (const key of ['orders','low','grooming','preventive','revenue']) delete values[key]
  }
  return {today,at:minutes(now),values}
}

async function history(ctx,start,days,financial) {
  const first=+localDate(start)
  const end=first+days*dayMs
  const scope=serviceFilter(ctx.company)
  const rows=financial?
    await all(ctx.db,`SELECT CAST((created_at-?)/86400000 AS INTEGER) AS day,
      SUM(quantity*CAST(unit_price AS BIGINT)-discount) AS value FROM sales
      WHERE company_id=? AND created_at>=? AND created_at<? GROUP BY day`,first,ctx.company.id,first,end):
    await all(ctx.db,`SELECT substr(starts_at,1,10) AS day,count(*) AS value FROM appointments
      WHERE company_id=? AND status='Concluído' AND starts_at>=? AND starts_at<?${scope.sql} GROUP BY day`,
      ctx.company.id,start+'T00:00',dayKey(new Date(end))+'T00:00',...scope.args)
  const values=new Map(rows.map(item=>[item.day,item.value]))
  return Array.from({length:days},(_,index)=>{
    const date=new Date(first+index*dayMs)
    const key=dayKey(date)
    return {key,label:pt(date,{day:'2-digit',month:'2-digit'}),value:values.get(financial?index:key)||0}
  })
}

function metrics(ctx,data) {
  const root=href(ctx)
  const paths=[
    owner(ctx)?['revenue','Vendas líquidas hoje','wallet','violet',root+'/vendas']:['orders','Vendas concluídas hoje','cart','violet',root+'/vendas'],
    ['booked','Agenda de hoje','calendar','teal',root+'/agenda'],
    ['active','Em atendimento','activity','blue',root+'/agenda'],
    ['low','Estoque baixo','box','amber',root+'/estoque?baixo=1']
  ]
  const visible=retailModule(ctx.company)?paths:paths.filter(([key])=>['booked','active'].includes(key))
  return `<section class="ops-metrics" aria-label="Indicadores do dia">${visible.map(([key,label,symbol,color,url])=>
    `<a class="ops-metric ops-${color}" href="${e(url)}"><span class="ops-stat-icon">${icon(symbol)}</span>
      <div><span>${e(label)}</span><strong data-ops-value="${key}">${e(data[key])}</strong></div>
      <span class="ops-stat-arrow">${icon('diagonal')}</span></a>`).join('')}</section>`
}

function radar(ctx,data) {
  const root=href(ctx)
  const items=[['requests','Solicitações de agenda','clock','blue',root+'/solicitacoes']]
  if (retailModule(ctx.company)) items.push(
    ['pickups','Pedidos para retirada','cart','teal',root+'/pedidos'],
    ['grooming','Banho e tosa em andamento','paw','violet',root+'/cuidados?area=grooming'],
    ['unbilled','Atendimentos para cobrar','wallet','violet',root+'/agenda?cobrancas=1'],
    ['low','Mercadorias com até 3 unidades','box','amber',root+'/estoque?baixo=1']
  )
  if (ctx.company.crmv) items.push(['preventive','Vacinas vencidas ou nesta semana','shield','teal',root+'/cuidados#prevencao'])
  if (reviewer(ctx)) items.unshift(['pending','Descontos aguardando revisão','shield','blue',root+'/retaguarda'])
  items.sort((a,b)=>Number(data[b[0]]>0)-Number(data[a[0]]>0))
  return `<section class="ops-card ops-radar"><header><span class="ops-heading-icon">${icon('activity')}</span><div><h2>Radar da operação</h2>
    <p>Filas de trabalho da equipe</p></div></header>
    <div class="ops-radar-list">${items.map(([key,title,symbol,color,path])=>`<a href="${e(path)}" class="ops-radar-row ops-${color}">
      <span class="ops-stat-icon">${icon(symbol)}</span><span>${e(title)}</span><strong data-ops-value="${key}">${data[key]}</strong>${icon('chevron')}</a>`).join('')}</div>
    ${ctx.url.pathname===root+'/inteligencia'?'':`<a class="ops-radar-forecast" href="${root}/inteligencia"><span>${icon('spark')} Inteligência da operação</span>${icon('arrow')}</a>`}
  </section>`
}

function trendChart(ctx,series,financial) {
  const root=href(ctx)
  const max=Math.max(1,...series.map(item=>item.value))
  const total=series.reduce((sum,item)=>sum+item.value,0)
  return `<section class="ops-card ops-trend"><header><div><h2>${financial?'Vendas no período':'Atendimentos concluídos'}</h2>
    <p>${financial?money(total):total+' concluído(s)'}${financial?' em vendas líquidas':''}</p></div>
    <nav class="ops-segments" aria-label="Período do gráfico">${[7,14].map(days=>`<a href="${root}?periodo=${days}" ${series.length===days?'aria-current="page"':''}>${days} dias</a>`).join('')}</nav></header>
    <div class="ops-bars ${series.length===14?'many-days':''}" role="img" aria-label="${e(series.map(item=>item.label+' '+(financial?money(item.value):item.value)).join(', '))}">
      ${series.map(item=>`<div class="ops-bar" title="${item.label} · ${e(financial?money(item.value):item.value)}">
        <div class="ops-bar-slot"><i style="--bar:${Math.round(item.value/max*100)}%"></i></div><small>${item.label}</small></div>`).join('')}
    </div>
    <details class="ops-chart-data"><summary>Ver valores por dia</summary>
      <dl>${series.map(item=>`<div><dt>${item.label}</dt><dd>${e(financial?money(item.value):item.value)}</dd></div>`).join('')}</dl></details>
  </section>`
}

export async function dashboard(ctx) {
  const root=href(ctx)
  const now=new Date()
  const today=dayKey(now)
  const retail=retailModule(ctx.company)
  const financial=owner(ctx)&&retail
  const periodEnd=Math.max(ctx.company.trial_ends_at||0,ctx.company.paid_until||0)
  const scope=serviceFilter(ctx.company)
  const duration=ctx.url.searchParams.get('periodo')==='14'?14:7
  const start=dayKey(new Date(+localDate(today)-(duration-1)*dayMs))
  const [data,series,agenda]=await Promise.all([
    counts(ctx,today),history(ctx,start,duration,financial),
    all(ctx.db,`SELECT a.id,a.service,a.status,a.starts_at,a.billing_ready,p.name AS pet,s.id AS cart_id,s.operator_id,s.closed_at
      FROM appointments a JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id
      LEFT JOIN appointment_sales l ON l.company_id=a.company_id AND l.appointment_id=a.id AND l.released_at IS NULL
      LEFT JOIN sales_carts s ON s.company_id=l.company_id AND s.id=l.cart_id
      WHERE a.company_id=? AND a.starts_at>=? AND a.starts_at<? AND a.status<>'Cancelado'${scope.sql}
      ORDER BY CASE a.status WHEN 'Em atendimento' THEN 0 WHEN 'Agendado' THEN 1 ELSE 2 END,a.starts_at LIMIT 6`,
      ctx.company.id,today+'T00:00',today+'T24:00',...scope.args)
  ])
  const hour=Number(pt(now,{hour:'2-digit',hourCycle:'h23'}))
  const greeting=hour<12?'Bom dia':hour<18?'Boa tarde':'Boa noite'
  return shell(ctx,'Central de operação',`
  <div class="ops-home" data-ops-url="${root}/operacao/ao-vivo" data-ops-day="${today}">
    <div class="ops-top"><div><h1>Central de operação</h1><p>${e(pt(now,{weekday:'long',day:'numeric',month:'long'}))}</p></div>
      <span class="ops-live"><i></i><span data-ops-updated>Atualizado às ${minutes(now)}</span></span></div>
    ${!ctx.demo&&owner(ctx)?`<div class="notice good ops-subscription">
      ${ctx.company.subscription_plan?`<span>${ctx.company.paid_until>Date.now()?'Assinatura ativa até':'Teste gratuito até'}
        <strong>${e(subscriptionDate(periodEnd))}</strong></span>`:'<span>Compare os planos disponíveis para sua empresa.</span>'}
      ${link('Minha assinatura',root+'/assinatura','wallet')}</div>`:''}
    <section class="ops-hero"><div class="ops-hero-copy"><p class="ops-company-tag">${icon('paw')} ${e(ctx.company.kind)}</p>
      <h2>${greeting}, ${e(ctx.user.name.trim().split(/\s+/)[0])}.</h2>
      <p>Da chegada do pet ao reencontro com o tutor. Veja o que precisa de atenção na operação.</p>
      <div class="ops-hero-actions">${ctx.company.crmv?link('Abrir Central veterinária',root+'/veterinaria','activity','primary'):
        owner(ctx)&&clinicalModule(ctx.company)?link('Configurar acesso veterinário',root+'/equipe#acesso-veterinario','shield','primary'):''}
      ${link('Portal do Parceiro',root+'/parceiro','spark')}${link('Central de cuidados',root+'/cuidados','paw')}${retail?link('Abrir PDV',root+'/pdv','cart'):''}</div></div>
      <img src="/assets/operacao-veterinaria.webp" alt="" width="960" height="610" fetchpriority="high"><div class="ops-hero-shade" aria-hidden="true"></div></section>
    ${metrics(ctx,data)}
    <div class="ops-columns">${trendChart(ctx,series,financial)}${radar(ctx,data)}</div>
    <section class="ops-card ops-agenda"><header><div><h2>Atendimentos de hoje</h2><p>Em atendimento e próximos horários</p></div>
    ${link('Agenda completa',root+'/agenda','chevron')}</header>
    ${agenda.length?`<ul>${agenda.map(a=>`<li><span class="ops-appointment-time">${e(a.starts_at.slice(11,16))}</span>
      <span class="ops-stat-icon">${icon('paw')}</span><div class="ops-pet-name"><strong>${e(a.pet)}</strong><small>${e(a.service)}</small></div>
      ${appointmentChip(a.status)}${billingControl(ctx,root,a)}</li>`).join('')}</ul>`:
      `<div class="ops-agenda-empty">${icon('calendar')} Nenhum atendimento registrado para hoje.</div>`}</section>
  </div>`,{scripts:['/assets/operations.js?v=2']})
}

export async function intelligencePage(ctx) {
  const root=href(ctx)
  const today=dayKey()
  const end=+localDate(today)
  const first=+localDate(dayKey(new Date(ctx.company.created_at)))
  const elapsed=Math.max(0,Math.min(56,Math.floor((end-first)/dayMs)))
  const start=dayKey(new Date(end-elapsed*dayMs))
  const retail=retailModule(ctx.company)
  const financial=owner(ctx)&&retail
  const [series,overview,demand]=await Promise.all([
    elapsed?history(ctx,start,elapsed,financial):[],
    counts(ctx,today),
    retail&&elapsed>=14?all(ctx.db,`SELECT p.id,p.name,p.stock,SUM(s.quantity) AS quantity FROM sales s
      JOIN products p ON p.company_id=s.company_id AND p.id=s.product_id AND p.item_type='goods'
      WHERE s.company_id=? AND s.created_at>=? AND s.created_at<? GROUP BY p.id,p.name,p.stock
      HAVING COUNT(DISTINCT CAST((s.created_at-?)/86400000 AS INTEGER))>=3`,ctx.company.id,end-28*dayMs,end,end-28*dayMs):[]
  ])
  const coverage=demand.map(item=>({...item,days:item.stock*Math.min(28,elapsed)/item.quantity}))
    .filter(item=>item.days<=14).sort((a,b)=>a.days-b.days).slice(0,8)
  const estimate=forecastWeek(series.map(item=>item.value))
  const format=financial?money:value=>new Intl.NumberFormat('pt-BR').format(value)
  const metric=financial?'vendas líquidas':'atendimentos concluídos'
  const learned=estimate?`<article class="ops-card ops-insight-result"><header><span class="ops-heading-icon">${icon('trend')}</span>
    <div><h2>Previsão de ${metric}</h2><p>Hoje e próximos seis dias</p></div></header>
    <strong class="ops-forecast-total">${e(format(estimate.total))}</strong>
    <p>${e(estimate.model)} · ${estimate.sample} dias de histórico</p>
    <ol class="ops-forecast-days">${estimate.days.map((amount,index)=>`<li><span>${pt(new Date(end+index*dayMs),{weekday:'short',day:'2-digit',month:'2-digit'})}</span>
      <strong>${e(format(amount))}</strong></li>`).join('')}</ol>
    <p class="ops-model-note">Erro médio diário de ${e(format(estimate.error))} no teste retrospectivo dos últimos sete dias. A estimativa varia com a operação.</p></article>`:
    `<article class="ops-card ops-insight-result"><header><span class="ops-heading-icon">${icon('trend')}</span>
    <div><h2>Previsão de ${metric}</h2><p>Histórico em formação</p></div></header>
    <p>O modelo precisa de 21 dias completos, com registros em pelo menos 5 dias. Já há ${series.length} dia(s) de histórico e ${series.filter(day=>day.value>0).length} dia(s) com movimento.</p></article>`
  return shell(ctx,'Inteligência',`<div class="ops-top"><div><h1>Inteligência da operação</h1>
    <p>Previsões com dados do seu estabelecimento</p></div>${link('Voltar à central',root,'grid')}</div>
    <div class="ops-columns ops-insights">${learned}${radar(ctx,overview)}</div>
    ${retail?`<section class="ops-card ops-method"><header><div><h2>Projeção de reposição</h2><p>Mercadorias com cobertura estimada de até 14 dias</p></div>
      ${link('Abrir estoque',root+'/estoque','box')}</header>
      ${coverage.length?`<ul class="ops-forecast-days">${coverage.map(item=>`<li><span>${e(item.name)} · ${item.stock} em estoque</span>
        <strong>${item.days===0?'Sem saldo':item.days<1?'Menos de 1 dia':Math.round(item.days)+' dias'}</strong></li>`).join('')}</ul>`:
        '<p>Nenhuma projeção de reposição disponível. O cálculo usa até 28 dias completos, com venda da mercadoria em pelo menos três dias.</p>'}</section>`:''}
    <section class="ops-card ops-method"><h2>Como a estimativa é calculada</h2>
    <p>O sistema compara três modelos de previsão no histórico da empresa e usa aquele com menor erro retrospectivo.
    A série usa ${financial?'vendas registradas no caixa após descontos':'atendimentos concluídos conforme a data da agenda'} e exclui o dia atual da análise.
    O processamento é local ao servidor e usa somente totais diários.</p></section>`)
}
