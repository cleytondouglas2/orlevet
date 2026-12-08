import {canOperateCash} from './staff-functions.js'
import {allowsService,retailModule} from './plans.js'
import { all, audit, insertId, one, run, transaction } from './db.js'
import { button, card, chip, csrf, dataTable, e, empty, field, flash, headline, link, shell } from './view.js'
import { dayKey } from './pages.js'
import { activePdv, approved, lineTotal, money, startPdv, tenders } from './pdv.js'
import { activeCash, requireCash } from './cash-register.js'
import { enforceFiscalGoods, fiscalItemIssue } from './fiscal-items.js'
import { productFiscalRegime } from './product-fiscal.js'
import { depletePartnerLots } from './partner-finance.js'

export { money } from './pdv.js'

const time = value => new Intl.DateTimeFormat('pt-BR', {
  timeZone:'America/Sao_Paulo', dateStyle:'short', timeStyle:'short'
}).format(value)
const payments = ['Dinheiro','Pix','Cartão']
const saleRoot = ctx => ctx.base+'/empresa/'+ctx.company.slug
const cartLink = (ctx,id) => saleRoot(ctx)+'/pdv/carrinho/'+id
export const canReviewSales = company => company.role==='owner' || Boolean(company.reviewer_id)

async function cartItems(db, companyId, cartId) {
  return all(db,`SELECT i.*, d.id AS discount_id,d.amount AS discount_value,d.decision,d.reason,p.stock,p.item_type,p.gtin,f.profile AS tax
    FROM sales_cart_items i
    JOIN products p ON p.company_id=i.company_id AND p.id=i.product_id
    LEFT JOIN fiscal_products f ON f.company_id=p.company_id AND f.product_id=p.id
    LEFT JOIN sales_discounts d ON d.id=(SELECT MAX(h.id) FROM sales_discounts h WHERE h.company_id=i.company_id AND h.item_id=i.id)
    WHERE i.company_id=? AND i.cart_id=? AND i.removed_at IS NULL ORDER BY i.id`,companyId,cartId)
}
const cartAppointment=(db,company,cart)=>one(db,`SELECT a.id,a.service,a.starts_at,p.name AS pet
  FROM appointment_sales l JOIN appointments a ON a.company_id=l.company_id AND a.id=l.appointment_id
  JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id WHERE l.company_id=? AND l.cart_id=?`,company.id,cart)

const post = (ctx, url, content, action) => `<form class="stack" method="post" action="${e(url)}">${csrf(ctx)}
  ${action?`<input type="hidden" name="action" value="${e(action)}">`:''}${content}</form>`

export async function pdvProducts(ctx,term='',kind='') {
  const search='%'+term.toLowerCase().replace(/[!%_]/g,matched=>'!'+matched)+'%'
  const products=await all(ctx.db,`SELECT p.id,p.name,p.sku,p.gtin,p.stock,p.price,p.item_type,f.profile
    FROM products p LEFT JOIN fiscal_products f ON f.company_id=p.company_id AND f.product_id=p.id WHERE p.company_id=?
    AND NOT EXISTS (SELECT 1 FROM pet_service_catalog m WHERE m.company_id=p.company_id AND m.product_id=p.id AND (m.active=0 OR m.category='package'))
    AND (p.stock>0 OR p.item_type='service') AND (?='' OR p.item_type=?)
    AND (LOWER(p.name) LIKE ? ESCAPE '!' OR LOWER(p.sku) LIKE ? ESCAPE '!' OR p.gtin LIKE ? ESCAPE '!'
      OR (p.gtin IS NOT NULL AND ltrim(p.gtin,'0')=?)) ORDER BY p.name,p.id LIMIT 36`,
    ctx.company.id,kind,kind,search,search,search,term.replace(/^0+/,''))
  const regime=await productFiscalRegime(ctx)
  return products.map(({profile,...product})=>({...product,fiscalIssue:ctx.demo?'':fiscalItemIssue({...product,profile},regime)}))
}

