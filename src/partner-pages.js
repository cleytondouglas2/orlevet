import { all, one } from './db.js'
import { careKinds, careRoot, displayDate, displayTime, stepName, workflows } from './care.js'
import { clinicalModule, retailModule } from './plans.js'
import { functionOf } from './staff-functions.js'
import { startForm } from './care-pages.js'
import { appointmentChip, button, chip, dateTime, e, field, flash, icon, link, shell } from './view.js'
import { benchmarkData, referralData } from './partner-network.js'
import { companyPets, journeys, liveOperation, recoveryData, waitlistData, tutorClient } from './partner-care.js'
import { cash, costing, isVet, localDay, matchingCarts, moneyAlerts, partnerRoot, recentCarts, simulate, stockData } from './partner-finance.js'

export const partnerAssets={styles:['/assets/partner.css?v=1'],scripts:['/assets/partner.js?v=1']}
export const hidden=(key,value)=>`<input type="hidden" name="${e(key)}" value="${e(value)}">`
export const money=cents=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100)
export const optionList=(rows,format)=>rows.map(row=>[row.id,format(row)])
export const panel=(title,body,description='')=>`<section class="partner-panel"><header><h2>${e(title)}</h2>${description?'<p>'+e(description)+'</p>':''}</header>${body}</section>`
export const line=(title,details='',actions='')=>`<article class="partner-line"><div><strong>${e(title)}</strong>${details?'<p>'+e(details)+'</p>':''}</div>${actions||''}</article>`
export const rows=(items,render,text='Sem registros nesta fila.')=>items.length?'<div class="partner-list">'+items.map(render).join('')+'</div>':`<p class="partner-empty">${e(text)}</p>`
export const grid=(...parts)=>'<div class="partner-grid">'+parts.join('')+'</div>'
export const reveal=(title,body)=>'<details class="partner-details"><summary>'+e(title)+'</summary>'+body+'</details>'
export const submit=(ctx,action,label,fields='',symbol='check')=>startForm(ctx,partnerRoot(ctx)+'/acao/'+action,fields+button(label,symbol))
const input=(label,name,options={})=>field(label,name,{required:true,...options})
const number=(label,name,value,min=0,max=100000000)=>`<label class="field"><span>${e(label)}</span>
  <input name="${e(name)}" type="number" value="${e(value)}" min="${min}" max="${max}" step="1" required></label>`
const dateField=(label,name,value,type='date',required=true)=>field(label,name,{type,required,value})
const timeNow=()=>localDay()+'T09:00'
const petChoices=pets=>optionList(pets,p=>p.name+' · '+p.tutor)
const productChoices=products=>optionList(products,p=>p.name+' · '+p.sku)
const emptyPanel=message=>'<p class="partner-empty">'+e(message)+'</p>'

export function partnerSections(ctx) {
  const retail=retailModule(ctx.company),owner=cash(ctx),vet=isVet(ctx)
  const duty=functionOf(ctx.company)
  if (duty==='veterinary') return vet?[['jornadas','Jornadas','shield'],['rede','Rede clínica','globe']]:[]
  if (duty==='reception') return [['visao','Visão de hoje','activity'],['agenda','Encaixes','calendar'],['recuperacao','Recuperação','users'],['tico','Copiloto Tico','paw']]
  if (!owner) return []
  return [
    ['visao','Visão de hoje','activity'],['agenda','Encaixes','calendar'],
    ...(retail?[['caixa','Radar e caixa','wallet'],['estoque','Compras e lotes','box'],['margem','Margem por serviço','cart']]:[]),
    ['simulador','Simulador','spark'],['comparativo','Comparativo','grid'],
    ...(vet?[['jornadas','Jornadas','shield']]:[]),
    ...(clinicalModule(ctx.company)?[['rede','Rede clínica','globe']]:[]),
    ['recuperacao','Recuperação','users'],['tico','Copiloto Tico','paw']
  ]
}

const intro={
  visao:['Portal do Parceiro','Veja a fila de hoje, os horários em risco e a ocupação em uma única tela.'],
  agenda:['Agenda de encaixes','Aproveite cancelamentos com a lista de espera dos tutores.'],
  caixa:['Radar financeiro','Investigue divergências entre atendimento, venda, recebimento e nota.'],
  estoque:['Estoque em ação','Registre lotes, transforme sugestões em pedidos e acompanhe o consumo.'],
  margem:['Margem por serviço','Veja a contribuição estimada por serviço e por hora de trabalho.'],
  simulador:['Simulador do negócio','Compare cenários antes de mudar preço, equipe ou horário.'],
  comparativo:['Comparativo entre parceiros','Compare a taxa de faltas com a de empresas de porte e plano semelhantes.'],
  jornadas:['Jornadas de cuidado','Publique orientações e acompanhe as respostas que pedem atenção.'],
  rede:['Rede de encaminhamento','Localize parceiros e acompanhe pedidos depois da autorização do tutor.'],
  recuperacao:['Recuperação de clientes','Converta retornos, propostas pendentes e serviços recorrentes em novos atendimentos.'],
  tico:['Copiloto Tico','Consulte números e filas da sua empresa e prepare ações para revisar.']
}
const tabs=(ctx,active)=>`<nav class="partner-tabs" aria-label="Portal do Parceiro">${partnerSections(ctx).map(([id,label,symbol])=>
  `<a href="${partnerRoot(ctx)}?aba=${id}" ${id===active?'aria-current="page"':''}>${icon(symbol)}${e(label)}</a>`).join('')}</nav>`

