import {suggestedProductName} from './pet-catalog.js'
import { enforceFiscalGoods, fiscalItemIssue } from './fiscal-items.js'
import { token } from './auth.js'
import { all, one, run, transaction, audit, insertId } from './db.js'
import { button, card, chip, csrf, dataTable, e, empty, field, flash, headline, icon, link, shell } from './view.js'
import { barcodeValue, productFiscalFields, productFiscalRegime, productProfile, saveProductProfile } from './product-fiscal.js'
import { requireCash } from './cash-register.js'
import { foldCatalogText } from './catalog-text.js'
import { depletePartnerLots } from './partner-finance.js'
const currency = cents => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100)
const datetime = date => new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(date)
const paths = { estoque:'Estoque', financeiro:'Financeiro' }
const payments = ['Dinheiro','Pix','Cartão']
const entryTypes = ['Receita','Despesa']
const options = list => list.map(item=>[item,item])
const amountField = label => field(label,'amount',{required:true,max:12,placeholder:'0,00'})
const idempotency = () => `<input type="hidden" name="operation" value="${token()}">`
const catalogAssets={styles:['/assets/product-catalog.css?v=5'],scripts:['/assets/product-catalog.js?v=4']}
const stockAssets={...catalogAssets,styles:[...catalogAssets.styles,'/assets/service-panels.css']}
const productData=`SELECT p.id,p.name,p.sku,p.price,p.stock,p.gtin,p.item_type,f.profile FROM products p
  LEFT JOIN fiscal_products f ON f.company_id=p.company_id AND f.product_id=p.id WHERE p.company_id=?`

function productForm(ctx,root,product,regime) {
  const fiscal=ctx.company.role==='owner'&&!ctx.demo
  const service=product?.item_type==='service'
  const lookupUrl=root+'/estoque/consulta-fiscal'
  const price=product?(product.price/100).toFixed(2).replace('.',','):''
  const diagnosis=fiscal&&product&&!service?fiscalItemIssue(product,regime):''
  return `<form id="cadastro-produto" method="post" class="stack product-form" action="${e(root+'/estoque'+(product?'/produto/'+product.id:''))}">${csrf(ctx)}
    <input type="hidden" name="action" value="product">
    ${fiscal&&!service?`<details class="product-xml" data-product-xml data-goods-only hidden><summary>Preencher com XML de NF-e do fornecedor</summary>
      <p>Selecione um item da nota para copiar nome, código de barras, NCM, CEST e unidade. O XML fica no seu dispositivo.</p>
      <label class="field"><span>Arquivo XML de NF-e</span><input type="file" accept=".xml,application/xml,text/xml" data-xml-file></label>
      <label class="field" data-xml-choice hidden><span>Item da nota</span><select data-xml-item></select></label>
      <button type="button" class="button secondary" data-xml-use hidden>Usar dados do item</button>
      <p class="catalog-status" role="status" data-xml-status></p></details>`:''}
    <fieldset class="stack"><legend>Identificação e venda</legend>
      ${product?`<p>${service?'Serviço':'Mercadoria'}</p>`:field('Tipo de item','item_type',{
        choices:[['goods','Mercadoria'],['service','Serviço']],value:'goods',required:true
      })}
      ${field('Nome','name',{required:true,max:90,value:product?.name||suggestedProductName(ctx.url.searchParams.get('modelo'))})}
      <div class="form-grid">${field('Código interno (SKU)','sku',{required:true,max:32,value:product?.sku})}
      ${service?'':`<div data-goods-only>${field('Código de barras (GTIN)','gtin',{max:14,value:product?.gtin,placeholder:'Leia ou digite o código',inputmode:'numeric'})}</div>`}</div>
      ${fiscal&&!service?`<section class="product-lookup" data-goods-only data-product-lookup="${e(lookupUrl)}"
        data-stock-url="${e(root)}/estoque/produto/" data-product-id="${product?.id||''}" hidden>
        <div class="lookup-heading"><strong>Consultar dados fiscais</strong><button type="button" class="button secondary" data-lookup-search>Consultar agora</button></div>
        <p class="catalog-status" data-lookup-status role="status">Digite o nome ou leia o código de barras para pesquisar.</p>
        <div data-lookup-results class="lookup-results"></div>
      </section>`:''}
      ${field('Preço de venda (R$)','amount',{required:true,max:12,placeholder:'0,00',value:price})}
    </fieldset>
    ${diagnosis?flash(diagnosis,'bad'):''}
    ${fiscal&&!service?`<div data-goods-only>${productFiscalFields(JSON.parse(product?.profile||'{}'),root+'/estoque/ncm',lookupUrl,regime)}</div>`:''}
    ${button(product?'Salvar item':'Cadastrar produto ou serviço',product?'check':'plus')}
  </form>`
}

