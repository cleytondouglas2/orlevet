import { enforceFiscalGoods } from './fiscal-items.js'
import { all, audit, insertId, one, run, transaction } from './db.js'
import { careRoot, displayTime, once } from './care.js'
import { requireCash } from './cash-register.js'
import { extensionAssets, startForm } from './care-pages.js'
import { money } from './pdv.js'
import { button, card, chip, dataTable, e, empty, field, flash, headline, icon, layout, link, shell } from './view.js'

const listings=`SELECT p.id,p.name,p.price,p.stock,COALESCE(s.description,'') AS description,COALESCE(s.published,0) AS published
  FROM products p LEFT JOIN storefront_products s ON s.company_id=p.company_id AND s.product_id=p.id
  WHERE p.company_id=? AND p.item_type='goods'`
const orders=`SELECT o.*,c.name AS tutor,s.closed_at,s.operator_id,s.amount,p.price,s.cancelled_at AS cart_cancelled
  FROM store_orders o JOIN clients c ON c.company_id=o.company_id AND c.id=o.client_id
  JOIN products p ON p.company_id=o.company_id AND p.id=o.product_id
  LEFT JOIN sales_carts s ON s.company_id=o.company_id AND s.id=o.cart_id`
const state=item=>item.delivered_at?chip('Retirado','green'):item.cancelled_at?chip('Cancelado','gray'):
  item.closed_at?chip('Pago · aguardando retirada','green'):item.cart_id?chip('Em cobrança','blue'):chip('Aguardando atendimento','amber')
const account=ctx=>one(ctx.db,'SELECT client_id FROM client_accounts WHERE company_id=? AND user_id=?',ctx.company.id,ctx.user.id)
export const hasCatalog=(db,id)=>one(db,'SELECT 1 FROM storefront_products WHERE company_id=? AND published=1 LIMIT 1',id)

function merch(item,action='') {
  return `<article class="card section ext-product">
    <div class="ext-product-top"><span class="tile lilac">${icon('box')}</span>${chip(item.stock?'Disponível':'Sem estoque',item.stock?'green':'gray')}</div>
    <h2>${e(item.name)}</h2>${item.description?`<p>${e(item.description)}</p>`:''}
    <strong class="ext-price">${e(money(item.price))}</strong>${action}</article>`
}

export async function publicCatalog(ctx,company,profile) {
  const rows=await all(ctx.db,listings+' AND s.published=1 ORDER BY p.name,p.id LIMIT 100',company.id)
  const root=ctx.base+'/site/'+company.slug
  const portal=ctx.base+'/empresa/'+company.slug+'/compras'
  return layout('Loja · '+profile.name,`<main class="ext-public" style="--tenant:${e(profile.color)}">
    <nav class="ext-public-nav">${link(profile.name,root,'globe')}${link('Área do tutor',portal,'users','primary')}</nav>
    <header class="ext-public-hero"><div><p>${e(profile.name)}</p><h1>Loja para retirada</h1><p>Consulte itens e solicite a retirada na área do tutor. O pagamento é confirmado pela equipe.</p></div>
      <img src="/assets/dog.jpg" alt="" width="650" height="420" fetchpriority="high"></header>
    <section class="ext-cards ext-product-grid" aria-label="Produtos">${rows.map(item=>merch(item,
      item.stock?link('Solicitar retirada',portal+'?produto='+item.id,'cart','primary'):'')).join('')}</section></main>`,
    {publicPage:true,styles:extensionAssets.styles,assistant:{kind:'site',company:profile.name}})
}

