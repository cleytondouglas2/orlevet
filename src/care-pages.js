import {handoff} from './agenda-detail.js'
import {brl,catalogItems,packageBalances} from './pet-catalog.js'
import {vaccineOptions} from './catalog/pet-vaccines.js'
import { clinicalModule } from './plans.js'
import { token } from './auth.js'
import { all, audit, one } from './db.js'
import { careKinds, careRoot, dateKey, displayDate, displayTime, getCase, nextSteps, patientCases, preventionQueue, stepName, workflows } from './care.js'
import { canOperateCash, functionOf, isClinicalOperator, serviceDepartment } from './staff-functions.js'
import { button, card, chip, csrf, dataTable, e, empty, field, flash, headline, icon, link, shell } from './view.js'
import { vaccineLabelField, vaccinationScripts, vaccinationStyles } from './vaccine-presentation.js'
import { issueTag, pickupForm, scaleControl, visitAssets } from './visit-pages.js'

export const extensionAssets={styles:['/assets/extension.css?v=1']}
export const operationField=()=>`<input type="hidden" name="operation" value="${token()}">`
export const startForm=(ctx,route,fields)=>`<form method="post" action="${e(route)}" class="stack">${csrf(ctx)}${operationField()}${fields}</form>`
export const vaccineForm=(ctx,action,pet,scheduled)=>startForm(ctx,action,
  (scheduled?`<input type="hidden" name="vaccine_appointment" value="${scheduled.id}"><p>Prevista na agenda: ${e(scheduled.item||'vacinação')}.</p>`:'')+
  (vaccineOptions(pet?.species,pet?.breed).length?field('Vacinas do catálogo','catalog_vaccine',{
    choices:vaccineOptions(pet.species,pet.breed).map(name=>[name,name]),value:scheduled?.item
  }):'')+field('Outra vacina (nome no rótulo)','name',{max:100,value:scheduled?.item&&!vaccineOptions(pet?.species,pet?.breed).includes(scheduled.item)?scheduled.item:'',required:!vaccineOptions(pet?.species,pet?.breed).length&&!scheduled})+
  '<p>Selecione a vacina ou digite o nome do rótulo. A indicação e o reforço são definidos pelo veterinário.</p>'+
  field('Fabricante','manufacturer',{required:true,max:90})+
  field('Lote','batch',{required:true,max:50})+field('Validade do lote','expires_on',{type:'date',required:true})+
  field('Aplicada em','applied_on',{type:'date',required:true,value:dateKey()})+
  field('Próximo reforço (dia, mês e ano)','due_on',{type:'date'})+vaccineLabelField()+button('Registrar aplicação','shield'))

const saved=ctx=>flash(ctx.url.searchParams.has('salvo')?'Registro salvo.':'')
const areaRoot=ctx=>careRoot(ctx)+'/cuidados'
const formatWeight=grams=>new Intl.NumberFormat('pt-BR',{minimumFractionDigits:0,maximumFractionDigits:3}).format(grams/1000)+' kg'
const serviceAssets={styles:[...extensionAssets.styles,'/assets/service-panels.css']}
const stageIcons=['paw','activity','clock','spark','shield','check']

function state(item) {
  if (item.outcome==='cancelled') return chip('Cancelado','gray')
  return chip(stepName(item),item.finished_at?'green':'blue')
}

function serviceHeader(kind,subtitle,actions,title=workflows[kind].name) {
  return `<header class="service-hero service-${kind}"><div><h1>${e(title)}</h1><p>${e(subtitle)}</p>
    <div class="service-actions">${actions}</div></div><img src="/assets/operacao-${kind}.webp" alt="" width="480" height="620" fetchpriority="high"></header>`
}

function serviceCase(ctx,item,root) {
  const boarding=item.kind==='boarding'
  const initial=Array.from(item.pet)[0]?.toLocaleUpperCase('pt-BR')||'P'
  return `<article class="service-case"><header><span class="service-avatar">${item.has_photo?
    `<img src="${e(careRoot(ctx)+'/pacientes/'+item.pet_id+'/foto')}" alt="" loading="lazy">`:e(initial)}</span>
    <div><h3>${e(item.pet)}</h3><p>${e(item.tutor)}</p></div></header>
    <p>${e(item.title)}</p><div class="service-case-info">${state(item)}${item.space?chip(item.space,'gray'):''}
      <time>${e(displayTime(item.created_at))}</time></div>
    ${link(boarding?'Acompanhar estadia':'Acompanhar serviço',root+'/atendimento/'+item.id,'arrow')}</article>`
}

