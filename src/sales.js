import { all, audit, insertId, one, run, transaction } from './db.js'
import { button, card, chip, csrf, dataTable, e, empty, field, flash, headline, link, shell } from './view.js'
import { dayKey } from './pages.js'

export const money = cents => new Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'}).format(cents / 100)
const time = value => new Intl.DateTimeFormat('pt-BR', {
  timeZone:'America/Sao_Paulo', dateStyle:'short', timeStyle:'short'
}).format(value)
const payments = ['Dinheiro','Pix','Cartão']
const saleRoot = ctx => ctx.base+'/empresa/'+ctx.company.slug
const cartLink = (ctx,id) => saleRoot(ctx)+'/pdv/carrinho/'+id
export const canReviewSales = company => company.role==='owner' || Boolean(company.reviewer_id)

async function cartItems(db, companyId, cartId) {
  return all(db,`SELECT i.*, d.id AS discount_id,d.amount AS discount_value,d.decision,d.reason
    FROM sales_cart_items i
    LEFT JOIN sales_discounts d ON d.id=(SELECT MAX(h.id) FROM sales_discounts h WHERE h.company_id=i.company_id AND h.item_id=i.id)
    WHERE i.company_id=? AND i.cart_id=? AND i.removed_at IS NULL ORDER BY i.id`,companyId,cartId)
}
const approved = item => item.decision==='approved' ? item.discount_value : 0
const lineTotal = item => item.quantity*item.unit_price - approved(item)
const post = (ctx, url, content, action) => `<form class="stack" method="post" action="${e(url)}">${csrf(ctx)}
  ${action?`<input type="hidden" name="action" value="${e(action)}">`:''}${content}</form>`