export function operationMarkup(ctx,data) {
  const root=careRoot(ctx)
  const {appointments,spaces,cases,rooms}=data
  const metrics=[['Em espera',appointments.filter(a=>a.status==='Agendado'&&!a.partner_hold_until).length,'clock'],
    ['Em atendimento',appointments.filter(a=>a.status==='Em atendimento').length,'activity'],
    ['Com atraso',appointments.filter(a=>a.late).length,'calendar'],['Leitos livres',spaces.filter(a=>a.kind==='hospital'&&!a.case_id).length,'shield']]
  if (!isVet(ctx)) metrics.pop()
  return `<div class="partner-metrics">${metrics.map(([label,count,symbol])=>`<div>${icon(symbol)}<strong>${count}</strong><span>${e(label)}</span></div>`).join('')}</div>
    ${grid(panel('Fluxo de hoje',rows(appointments,a=>line(a.starts_at.slice(11,16)+' · '+a.pet,a.service+' · '+a.professional,
      a.partner_hold_until?chip('Reserva de encaixe','amber'):a.late||a.risk?
        reveal(a.late?'Atrasado · avisar tutor':'Pode atrasar · avisar tutor',submit(ctx,'avisar-atraso','Publicar aviso',hidden('visit',a.id)+
          input('Mensagem para o portal','message',{max:450,multiline:true,value:'Olá! O atendimento de '+a.pet+' pode sofrer atraso. Nossa equipe atualizará você pelo portal.'}),'clock')):
        appointmentChip(a.status)), 'Nenhum atendimento em espera ou em andamento.')+
      link('Abrir agenda',root+'/agenda','arrow'),'Sinaliza atraso após 15 minutos. Os próximos horários do mesmo profissional ficam em atenção.'),
    panel('Leitos e vagas',rows(spaces,s=>line(s.name,s.kind==='hospital'?'Internação':'Hotel e creche',
      s.case_id?link(s.pet||'Ocupado',root+'/cuidados/atendimento/'+s.case_id,'paw'):chip('Disponível','green')),'Nenhum espaço visível cadastrado.')),
    panel('Salas de atendimento',rows(rooms,r=>line(r.name,r.visit_id?(r.pet||'Em atendimento'):'Disponível',r.visit_id?chip('Em uso','amber'):
      appointments.some(a=>a.status==='Em atendimento')?reveal('Vincular atendimento',submit(ctx,'ocupar-sala','Vincular sala',hidden('room',r.id)+
        input('Atendimento','visit',{choices:optionList(appointments.filter(a=>a.status==='Em atendimento'),a=>a.pet+' · '+a.service)}))):''))+
      (cash(ctx)?reveal('Cadastrar sala',submit(ctx,'sala','Salvar sala',input('Nome da sala','name',{max:80}),'plus')):'')),
    panel('Cuidados em andamento',rows(cases,c=>line(c.pet,workflows[c.kind].name+' · '+stepName(c),link('Acompanhar',root+'/cuidados/atendimento/'+c.id,'arrow')))))}
    <p class="partner-refresh">Atualizado às ${e(displayTime(data.at))}</p>`
}

async function overview(ctx) {
  return `<div data-partner-live="${partnerRoot(ctx)}/ao-vivo" data-partner-caption="Atualização automática a cada 30 segundos">${operationMarkup(ctx,await liveOperation(ctx))}</div>`
}
async function agendaPage(ctx,services) {
  const d=await waitlistData(ctx,services)
  return grid(panel('Horários recuperáveis',rows(d.cancellations,a=>line(a.service+' · '+dateTime(a.starts_at),a.professional,
    a.matches.length?reveal('Selecionar tutor',submit(ctx,'convidar','Aprovar convite',hidden('slot',a.id)+input('Combinações disponíveis','wait',
      {choices:optionList(a.matches,m=>m.pet+' · aviso mínimo '+m.notice_min+' min')}),'calendar')):chip('Sem encaixe compatível','gray')),
    'Nenhum cancelamento futuro com vaga disponível.'),'A reserva dura até 45 minutos e termina antes do prazo de chegada escolhido pelo tutor. O convite aparece no portal dele.'),
  panel('Lista de espera',rows(d.waitlist.filter(a=>services.includes(a.service)),a=>line(a.pet,a.service+' · '+displayDate(a.from_day)+' a '+displayDate(a.to_day)+' · '+a.from_time+'–'+a.to_time))),
  panel('Convites e confirmações',rows(d.invitations.filter(a=>services.includes(a.service)),a=>line(a.pet,a.service+' · '+dateTime(a.starts_at),
    chip(({offered:'Reservado',accepted:'Confirmado',declined:'Recusado',expired:'Expirado',cancelled:'Cancelado'})[a.status],a.status==='accepted'?'green':'gray')))))
}