export async function pendingDiscounts(ctx,cartId,{missing,forbidden,conflict}) {
  const cart=await one(ctx.db,'SELECT operator_id,closed_at,cancelled_at FROM sales_carts WHERE company_id=? AND id=?',ctx.company.id,cartId)
  if (!cart) missing()
  if (cart.operator_id!==ctx.user.id&&!canReviewSales(ctx.company)) forbidden()
  if (!cart.closed_at&&!cart.cancelled_at) {
    const appointment=await cartAppointment(ctx.db,ctx.company,cartId)
    if (appointment&&!allowsService(ctx.company,appointment.service)) forbidden()
    if (cart.operator_id===ctx.user.id) await requireCash(ctx,{conflict})
  }
  const items=cart.closed_at||cart.cancelled_at?[]:await cartItems(ctx.db,ctx.company.id,cartId)
  return {pending:items.some(item=>item.discount_id&&!item.decision)}
}

export async function salesPage(ctx,path,cartId,errors,error='') {
  const {db,company,user,url}=ctx
  const root=saleRoot(ctx)
  const notice=flash(url.searchParams.has('salvo')?'Operação registrada.':'')
  const setup=await one(db,'SELECT pdv_name FROM sales_preferences WHERE company_id=?',company.id)
  const pdvName=setup?.pdv_name || 'Ponto de venda'
  if (path==='vendas') {
    const today=Date.parse(dayKey()+'T00:00:00-03:00')
    const owner=company.role==='owner'
    const scope=owner?'':` AND (EXISTS (SELECT 1 FROM sales_carts c WHERE c.company_id=s.company_id AND c.id=s.cart_id AND c.operator_id=?)
      OR (s.cart_id IS NULL AND EXISTS (SELECT 1 FROM cash_registers r WHERE r.company_id=s.company_id AND r.id=s.cash_register_id AND r.operator_id=?)))`
    const params=owner?[]:[user.id,user.id]
    const metrics=await one(db,`SELECT count(DISTINCT s.cart_id)+COALESCE(sum(CASE WHEN s.cart_id IS NULL THEN 1 ELSE 0 END),0) AS orders,
      COALESCE(sum(s.quantity*CAST(s.unit_price AS BIGINT)-s.discount),0) AS net, COALESCE(sum(s.discount),0) AS discounts
      FROM sales s WHERE s.company_id=? AND s.created_at>=?${scope}`,company.id,today,...params)
    const carts=await all(db,`SELECT c.id,c.amount,c.closed_at,c.payment,c.operator_id,u.name AS operator
      FROM sales_carts c JOIN users u ON u.id=c.operator_id
      WHERE c.company_id=? AND c.closed_at IS NOT NULL${owner?'':' AND c.operator_id=?'} ORDER BY c.closed_at DESC,c.id DESC LIMIT 40`,company.id,...(owner?[]:[user.id]))
    const legacy=await all(db,`SELECT s.*,p.name FROM sales s JOIN products p ON p.company_id=s.company_id AND p.id=s.product_id
      WHERE s.company_id=? AND s.cart_id IS NULL${scope} ORDER BY s.id DESC LIMIT 20`,company.id,...params)
    return shell(ctx,'Vendas',headline(owner?'Painel de vendas':'Minhas vendas',owner?'Acompanhe o caixa e consulte as vendas de '+company.name+'.':
      'Consulte as vendas que você registrou e os recebimentos do seu caixa.',
      link('Abrir PDV',root+'/pdv','cart','primary'))+notice+
      `<div class="admin-summary"><article class="card"><p>Vendas líquidas hoje</p><strong>${money(metrics.net)}</strong></article>
      <article class="card"><p>Vendas concluídas hoje</p><strong>${metrics.orders}</strong></article>
      <article class="card"><p>Descontos concedidos hoje</p><strong>${money(metrics.discounts)}</strong></article></div>`+
      card('Vendas finalizadas',carts.length?dataTable(['Venda','Operador','Pagamento','Total','Horário',''],carts.map(c=>[
        '#'+c.id,e(c.operator),e(c.payment),money(c.amount),e(time(c.closed_at)),
        c.operator_id===user.id||canReviewSales(company)?link('Abrir',cartLink(ctx,c.id),'chevron'):'—'
      ])):empty('cart','Nenhuma venda finalizada','As vendas do PDV aparecem aqui.'))+
      (legacy.length?card('Vendas avulsas anteriores',dataTable(['Produto','Quantidade','Total','Horário'],legacy.map(s=>[
        e(s.name),s.quantity,money(s.quantity*s.unit_price),e(time(s.created_at))
      ]))):''))
  }
  if (path==='retaguarda') {
    if (!canReviewSales(company)) errors.forbidden()
    const requests=await all(db,`SELECT d.id,d.amount,d.reason,d.requested_at,i.label,i.quantity,i.unit_price,c.id AS cart_id,u.name AS clerk,a.service AS appointment_service
      FROM sales_discounts d JOIN sales_cart_items i ON i.company_id=d.company_id AND i.id=d.item_id
      JOIN sales_carts c ON c.company_id=i.company_id AND c.id=i.cart_id JOIN users u ON u.id=d.requested_by
      LEFT JOIN appointment_sales l ON l.company_id=c.company_id AND l.cart_id=c.id
      LEFT JOIN appointments a ON a.company_id=l.company_id AND a.id=l.appointment_id
      WHERE d.company_id=? AND d.decision IS NULL AND i.removed_at IS NULL AND c.closed_at IS NULL AND c.cancelled_at IS NULL ORDER BY d.requested_at`,company.id)
    const queue=requests.filter(item=>!item.appointment_service||allowsService(company,item.appointment_service))
    const recent=await all(db,`SELECT d.*,i.label,u.name AS clerk
      FROM sales_discounts d JOIN sales_cart_items i ON i.company_id=d.company_id AND i.id=d.item_id JOIN users u ON u.id=d.reviewed_by
      WHERE d.company_id=? AND d.decision IS NOT NULL ORDER BY d.reviewed_at DESC LIMIT 30`,company.id)
    return shell(ctx,'Retaguarda',headline('Retaguarda de vendas','Revise o desconto solicitado para cada item.')+notice+
      card('Descontos aguardando análise',queue.length ? dataTable(['Item','Solicitação','Operador','Decisão'],queue.map(d=>[
        `<strong>${e(d.label)}</strong><small>Carrinho #${d.cart_id} · ${d.quantity} × ${money(d.unit_price)}</small>`,
        `<strong>${money(d.amount)}</strong><small>${e(d.reason)}</small>`,e(d.clerk),
        post(ctx,root+'/retaguarda/'+d.id,`<div class="inline"><button class="button primary" name="decision" value="approved">Autorizar</button>
          <button class="button secondary" name="decision" value="rejected">Recusar</button></div>`)
      ])):empty('shield','Nenhum desconto pendente','As solicitações do PDV aparecem aqui.'))+
      card('Histórico de decisões',recent.length?dataTable(['Produto','Desconto solicitado','Decisão','Responsável','Horário'],recent.map(d=>[
        e(d.label),money(d.amount),d.decision==='approved'?chip('Autorizado','green'):chip('Recusado','rose'),e(d.clerk),e(time(d.reviewed_at))
      ])):empty('clock','Sem decisões','O histórico é registrado a cada aprovação ou recusa.'))+
      (company.role==='owner'?card('Identidade do PDV',post(ctx,root+'/retaguarda/configurar',
        field('Nome exibido no caixa','pdv_name',{required:true,max:70,value:pdvName})+button('Salvar nome','check'))):''))
  }
  if (!cartId) {
    const drawer=await activeCash(ctx)
    const open=drawer?await one(db,'SELECT id FROM sales_carts WHERE company_id=? AND operator_id=? AND closed_at IS NULL AND cancelled_at IS NULL',company.id,user.id):null
    const pending=canOperateCash(company)?await all(db,`SELECT c.id,c.title,p.name AS pet,q.total FROM pet_case_catalog q
      JOIN care_cases c ON c.company_id=q.company_id AND c.id=q.case_id
      JOIN pets p ON p.company_id=c.company_id AND p.id=c.pet_id
      WHERE q.company_id=? AND c.outcome='completed' AND q.total>0
      AND NOT EXISTS (SELECT 1 FROM pet_case_sales l WHERE l.company_id=q.company_id AND l.case_id=q.case_id AND l.released_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM visit_tags t JOIN appointment_sales a ON a.company_id=t.company_id AND a.appointment_id=t.appointment_id
         WHERE t.company_id=c.company_id AND t.case_id=c.id AND a.released_at IS NULL)
      ORDER BY c.finished_at DESC LIMIT 30`,company.id):[]
    const queue=pending.length?card('Serviços pet a cobrar',dataTable(['Pet','Atendimento','Total','Cobrança'],pending.map(row=>[
      e(row.pet),e(row.title),e(money(row.total)),drawer?post(ctx,root+'/pdv/servico-pet/'+row.id,button('Cobrar','wallet')):'Abra o caixa'
    ]))):''
    return startPdv(ctx,root,pdvName,open,error,drawer,queue)
  }
  const cart=await one(db,'SELECT * FROM sales_carts WHERE company_id=? AND id=?',company.id,cartId)
  if (!cart) errors.missing()
  if (cart.operator_id!==user.id && !canReviewSales(company)) errors.forbidden()
  const appointment=await cartAppointment(db,company,cart.id)
  const openForOperator=!cart.closed_at&&!cart.cancelled_at&&cart.operator_id===user.id
  const restricted=Boolean(openForOperator&&appointment&&!allowsService(company,appointment.service))
  const mutable=openForOperator&&!restricted
  const drawer=openForOperator?await activeCash(ctx):null
  if (openForOperator&&!drawer) return startPdv(ctx,root,pdvName,null,error,null)
  const fixedService=await one(db,`SELECT c.title,p.name AS pet FROM pet_case_sales l
    JOIN care_cases c ON c.company_id=l.company_id AND c.id=l.case_id
    JOIN pets p ON p.company_id=c.company_id AND p.id=c.pet_id
    WHERE l.company_id=? AND l.cart_id=? AND l.released_at IS NULL`,company.id,cart.id)
  const suggested=mutable&&appointment&&!fixedService?await one(db,`SELECT id,name FROM products WHERE company_id=? AND item_type='service'
    AND LOWER(name)=LOWER(?) ORDER BY id LIMIT 1`,company.id,appointment.service):null
  const pickup=await one(db,`SELECT o.id,c.name AS tutor FROM store_orders o JOIN clients c ON c.company_id=o.company_id AND c.id=o.client_id
    WHERE o.company_id=? AND o.cart_id=?`,company.id,cart.id)
  const regime=mutable?await productFiscalRegime(ctx):null
  return activePdv(ctx,{pdvName,root,cart,mutable,restricted,notice,error,appointment,pickup,suggested,drawer,fixedService,
    items:(await cartItems(db,company.id,cart.id)).map(item=>({...item,fiscalIssue:mutable&&!ctx.demo?fiscalItemIssue(item,regime):''})),products:mutable&&!pickup&&!fixedService?await pdvProducts(ctx):[]})
}