export async function editProductPage(ctx,id,{missing},goodsOnly=false) {
  const {db,company,url}=ctx
  const root=ctx.base+'/empresa/'+company.slug
  const product=await one(db,productData+' AND p.id=?',company.id,id)
  if (!product || (goodsOnly&&product.item_type!=='goods')) missing()
  return shell(ctx,'Editar produto',headline('Editar produto',product.name,link('Voltar ao estoque',root+'/estoque','box'))+
    flash(url.searchParams.has('salvo')?'Produto atualizado.':'')+card('Cadastro do produto',productForm(ctx,root,product,await productFiscalRegime(ctx))),catalogAssets)
}

const stockFilters={todos:'Todos os itens',mercadorias:'Mercadorias',baixo:'Estoque baixo',zerado:'Sem saldo',servicos:'Serviços'}
const perStockPage=24

async function stockPage(ctx,root) {
  const {db,company,url}=ctx
  const [regime,products,movements]=await Promise.all([
    productFiscalRegime(ctx),all(db,productData+' ORDER BY p.name,p.id',company.id),
    all(db,`SELECT m.delta,m.description,m.created_at,p.name FROM stock_movements m JOIN products p ON p.company_id=m.company_id AND p.id=m.product_id
      WHERE m.company_id=? ORDER BY m.id DESC LIMIT 25`,company.id)
  ])
  const stock=root+'/estoque'
  const requested=url.searchParams.get('visao')
  const filter=url.searchParams.has('baixo')?'baixo':Object.hasOwn(stockFilters,requested)?requested:'todos'
  const query=(url.searchParams.get('q')||'').trim().slice(0,100)
  const term=foldCatalogText(query)
  const goods=products.filter(item=>item.item_type==='goods')
  const groups={todos:products,mercadorias:goods,baixo:goods.filter(item=>item.stock<=3),zerado:goods.filter(item=>item.stock===0),
    servicos:products.filter(item=>item.item_type==='service')}
  const results=groups[filter].filter(item=>!term||[item.name,item.sku,item.gtin||''].some(value=>foldCatalogText(value).includes(term)))
  const totalPages=Math.max(1,Math.ceil(results.length/perStockPage))
  const requestedPage=Number(url.searchParams.get('pagina'))
  const page=Number.isInteger(requestedPage)?Math.min(Math.max(1,requestedPage),totalPages):1
  const href=(view,number=1,action='',product)=>{
    const params=new URLSearchParams()
    if (view!=='todos') params.set(view==='baixo'?'baixo':'visao',view==='baixo'?'1':view)
    if (query) params.set('q',query)
    if (number>1) params.set('pagina',number)
    if (action) params.set('acao',action)
    if (product) params.set('produto',product)
    return stock+(params.size?'?'+params:'')
  }
  const fiscal=company.role==='owner'&&!ctx.demo
  const listings=results.slice((page-1)*perStockPage,page*perStockPage)
  const catalog=listings.length?`<div class="stock-card-grid">${listings.map(item=>{
    const service=item.item_type==='service'
    const tone=service?'violet':item.stock===0?'rose':item.stock<=3?'amber':'green'
    const status=service?'Serviço':item.stock===0?'Sem saldo':item.stock<=3?'Estoque baixo':'Em estoque'
    return `<article class="stock-item service-tone-${tone}"><header><span class="service-avatar">${icon(service?'spark':'box')}</span>${chip(status,tone)}</header>
      <h3>${e(item.name)}</h3><p><span>SKU ${e(item.sku)}</span>${item.gtin?`<span>${e(item.gtin)}</span>`:''}</p>
      <dl><div><dt>Preço de venda</dt><dd>${e(currency(item.price))}</dd></div>${service?'':`<div><dt>Saldo disponível</dt><dd>${item.stock} un.</dd></div>`}</dl>
      <div class="stock-item-actions">${!service?link('Dar entrada',href(filter,page,'entrada',item.id)+'#form-entrada','plus'):''}
      ${fiscal?link('Editar',stock+'/produto/'+item.id,'chevron'):''}</div>
      ${fiscal&&!service?`<p class="stock-fiscal">${icon('file')} Fiscal ${fiscalItemIssue(item,regime)?chip('Bloqueado no PDV','amber'):chip('Completo','green')}</p>`:''}</article>`
  }).join('')}</div>`:empty('box',query?'Nenhum item encontrado':filter==='baixo'?'Nenhum estoque baixo':'Nenhum item nesta visão',
    query?'Tente outro nome, SKU ou código de barras.':filter==='baixo'?'Nenhuma mercadoria com saldo de até três unidades.':'Selecione outro filtro ou cadastre um item.')
  const paging=totalPages>1?`<nav class="service-actions stock-paging" aria-label="Páginas do catálogo">
    ${page>1?link('Anterior',href(filter,page-1)+'#catalogo','chevron'):''}<span>Página ${page} de ${totalPages}</span>
    ${page<totalPages?link('Próxima',href(filter,page+1)+'#catalogo','arrow'):''}</nav>`:''
  const filterNav=`<nav class="service-filters" aria-label="Filtrar catálogo">${Object.entries(stockFilters).map(([key,label])=>
    `<a href="${e(href(key))}#catalogo"${filter===key?' aria-current="page"':''}>${label} <b>${groups[key].length}</b></a>`).join('')}</nav>`
  const entry=goods.length?`<form method="post" class="stack" action="${stock}">${csrf(ctx)}${idempotency()}
    <input type="hidden" name="action" value="entry">${field('Produto','product',{required:true,choices:goods.map(item=>[item.id,`${item.name} · ${item.stock} no estoque`]),value:url.searchParams.get('produto')})}
    ${field('Quantidade','quantity',{type:'number',required:true})}${button('Registrar entrada','check')}</form>`:
    '<p>Cadastre uma mercadoria para registrar a primeira entrada.</p>'
  const action=url.searchParams.get('acao')
  const showTools=action==='entrada'||action==='cadastrar'
  const shortcuts=(ctx.company.role==='owner'?link('Modelos de produtos pet',root+'/catalogo-pet/produtos','grid'):'')+(fiscal?link('Entradas por NF-e',stock+'/notas','file','primary'):'')+
    link('Cadastrar item',href(filter,page,'cadastrar')+'#form-produto','plus',fiscal?'secondary':'primary')+
    link('Entrada manual',href(filter,page,'entrada')+'#form-entrada','box')+link('Ver movimentações','#movimentacoes','clock')
  return shell(ctx,'Estoque',`<div class="service-page stock-page"><header class="service-hero service-stock"><div><h1>Estoque e serviços</h1>
    <p>Encontre produtos pelo nome ou código, acompanhe os saldos e registre entradas.</p><div class="service-actions">${shortcuts}</div></div>
    <img src="/assets/operacao-estoque.webp" alt="" width="480" height="620" fetchpriority="high"></header>
    ${flash(url.searchParams.has('salvo')?'Operação registrada.':'')}
    <div class="service-metrics">${[['mercadorias','box','blue'],['baixo','alert','amber'],['zerado','minus','rose'],['servicos','spark','violet']].map(([key,symbol,tone])=>
      `<a class="service-metric service-tone-${tone}" href="${e(href(key))}#catalogo"><span>${icon(symbol)}</span><div><strong>${groups[key].length}</strong><small>${stockFilters[key]}</small></div></a>`).join('')}</div>
    <div class="stock-workspace${showTools?' stock-tools-first':''}"><section class="service-section" id="catalogo"><header><div><h2>${stockFilters[filter]==='Todos os itens'?'Catálogo':stockFilters[filter]}</h2>
    <p>${results.length} ${results.length===1?'item':'itens'}</p></div></header>
    <form action="${stock}" method="get" class="stock-search">${filter==='baixo'?'<input type="hidden" name="baixo" value="1">':filter==='todos'?'':`<input type="hidden" name="visao" value="${filter}">`}
    ${field('Buscar no catálogo','q',{max:100,value:query,placeholder:'Nome, SKU ou código de barras',type:'search'})}${button('Buscar','search')}
    ${query?link('Limpar',stock+(filter==='baixo'?'?baixo=1':filter==='todos'?'':'?visao='+filter),'x'):''}</form>
    ${filterNav}${catalog}${paging}</section>
    <aside class="stock-tools" aria-label="Ferramentas do estoque"><details id="form-entrada"${action==='entrada'?' open':''}><summary>${icon('box')} Dar entrada no estoque</summary>${entry}</details>
    <details id="form-produto"${action==='cadastrar'?' open':''}><summary>${icon('plus')} Cadastrar produto ou serviço</summary>${productForm(ctx,root,undefined,regime)}</details></aside></div>
    <section class="service-section" id="movimentacoes"><header><div><h2>Movimentações recentes</h2><p>Entradas e saídas registradas no estoque</p></div></header>
    ${movements.length?dataTable(['Produto','Quantidade','Origem','Data'],movements.map(item=>[e(item.name),
      chip((item.delta>0?'+':'')+item.delta,item.delta>0?'green':'amber'),e(item.description),e(datetime(item.created_at))])):
      empty('clock','Sem movimentações','As entradas e vendas aparecem aqui.')}</section></div>`,stockAssets)
}