function serviceHistory(recent,root) {
  return `<details class="service-history"><summary>Histórico recente</summary>
    ${recent.length?dataTable(['Pet','Serviço','Situação','Encerrado em',''],recent.map(item=>[
      e(item.pet),e(item.title),state(item),e(displayTime(item.finished_at)),link('Ver histórico',root+'/atendimento/'+item.id,'clock')
    ])):empty('clock','Nenhum atendimento encerrado','As entregas e os cancelamentos aparecem aqui.')}</details>`
}

function spaceMap(ctx,spaces,root) {
  return `<section class="service-section" id="vagas"><header><div><h2>Mapa de vagas</h2><p>Veja quais espaços estão livres e acompanhe os pets hospedados.</p></div>
    ${ctx.company.role==='owner'?`<details class="service-config"><summary>Adicionar vaga</summary>${startForm(ctx,root+'/espacos',
      `<input type="hidden" name="kind" value="boarding">${field('Nome da vaga','name',{required:true,max:70})}${button('Salvar vaga','plus')}`)}</details>`:''}</header>
    ${spaces.length?`<div class="service-space-grid">${spaces.map(space=>{
      const status=space.case_id?'ocupada':space.active?'livre':'bloqueada'
      return `<article class="service-space service-space-${status}"><div class="service-space-top"><span class="service-avatar">${icon(space.case_id?'paw':space.active?'building':'shield')}</span>
        ${chip(status==='ocupada'?'Ocupada':status==='livre'?'Disponível':'Bloqueada',space.case_id?'blue':space.active?'green':'gray')}</div>
        <h3>${e(space.name)}</h3>${space.case_id?`<p>${e(space.pet)}</p>${link('Ver estadia',root+'/atendimento/'+space.case_id,'arrow')}`:
          (space.active?link('Receber nesta vaga',root+'?area=boarding&vaga='+space.id+'#recepcao','plus'):'')+
          (ctx.company.role==='owner'?startForm(ctx,root+'/espacos/'+space.id,`<button class="button secondary">${space.active?'Bloquear vaga':'Liberar vaga'}</button>`):'')}</article>`
    }).join('')}</div>`:empty('building','Nenhuma vaga cadastrada','O administrador pode adicionar vagas neste painel.')}</section>`
}