export async function storePage(ctx,errors) {
  const {db,company,user,url}=ctx
  const root=careRoot(ctx)
  const tutor=company.role==='tutor'
  if (tutor) {
    const client=await account(ctx)
    if (!client) errors.forbidden()
    const [items,requests]=await Promise.all([
      all(db,listings+' AND s.published=1 ORDER BY p.name,p.id LIMIT 100',company.id),
      all(db,orders+' WHERE o.company_id=? AND o.client_id=? ORDER BY o.id DESC LIMIT 40',company.id,client.client_id)
    ])
    const bought=requests.length?dataTable(['Pedido','Total previsto','Situação',''],requests.map(item=>[
      `<strong>${e(item.label)}</strong><small>${item.quantity} un. · ${e(displayTime(item.created_at))}</small>`,e(money(item.amount??item.quantity*item.unit_price)),
      state(item),!item.cart_id&&!item.cancelled_at?startForm(ctx,root+'/compras/'+item.id+'/cancelar',button('Cancelar pedido','x')):'—'
    ])):empty('cart','Nenhum pedido','Solicite um item do catálogo para retirar no estabelecimento.')
    const selected=url.searchParams.get('produto')
    items.sort((a,b)=>Number(String(b.id)===selected)-Number(String(a.id)===selected))
    return shell(ctx,'Pedidos para retirada',headline('Pedidos para retirada','A equipe confirma a disponibilidade e recebe o pagamento na retirada.')+
      flash(url.searchParams.has('salvo')?'Pedido atualizado.':'')+card('Meus pedidos',bought)+
      (items.length?`<section class="ext-cards ext-product-grid" aria-label="Catálogo">${items.map(item=>merch(item,item.stock?startForm(ctx,root+'/compras',
        `<input type="hidden" name="product" value="${item.id}">${field('Quantidade','quantity',{type:'number',required:true,value:1})}${button('Solicitar retirada','cart')}`):'')).join('')}</section>`:
        card('Catálogo',empty('box','Catálogo sem itens publicados','A empresa publica os itens disponíveis para retirada.'))),extensionAssets)
  }
  const [rows,products]=await Promise.all([
    all(db,orders+` WHERE o.company_id=? ORDER BY CASE WHEN o.delivered_at IS NULL AND o.cancelled_at IS NULL THEN 0 ELSE 1 END,o.id DESC LIMIT 90`,company.id),
    company.role==='owner'?all(db,listings+' ORDER BY p.name,p.id LIMIT 300',company.id):[]
  ])
  const table=rows.length?dataTable(['Pedido','Tutor','Valor','Situação',''],rows.map(item=>[
    `<strong>${e(item.label)}</strong><small>${item.quantity} un. · ${e(displayTime(item.created_at))}</small>`,e(item.tutor),e(money(item.amount??item.unit_price*item.quantity)),state(item),
    item.cancelled_at||item.delivered_at?'—':item.closed_at?startForm(ctx,root+'/pedidos/'+item.id+'/entregar',button('Registrar retirada','check')):
      item.cart_id?item.operator_id===user.id?link('Abrir PDV',root+'/pdv/carrinho/'+item.cart_id,'cart'):'Caixa de outro operador':
        `<details><summary>Atender pedido</summary>${startForm(ctx,root+'/pedidos/'+item.id+'/cobrar',button('Cobrar no PDV','cart'))}
          ${startForm(ctx,root+'/pedidos/'+item.id+'/cancelar',button('Cancelar pedido','x'))}</details>`
  ])):empty('cart','Nenhum pedido recebido','Os pedidos feitos pelo portal serão encaminhados ao PDV.')
  const publish=company.role==='owner'?card('Publicação no catálogo',products.length?dataTable(['Mercadoria','Publicação'],products.map(product=>[
    `<strong>${e(product.name)}</strong><small>${e(money(product.price))} · ${product.stock} un.</small>`,
    `<details><summary>${product.published?'Publicado':'Oculto'}</summary>${startForm(ctx,root+'/pedidos/catalogo/'+product.id,
      field('Descrição pública','description',{value:product.description,max:360,multiline:true})+
      field('Disponibilidade no catálogo','published',{choices:[['1','Publicado'],['0','Oculto']],required:true,value:String(product.published)})+button('Salvar item','check'))}</details>`
  ])):empty('box','Sem mercadorias','Cadastre mercadorias no estoque para publicar na loja.')):''
  return shell(ctx,'Pedidos para retirada',headline('Pedidos para retirada','Conecte a loja ao caixa e acompanhe a entrega no balcão.',
    company.published_at&&products.some(p=>p.published)?link('Abrir loja pública',ctx.base+'/site/'+company.slug+'/loja','globe'):'')+
    flash(url.searchParams.has('salvo')?'Registro atualizado.':'')+card('Fila de pedidos',table)+publish,extensionAssets)
}