async function financePage(ctx) {
  const [d,carts,used]=await Promise.all([moneyAlerts(ctx),recentCarts(ctx),all(ctx.db,'SELECT cart_id FROM partner_receipts WHERE company_id=? AND matched_at IS NOT NULL',ctx.company.id)])
  const base=careRoot(ctx)
  const usedIds=new Set(used.map(c=>c.cart_id))
  const available=carts.filter(c=>!usedIds.has(c.id))
  const cartLabel=c=>'Venda #'+c.id+' · '+money(c.amount)+' · '+displayTime(c.closed_at)
  return grid(panel('Recebimentos sem conciliação',rows(d.receipts,r=>{
    const options=matchingCarts(r,available)
    return line(r.method+' · '+money(r.cents),r.reference+' · '+displayDate(r.received_on),options.length?reveal('Conferir venda',
      submit(ctx,'conciliar','Confirmar vínculo',hidden('receipt',r.id)+input('Venda com mesmo valor e forma','cart',{choices:optionList(options,cartLabel)}))):
      chip('Sem venda compatível','amber'))
  })+reveal('Importar extrato ou lançar recebimento',submit(ctx,'importar','Importar recebimentos',
    input('Linhas do extrato','rows',{multiline:true,max:7000,placeholder:'2026-12-08;Pix;IDENTIFICADOR;59,90'}))),
    'Cole até 80 linhas no formato AAAA-MM-DD;forma;referência;valor. Use Pix, Cartão ou Dinheiro. A conciliação exige confirmação da equipe.'),
  panel('Caixas com diferença',rows(d.drawers,r=>line(r.operator+' · '+money(r.counted_cash-r.expected_cash),
    'Contado '+money(r.counted_cash)+' · esperado '+money(r.expected_cash)+' · '+displayTime(r.closed_at)))+
    link('Abrir controle de caixa',base+'/pdv/caixa','arrow'),'Fechamentos dos últimos 30 dias.'),
  panel('Atendimentos sem venda concluída',rows(d.unbilled,a=>line(a.pet,a.service+' · '+dateTime(a.starts_at)))+
    link('Abrir fila de cobrança',base+'/agenda?cobrancas=1','arrow'),'Só indica atendimento concluído e marcado para cobrança.'),
  panel('Banhos concluídos sem vínculo',rows(d.grooming,g=>line(g.pet,g.title,carts.length?reveal('Vincular venda existente',
    submit(ctx,'vincular-venda','Confirmar vínculo',hidden('case',g.id)+input('Venda','cart',{choices:optionList(carts,cartLabel)}))):'')),
    'Confira se a venda já ocorreu antes de cobrar.'),
  panel('Materiais aguardando baixa',rows(d.materials,m=>line(m.product,m.units+' un. · atendimento #'+m.case_id))+
    link('Revisar consumo',partnerRoot(ctx)+'?aba=estoque','arrow')),
  panel('Documentos fiscais em atenção',rows(d.notes,n=>line('Venda #'+n.cart_id+' · '+money(n.amount),n.status,link('Conferir venda',base+'/fiscal/venda/'+n.cart_id,'file'))),
    'Emissões registradas em produção com retorno pendente ou erro.'))
}