async function servicePage(ctx,kind) {
  const {db,company,url}=ctx
  const root=areaRoot(ctx)
  const flow=workflows[kind]
  const boarding=kind==='boarding'
  const [patients,active,recent,spaces,catalog,balances]=await Promise.all([
    all(db,`SELECT p.id,p.name,c.name AS tutor FROM pets p JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id
      WHERE p.company_id=? ORDER BY p.name,p.id`,company.id),
    all(db,`SELECT b.id,b.pet_id,b.title,b.stage,b.kind,b.created_at,b.finished_at,b.outcome,p.name AS pet,p.photo IS NOT NULL AS has_photo,
      c.name AS tutor,s.name AS space FROM care_cases b JOIN pets p ON p.company_id=b.company_id AND p.id=b.pet_id
      JOIN clients c ON c.company_id=b.company_id AND c.id=b.client_id LEFT JOIN care_spaces s ON s.company_id=b.company_id AND s.id=b.space_id
      WHERE b.company_id=? AND b.kind=? AND b.finished_at IS NULL ORDER BY b.created_at,b.id`,company.id,kind),
    all(db,patientCases+` WHERE b.company_id=? AND b.kind=? AND b.finished_at IS NOT NULL ORDER BY b.finished_at DESC,b.id DESC LIMIT 30`,company.id,kind),
    boarding?all(db,`SELECT s.id,s.name,s.active,b.id AS case_id,p.name AS pet FROM care_spaces s
      LEFT JOIN care_cases b ON b.company_id=s.company_id AND b.space_id=s.id AND b.finished_at IS NULL
      LEFT JOIN pets p ON p.company_id=b.company_id AND p.id=b.pet_id WHERE s.company_id=? AND s.kind='boarding' ORDER BY s.name,s.id`,company.id):[],catalogItems(ctx,kind),packageBalances(ctx,kind)
  ])
  const free=spaces.filter(space=>space.active&&!space.case_id)
  const occupied=spaces.filter(space=>space.case_id)
  const blocked=spaces.length-free.length-occupied.length
  const stages=flow.stages.slice(0,-1).map((label,index)=>({label,index,cases:active.filter(item=>item.stage===index)}))
  const chosen=stages.find(step=>String(step.index)===url.searchParams.get('etapa'))
  const stageRoot=root+'?area='+kind
  const counts=boarding?[
    ['Disponíveis',free.length,'green','building'],['Ocupadas',occupied.length,'blue','paw'],['Bloqueadas',blocked,'amber','shield']
  ]:[['Na fila',active.length,'blue','paw'],['Em execução',active.filter(item=>item.stage>0&&item.stage<stages.length-1).length,'violet','activity'],
    ['Prontos para retirada',stages.at(-1).cases.length,'green','check']]
  const metrics=`<div class="service-metrics">${counts.map(([label,count,tone,symbol])=>`<article class="service-metric service-tone-${tone}">
    <span>${icon(symbol)}</span><div><strong>${count}</strong><small>${label}</small></div></article>`).join('')}</div>`
  const appointment=url.searchParams.get('agendamento')
  const scheduled=/^\d{1,12}$/.test(appointment||'')?await handoff(ctx,Number(appointment),boarding?'Hospedagem':'Banho e tosa'):null
  const purchasable=catalog.filter(i=>i.active&&i.category!=='extra')
  const extras=catalog.filter(i=>i.active&&i.category==='extra')
  const selection=(purchasable.length||balances.length)?`
    ${purchasable.length?field('Serviço ou pacote','service_product',{choices:purchasable.map(i=>[i.id,i.name+' · '+brl(i.price)]),value:scheduled?.product_id}):''}
    ${purchasable.length?field('Quantidade do serviço avulso','service_quantity',{type:'number',value:1}):''}
    ${balances.length?field('Usar um saldo já pago','use_package',{choices:balances.map(i=>[i.case+':'+i.id,(patients.find(p=>p.id===i.pet)?.name||'Pet')+' · '+i.name+' ('+i.left+' disponíveis) · '+i.package])}):''}
    ${extras.length?`<fieldset class="service-choice-grid"><legend>Adicionais</legend>${extras.map(i=>`<label><input type="checkbox" name="service_extras" value="${i.id}"> ${e(i.name)} · ${e(brl(i.price))}</label>`).join('')}</fieldset>`:''}`:''
  const start=(!boarding||free.length)&&patients.length?startForm(ctx,root+'/abrir',`<input type="hidden" name="kind" value="${kind}">
    ${scheduled?`<input type="hidden" name="appointment" value="${scheduled.id}"><p>Agendado: ${e(scheduled.item||flow.name)}</p>`:''}
    ${url.searchParams.has('visita')?`<input type="hidden" name="visit" value="${e(url.searchParams.get('visita'))}">`:''}
    ${field('Paciente','pet',{choices:patients.map(p=>[p.id,p.name+' · '+p.tutor]),required:true,value:scheduled?.pet_id||url.searchParams.get('patient')})}
    ${boarding?field('Vaga disponível','space',{choices:free.map(s=>[s.id,s.name]),required:true,value:url.searchParams.get('vaga')}):''}
    ${selection}
    ${field('Descrição para atendimento fora do catálogo','title',{max:120,value:scheduled&&!scheduled.product_id?scheduled.item:'',required:!selection&&!scheduled?.item,placeholder:'Preencha se não selecionar um item'})}
    ${field('Observação para a equipe','internal_note',{max:1600,multiline:true})}${button(boarding?'Confirmar entrada':'Receber para o serviço','check')}`):
    `<p>${patients.length?'Não há vagas disponíveis neste momento.':'Cadastre um paciente para registrar a entrada.'}</p>`+
    (patients.length?'':link('Cadastrar paciente',careRoot(ctx)+'/pacientes/novo','plus'))
  const filters=`<nav class="service-filters" aria-label="Filtrar por etapa"><a href="${e(stageRoot)}#atendimentos"${chosen?'':' aria-current="page"'}>Todas <b>${active.length}</b></a>
    ${stages.map(step=>`<a href="${e(stageRoot+'&etapa='+step.index)}#atendimentos"${chosen===step?' aria-current="page"':''}>${step.label} <b>${step.cases.length}</b></a>`).join('')}</nav>`
  const columns=`<div class="service-board">${(chosen?[chosen]:stages).map(({index,label,cases})=>`<section class="service-lane service-stage-${index}">
    <h3>${icon(stageIcons[index]||'check')} ${label} <span>${cases.length}</span></h3>
    ${cases.length?cases.map(item=>serviceCase(ctx,item,root)).join(''):'<p class="service-lane-empty">Nenhum pet nesta etapa.</p>'}</section>`).join('')}</div>`
  const subtitle=boarding?'Acompanhe as vagas, organize as entradas e registre a saída de cada pet.':'Acompanhe cada pet da chegada à retirada e encontre os serviços por etapa.'
  return shell(ctx,flow.name,`<div class="service-page service-${kind}">${serviceHeader(kind,subtitle,
    link(boarding?'Registrar entrada':'Receber pet','#recepcao','plus','primary')+
    (boarding?link('Ver vagas','#vagas','grid'):link('Ver fila','#atendimentos','grid'))+link('Central de cuidados',root,'chevron')+(company.role==='owner'?link('Serviços, pacotes e preços',careRoot(ctx)+'/catalogo-pet/'+kind,'box'):''))}
    ${saved(ctx)}${metrics}${boarding?spaceMap(ctx,spaces,root):''}
    <section class="service-section" id="atendimentos"><header><div><h2>${boarding?'Pets em atendimento':'Fila de banho e tosa'}</h2>
    <p>${boarding?'Veja os pets recebidos e os que já estão hospedados.':'Toque em uma etapa para ver os pets que estão nela.'}</p></div></header>${filters}${columns}</section>
    <div class="service-bottom"><section id="recepcao" class="service-section"><h2>${boarding?'Registrar entrada':'Receber pet'}</h2>${start}</section>
    ${serviceHistory(recent,root)}</div></div>`,{...serviceAssets,serviceArea:kind})
}