export async function salesAction(ctx,path,key,errors) {
  const {db,company,user,form}=ctx
  const {bad,conflict,forbidden,missing,numeric,select,value}=errors
  const id=company.id
  const root=saleRoot(ctx)
  return transaction(db, async () => {
    const now=Date.now()
    if (path==='case'||(path==='novo'&&key)) {
      if (!canOperateCash(company)||!retailModule(company)) forbidden()
      const caseId=path==='case'?key:(await one(db,`SELECT t.case_id FROM visit_tags t JOIN pet_case_catalog p
        ON p.company_id=t.company_id AND p.case_id=t.case_id WHERE t.company_id=? AND t.appointment_id=?`,id,key))?.case_id
      if (caseId) {
        await requireCash(ctx,errors)
        const quote=await one(db,`SELECT p.lines,p.total,c.outcome FROM pet_case_catalog p JOIN care_cases c
          ON c.company_id=p.company_id AND c.id=p.case_id WHERE p.company_id=? AND p.case_id=? AND c.kind IN ('grooming','boarding')`,id,caseId)
        if (!quote) missing()
        if (quote.outcome!=='completed') conflict('Conclua o atendimento antes de cobrar.')
        if (!quote.total) conflict('Este atendimento já está coberto pelo saldo do pacote.')
        const existing=await one(db,`SELECT s.id,s.operator_id,s.closed_at FROM pet_case_sales l JOIN sales_carts s
          ON s.company_id=l.company_id AND s.id=l.cart_id WHERE l.company_id=? AND l.case_id=? AND l.released_at IS NULL`,id,caseId)
        if (existing) {
          if (existing.operator_id===user.id||(existing.closed_at&&canReviewSales(company))) return cartLink(ctx,existing.id)
          conflict(existing.closed_at?'Este serviço já foi pago.':'Este serviço está no caixa de outro operador.')
        }
        const appointment=(await one(db,'SELECT appointment_id FROM visit_tags WHERE company_id=? AND case_id=? AND appointment_id IS NOT NULL',id,caseId))?.appointment_id
        if (appointment&&await one(db,'SELECT 1 FROM appointment_sales WHERE company_id=? AND appointment_id=? AND released_at IS NULL',id,appointment))
          conflict('A visita já tem uma cobrança no caixa.')
        const open=await one(db,`SELECT id FROM sales_carts WHERE company_id=? AND operator_id=? AND closed_at IS NULL AND cancelled_at IS NULL`,id,user.id)
        if (open&&(await one(db,`SELECT 1 FROM sales_cart_items WHERE company_id=? AND cart_id=? AND removed_at IS NULL
          UNION ALL SELECT 1 FROM appointment_sales WHERE company_id=? AND cart_id=?
          UNION ALL SELECT 1 FROM pet_case_sales WHERE company_id=? AND cart_id=?
          UNION ALL SELECT 1 FROM store_orders WHERE company_id=? AND cart_id=? LIMIT 1`,id,open.id,id,open.id,id,open.id,id,open.id)))
          conflict('Finalize ou cancele a venda aberta antes de cobrar este atendimento.')
        const cartId=open?.id||await insertId(db,'INSERT INTO sales_carts(company_id,operator_id,created_at) VALUES (?,?,?)',id,user.id,now)
        await run(db,'INSERT INTO pet_case_sales(company_id,case_id,cart_id) VALUES (?,?,?)',id,caseId,cartId)
        if (appointment) await run(db,'INSERT INTO appointment_sales(company_id,cart_id,appointment_id) VALUES (?,?,?)',id,cartId,appointment)
        for (const line of JSON.parse(quote.lines).filter(line=>line.price)) await run(db,`INSERT INTO sales_cart_items(company_id,cart_id,product_id,label,sku,quantity,unit_price)
          VALUES (?,?,?,?,?,?,?)`,id,cartId,line.id,line.name,line.sku,line.quantity,line.price)
        await audit(db,id,user.id,'Serviço pet encaminhado ao caixa',caseId)
        return cartLink(ctx,cartId)
      }
      if (path==='case') missing()
    }
    if (path==='novo') {
      await requireCash(ctx,errors)
      const open=await one(db,'SELECT id FROM sales_carts WHERE company_id=? AND operator_id=? AND closed_at IS NULL AND cancelled_at IS NULL',id,user.id)
      if (key) {
        const appointment=await one(db,'SELECT status,billing_ready,service FROM appointments WHERE company_id=? AND id=?',id,key)
        if (!appointment) missing()
        if (!allowsService(company,appointment.service)) forbidden()
        if (appointment.status!=='Concluído') conflict('Conclua o atendimento na agenda antes de cobrar.')
        if (!appointment.billing_ready) conflict('Este atendimento foi concluído antes da integração com o caixa. Confira o histórico de vendas.')
        const attached=await one(db,`SELECT c.id,c.operator_id,c.closed_at FROM appointment_sales l
          JOIN sales_carts c ON c.company_id=l.company_id AND c.id=l.cart_id
          WHERE l.company_id=? AND l.appointment_id=? AND l.released_at IS NULL`,id,key)
        if (attached) {
          if (attached.operator_id===user.id || (attached.closed_at&&canReviewSales(company))) return cartLink(ctx,attached.id)
          conflict(attached.closed_at?'Este atendimento já foi cobrado.':'Este atendimento está no caixa de outro operador.')
        }
        if (open && (await one(db,'SELECT 1 FROM store_orders WHERE company_id=? AND cart_id=?',id,open.id) ||
          await one(db,'SELECT 1 FROM appointment_sales WHERE company_id=? AND cart_id=?',id,open.id) ||
          await one(db,'SELECT 1 FROM sales_cart_items WHERE company_id=? AND cart_id=? AND removed_at IS NULL LIMIT 1',id,open.id))) {
          conflict('Finalize ou cancele sua venda em andamento antes de cobrar outro atendimento.')
        }
      }
      const cartId=open?.id||await insertId(db,'INSERT INTO sales_carts(company_id,operator_id,created_at) VALUES (?,?,?)',id,user.id,now)
      if (key) {
        await run(db,'INSERT INTO appointment_sales(company_id,cart_id,appointment_id) VALUES (?,?,?)',id,cartId,key)
        await audit(db,id,user.id,'Atendimento encaminhado ao caixa',key)
      }
      return cartLink(ctx,cartId)
    }
    if (path==='review' || path==='preferences') {
      if (!canReviewSales(company)) forbidden()
      if (path==='preferences') {
        if (company.role!=='owner') forbidden()
        await run(db,`INSERT INTO sales_preferences VALUES (?,?) ON CONFLICT(company_id) DO UPDATE SET pdv_name=excluded.pdv_name`,
          id,value(form,'pdv_name',70,true))
        await audit(db,id,user.id,'Identidade do PDV atualizada',id)
      } else {
        const requested=await one(db,`SELECT d.*,i.removed_at,c.closed_at,c.cancelled_at,c.id AS cart_id FROM sales_discounts d
          JOIN sales_cart_items i ON i.company_id=d.company_id AND i.id=d.item_id
          JOIN sales_carts c ON c.company_id=i.company_id AND c.id=i.cart_id WHERE d.company_id=? AND d.id=?`,id,key)
        if (!requested) missing()
        if (requested.removed_at || requested.closed_at || requested.cancelled_at || requested.decision) conflict('Esta solicitação já foi encerrada.')
        const appointment=await cartAppointment(db,company,requested.cart_id)
        if (appointment&&!allowsService(company,appointment.service)) forbidden()
        const decision=select(form,'decision',['approved','rejected'])
        await run(db,'UPDATE sales_discounts SET decision=?,reviewed_by=?,reviewed_at=? WHERE company_id=? AND id=?',decision,user.id,now,id,key)
        await audit(db,id,user.id,decision==='approved'?'Desconto de item autorizado':'Desconto de item recusado',key)
      }
      return root+'/retaguarda?salvo'
    }
    const cart=await one(db,'SELECT * FROM sales_carts WHERE company_id=? AND id=?',id,key)
    if (!cart) missing()
    if (cart.operator_id!==user.id) forbidden()
    const action=select(form,'action',['add','quantity','remove','discount','close','cancel'])
    if (cart.cancelled_at) {
      if (action==='cancel') return cartLink(ctx,cart.id)
      conflict('Esta venda foi cancelada.')
    }
    if (cart.closed_at) {
      if (action==='close') return cartLink(ctx,cart.id)
      conflict('Esta venda já foi finalizada.')
    }
    if (action!=='cancel') {
      const appointment=await cartAppointment(db,company,key)
      if (appointment&&!allowsService(company,appointment.service)) forbidden()
    }
    const drawer=await requireCash(ctx,errors)
    const pickup=await one(db,'SELECT id,product_id,quantity,unit_price FROM store_orders WHERE company_id=? AND cart_id=?',id,key)
    const quoted=await one(db,'SELECT 1 FROM pet_case_sales WHERE company_id=? AND cart_id=? AND released_at IS NULL',id,key)
    if (quoted&&['add','quantity','remove','discount'].includes(action)) conflict('Esta cobrança usa os valores registrados no atendimento. Cancele o carrinho se precisar refazer.')
    if (pickup&&['add','quantity','remove'].includes(action)) conflict('Este pedido deve ser cobrado com a mercadoria e a quantidade solicitadas.')
    if (action==='cancel') {
      await run(db,'UPDATE sales_carts SET cancelled_at=? WHERE company_id=? AND id=?',now,id,key)
      await run(db,'UPDATE appointment_sales SET released_at=? WHERE company_id=? AND cart_id=?',now,id,key)
      await run(db,'UPDATE pet_case_sales SET released_at=? WHERE company_id=? AND cart_id=?',now,id,key)
      if (pickup) {
        await run(db,'UPDATE store_orders SET cart_id=NULL WHERE company_id=? AND id=?',id,pickup.id)
        await audit(db,id,user.id,'Pedido devolvido à fila de retirada',pickup.id)
      }
      await audit(db,id,user.id,'Venda do PDV cancelada antes do pagamento',key)
      return cartLink(ctx,key)
    }
    const items=await cartItems(db,id,key)
    if (action==='add') {
      const operation=form.get('operation')
      if (operation!==null) {
        if (!/^[\w-]{43}$/.test(operation)) bad('Atualize a página antes de lançar outro produto.')
        if (!(await run(db,'INSERT INTO operations VALUES (?,?,?) ON CONFLICT DO NOTHING',
          id,'pdv:'+key+':'+operation,now)).changes) return cartLink(ctx,key)+'?salvo'
      }
      const sku=value(form,'sku',90).toUpperCase()
      const product=sku?await one(db,`SELECT * FROM products WHERE company_id=? AND
        (sku=? OR (gtin IS NOT NULL AND ltrim(gtin,'0')=?)) ORDER BY CASE WHEN sku=? THEN 0 ELSE 1 END LIMIT 1`,
        id,sku,sku.replace(/^0+/,''),sku):
        await one(db,'SELECT * FROM products WHERE company_id=? AND id=?',id,numeric(form.get('product')))
      if (product&&await one(db,"SELECT 1 FROM pet_service_catalog WHERE company_id=? AND product_id=? AND (active=0 OR category='package')",id,product.id)) bad('Item inativo ou pacote que deve ser lançado pelo atendimento.')
      if (!product) bad('Código não encontrado. Confira a leitura ou selecione o produto na busca.')
      const existing=items.find(i=>i.product_id===product.id)
      if (!existing && items.length>=50) bad('Cada venda aceita até 50 itens diferentes.')
      if (existing && !operation) conflict('Este produto já está no carrinho. Ajuste a quantidade no item.')
      if (existing?.discount_id && existing.decision!=='rejected') conflict('Este item tem desconto em análise ou autorizado. Remova-o para refazer o lançamento.')
      const quantity=numeric(form.get('quantity'))+(existing?.quantity||0)
      if (quantity>100000 || (product.item_type==='goods'&&quantity>product.stock)) conflict('A quantidade excede o limite disponível.')
      await enforceFiscalGoods(ctx,{...product,quantity,unit_price:existing?.unit_price||product.price},errors)
      if (existing) await run(db,'UPDATE sales_cart_items SET quantity=? WHERE company_id=? AND id=?',quantity,id,existing.id)
      else await run(db,`INSERT INTO sales_cart_items(company_id,cart_id,product_id,label,sku,quantity,unit_price) VALUES (?,?,?,?,?,?,?)`,
        id,key,product.id,product.name,product.sku,quantity,product.price)
    }
    if (action==='quantity') {
      const item=items.find(i=>i.id===numeric(form.get('item')))
      if (!item) missing()
      if (item.discount_id && item.decision!=='rejected') conflict('Remova este item para refazer o lançamento e solicitar outro desconto.')
      const quantity=numeric(form.get('quantity'))
      if (quantity>100000 || (item.item_type==='goods'&&quantity>item.stock)) conflict('A quantidade excede o limite disponível.')
      await enforceFiscalGoods(ctx,{...item,quantity},errors)
      await run(db,'UPDATE sales_cart_items SET quantity=? WHERE company_id=? AND id=?',quantity,id,item.id)
    }
    if (action==='remove' || action==='discount') {
      const item=items.find(i=>i.id===numeric(form.get('item')))
      if (!item) missing()
      if (action==='remove') {
        await run(db,'UPDATE sales_cart_items SET removed_at=? WHERE company_id=? AND id=?',now,id,item.id)
        await audit(db,id,user.id,'Item removido do carrinho',item.id)
      } else {
        if (item.discount_id && item.decision!=='rejected') conflict('Já existe uma solicitação pendente ou autorizada para o item.')
        const input=value(form,'discount',12,true)
        if (!/^\d{1,7}(?:,\d{1,2})?$/.test(input)) bad('Informe o desconto no formato 9,90.')
        const [whole,decimals='']=input.split(',')
        const amount=Number(whole)*100+Number(decimals.padEnd(2,'0'))
        if (amount<1 || amount>=item.quantity*item.unit_price) bad('O desconto deve ser positivo e menor que o total do item.')
        const request=await insertId(db,`INSERT INTO sales_discounts(company_id,item_id,amount,reason,requested_by,requested_at) VALUES (?,?,?,?,?,?)`,
          id,item.id,amount,value(form,'reason',180,true),user.id,now)
        await audit(db,id,user.id,'Desconto de item solicitado',request)
      }
    }
    if (action==='close') {
      if (!items.length) bad('Adicione pelo menos um item antes de finalizar.')
      const regime=await productFiscalRegime(ctx)
      for (const item of items) await enforceFiscalGoods(ctx,item,errors,regime??0)
      if (pickup&&(items.length!==1||items[0].product_id!==pickup.product_id||
        items[0].quantity!==pickup.quantity||items[0].unit_price!==pickup.unit_price)) conflict('Confira os itens do pedido antes de cobrar.')
      if (!items.some(i=>i.item_type==='service') && await one(db,'SELECT 1 FROM appointment_sales WHERE company_id=? AND cart_id=?',id,key)) {
        conflict('Adicione o serviço prestado antes de finalizar a cobrança do atendimento.')
      }
      if (items.some(i=>i.discount_id && !i.decision)) conflict('Aguarde a retaguarda analisar os descontos pendentes.')
      let payment, paymentCode
      if (form.has('tender')) {
        paymentCode=select(form,'tender',Object.keys(tenders))
        payment=paymentCode==='01'?'Dinheiro':['17','20'].includes(paymentCode)?'Pix':'Cartão'
      } else {
        payment=select(form,'payment',payments)
        paymentCode=payment==='Dinheiro'?'01':select(form,'payment_code',payment==='Pix'?['17','20']:['03','04'])
      }
      const total=items.reduce((sum,i)=>sum+lineTotal(i),0)
      let received=null
      const cash=payment==='Dinheiro'?value(form,'cash_received',15):''
      if (cash) {
        if (!/^\d{1,12}(?:,\d{1,2})?$/.test(cash)) bad('Informe o valor recebido no formato 9,90.')
        const [whole,decimals='']=cash.split(',')
        received=Number(whole)*100+Number(decimals.padEnd(2,'0'))
        if (received<total) bad('O valor recebido em dinheiro precisa cobrir o total da venda.')
      }
      for (const item of items) {
        if (item.item_type==='goods') {
          const changed=await run(db,'UPDATE products SET stock=stock-? WHERE company_id=? AND id=? AND stock>=?',item.quantity,id,item.product_id,item.quantity)
          if (!changed.changes) conflict('Saldo insuficiente para '+item.label+'.')
          await depletePartnerLots(db,id,item.product_id,item.quantity)
        }
        const operation='carrinho:'+cart.id+':'+item.id
        const saleId=await insertId(db,`INSERT INTO sales(company_id,product_id,quantity,unit_price,payment,operation,created_at,cart_id,discount,cash_register_id)
          VALUES (?,?,?,?,?,?,?,?,?,?)`,id,item.product_id,item.quantity,item.unit_price,payment,operation,now,cart.id,approved(item),drawer.id)
        if (item.item_type==='goods') await run(db,`INSERT INTO stock_movements(company_id,product_id,sale_id,delta,description,created_at) VALUES (?,?,?,?,?,?)`,
          id,item.product_id,saleId,-item.quantity,'Venda PDV #'+cart.id,now)
      }
      await run(db,`INSERT INTO cash_movements(company_id,description,amount,created_at,operation) VALUES (?,?,?,?,?)`,
        id,'Venda PDV #'+cart.id,total,now,'carrinho:'+cart.id)
      await run(db,'UPDATE sales_carts SET closed_at=?,payment=?,payment_code=?,amount=?,cash_received=? WHERE company_id=? AND id=?',
        now,payment,paymentCode,total,received,id,key)
      await audit(db,id,user.id,'Venda do PDV finalizada',cart.id)
    }
    return cartLink(ctx,cart.id)+'?salvo'
  })
}
