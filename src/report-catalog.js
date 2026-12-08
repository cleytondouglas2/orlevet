import { all } from './db.js'
import { allowsService, retailModule } from './plans.js'
import { functionOf, isClinicalOperator } from './staff-functions.js'
import { workflows } from './care.js'
import { services } from './pages.js'

const column=(key,label,kind='text')=>({key,label,kind})
const date=(key,label)=>column(key,label,'date')
const time=(key,label)=>column(key,label,'time')
const amount=(key,label)=>column(key,label,'money')
const number=(key,label)=>column(key,label,'number')
const name=column('name','Nome')
const patient=column('patient','Paciente')
const status=column('status','Situação')
const species=column('species','Espécie')
const product=column('product','Produto ou serviço')
const service=column('service','Serviço')
const payment=column('payment','Pagamento')
const operator=column('operator','Operador')
const units=number('units','Quantidade')
const day=date('day','Data')
const occurred=time('occurred','Data e hora')
const value=amount('value','Valor')
const stage=column('stage','Etapa')
const petJoin=(alias='a')=>`JOIN pets p ON p.company_id=${alias}.company_id AND p.id=${alias}.pet_id`
const itemJoin=(alias='s')=>`JOIN products p ON p.company_id=${alias}.company_id AND p.id=${alias}.product_id`
const net='s.quantity*CAST(s.unit_price AS BIGINT)-s.discount'
const cashScope=(company,user)=>company.role==='owner'?['',[]]:
  ['AND EXISTS (SELECT 1 FROM cash_registers c WHERE c.company_id=s.company_id AND c.id=s.cash_register_id AND c.operator_id=?)',[user.id]]
const registerScope=(company,user)=>company.role==='owner'?['',[]]:['AND c.operator_id=?',[user.id]]
const vetScope=(company,user)=>company.role==='owner'?['',[]]:['AND a.veterinarian_id=?',[user.id]]

function report(id,area,title,description,access,columns,period,sql,{order,group,metric,scope,format}={}) {
  return {id,area,title,description,access,columns,period,sql,order:order|| (period?`${period.key} DESC`:'1'),group,metric,scope,format}
}
const period=(expression,key='occurred',type='time')=>({expression,key,type})
const instant=expression=>period(expression)
const dates=expression=>period(expression,'day','date')
const phaseStatus=expression=>`CASE ${expression} WHEN 'completed' THEN 'Concluído' WHEN 'cancelled' THEN 'Cancelado' ELSE 'Em andamento' END`
const careReport=(id,kind,access,description)=>report(id,workflows[kind].name,workflows[kind].name,description,access,
  [occurred,patient,column('title','Atendimento'),column('space','Espaço'),stage,status,time('end_at','Encerramento')],
  instant('a.created_at'),
  `SELECT a.created_at AS occurred,p.name AS patient,a.title,COALESCE(s.name,'—') AS space,a.stage,
    ${phaseStatus('a.outcome')} AS status,a.finished_at AS end_at FROM care_cases a ${petJoin()}
    LEFT JOIN care_spaces s ON s.company_id=a.company_id AND s.id=a.space_id WHERE a.company_id=? AND a.kind='${kind}'`,
  {group:'status',format:{stage:index=>workflows[kind].stages[index]||'—'}})