export async function carePage(ctx) {
  const {db,company,url}=ctx
  const root=areaRoot(ctx)
  const kinds=careKinds(company)
  const areas=company.role==='owner'&&clinicalModule(company)&&!company.crmv?[...kinds,'hospital']:kinds
  const area=areas.includes(url.searchParams.get('area'))?url.searchParams.get('area'):null
  if (area==='grooming'||area==='boarding') return servicePage(ctx,area)
  const flow=workflows[area]
  const canTreat=kinds.includes(area)
  const clinicalSection=flow?.clinical&&canTreat?(area==='hospital'?'internacoes':'exames'):null
  const [counts,patients,doses,cases,spaces]=await Promise.all([
    all(db,'SELECT kind,COUNT(*) AS total FROM care_cases WHERE company_id=? AND finished_at IS NULL GROUP BY kind',company.id),
    all(db,`SELECT p.id,p.name,p.species,c.name AS tutor FROM pets p JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id
      WHERE p.company_id=? ORDER BY p.name,p.id LIMIT 500`,company.id),
    company.crmv?preventionQueue(ctx):[],
    canTreat?all(db,patientCases+` WHERE b.company_id=? AND b.kind=? ORDER BY CASE WHEN b.finished_at IS NULL THEN 0 ELSE 1 END,b.id DESC LIMIT 80`,company.id,area):[],
    flow?.space?all(db,`SELECT s.*,b.id AS case_id,${canTreat?'p.name':'NULL'} AS pet FROM care_spaces s
      LEFT JOIN care_cases b ON b.company_id=s.company_id AND b.space_id=s.id AND b.finished_at IS NULL
      LEFT JOIN pets p ON p.company_id=b.company_id AND p.id=b.pet_id
      WHERE s.company_id=? AND s.kind=? ORDER BY s.name`,company.id,area):[]
  ])
  const modes=clinicalSection?'':`<nav class="ext-cards" aria-label="Áreas de cuidado">${areas.map(kind=>{
    const item=workflows[kind]
    return `<a class="ext-option ${area===kind?'selected':''}" href="${root}?area=${kind}"><span class="tile lilac">${icon(item.icon)}</span>
      <span><strong>${item.name}</strong><small>${kinds.includes(kind)?(counts.find(c=>c.kind===kind)?.total||0)+' em andamento':'Mapa de leitos'}</small></span>${icon('arrow')}</a>`
  }).join('')}</nav>`
  const patientPicker=id=>`<select name="patient" required><option value="">Selecione um paciente</option>${patients.map(p=>`<option value="${p.id}"${String(p.id)===id?' selected':''}>${e(p.name)} · ${e(p.tutor)}</option>`).join('')}</select>`
  const overview=card('Ficha de acompanhamento',patients.length?`<form class="ext-patient-selector" method="get" action="${root}/paciente">
    <label class="field"><span>Paciente</span>${patientPicker(url.searchParams.get('patient'))}</label>${button('Abrir ficha','arrow')}</form>`:
    link('Cadastrar paciente',careRoot(ctx)+'/pacientes','paw'))+
    (company.crmv?`<div id="prevencao">`+card('Vacinas vencidas ou nos próximos 7 dias',doses.length?dataTable(['Paciente','Vacina','Próximo reforço'],doses.map(item=>[
      link(item.pet,root+'/paciente/'+item.pet_id,'paw'),e(item.name),chip(displayDate(item.due_on),item.due_on<dateKey()?'rose':'amber')
    ])):empty('check','Sem reforços nessa janela','As datas informadas na carteira de vacinação alimentam esta fila.'))+'</div>':'')
  if (!area) return shell(ctx,'Central de cuidados',headline('Central de cuidados','Acompanhe cada paciente, da prevenção à alta.')+saved(ctx)+modes+overview,extensionAssets)
  const free=spaces.filter(s=>s.active&&!s.case_id)
  const appointment=url.searchParams.get('agendamento')
  const labBooking=area==='lab'&&/^\d{1,12}$/.test(appointment||'')?await handoff(ctx,Number(appointment),'Exame'):null
  const planned=labBooking&&(!labBooking.veterinarian_id||labBooking.veterinarian_id===ctx.user.id||company.role==='owner')?labBooking:null
  const start=(!flow.space||free.length)&&patients.length?startForm(ctx,root+'/abrir',`<input type="hidden" name="kind" value="${area}">
    ${planned?`<input type="hidden" name="appointment" value="${planned.id}">`: ''}
    ${url.searchParams.has('visita')?`<input type="hidden" name="visit" value="${e(url.searchParams.get('visita'))}">`:''}
    ${field('Paciente','pet',{choices:patients.map(p=>[p.id,p.name+' · '+p.tutor]),required:true,value:planned?.pet_id||url.searchParams.get('patient')})}
    ${flow.space?field(flow.space,'space',{choices:free.map(s=>[s.id,s.name]),required:true}):''}
    ${field(area==='lab'?'Nome do exame':'Identificação do atendimento','title',{max:120,value:planned?.item,required:true,placeholder:flow.name})}
    ${field('Observação interna','internal_note',{max:1600,multiline:true})}${button('Iniciar atendimento','plus')}`):
    `<p>${!patients.length?'Cadastre um paciente para iniciar um atendimento.':`Disponibilize um${area==='boarding'?'a':''} ${flow.space.toLowerCase()} para iniciar um atendimento.`}</p>`
  const board=card('Fila de '+flow.name.toLocaleLowerCase('pt-BR'),cases.length?dataTable(['Paciente','Atendimento','Etapa','Entrada',''],cases.map(item=>[
    `<a class="text-link" href="${clinicalSection?careRoot(ctx)+'/veterinaria/paciente/':root+'/paciente/'}${item.pet_id}">${e(item.pet)}</a>`,`${e(item.title)}${item.space?`<small>${e(item.space)}</small>`:''}`,state(item),
    e(displayTime(item.created_at)),link('Acompanhar',root+'/atendimento/'+item.id,'arrow')
  ])):empty(flow.icon,'Nenhum atendimento registrado','A fila é atualizada conforme a equipe avança as etapas.'))
  const map=flow.space?card(area==='hospital'?'Mapa de leitos':'Mapa de vagas',
    `<div class="ext-cards">${spaces.map(item=>`<article class="ext-space"><strong>${e(item.name)}</strong>
        ${item.case_id?(canTreat?link(item.pet,root+'/atendimento/'+item.case_id,'paw'):chip('Ocupado','blue')):chip(item.active?'Disponível':'Bloqueado',item.active?'green':'gray')}
        ${company.role==='owner'&&!item.case_id?startForm(ctx,root+'/espacos/'+item.id,button(item.active?'Bloquear':'Liberar','shield')):''}</article>`).join('')}</div>`+
    (company.role==='owner'?startForm(ctx,root+'/espacos',`<input type="hidden" name="kind" value="${area}">${field('Nome de identificação','name',{required:true,max:70})}${button('Adicionar espaço')}`):'')):''
  return shell(ctx,clinicalSection?flow.name:'Central de cuidados',headline(flow.name,canTreat?'Registre entradas, acompanhe as etapas e compartilhe atualizações com o tutor.':
    'Configure leitos e veja quais estão disponíveis.',clinicalSection?link('Central veterinária',careRoot(ctx)+'/veterinaria','grid'):link('Central de cuidados',root,'grid'))+
    saved(ctx)+modes+(canTreat?`<div class="ext-split"><div>${board}${map}</div>${card('Novo atendimento',start)}</div>`:map),{...extensionAssets,clinicalSection})
}