export async function salesPage(ctx,path,cartId,errors) {
  const {db,company,user,url}=ctx
  const root=saleRoot(ctx)
  const notice=flash(url.searchParams.has('salvo')?'Operação registrada.':'')
  const setup=await one(db,'SELECT pdv_name FROM sales_preferences WHERE company_id=?',company.id)
  const pdvName=setup?.pdv_name || 'Ponto de venda'
  if (path==='vendas') {
    const today=Date.parse(dayKey()+'T00:00:00-03:00')
    const metrics=await one(db,`SELECT count(DISTINCT cart_id)+COALESCE(sum(CASE WHEN cart_id IS NULL THEN 1 ELSE 0 END),0) AS orders,
      COALESCE(sum(quantity*CAST(unit_price AS BIGINT)-discount),0) AS net, COALESCE(sum(discount),0) AS discounts
      FROM sales WHERE company_id=? AND created_at>=?`,company.id,today)
    const carts=await all(db,`SELECT c.id,c.amount,c.closed_at,c.payment,c.operator_id,u.name AS operator
      FROM sales_carts c JOIN users u ON u.id=c.operator_id
      WHERE c.company_id=? AND c.closed_at IS NOT NULL ORDER BY c.closed_at DESC,c.id DESC LIMIT 40`,company.id)
    const legacy=await all(db,`SELECT s.*,p.name FROM sales s JOIN products p ON p.company_id=s.company_id AND p.id=s.product_id
      WHERE s.company_id=? AND s.cart_id IS NULL ORDER BY s.id DESC LIMIT 20`,company.id)
    return shell(ctx,'Vendas',headline('Painel de vendas','Acompanhe o caixa e consulte as vendas de '+company.name+'.',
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
    const queue=await all(db,`SELECT d.id,d.amount,d.reason,d.requested_at,i.label,i.quantity,i.unit_price,c.id AS cart_id,u.name AS clerk
      FROM sales_discounts d JOIN sales_cart_items i ON i.company_id=d.company_id AND i.id=d.item_id
      JOIN sales_carts c ON c.company_id=i.company_id AND c.id=i.cart_id JOIN users u ON u.id=d.requested_by
      WHERE d.company_id=? AND d.decision IS NULL AND i.removed_at IS NULL AND c.closed_at IS NULL ORDER BY d.requested_at`,company.id)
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
    const open=await one(db,'SELECT id FROM sales_carts WHERE company_id=? AND operator_id=? AND closed_at IS NULL',company.id,user.id)
    const start=open?link('Retomar carrinho',cartLink(ctx,open.id),'cart','primary'):
      post(ctx,root+'/pdv/novo',button('Iniciar venda','cart'))
    return shell(ctx,'PDV',headline(pdvName,'Monte uma venda, solicite descontos e registre o pagamento recebido.',link('Ver vendas',root+'/vendas','wallet'))+
      card(open?'Venda em andamento':'Nova venda',start))
  }
  const cart=await one(db,'SELECT * FROM sales_carts WHERE company_id=? AND id=?',company.id,cartId)
  if (!cart) errors.missing()
  if (cart.operator_id!==user.id && !canReviewSales(company)) errors.forbidden()
  const items=await cartItems(db,company.id,cart.id)
  const total=items.reduce((sum,i)=>sum+lineTotal(i),0)
  const mutable=!cart.closed_at && cart.operator_id===user.id
  const current=cartLink(ctx,cart.id)
  const reviewLabel=i => !i.discount_id?'—':i.decision==='approved'?chip('Autorizado','green'):
    i.decision==='rejected'?chip('Recusado','rose'):chip('Em análise','amber')
  const rows=items.map(i=>[
    `<strong>${e(i.label)}</strong><small>${e(i.sku)}</small>`,i.quantity,money(i.unit_price),`${money(approved(i))} ${reviewLabel(i)}`,
    money(lineTotal(i)),mutable?`<div class="stack">${(!i.discount_id || i.decision==='rejected')?`<details><summary>Solicitar desconto</summary>
    ${post(ctx,current, `<input type="hidden" name="item" value="${i.id}">
    ${field('Desconto total no item (R$)','discount',{required:true,placeholder:'0,00',max:12})}
    ${field('Justificativa','reason',{required:true,max:180})}${button('Enviar à retaguarda','shield')}`,'discount')}</details>`:''}
    ${post(ctx,current,`<input type="hidden" name="item" value="${i.id}"><button class="button secondary">Remover item</button>`,'remove')}</div>`:'—'
  ])
  const choices=mutable?await all(db,'SELECT id,name,sku,stock FROM products WHERE company_id=? AND stock>0 ORDER BY name',company.id):[]
  return shell(ctx,'PDV',headline(pdvName, `Venda #${cart.id} · ${cart.closed_at?'Finalizada':'Em andamento'}`,link('Painel de vendas',root+'/vendas','wallet'))+notice+
    card('Itens da venda',rows.length?dataTable(['Item','Qtd.','Preço unitário','Desconto','Total',''],rows):empty('cart','Carrinho vazio','Inclua produtos cadastrados no estoque.'))+
    `<div class="form-grid">${mutable?card('Adicionar produto',choices.length?post(ctx,current,
      field('Produto','product',{choices:choices.map(p=>[p.id,`${p.name} · ${p.sku} · saldo ${p.stock}`])})+
      field('Ou leia/digite o código interno','sku',{max:32})+field('Quantidade','quantity',{type:'number',required:true,value:'1'})+
      button('Adicionar item'),'add'):link('Abrir estoque',root+'/estoque','box')):''}
    ${card('Total da venda · '+money(cart.closed_at?cart.amount:total),
      cart.closed_at?`<p>Pagamento registrado em ${e(cart.payment)}.</p>${company.role==='owner'?link('Emitir documento fiscal',root+'/fiscal/venda/'+cart.id,'arrow'):''}`:
      mutable&&rows.length?post(ctx,current,field('Pagamento já recebido','payment',{required:true,choices:payments.map(p=>[p,p])})+
      field('Detalhe fiscal de cartão ou Pix','payment_code',{choices:[
        ['03','Cartão de crédito'],['04','Cartão de débito'],['17','Pix dinâmico'],['20','Pix estático']
      ]})+button('Finalizar venda','check'),'close'):'', 'A baixa de estoque e a receita são registradas na finalização.')}</div>`)
}

export async function salesAction(ctx,path,key,errors) {
  const {db,company,user,form}=ctx
  const {bad,conflict,forbidden,missing,numeric,select,value}=errors
  const id=company.id
  const root=saleRoot(ctx)
  return transaction(db, async () => {
    const now=Date.now()
    if (path==='novo') {
      const open=await one(db,'SELECT id FROM sales_carts WHERE company_id=? AND operator_id=? AND closed_at IS NULL',id,user.id)
      const cartId=open?.id||await insertId(db,'INSERT INTO sales_carts(company_id,operator_id,created_at) VALUES (?,?,?)',id,user.id,now)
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
        const requested=await one(db,`SELECT d.*,i.removed_at,c.closed_at FROM sales_discounts d
          JOIN sales_cart_items i ON i.company_id=d.company_id AND i.id=d.item_id
          JOIN sales_carts c ON c.company_id=i.company_id AND c.id=i.cart_id WHERE d.company_id=? AND d.id=?`,id,key)
        if (!requested) missing()
        if (requested.removed_at || requested.closed_at || requested.decision) conflict('Esta solicitação já foi encerrada.')
        const decision=select(form,'decision',['approved','rejected'])
        await run(db,'UPDATE sales_discounts SET decision=?,reviewed_by=?,reviewed_at=? WHERE company_id=? AND id=?',decision,user.id,now,id,key)
        await audit(db,id,user.id,decision==='approved'?'Desconto de item autorizado':'Desconto de item recusado',key)
      }
      return root+'/retaguarda?salvo'
    }
    const cart=await one(db,'SELECT * FROM sales_carts WHERE company_id=? AND id=?',id,key)
    if (!cart) missing()
    if (cart.operator_id!==user.id) forbidden()
    const action=select(form,'action',['add','remove','discount','close'])
    if (cart.closed_at) {
      if (action==='close') return cartLink(ctx,cart.id)
      conflict('Esta venda já foi finalizada.')
    }
    const items=await cartItems(db,id,key)
    if (action==='add') {
      if (items.length>=50) bad('Cada venda aceita até 50 itens diferentes.')
      const sku=value(form,'sku',32).toUpperCase()
      const product=sku?await one(db,'SELECT * FROM products WHERE company_id=? AND sku=?',id,sku):
        await one(db,'SELECT * FROM products WHERE company_id=? AND id=?',id,numeric(form.get('product')))
      if (!product) missing()
      if (items.some(i=>i.product_id===product.id)) conflict('Este produto já está no carrinho. Remova-o para ajustar a quantidade.')
      const quantity=numeric(form.get('quantity'))
      if (quantity>100000 || quantity>product.stock) conflict('A quantidade excede o estoque disponível.')
      await run(db,`INSERT INTO sales_cart_items(company_id,cart_id,product_id,label,sku,quantity,unit_price) VALUES (?,?,?,?,?,?,?)`,
        id,key,product.id,product.name,product.sku,quantity,product.price)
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
      if (!items.length) bad('Adicione pelo menos um produto antes de finalizar.')
      if (items.some(i=>i.discount_id && !i.decision)) conflict('Aguarde a retaguarda analisar os descontos pendentes.')
      const payment=select(form,'payment',payments)
      const paymentCode=payment==='Dinheiro'?'01':select(form,'payment_code',payment==='Pix'?['17','20']:['03','04'])
      const total=items.reduce((sum,i)=>sum+lineTotal(i),0)
      for (const item of items) {
        const changed=await run(db,'UPDATE products SET stock=stock-? WHERE company_id=? AND id=? AND stock>=?',item.quantity,id,item.product_id,item.quantity)
        if (!changed.changes) conflict('Saldo insuficiente para '+item.label+'.')
        const operation='carrinho:'+cart.id+':'+item.id
        const saleId=await insertId(db,`INSERT INTO sales(company_id,product_id,quantity,unit_price,payment,operation,created_at,cart_id,discount)
          VALUES (?,?,?,?,?,?,?,?,?)`,id,item.product_id,item.quantity,item.unit_price,payment,operation,now,cart.id,approved(item))
        await run(db,`INSERT INTO stock_movements(company_id,product_id,sale_id,delta,description,created_at) VALUES (?,?,?,?,?,?)`,
          id,item.product_id,saleId,-item.quantity,'Venda PDV #'+cart.id,now)
      }
      await run(db,`INSERT INTO cash_movements(company_id,description,amount,created_at,operation) VALUES (?,?,?,?,?)`,
        id,'Venda PDV #'+cart.id,total,now,'carrinho:'+cart.id)
      await run(db,'UPDATE sales_carts SET closed_at=?,payment=?,payment_code=?,amount=? WHERE company_id=? AND id=?',now,payment,paymentCode,total,id,key)
      await audit(db,id,user.id,'Venda do PDV finalizada',cart.id)
    }
    return cartLink(ctx,cart.id)+'?salvo'
  })
}