const catalog=[
  report('agenda','Recepção','Agenda e presença','Acompanhe horários, serviços, responsáveis e comparecimento.','agenda',
    [column('day','Data e hora'),patient,service,column('professional','Profissional'),status],period('a.starts_at','day','local'),
    `SELECT a.starts_at AS day,p.name AS patient,a.service,a.professional,a.status FROM appointments a ${petJoin()} WHERE a.company_id=?`,
    {group:'status',scope:vetScope}),
  report('pedidos-agenda','Recepção','Solicitações de agenda','Acompanhe pedidos de horário abertos pelo portal do tutor.','front',
    [column('day','Horário solicitado'),patient,service,status],period('a.preferred_at','day','local'),
    `SELECT a.preferred_at AS day,p.name AS patient,a.service,CASE a.status WHEN 'accepted' THEN 'Aceita'
    WHEN 'declined' THEN 'Recusada' WHEN 'cancelled' THEN 'Cancelada' ELSE 'Pendente' END AS status FROM booking_requests a ${petJoin()} WHERE a.company_id=?`,
    {group:'status'}),
  report('pacientes','Recepção','Cadastro de pacientes','Consulte a base de animais por espécie e raça.','front',
    [patient,species,column('breed','Raça'),name,date('birth','Nascimento')],null,
    `SELECT p.name AS patient,p.species,p.breed,c.name,p.birth_date AS birth FROM pets p
      JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id WHERE p.company_id=?`,{group:'species'}),
  report('tutores','Recepção','Tutores cadastrados','Explore a entrada de tutores e o número atual de pets vinculados.','front',
    [occurred,name,number('pets','Animais')],instant('c.created_at'),
    `SELECT c.created_at AS occurred,c.name,(SELECT COUNT(*) FROM pets p WHERE p.company_id=c.company_id AND p.client_id=c.id) AS pets
      FROM clients c WHERE c.company_id=?`),
  report('vendas','Pet shop','Vendas por item','Veja quantidade, descontos e valor líquido dos itens vendidos.','cash',
    [occurred,number('sale','Venda'),product,units,payment,amount('discount','Desconto'),value],instant('s.created_at'),
    `SELECT s.created_at AS occurred,COALESCE(s.cart_id,s.id) AS sale,COALESCE(i.label,p.name) AS product,s.quantity AS units,s.payment,s.discount,${net} AS value
    FROM sales s ${itemJoin()} LEFT JOIN sales_cart_items i ON i.company_id=s.company_id AND i.cart_id=s.cart_id
    AND i.product_id=s.product_id AND i.removed_at IS NULL WHERE s.company_id=?`,{scope:cashScope,group:'payment',metric:'value'}),
  report('mais-vendidos','Pet shop','Produtos e serviços mais vendidos','Ordene itens por receita líquida e compare quantidades no período.','retail',
    [product,column('sku','SKU'),units,value],instant('s.created_at'),
    `SELECT p.name AS product,p.sku,SUM(s.quantity) AS units,SUM(${net}) AS value FROM sales s ${itemJoin()} WHERE s.company_id=?`,
    {order:'value DESC, product',metric:'value',group:'product',format:{groupBy:'p.id,p.name,p.sku'}}),
  report('caixas','Pet shop','Abertura e fechamento de caixa','Concilie o dinheiro contado com o saldo esperado em cada sessão.','cash',
    [occurred,operator,status,amount('opening','Abertura'),amount('expected','Esperado'),amount('counted','Contado'),amount('difference','Diferença')],
    instant('c.opened_at'),`SELECT c.opened_at AS occurred,u.name AS operator,
    CASE WHEN c.closed_at IS NULL THEN 'Aberto' ELSE 'Fechado' END AS status,c.opening_cash AS opening,c.expected_cash AS expected,
    c.counted_cash AS counted,c.counted_cash-c.expected_cash AS difference FROM cash_registers c JOIN users u ON u.id=c.operator_id WHERE c.company_id=?`,
    {scope:registerScope,group:'status'}),
  report('estoque','Estoque','Posição de estoque','Veja o saldo atual e encontre produtos que precisam de reposição.','retail',
    [product,column('sku','SKU'),units,status,amount('price','Preço de venda')],null,
    `SELECT name AS product,sku,stock AS units,CASE WHEN stock=0 THEN 'Sem estoque' WHEN stock<=5 THEN 'Atenção · até 5'
      ELSE 'Disponível' END AS status,price FROM products WHERE company_id=? AND item_type='goods'`,{order:'units, product',group:'status'}),
  report('movimentos-estoque','Estoque','Movimentações de estoque','Consulte entradas e saídas por produto.','retail',
    [occurred,product,column('description','Origem'),status,number('units','Variação')],instant('s.created_at'),
    `SELECT s.created_at AS occurred,p.name AS product,s.description,CASE WHEN s.delta>0 THEN 'Entrada' ELSE 'Saída' END AS status,
    s.delta AS units FROM stock_movements s ${itemJoin()} WHERE s.company_id=?`,{group:'status'}),
  report('lotes','Estoque','Lotes e validades','Localize os lotes cadastrados pela data de vencimento.','retail',
    [day,product,column('batch','Lote'),units],dates('s.expires_on'),
    `SELECT s.expires_on AS day,p.name AS product,s.batch,s.units FROM partner_lots s ${itemJoin()} WHERE s.company_id=?`,{order:'day, product'}),
  report('compras','Estoque','Pedidos de compra e consumo','Acompanhe itens solicitados e decisões registradas.','retail',
    [occurred,product,units,column('kind','Tipo'),status],instant('s.created_at'),
    `SELECT s.created_at AS occurred,p.name AS product,s.units,CASE s.kind WHEN 'purchase' THEN 'Compra' ELSE 'Consumo' END AS kind,
    CASE s.status WHEN 'approved' THEN 'Aprovado' WHEN 'cancelled' THEN 'Cancelado' WHEN 'completed' THEN 'Concluído' ELSE 'Pendente' END AS status
    FROM partner_stock_tasks s ${itemJoin()} WHERE s.company_id=?`,{group:'status'}),
  report('entradas-xml','Estoque','Entradas por NF-e','Revise as notas recebidas e as que aguardam lançamento.','retail',
    [occurred,column('key','Chave de acesso'),column('source','Origem'),status,time('received','Entrada confirmada')],instant('verified_at'),
    `SELECT verified_at AS occurred,access_key AS key,CASE source WHEN 'xml' THEN 'XML' ELSE 'Consulta da chave' END AS source,
    CASE WHEN received_at IS NULL THEN 'Em análise' ELSE 'Lançada' END AS status,received_at AS received
    FROM stock_invoice_receipts WHERE company_id=?`,{group:'status'}),
  report('fiscal','Fiscal','NF-e e NFC-e emitidas','Consulte a situação registrada e o retorno da SEFAZ por documento.','retail',
    [occurred,column('model','Modelo'),column('environment','Ambiente'),number('series','Série'),number('invoice','Número'),status,column('response','Retorno SEFAZ')],
    instant('created_at'),
    `SELECT created_at AS occurred,CASE model WHEN 'nfe' THEN 'NF-e' ELSE 'NFC-e' END AS model,
      CASE environment WHEN 'producao' THEN 'Produção' ELSE 'Homologação' END AS environment,series,number AS invoice,status,authority_message AS response
      FROM fiscal_documents WHERE company_id=?`,{group:'status'}),
  report('loja','Pet shop','Pedidos da loja','Confira encomendas, retiradas concluídas e cancelamentos.','retail',
    [occurred,product,units,status,value],instant('created_at'),
    `SELECT created_at AS occurred,label AS product,quantity AS units,CASE WHEN cancelled_at IS NOT NULL THEN 'Cancelado'
      WHEN delivered_at IS NOT NULL THEN 'Entregue' ELSE 'A retirar' END AS status,quantity*CAST(unit_price AS BIGINT) AS value
      FROM store_orders WHERE company_id=?`,{group:'status'}),
  report('fluxo-caixa','Financeiro','Fluxo de caixa','Acompanhe o saldo de entradas e saídas escrituradas no período.','owner',
    [occurred,column('description','Lançamento'),column('kind','Tipo'),value],instant('created_at'),
    `SELECT created_at AS occurred,description,CASE WHEN amount>0 THEN 'Entrada' ELSE 'Saída' END AS kind,amount AS value
      FROM cash_movements WHERE company_id=?`,{group:'kind',metric:'value'}),
  report('contas','Financeiro','Contas a pagar e receber','Filtre os títulos por vencimento, categoria e situação.','owner',
    [day,column('description','Título'),column('category','Categoria'),column('kind','Tipo'),status,value],dates('due_on'),
    `SELECT due_on AS day,description,category,CASE direction WHEN 'payable' THEN 'A pagar' ELSE 'A receber' END AS kind,
      CASE WHEN settled_at IS NOT NULL THEN 'Liquidado' WHEN cancelled_at IS NOT NULL THEN 'Cancelado' ELSE 'Em aberto' END AS status,amount AS value
      FROM financial_titles WHERE company_id=?`,{group:'status'}),
  report('vacinas','Clínica veterinária','Vacinas aplicadas','Consulte os registros de vacinação por paciente, vacina e lote.','clinical',
    [day,patient,column('vaccine','Vacina'),column('batch','Lote'),date('due','Reforço'),column('crmv','CRMV')],dates('a.applied_on'),
    `SELECT a.applied_on AS day,p.name AS patient,a.name AS vaccine,a.batch,a.due_on AS due,a.crmv
      FROM preventive_doses a ${petJoin()} WHERE a.company_id=?`,{group:'vaccine'}),
  report('reforcos','Clínica veterinária','Reforços de vacinação','Veja reforços das doses mais recentes, pelas datas definidas no atendimento.','clinical',
    [day,patient,column('vaccine','Vacina'),date('applied','Aplicação anterior')],dates('a.due_on'),
    `SELECT a.due_on AS day,p.name AS patient,a.name AS vaccine,a.applied_on AS applied FROM preventive_doses a ${petJoin()}
      WHERE a.company_id=? AND a.due_on IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM preventive_doses n WHERE n.company_id=a.company_id AND n.pet_id=a.pet_id AND n.vaccine_key=a.vaccine_key
      AND (n.applied_on>a.applied_on OR (n.applied_on=a.applied_on AND n.id>a.id)))`,{order:'day, patient',group:'vaccine'}),
  report('medicacoes','Clínica veterinária','Agenda de medicações','Acompanhe horários previstos, administrações e omissões registradas.','clinical',
    [occurred,patient,column('medicine','Medicação'),column('dose','Dose registrada'),status,time('given_at','Registro de administração ou omissão')],
    instant('s.scheduled_at'),
    `SELECT s.scheduled_at AS occurred,p.name AS patient,a.name AS medicine,a.dose,
      CASE o.outcome WHEN 'given' THEN 'Administrada' WHEN 'omitted' THEN 'Omitida'
      ELSE CASE WHEN a.stopped_at IS NULL THEN 'Pendente' ELSE 'Plano suspenso' END END AS status,o.occurred_at AS given_at
      FROM medication_plans a ${petJoin()} JOIN medication_slots s ON s.company_id=a.company_id AND s.plan_id=a.id
      LEFT JOIN medication_outcomes o ON o.company_id=s.company_id AND o.slot_id=s.id WHERE a.company_id=?`,{group:'status',order:'occurred, patient'}),
  report('prontuarios','Clínica veterinária','Prontuários registrados','Acompanhe a documentação clínica por status e autor.','clinical',
    [occurred,patient,column('professional','Veterinário'),column('crmv','CRMV'),status,time('finished','Finalizado em')],instant('a.created_at'),
    `SELECT a.created_at AS occurred,p.name AS patient,u.name AS professional,a.crmv,
      CASE WHEN a.finalized_at IS NULL THEN 'Rascunho' ELSE 'Finalizado' END AS status,a.finalized_at AS finished
      FROM records a ${petJoin()} JOIN users u ON u.id=a.author_id WHERE a.company_id=?`,{group:'status'}),
  report('documentos','Clínica veterinária','Receitas e termos','Acompanhe documentos gerados, emitidos ou anulados.','clinical',
    [occurred,patient,column('kind','Documento'),status,time('issued','Emissão')],instant('a.created_at'),
    `SELECT a.created_at AS occurred,p.name AS patient,a.kind,CASE a.status WHEN 'issued' THEN 'Emitido' WHEN 'void' THEN 'Anulado'
      ELSE 'Rascunho' END AS status,a.issued_at AS issued FROM clinical_documents a ${petJoin()} WHERE a.company_id=?`,{group:'status'}),
  careReport('internacoes','hospital','clinical','Acompanhe admissões, leitos e situação de cada internação.'),
  careReport('exames','lab','clinical','Acompanhe solicitações, coleta e liberação dos exames.'),
  careReport('banho-tosa','grooming','grooming','Acompanhe a jornada de cada pet, do recebimento à retirada.'),
  careReport('hotel-creche','boarding','boarding','Veja o andamento das hospedagens e os espaços utilizados.'),
  report('whatsapp','Recepção','Entregas do WhatsApp','Acompanhe mensagens, tentativas e situação de envio.','front',
    [occurred,name,column('kind','Tipo'),status,number('attempts','Tentativas')],instant('w.updated_at'),
    `SELECT w.updated_at AS occurred,c.name,w.kind,w.status,w.attempts FROM whatsapp_outbox w
      JOIN clients c ON c.company_id=w.company_id AND c.id=w.client_id WHERE w.company_id=?`,{group:'status'}),
  report('tarefas','Gestão','Tarefas e automações','Compare prazos, responsáveis e resolução das tarefas automáticas.','owner',
    [occurred,name,column('source','Gatilho'),status,time('due','Prazo')],instant('t.created_at'),
    `SELECT t.created_at AS occurred,u.name,t.source_key AS source,CASE WHEN t.closed_at IS NULL THEN 'Em aberto' ELSE 'Encerrada' END AS status,
      t.due_at AS due FROM operation_tasks t JOIN users u ON u.id=t.assignee_id WHERE t.company_id=?`,{group:'status'}),
  report('equipe','Gestão','Equipe e acessos','Consulte funções de trabalho e perfis ativos na empresa.','owner',
    [name,column('role','Perfil'),column('function_code','Função')],null,
    `SELECT u.name,CASE m.role WHEN 'owner' THEN 'Proprietário' ELSE 'Equipe' END AS role,
    CASE COALESCE(f.function_code,CASE WHEN v.user_id IS NULL THEN 'reception' ELSE 'veterinary' END)
    WHEN 'veterinary' THEN 'Veterinário' WHEN 'grooming' THEN 'Banho e tosa' WHEN 'boarding' THEN 'Hotel e creche' ELSE 'Recepção' END AS function_code
    FROM members m JOIN users u ON u.id=m.user_id LEFT JOIN staff_functions f ON f.company_id=m.company_id AND f.user_id=m.user_id
    LEFT JOIN veterinarians v ON v.company_id=m.company_id AND v.user_id=m.user_id WHERE m.company_id=? AND m.role='staff'
    UNION ALL SELECT u.name,'Proprietário','Gestão' FROM members m JOIN users u ON u.id=m.user_id WHERE m.company_id=? AND m.role='owner'`,
    {group:'function_code',scope:company=>['',[company.id]]})
]