export function storeAction(ctx,action,id,errors) {
  const {db,company,user,form}=ctx
  const {value,select,numeric,bad,forbidden,missing,conflict}=errors
  const tutor=company.role==='tutor'
  const root=careRoot(ctx)+(tutor?'/compras':'/pedidos')
  return transaction(db,async()=>{
    if (!await once(ctx,errors)) return root+'?salvo'
    const now=Date.now()
    if (action==='publish') {
      if (company.role!=='owner') forbidden()
      const product=await one(db,listings+' AND p.id=?',company.id,id)
      if (!product) missing()
      const status=Number(select(form,'published',['0','1']))
      await run(db,`INSERT INTO storefront_products(company_id,product_id,description,published) VALUES (?,?,?,?)
        ON CONFLICT(company_id,product_id) DO UPDATE SET description=excluded.description,published=excluded.published`,
        company.id,id,value(form,'description',360),status)
      await audit(db,company.id,user.id,status?'Mercadoria publicada na loja':'Mercadoria ocultada na loja',id)
      return root+'?salvo'
    }
    if (action==='request') {
      if (!tutor) forbidden()
      const client=await account(ctx)
      if (!client) forbidden()
      const item=await one(db,listings+' AND s.published=1 AND p.id=?',company.id,numeric(form.get('product')))
      if (!item) missing()
      const quantity=numeric(form.get('quantity'))
      if (quantity>99||quantity>item.stock) bad('A quantidade precisa estar disponível e ser de até 99 unidades.')
      if (await one(db,`SELECT id FROM store_orders WHERE company_id=? AND client_id=? AND product_id=? AND delivered_at IS NULL AND cancelled_at IS NULL`,
        company.id,client.client_id,item.id)) conflict('Você já tem um pedido em aberto para essa mercadoria.')
      const order=await insertId(db,`INSERT INTO store_orders(company_id,client_id,product_id,label,quantity,unit_price,created_at) VALUES (?,?,?,?,?,?,?)`,
        company.id,client.client_id,item.id,item.name,quantity,item.price,now)
      await audit(db,company.id,user.id,'Pedido para retirada registrado',order)
      return root+'?salvo'
    }
    const order=await one(db,orders+' WHERE o.company_id=? AND o.id=?',company.id,id)
    if (!order||tutor&&order.client_id!==(await account(ctx))?.client_id) missing()
    if (order.delivered_at||order.cancelled_at) conflict('Este pedido já está encerrado.')
    if (action==='cancel') {
      if (order.cart_id) conflict('O pedido já foi encaminhado ao caixa.')
      await run(db,'UPDATE store_orders SET cancelled_at=?,cancelled_by=? WHERE company_id=? AND id=?',now,user.id,company.id,id)
      await audit(db,company.id,user.id,'Pedido para retirada cancelado',id)
      return root+'?salvo'
    }
    if (tutor) forbidden()
    if (action==='deliver') {
      if (!order.closed_at) conflict('Finalize o pagamento no PDV antes da retirada.')
      await run(db,'UPDATE store_orders SET delivered_at=? WHERE company_id=? AND id=?',now,company.id,id)
      await audit(db,company.id,user.id,'Retirada registrada',id)
      return root+'?salvo'
    }
    await requireCash(ctx,errors)
    if (order.cart_id) {
      if (order.operator_id===user.id) return careRoot(ctx)+'/pdv/carrinho/'+order.cart_id
      conflict('O pedido está em outro caixa.')
    }
    if (await one(db,'SELECT id FROM sales_carts WHERE company_id=? AND operator_id=? AND closed_at IS NULL AND cancelled_at IS NULL',company.id,user.id)) {
      conflict('Finalize ou cancele a venda aberta antes de cobrar este pedido.')
    }
    const product=await one(db,`SELECT id,name,sku,stock,price,gtin,item_type FROM products WHERE company_id=? AND id=? AND item_type='goods'`,company.id,order.product_id)
    if (!product||product.stock<order.quantity) conflict('O saldo não cobre o pedido. Confira o estoque antes de cobrar.')
    if (product.price!==order.unit_price) conflict('O preço mudou. Cancele este pedido e solicite uma nova confirmação ao tutor.')
    await enforceFiscalGoods(ctx,{...product,quantity:order.quantity},errors)
    const cart=await insertId(db,'INSERT INTO sales_carts(company_id,operator_id,created_at) VALUES (?,?,?)',company.id,user.id,now)
    await run(db,`INSERT INTO sales_cart_items(company_id,cart_id,product_id,label,sku,quantity,unit_price) VALUES (?,?,?,?,?,?,?)`,
      company.id,cart,order.product_id,product.name,product.sku,order.quantity,order.unit_price)
    await run(db,'UPDATE store_orders SET cart_id=? WHERE company_id=? AND id=?',cart,company.id,id)
    await audit(db,company.id,user.id,'Pedido para retirada encaminhado ao PDV',id)
    return careRoot(ctx)+'/pdv/carrinho/'+cart
  })
}