async function stockPage(ctx) {
  const {db,company}=ctx
  const owner=cash(ctx)
  const d=await stockData(ctx)
  const cases=await all(db,`SELECT c.id,c.title,c.kind,p.name AS pet FROM care_cases c JOIN pets p ON p.company_id=c.company_id AND p.id=c.pet_id
    WHERE c.company_id=? AND c.created_at>=? ORDER BY c.id DESC LIMIT 130`,company.id,Date.now()-30*86400000)
  const visible=cases.filter(c=>careKinds(company).includes(c.kind))
  const pickProduct=input('Mercadoria','product',{choices:productChoices(d.products)})
  const taskLabel={pending:'A revisar',approved:'Pedido aprovado',completed:'Concluído',cancelled:'Cancelado'}
  const taskRows=rows(d.tasks.filter(task=>owner||task.kind==='consumption'),t=>line(t.product+' · '+t.units+' un.',(t.kind==='purchase'?'Reposição':'Consumo em atendimento #'+t.case_id)+(t.note?' · '+t.note:''),
    `<div class="partner-actions">${chip(taskLabel[t.status],t.status==='completed'?'green':'gray')}${t.invoice_receipt_id?link('Ver entrada fiscal',careRoot(ctx)+'/estoque/notas/'+t.invoice_receipt_id,'file'):''}${!owner?'':t.status==='pending'?
      submit(ctx,'aprovar-estoque',t.kind==='purchase'?'Aprovar pedido':'Confirmar baixa',hidden('task',t.id)):
      t.status==='approved'?(ctx.demo?'':link('Conferir com NF-e',careRoot(ctx)+'/estoque/notas','file'))+
        (!t.supplier_cnpj&&t.expected_unit_cents===null?submit(ctx,'receber-estoque','Receber sem NF-e',hidden('task',t.id)):''):''}
      ${owner&&['pending','approved'].includes(t.status)?submit(ctx,'cancelar-estoque','Cancelar',hidden('task',t.id),'x'):''}</div>`))
  return grid(panel('Consumo e pedidos',taskRows+(d.products.length&&visible.length?
    reveal('Lançar consumo de material',submit(ctx,'material','Registrar para baixa',input('Atendimento','case',{choices:optionList(visible,c=>c.pet+' · '+c.title+' #'+c.id)})+
      pickProduct+number('Unidades utilizadas','units',1,1)+field('Detalhes','note',{max:400}),'box')):'')),
  ...(owner?[panel('Reposição sugerida',rows(d.suggestions,p=>line(p.name,p.stock+' em estoque · '+p.demand+' saídas em 30 dias · '+p.incoming+' a receber',
    submit(ctx,'pedido','Preparar '+p.units+' un.',hidden('product',p.id)+hidden('units',p.units),'box')))+
    (d.products.length?reveal('Criar pedido manual',submit(ctx,'pedido','Preparar pedido',pickProduct+number('Unidades','units',1,1)+
      field('CNPJ do fornecedor','supplier_cnpj',{max:18,inputmode:'numeric'})+field('Custo bruto por unidade (R$)','expected_unit',{max:10,inputmode:'decimal'})+
      field('Observação','note',{max:400}),'box')):''),
    'Estima 14 dias de cobertura pelo ritmo dos últimos 30 dias e desconta pedidos aprovados já visíveis na fila.'),
    panel('Lotes e vencimentos',rows(d.lots,l=>line(l.product,l.batch+' · '+l.units+' un. · vence '+displayDate(l.expires_on),
      chip(l.expires_on<localDay()?'Vencido':'A vencer',l.expires_on<localDay()?'rose':'amber')))+
      (d.products.length?reveal('Conferir saldo de um lote',submit(ctx,'lote','Salvar saldo conferido',pickProduct+input('Lote','batch',{max:70})+
        dateField('Vencimento','expires',localDay())+number('Unidades físicas estimadas no lote','units',0,0))):''),
      'Mostra lotes cadastrados até 45 dias do vencimento. Saídas reduzem primeiro os lotes com vencimento mais próximo.'),
    panel('Transferir entre unidades',d.others.length&&d.products.length?submit(ctx,'transferir','Transferir estoque',pickProduct+
      input('Unidade de destino','destination',{choices:optionList(d.others,c=>c.name)})+number('Unidades','units',1,1),'arrow'):
      emptyPanel('É preciso ter outra unidade de varejo ativa onde você seja administrador.'),
      'A unidade receptora precisa ter o mesmo SKU. Os dois estoques e os lotes são atualizados juntos.')]:[]))
}

async function marginPage(ctx) {
  const data=await costing(ctx)
  const fieldAmount=(label,name,cents)=>input(label,name,{value:cents==null?'':(cents/100).toFixed(2)})
  return panel('Serviços do catálogo',rows(data,p=>line(p.name,p.units+' un. em 30 dias · vendas líquidas '+money(p.revenue)+
    (p.margin!=null?' · contribuição estimada '+money(p.margin)+(p.hour!=null?' · '+money(p.hour)+'/hora':''):' · custos a configurar'),
    reveal('Configurar custos',submit(ctx,'custo','Salvar custos',hidden('product',p.id)+number('Duração média (min)','minutes',p.minutes||30,1,1440)+
      fieldAmount('Insumos por atendimento (R$)','supplies',p.supplies)+fieldAmount('Custo de equipe por hora (R$)','labor',p.labor_hour)+
      number('Comissão (%)','commission',(p.commission_bps||0)/100,0,100)+number('Taxas (%)','fees',(p.fees_bps||0)/100,0,100))))),
    'Desconta insumos, tempo, comissão e taxas pelos custos cadastrados. Custos indiretos e impostos variáveis devem ser considerados à parte.')
}