export async function commercePage(ctx, path) {
  const {db, company, url}=ctx
  const id=company.id
  const root=ctx.base+'/empresa/'+company.slug
  let description, primary, secondary
  if (path==='estoque') return stockPage(ctx,root)
  if(path==='financeiro') {
    const amounts=await one(db,`SELECT COALESCE(sum(CASE WHEN amount>0 THEN amount END),0) AS receipts,
      COALESCE(-sum(CASE WHEN amount<0 THEN amount END),0) AS expenses FROM cash_movements WHERE company_id=?`,id)
    const ledger=await all(db,'SELECT * FROM cash_movements WHERE company_id=? ORDER BY id DESC LIMIT 100',id)
    description='Acompanhe o caixa com receitas e despesas já realizadas.'
    primary=card('Resumo acumulado',`<dl class="cash-summary"><dt>Recebimentos</dt><dd>${currency(amounts.receipts)}</dd>
      <dt>Saídas</dt><dd>${currency(amounts.expenses)}</dd><dt>Saldo registrado</dt><dd>${currency(amounts.receipts-amounts.expenses)}</dd></dl>`)+
      card('Lançamentos recentes',ledger.length?dataTable(['Descrição','Valor','Data'],ledger.map(m=>[
        e(m.description),e(currency(m.amount)),e(datetime(m.created_at))
      ])):empty('clock','Sem lançamentos','Recebimentos e despesas aparecem aqui.'))
    secondary=card('Novo lançamento',`<form method="post" class="stack">${csrf(ctx)}${idempotency()}
      ${field('Descrição','description',{required:true,max:120})}${amountField('Valor (R$)')}
      ${field('Tipo','type',{required:true,choices:options(entryTypes)})}${button('Registrar lançamento')}</form>`)
  }
  return shell(ctx,paths[path],headline(paths[path],description,link('Contas a pagar e receber',root+'/financeiro/contas','clock','primary'))+
    flash(url.searchParams.has('salvo')?'Operação registrada.':'')+
    `<div class="form-grid"><div>${primary}</div><div>${secondary}</div></div>`)
}