export async function casePage(ctx,id,errors) {
  const item=await getCase(ctx,id,errors)
  const root=areaRoot(ctx)
  const flow=workflows[item.kind]
  const tag=item.outcome==='cancelled'?'':issueTag(ctx,'case',id)
  if (flow.clinical) await audit(ctx.db,ctx.company.id,ctx.user.id,'Acompanhamento clínico consultado',item.id)
  const events=await all(ctx.db,`SELECT t.*,u.name AS author FROM care_events t JOIN users u ON u.id=t.author_id
    WHERE t.company_id=? AND t.case_id=? ORDER BY t.id DESC LIMIT 120`,ctx.company.id,id)
  const timeline=`<ol class="ext-steps">${flow.stages.map((label,index)=>`<li class="${index===item.stage?'current':index<item.stage?'past':''}"${index===item.stage?' aria-current="step"':''}>${e(label)}</li>`).join('')}</ol>`
  const log=card('Histórico do atendimento',`<ol class="ext-history">${events.map(event=>`<li><span>${e(displayTime(event.created_at))} · ${e(event.author)}</span>
    <strong>${e(stepName(item,event.stage))}</strong>
    ${event.internal_note?`<p>${e(event.internal_note)}</p>`:''}
    ${event.shared_note?`<p class="ext-shared">${icon('check')} <span>Portal do tutor · ${e(event.shared_note)}</span></p>`:''}</li>`).join('')}</ol>`)
  const base=root+'/atendimento/'+id
  const internal=field('Observação interna','internal_note',{max:1600,multiline:true})
  const stages=nextSteps(item)
  const publish=field('Resumo para o tutor','shared_note',{max:650,multiline:true,placeholder:'Preencha apenas o que pode ser compartilhado'})
  const actions=item.finished_at?'':card('Próxima etapa',startForm(ctx,base+'/avancar',
    field('Etapa','stage',{choices:stages.map(index=>[index,flow.stages[index]]),required:true,value:stages[0]})+
    internal+(item.kind==='lab'&&!stages.includes(flow.stages.length-1)?'':publish)+button('Atualizar etapa','arrow')))+
    card('Registrar acompanhamento',startForm(ctx,base+'/anotar',internal+(item.kind==='lab'?'':publish)+button('Salvar acompanhamento','check'))+
      `<details class="ext-cancel"><summary>Cancelar atendimento</summary>${startForm(ctx,base+'/cancelar',field('Motivo do cancelamento','internal_note',{max:1600,multiline:true,required:true})+button('Confirmar cancelamento','x'))}</details>`)
  const clinicalSection=item.kind==='hospital'?'internacoes':item.kind==='lab'?'exames':null
  const patient=serviceDepartment(ctx.company)?'':clinicalSection?
    link('Ficha veterinária',careRoot(ctx)+'/veterinaria/paciente/'+item.pet_id+(item.kind==='hospital'?'?internacao='+item.id:''),'activity','primary'):
    link('Ficha do paciente',root+'/paciente/'+item.pet_id,'paw')
  if (item.kind==='grooming'||item.kind==='boarding') {
    const quoted=await one(ctx.db,'SELECT lines,total FROM pet_case_catalog WHERE company_id=? AND case_id=?',ctx.company.id,id)
    const checkout=quoted&&item.outcome==='completed'&&quoted.total>0&&canOperateCash(ctx.company)
      ?startForm(ctx,careRoot(ctx)+'/pdv/servico-pet/'+id,button('Levar valores ao caixa','check')):''
    const billing=quoted?card('Serviços e valores',dataTable(['Item','Quantidade','Subtotal'],JSON.parse(quoted.lines).map(line=>[
      e(line.name),line.quantity,line.price?e(brl(line.price*line.quantity)):'Saldo do pacote'
    ]))+`<p><strong>Total: ${e(brl(quoted.total))}</strong></p>`+checkout):''
    const pickup=await one(ctx.db,`SELECT r.delegate,r.collected_at,r.belongings,r.expires_at FROM visit_pickups r JOIN pets p
      ON p.company_id=r.company_id AND p.client_id=r.client_id AND p.id=? WHERE r.company_id=? AND r.case_id=?`,item.pet_id,ctx.company.id,id)
    return shell(ctx,flow.name,`<div class="service-page">
      ${serviceHeader(item.kind,item.title+(item.space?' · '+item.space:''),link('Voltar ao painel',root+'?area='+item.kind,'chevron')+patient+tag,item.pet)}
      ${saved(ctx)}${billing}${card('Etapas',state(item)+timeline)}<div class="ext-split"><div>${log}</div><div>${pickup?card('Retirada autorizada',pickupForm(ctx,id,pickup)):''}${actions}</div></div></div>`,
      {...serviceAssets,styles:[...serviceAssets.styles,...visitAssets.styles],scripts:visitAssets.scripts,serviceArea:item.kind})
  }
  return shell(ctx,flow.name,headline(item.title,item.pet+(item.space?' · '+item.space:''),`<div class="vet-actions">${patient}${tag}</div>`)+
    saved(ctx)+card('Etapas',state(item)+timeline)+`<div class="ext-split"><div>${log}</div><div>${actions}</div></div>`,{...extensionAssets,clinicalSection})
}