async function simulationPage(ctx,errors) {
  const data=await simulate(ctx,errors)
  const q=ctx.url.searchParams
  const controls=`<form method="get" class="partner-form" action="${partnerRoot(ctx)}">${hidden('aba','simulador')}
    ${number('Dias de operação adicionais','dias',q.get('dias')||4,1,31)}
    ${number('Capacidade por dia','capacidade',q.get('capacidade')||6,1,10000)}
    ${number('Ocupação esperada (%)','ocupacao',q.get('ocupacao')||70,1,100)}
    ${input('Ticket médio esperado (R$)','ticket',{value:q.get('ticket')||''})}
    ${input('Custo variável por atendimento (R$)','variavel',{value:q.get('variavel')||''})}
    ${input('Custo fixo adicional no cenário (R$)','fixo',{value:q.get('fixo')||''})}${button('Calcular cenário','spark')}</form>`
  return grid(panel('Premissas do cenário',controls),panel('Resultado projetado',data?
    rows([['Atendimentos no cenário',data.units],['Receita estimada',money(data.revenue)],['Resultado estimado',money(data.margin)],
      ['Ponto de equilíbrio',data.breakEven===null?'O preço não cobre o custo variável':data.breakEven+' atendimentos'],
      ['Referência dos últimos 30 dias',data.appointments+' atendimentos concluídos'+(data.orders?' e '+money(data.orders.revenue)+' em '+data.orders.n+' vendas':'')]],
    ([label,value])=>line(label,String(value))):emptyPanel('Informe suas premissas para ver o resultado.'),
    'Usa capacidade × dias × ocupação. Mostra a estimativa com os valores informados e o histórico da empresa como referência.'))
}

async function comparison(ctx) {
  const d=await benchmarkData(ctx)
  return panel('Taxa de faltas na agenda',d.ready?rows([['Sua empresa',d.own+'%'],['Mediana agrupada',d.median+'%']],([a,b])=>line(a,b)):
    emptyPanel(d.joined?'Aguardando pelo menos cinco outras empresas comparáveis e 20 atendimentos concluídos ou marcados como falta em cada uma.':'A adesão é voluntária.')+
    submit(ctx,'comparar',d.joined?'Sair da comparação':'Participar da comparação',hidden('join',d.joined?'0':'1'),'grid'),
    'Usa os últimos 90 dias, com agrupamento por segmento, módulos e volume. A mediana externa é arredondada em faixas de 5 pontos percentuais.')+
    (d.ready?panel('Outras métricas da rede',rows(d.extras,item=>line(item.name,'Sua empresa '+item.own+' · mediana agrupada '+item.median),
      'As métricas adicionais aparecem quando há volume suficiente na empresa e no grupo.')+
      submit(ctx,'comparar','Sair da comparação',hidden('join','0'),'x')):'')
}

async function journeyPage(ctx) {
  const [data,pets]=await Promise.all([journeys(ctx),companyPets(ctx)])
  const steps=[1,2,3].map(n=>`<fieldset><legend>Acompanhamento ${n}</legend>${dateField('Data e hora','due',n===1?timeNow():'','datetime-local',n===1)}
    ${field('Pergunta para o tutor','question',{max:350,multiline:true,required:n===1})}</fieldset>`).join('')
  return grid(panel('Fila de acompanhamento',rows(data,j=>line(j.pet+' · '+j.kind,dateTime(j.due_at)+' · '+j.question,
    j.answered_at?reveal(j.attention&&!j.reviewed_at?'Pede atenção':'Ver resposta',`<p>${e(j.answer)}</p>`+
      (j.reviewed_at?'':submit(ctx,'revisar-jornada','Marcar como revisada',hidden('id',j.id)))):chip('Aguardando tutor','gray')))),
    panel('Criar jornada',pets.length?submit(ctx,'criar-jornada','Publicar orientações e etapas',input('Paciente','pet',{choices:petChoices(pets)})+
      input('Origem','kind',{choices:['Consulta','Cirurgia','Alta hospitalar'].map(item=>[item,item])})+
      input('Orientações aprovadas','instructions',{max:1800,multiline:true})+steps,'shield'):emptyPanel('Vincule o tutor ao portal antes de publicar.'),'Até três perguntas com horários definidos pelo veterinário.'))
}