export function amount(value,error) {
  if (!/^\d{1,7}(?:,\d{1,2})?$/.test(value)) error('Informe um valor como 59,90, sem separador de milhar.')
  const [integers,decimals='']=value.split(',')
  const cents=Number(integers)*100+Number(decimals.padEnd(2,'0'))
  if (cents<=0 || cents>100000000) error('Informe um valor de até R$ 1.000.000,00, acima de zero.')
  return cents
}
function integer(value, error) {
  if (!/^\d{1,10}$/.test(value||'') || Number(value)<1) error('Informe uma quantidade inteira positiva ou selecione um produto.')
  return Number(value)
}
export async function commerceAction(ctx,path,errors,productId=null) {
  const {value,select,bad,missing,conflict,forbidden}=errors
  const {db,company,user,form}=ctx
  const id=company.id
  const now=Date.now()
  await transaction(db,async ()=>{
    const operation=form.get('operation')
    const action=productId?'product':path==='estoque'?select(form,'action',['product','entry']):path
    if (action==='product') {
      const editing=Boolean(productId)
      if (productId && company.role!=='owner') forbidden()
      const existing=editing?await one(db,'SELECT item_type FROM products WHERE company_id=? AND id=?',id,productId):null
      if (editing&&!existing) missing()
      const kind=existing?.item_type ?? (form.has('item_type')?select(form,'item_type',['goods','service']):'goods')
      const sku=value(form,'sku',32,true).toUpperCase()
      const gtin=barcodeValue(form,errors)
      const fiscal=productProfile(form,errors)
      if (kind==='service' && (gtin || Object.keys(fiscal).length)) bad('Use campos de código de barras e tributação de mercadorias apenas para mercadorias.')
      if (Object.keys(fiscal).length && (company.role!=='owner'||ctx.demo)) forbidden()
      if (await one(db,`SELECT 1 FROM products WHERE company_id=? AND id<>? AND
        (sku=? OR (gtin IS NOT NULL AND ltrim(gtin,'0') IN (?,?)) OR (?<>'' AND ltrim(sku,'0')=?))`,
        id,productId||0,sku,sku.replace(/^0+/,''),gtin?.replace(/^0+/,'')||'',gtin||'',gtin?.replace(/^0+/,'')||'')) {
        conflict('Este SKU ou código de barras já está em uso.')
      }
      const name=value(form,'name',90,true), price=amount(value(form,'amount',12,true),bad)
      if (productId) {
        if (!(await run(db,'UPDATE products SET name=?,sku=?,price=?,gtin=? WHERE company_id=? AND id=?',
          name,sku,price,gtin,id,productId)).changes) missing()
      } else {
        productId=await insertId(db,'INSERT INTO products(company_id,name,sku,price,created_at,gtin,item_type) VALUES (?,?,?,?,?,?,?)',
          id,name,sku,price,now,gtin,kind)
      }
      if (company.role==='owner'&&!ctx.demo) await saveProductProfile(db,id,productId,fiscal)
      await audit(db,id,user.id,editing?'Produto atualizado':'Produto cadastrado',productId)
      return
    }
    const drawer=action==='pdv'?await requireCash(ctx,errors):null
    if (!/^[\w-]{43}$/.test(operation||'')) bad('Recarregue o formulário e tente novamente.')
    if (!(await run(db,'INSERT INTO operations VALUES (?,?,?) ON CONFLICT DO NOTHING',id,operation,now)).changes) return
    if (action==='financeiro') {
      const total=amount(value(form,'amount',12,true),bad)*(select(form,'type',entryTypes)==='Receita'?1:-1)
      const movementId=await insertId(db,'INSERT INTO cash_movements(company_id,description,amount,created_at,operation) VALUES (?,?,?,?,?)',
        id,value(form,'description',120,true),total,now,operation)
      await audit(db,id,user.id,'Lançamento de caixa registrado',movementId)
      return
    }
    const product=await one(db,'SELECT * FROM products WHERE company_id=? AND id=?',id,integer(form.get('product'),bad))
    if (!product) missing()
    if (product.item_type==='service') bad('Lance serviços no terminal do PDV.')
    const quantity=integer(form.get('quantity'),bad)
    if (quantity>100000) bad('A quantidade máxima por operação é 100.000.')
    if (action==='entry') {
      if (product.stock+quantity>100000000) conflict('Quantidade acima do limite de estoque.')
      await run(db,'UPDATE products SET stock=stock+? WHERE company_id=? AND id=?',quantity,id,product.id)
      const movementId=await insertId(db,'INSERT INTO stock_movements(company_id,product_id,delta,description,created_at) VALUES (?,?,?,?,?)',
        id,product.id,quantity,'Entrada manual',now)
      await audit(db,id,user.id,'Entrada de estoque registrada',movementId)
      return
    }
    await enforceFiscalGoods(ctx,{...product,quantity},errors)
    if (!(await run(db,'UPDATE products SET stock=stock-? WHERE company_id=? AND id=? AND stock>=?',quantity,id,product.id,quantity)).changes) {
      conflict('Saldo insuficiente para registrar a venda.')
    }
    await depletePartnerLots(db,id,product.id,quantity)
    const payment=select(form,'payment',payments)
    const sale=await insertId(db,'INSERT INTO sales(company_id,product_id,quantity,unit_price,payment,operation,created_at,cash_register_id) VALUES (?,?,?,?,?,?,?,?)',
      id,product.id,quantity,product.price,payment,operation,now,drawer.id)
    await run(db,'INSERT INTO stock_movements(company_id,product_id,sale_id,delta,description,created_at) VALUES (?,?,?,?,?,?)',
      id,product.id,sale,-quantity,'Venda registrada',now)
    await run(db,'INSERT INTO cash_movements(company_id,description,amount,sale_id,created_at,operation) VALUES (?,?,?,?,?,?)',
      id,'Venda registrada · '+product.name,product.price*quantity,sale,now,operation)
    await audit(db,id,user.id,'Venda registrada',sale)
  })
}