export async function patientData(ctx,petId,errors) {
  const {db,company,user}=ctx
  const tutor=company.role==='tutor'
  const auth=tutor?` JOIN client_accounts ca ON ca.company_id=p.company_id AND ca.client_id=p.client_id AND ca.user_id=?`:''
  const pet=await one(db,`SELECT p.id,p.client_id,p.name,p.species,p.breed,p.birth_date FROM pets p${auth} WHERE p.company_id=? AND p.id=?`,...(tutor?[user.id]:[]),company.id,petId)
  if (!pet) errors.missing()
  const permitted=careKinds(company)
  const params=[company.id,pet.id,...(tutor?[pet.client_id]:[])]
  const ownership=tutor?' AND client_id=?':''
  const [weights,doses,rawCases]=await Promise.all([
    all(db,`SELECT * FROM patient_weights WHERE company_id=? AND pet_id=?${ownership} ORDER BY measured_on DESC,id DESC LIMIT 60`,...params),
    (company.crmv||tutor)?all(db,`SELECT name,crmv,manufacturer,batch,expires_on,applied_on,due_on FROM preventive_doses
      WHERE company_id=? AND pet_id=?${ownership} ORDER BY applied_on DESC,id DESC LIMIT 60`,...params):[],
    all(db,patientCases+` WHERE b.company_id=? AND b.pet_id=?${tutor?' AND b.client_id=?':''} ORDER BY b.id DESC LIMIT 60`,...params)
  ])
  const cases=rawCases.filter(item=>tutor||permitted.includes(item.kind))
  const publicUpdates=tutor?await all(db,`SELECT t.shared_note,t.created_at,b.id AS case_id FROM care_events t JOIN care_cases b
    ON t.company_id=b.company_id AND t.case_id=b.id WHERE b.company_id=? AND b.pet_id=? AND b.client_id=? AND t.shared_note<>''
    ORDER BY t.id DESC LIMIT 60`,...params):[]
  return {pet,tutor,weights,doses,cases,publicUpdates}
}