const referralStatus={consent:'Aguardando autorização',requested:'Pedido enviado',accepted:'Aceito',declined:'Recusado',completed:'Concluído',revoked:'Compartilhamento retirado'}
async function referralPage(ctx) {
  const settings=own=>panel('Visibilidade da empresa',submit(ctx,'publicar-rede','Salvar visibilidade para parceiros',
    `<label class="partner-check"><input type="checkbox" name="join" value="1" ${own?.directory?'checked':''}> Participar da rede</label>`+
    field('Especialidades e exames','specialties',{max:260,value:own?.specialties})+field('Condições de atendimento','capacity',{max:220,value:own?.public_capacity})),
    'Publica somente nome da empresa, endereço, especialidades e disponibilidade operacional para parceiros veterinários.')
  if (!isVet(ctx)) return settings(await one(ctx.db,'SELECT * FROM partner_preferences WHERE company_id=?',ctx.company.id))
  const [d,pets]=await Promise.all([referralData(ctx),companyPets(ctx)])
  const own=d.preferences
  const id=ctx.company.id
  return grid(panel('Parceiros disponíveis',rows(d.directory,c=>line(c.name,c.specialties+(c.address?' · '+c.address:'')+
    (c.public_capacity?' · '+c.public_capacity:'')+' · '+c.beds+' leito(s) livre(s) registrado(s)'))+
    (pets.length&&d.directory.length?reveal('Preparar encaminhamento',submit(ctx,'encaminhar','Solicitar autorização do tutor',
      input('Paciente','pet',{choices:petChoices(pets)})+input('Destino','target',{choices:optionList(d.directory,c=>c.name)})+
      input('Especialidade ou recurso','specialty',{max:100})+input('Motivo a compartilhar','reason',{max:1000,multiline:true})+
      field('Anexar documento assinado do paciente','document',{choices:optionList(d.docs,d=>d.pet+' · '+d.kind+' #'+d.id)}),'arrow')):''),
    'A disponibilidade é informativa. O parceiro confirma o encaminhamento antes do deslocamento.'),
  panel('Encaminhamentos',rows(d.referrals,r=>{
    const incoming=r.target_id===id
    const controls=incoming&&r.status==='requested'?[['aceitar-rede','Aceitar encaminhamento'],['recusar-rede','Recusar']]:
      incoming&&r.status==='accepted'?[['concluir-rede','Concluir encaminhamento']]:[]
    const attachment=incoming&&r.document_id&&r.consent_at&&['requested','accepted','completed'].includes(r.status)
      ?link('Abrir documento autorizado',partnerRoot(ctx)+'/anexo/'+r.id,'file'):''
    return line(r.pet+' · '+r.specialty,(incoming?r.source+' → sua unidade':'Destino · '+r.destination)+' · '+referralStatus[r.status],
      reveal('Ver encaminhamento','<p>'+e(r.reason)+'</p>'+(r.reply?'<p>'+e(r.reply)+'</p>':'')+attachment+
      controls.map(([key,label])=>submit(ctx,key,label,hidden('id',r.id)+input('Resposta à clínica e ao tutor','reply',{multiline:true,max:850}))).join('')))
  })),...(cash(ctx)?[settings(own)]:[]))
}

const recoveryReason={return:'Retorno',grooming:'Banho e tosa',quote:'Orçamento pendente'}
const recoveryStatus={draft:'Rascunho',sent:'Publicado',responded:'Pedido recebido',cancelled:'Cancelado'}
export function recoveryForm(ctx,pets,services,defaults={}) {
  return submit(ctx,'rascunho-contato','Salvar rascunho',
    input('Pet e tutor','pet',{choices:petChoices(pets),value:defaults.pet||''})+
    input('Serviço','service',{choices:services.map(s=>[s,s]),value:defaults.service||''})+
    input('Motivo','kind',{choices:Object.entries(recoveryReason),value:defaults.kind||'return'})+
    input('Mensagem para revisar','message',{value:defaults.message||'',multiline:true,max:650}),'file')
}

async function recoveryPage(ctx,services) {
  const [d,pets]=await Promise.all([recoveryData(ctx),companyPets(ctx,{consent:true})])
  const defaults={}
  const pet=ctx.url.searchParams.get('pet')
  const service=ctx.url.searchParams.get('servico')
  const c=d.candidates.find(c=>String(c.id)===pet&&c.service===service)
  if (c) Object.assign(defaults,{pet:c.id,service:c.service,kind:c.service==='Banho e tosa'?'grooming':'return',
    message:'Olá! Podemos ajudar a marcar o próximo atendimento de '+c.pet+'? Envie um horário de preferência pelo seu portal.'})
  const published=d.rows.filter(r=>r.sent_at).length
  const concluded=d.rows.filter(r=>r.visit_status==='Concluído').length
  return grid(panel('Sugestões por histórico',rows(d.candidates,r=>line(r.pet,r.service+' · último registro '+dateTime(r.last_visit),
    link('Preparar mensagem',partnerRoot(ctx)+'?aba=recuperacao&pet='+r.id+'&servico='+encodeURIComponent(r.service)+'#rascunho','arrow'))),
    'Histórico de 30 a 120 dias, sem novo horário agendado para o mesmo serviço.'),
  `<div id="rascunho">${panel('Preparar contato',pets.length?recoveryForm(ctx,pets,services,defaults):emptyPanel('Nenhum tutor com portal e consentimento ativo.'),'O envio é aprovado separadamente. A mensagem aparece no portal do tutor.')}</div>`,
  panel('Resultados dos contatos recentes',rows(d.rows,r=>line(r.pet+' · '+r.service,recoveryReason[r.kind]+' · '+(r.visit_status==='Concluído'?'Atendimento concluído':r.booking_status==='accepted'?'Agendado':recoveryStatus[r.status]),
    reveal('Ver mensagem','<p>'+e(r.message)+'</p>'+
    (r.status==='draft'?submit(ctx,'enviar-contato','Aprovar e publicar',hidden('id',r.id)):'')+
    (['draft','sent'].includes(r.status)?submit(ctx,'cancelar-contato','Cancelar contato',hidden('id',r.id),'x'):'')))),
    published+' publicado(s) · '+concluded+' atendimento(s) concluído(s) a partir do convite.'))
}