export function availableReports(company) {
  const duty=functionOf(company)
  const front=['owner','reception'].includes(duty)
  const vet=isClinicalOperator(company)
  const retail=retailModule(company)
  const grants={front,agenda:front||vet,cash:retail&&front,retail:retail&&duty==='owner',clinical:vet,
    grooming:retail&&['owner','grooming'].includes(duty),boarding:retail&&['owner','boarding'].includes(duty),owner:duty==='owner'}
  return catalog.filter(item=>grants[item.access])
}

export const reportCap=2000
export async function readReport(db,company,user,report,filters) {
  const [scope,scopeParams]=report.scope?.(company,user)||['',[]]
  const params=[company.id,...scopeParams]
  let range=''
  if (report.period) {
    const {type,expression}=report.period
    const start=type==='time'?Date.parse(filters.from+'T00:00:00-03:00'):filters.from
    const end=type==='time'?Date.parse(filters.to+'T00:00:00-03:00')+86400000:type==='local'?filters.to+'T24:00':filters.to
    range=` AND ${expression}>=? AND ${expression}${type==='date'?'<=':'<'}?`
    params.push(start,end)
  }
  if (report.id==='agenda'||report.id==='pedidos-agenda') {
    const permitted=services.filter(service=>allowsService(company,service))
    if (!permitted.length) return {rows:[],truncated:false}
    range+=` AND a.service IN (${permitted.map(()=>'?').join(',')})`
    params.push(...permitted)
  }
  const query=filters.query.toLowerCase().replace(/[!%_]/g,'!$&')
  const searchWhere=query?`WHERE (${report.columns.map(c=>`LOWER(CAST(t.${c.key} AS TEXT)) LIKE ? ESCAPE '!'`).join(' OR ')})`:''
  if (query) params.push(...report.columns.map(()=>'%'+query+'%'))
  const grouping=report.format?.groupBy?` GROUP BY ${report.format.groupBy}`:''
  const rows=await all(db,`SELECT * FROM (${report.sql} ${scope}${range}${grouping}) t ${searchWhere} ORDER BY ${report.order} LIMIT ${reportCap+1}`,...params)
  return {rows:rows.slice(0,reportCap),truncated:rows.length>reportCap}
}