export async function patientCarePage(ctx,petId,errors) {
  const {pet,tutor,weights,doses,cases,publicUpdates}=await patientData(ctx,petId,errors)
  const root=areaRoot(ctx)
  const base=tutor?careRoot(ctx)+'/meus-animais/'+pet.id:root+'/paciente/'+pet.id
  const weightTable=weights.length?dataTable(['Data','Peso'],weights.map(item=>[displayDate(item.measured_on),formatWeight(item.grams)])):empty('activity','Sem pesagens','As medições do paciente aparecem aqui.')
  const doseTable=doses.length?dataTable(['Vacina','Aplicação','Fabricante e lote','Validade do lote','Próximo reforço','CRMV'],doses.map(dose=>[
    e(dose.name),displayDate(dose.applied_on),e(dose.manufacturer)+' · '+e(dose.batch),displayDate(dose.expires_on),displayDate(dose.due_on),e(dose.crmv)
  ])):empty('shield','Sem vacinas registradas','A carteira reúne as aplicações documentadas pela equipe veterinária.')
  const updates=publicUpdates.length?card('Atualizações compartilhadas',`<ul class="ext-history">${publicUpdates.map(event=>`<li><span>${e(displayTime(event.created_at))}</span><p>${e(event.shared_note)}</p></li>`).join('')}</ul>`):''
  const visibleCases=tutor?cases.filter(item=>!workflows[item.kind].clinical||publicUpdates.some(event=>event.case_id===item.id)):cases
  const timeline=visibleCases.length?dataTable(['Área','Atendimento','Status','Data',...(tutor?[]:[''])],visibleCases.map(item=>[
    workflows[item.kind].name,e(tutor?workflows[item.kind].name:item.title),state(item),e(displayTime(item.created_at)),
    ...(tutor?[]:[link('Acompanhar',root+'/atendimento/'+item.id,'arrow')])
  ])):empty('calendar','Sem acompanhamentos','Os serviços e registros disponibilizados aparecem aqui.')
  const weightForm=tutor?'':card('Registrar pesagem',startForm(ctx,base+'/pesagem',
    field('Peso (kg)','weight',{required:true,max:10,inputmode:'decimal',placeholder:'4,250'})+
    scaleControl()+
    field('Data da pesagem','measured_on',{type:'date',required:true,value:dateKey()})+button('Salvar pesagem','check')))
  const registerVaccine=tutor||!ctx.company.crmv?'':'<div id="vacinas">'+card('Registrar vacina',vaccineForm(ctx,base+'/vacina',pet))+'</div>'
  const showVaccines=isClinicalOperator(ctx.company)||tutor&&(clinicalModule(ctx.company)||doses.length>0)
  const newest=weights[0]
  const older=weights[1]
  const variation=newest&&older?newest.grams-older.grams:null
  const actions=tutor?`<div class="ext-heading-actions">${link('Meus animais',careRoot(ctx),'paw')}
    ${clinicalModule(ctx.company)?link('Receitas e termos',base+'/documentos','file'):''}</div>`:
    `${functionOf(ctx.company)==='reception'?link('Pacientes',careRoot(ctx)+'/pacientes','paw'):link('Central de cuidados',root,'grid')}
    ${ctx.company.crmv?link('Ficha veterinária',careRoot(ctx)+'/veterinaria/paciente/'+pet.id,'activity'):''}`
  return shell(ctx,'Ficha do paciente',headline(pet.name,pet.species+(pet.breed?' · '+pet.breed:''),`<div class="ext-heading-actions">${actions}</div>`)+saved(ctx)+
    `<div class="ext-cards"><div class="ext-option"><span class="tile lilac">${icon('activity')}</span><span><strong>${newest?formatWeight(newest.grams):'Peso pendente'}</strong><small>${variation===null?'Última pesagem':(variation>0?'+':'')+formatWeight(variation)+' desde a anterior'}</small></span></div>
    ${showVaccines?`<div class="ext-option"><span class="tile lilac">${icon('shield')}</span><span><strong>${doses.length} ${doses.length===1?'aplicação':'aplicações'}</strong><small>Carteira de vacinação</small></span></div>`:''}</div>`+
    `<div class="ext-split"><div>${showVaccines?card('Carteira de vacinação',doseTable+(tutor?link('Carteira digital assinada',base+'/carteira','shield','primary'):'')):''}${card('Histórico de peso',weightTable)}${card('Linha do tempo de serviços',timeline)}${updates}</div>
    <div>${weightForm}${registerVaccine}</div></div>`,tutor?extensionAssets:{styles:[...extensionAssets.styles,...visitAssets.styles,...(registerVaccine?vaccinationStyles:[])],
      scripts:[...visitAssets.scripts,...(registerVaccine?vaccinationScripts:[])]})
}