function copilotPage(ctx) {
  return panel('Pergunte sobre a operação',`<form class="partner-form" data-partner-copilot="${partnerRoot(ctx)}/tico">
    ${input('Sua pergunta','q',{max:180,placeholder:'Quais horários estão atrasados hoje?'})}${button('Perguntar ao Tico','paw')}</form>
    <div class="partner-copilot-result" aria-live="polite"></div>
    <div class="partner-actions">${['Resumo de hoje','Horários para encaixe',...(cash(ctx)&&retailModule(ctx.company)?['Mostrar Pix','Lotes perto do vencimento']:[]),'Preparar mensagem de retorno'].map(q=>
      `<button class="button secondary" type="button" data-partner-question="${e(q)}">${e(q)}</button>`).join('')}</div>`,
    'O Tico consulta a operação da sua empresa. Ele abre as fontes e prepara rascunhos para sua equipe revisar.')
}

const sectionPage={visao:overview,agenda:agendaPage,caixa:financePage,estoque:stockPage,margem:marginPage,simulador:simulationPage,
  comparativo:comparison,jornadas:journeyPage,rede:referralPage,recuperacao:recoveryPage,tico:copilotPage}
export async function partnerPage(ctx,services,errors) {
  const sections=partnerSections(ctx)
  const section=ctx.url.searchParams.get('aba')||sections[0]?.[0]
  if (!sections.some(item=>item[0]===section)) errors.forbidden()
  const [title,description]=intro[section]
  const content=section==='simulador'?await simulationPage(ctx,errors):await sectionPage[section](ctx,services)
  return shell(ctx,title,`<div class="partner-space"><header class="partner-hero">
    <div><span>ORLEVET · PORTAL DO PARCEIRO</span><h1>${e(title)}</h1><p>${e(description)}</p></div>
    <span class="partner-hero-mark" aria-hidden="true">${icon(partnerSections(ctx).find(i=>i[0]===section)[2])}</span></header>
    ${tabs(ctx,section)}${flash(ctx.url.searchParams.has('salvo')?'Alteração registrada.':'')}${content}</div>`,partnerAssets)
}

export async function partnerTutorPage(ctx,services,errors) {
  const client=await tutorClient(ctx,errors)
  const id=ctx.company.id
  const clinical=clinicalModule(ctx.company)
  const params=[id,client]
  const [pets,waits,invites,care,refs,contacts,notices]=await Promise.all([
    all(ctx.db,'SELECT id,name FROM pets WHERE company_id=? AND client_id=? ORDER BY name',...params),
    all(ctx.db,`SELECT w.*,p.name AS pet FROM partner_waitlist w JOIN pets p ON p.company_id=w.company_id AND p.id=w.pet_id AND p.client_id=w.client_id
      WHERE w.company_id=? AND w.client_id=? AND w.closed_at IS NULL AND w.to_day>=? ORDER BY w.id DESC LIMIT 40`,...params,localDay()),
    all(ctx.db,`SELECT i.*,a.starts_at,a.service,p.name AS pet FROM partner_invitations i JOIN partner_waitlist w ON w.company_id=i.company_id AND w.id=i.wait_id
      JOIN appointments a ON a.company_id=i.company_id AND a.id=i.appointment_id
      JOIN pets p ON p.company_id=w.company_id AND p.id=w.pet_id AND p.client_id=w.client_id
      WHERE i.company_id=? AND w.client_id=? AND i.status='offered' AND i.expires_at>? ORDER BY i.id DESC LIMIT 40`,...params,Date.now()),
    clinical?all(ctx.db,`SELECT j.*,p.name AS pet FROM partner_journeys j JOIN pets p ON p.company_id=j.company_id AND p.id=j.pet_id AND p.client_id=j.client_id
      WHERE j.company_id=? AND j.client_id=? ORDER BY j.due_at,j.id LIMIT 50`,...params):[],
    clinical?all(ctx.db,`SELECT r.*,p.name AS pet,c.name AS destination,d.kind AS document_kind FROM partner_referrals r
      JOIN pets p ON p.company_id=r.company_id AND p.id=r.pet_id AND p.client_id=r.client_id JOIN companies c ON c.id=r.target_id
      LEFT JOIN clinical_documents d ON d.company_id=r.company_id AND d.id=r.document_id
      WHERE r.company_id=? AND r.client_id=? ORDER BY r.id DESC LIMIT 50`,...params):[],
    all(ctx.db,`SELECT r.*,p.name AS pet FROM partner_recoveries r JOIN pets p ON p.company_id=r.company_id AND p.id=r.pet_id AND p.client_id=r.client_id
      JOIN clients c ON c.company_id=r.company_id AND c.id=r.client_id AND c.consent=1
      WHERE r.company_id=? AND r.client_id=? AND r.status='sent' ORDER BY r.id DESC LIMIT 50`,...params),
    all(ctx.db,`SELECT n.*,p.name AS pet,a.service,a.starts_at FROM partner_notices n JOIN pets p ON p.company_id=n.company_id AND p.id=n.pet_id AND p.client_id=n.client_id
      JOIN appointments a ON a.company_id=n.company_id AND a.id=n.appointment_id WHERE n.company_id=? AND n.client_id=? ORDER BY n.created_at DESC LIMIT 30`,...params)
  ])
  const tutorForm=(action,label,key,fields='')=>submit(ctx,action,label,hidden('id',key)+fields)
  return shell(ctx,'Acompanhamentos e convites',`<div class="partner-space"><header class="partner-hero"><div><span>${e(ctx.company.name)}</span>
    <h1>Acompanhamentos e convites</h1><p>Veja convites de agenda e orientações que sua equipe enviou para seus pets.</p></div></header>
    ${flash(ctx.url.searchParams.has('salvo')?'Alteração registrada.':'')}
    ${grid(panel('Avisos da recepção',rows(notices.filter(item=>services.includes(item.service)),item=>line(item.pet+' · '+dateTime(item.starts_at),item.message))),
    panel('Convites de encaixe',rows(invites.filter(i=>services.includes(i.service)),i=>
      line(i.pet+' · '+i.service,dateTime(i.starts_at)+' · reservado até '+displayTime(i.expires_at),
        tutorForm('aceitar-encaixe','Confirmar horário',i.id)+tutorForm('recusar-encaixe','Recusar',i.id)))),
    panel('Minha lista de espera',rows(waits,w=>line(w.pet,w.service+' · '+displayDate(w.from_day)+' a '+displayDate(w.to_day),tutorForm('sair-lista','Sair da lista',w.id)))+
      (pets.length?reveal('Avisem se liberar um horário',submit(ctx,'entrar-lista','Entrar na lista',
        input('Pet','pet',{choices:optionList(pets,p=>p.name)})+input('Serviço','service',{choices:services.map(s=>[s,s])})+
        dateField('A partir de','from',localDay())+dateField('Até','to',localDay(14))+
        dateField('Horário inicial','start','08:00','time')+dateField('Horário final','end','18:00','time')+
        number('Antecedência mínima em minutos','notice',60,15,1440),'calendar')):'')),
    ...(clinical?[panel('Orientações e perguntas da clínica',rows(care,j=>line(j.pet+' · '+j.kind,'Acompanhamento '+dateTime(j.due_at),
      reveal('Ver orientações','<p>'+e(j.instructions)+'</p><p>'+e(j.question)+'</p>'+
      (j.answered_at?'<p>Resposta registrada. '+e(j.answer)+'</p>':Date.now()<+new Date(j.due_at+'-03:00')?
      '<p>A resposta fica disponível no horário agendado.</p>':tutorForm('responder-jornada','Enviar resposta',j.id,
        input('Como está seu pet?','answer',{max:600,multiline:true})+input('Precisa de contato da clínica?','attention',
          {choices:[['0','Não'],['1','Sim, quero que a equipe entre em contato']]}))))))),
    panel('Encaminhamentos da clínica',rows(refs,r=>line(r.pet+' · '+r.specialty,r.destination+' · '+referralStatus[r.status],
      reveal('Ver detalhes',`<p>${e(r.reason)}</p>${r.reply?'<p>'+e(r.reply)+'</p>':''}
        <p>${r.document_kind?'Documento incluído: '+e(r.document_kind):'A clínica enviará apenas os detalhes deste encaminhamento.'}</p>`+
        (r.status==='consent'?tutorForm('autorizar-rede','Autorizar envio',r.id,
          '<label class="partner-check"><input type="checkbox" name="consent" value="1" required> Autorizo o envio descrito à clínica de destino.</label>'):'')+
        (r.status!=='revoked'?tutorForm('revogar-rede',r.status==='consent'?'Recusar compartilhamento':'Retirar acesso futuro',r.id):'')))))]:[]),
    panel('Mensagens e convites da equipe',rows(contacts.filter(r=>services.includes(r.service)),r=>line(r.pet+' · '+r.service,r.message,
      reveal('Pedir novo horário',tutorForm('responder-contato','Enviar preferência',r.id,dateField('Horário de preferência','starts_at',timeNow(),'datetime-local')))))))}
  </div>`,partnerAssets)
}
