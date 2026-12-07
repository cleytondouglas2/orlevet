import { token } from './auth.js'
import { all, one, run, transaction, audit, insertId } from './db.js'
import { button, card, chip, csrf, dataTable, e, empty, field, flash, headline, link, shell } from './view.js'
import { barcodeValue, fiscalReady, productFiscalFields, productFiscalRegime, productProfile, saveProductProfile } from './product-fiscal.js'
import { requireCash } from './cash-register.js'
const currency = cents => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100)
const datetime = date => new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(date)
const paths = { estoque:'Estoque', financeiro:'Financeiro' }
const payments = ['Dinheiro','Pix','Cartão']
const entryTypes = ['Receita','Despesa']
const options = list => list.map(item=>[item,item])
const amountField = label => field(label,'amount',{required:true,max:12,placeholder:'0,00'})
const idempotency = () => `<input type="hidden" name="operation" value="${token()}">`
const catalogAssets={styles:['/assets/product-catalog.css?v=4'],scripts:['/assets/product-catalog.js?v=4']}
const productData=`SELECT p.id,p.name,p.sku,p.price,p.stock,p.gtin,p.item_type,f.profile FROM products p
  LEFT JOIN fiscal_products f ON f.company_id=p.company_id AND f.product_id=p.id WHERE p.company_id=?`

function productForm(ctx,root,product,regime) {
  const fiscal=ctx.company.role==='owner'&&!ctx.demo
  const service=product?.item_type==='service'
  const lookupUrl=root+'/estoque/consulta-fiscal'
  const price=product?(product.price/100).toFixed(2).replace('.',','):''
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
      ${field('Nome','name',{required:true,max:90,value:product?.name})}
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

export async function commercePage(ctx, path) {
  const {db, company, url}=ctx
  const id=company.id
  const root=ctx.base+'/empresa/'+company.slug
  let description, primary, secondary
  if (path==='estoque') {
    const regime=await productFiscalRegime(ctx)
    const products=await all(db,productData+' ORDER BY p.name',id)
    const low=url.searchParams.has('baixo')
    const listed=low?products.filter(p=>p.item_type==='goods'&&p.stock<=3):products
    const goods=products.filter(p=>p.item_type==='goods')
    const fiscal=company.role==='owner'&&!ctx.demo
    const movements=await all(db,`SELECT m.*,p.name FROM stock_movements m JOIN products p ON p.company_id=m.company_id AND p.id=m.product_id
      WHERE m.company_id=? ORDER BY m.id DESC LIMIT 25`,id)
    description='Gerencie mercadorias, serviços e movimentações de estoque.'
    primary=card(low?'Estoque baixo':'Catálogo',`<div class="inline catalog-links">
      ${link('Todos os itens',root+'/estoque','grid',low?'secondary':'primary')}${link('Estoque baixo',root+'/estoque?baixo=1','box',low?'primary':'secondary')}</div>`+
      (listed.length?dataTable(['Código','Item','Preço','Saldo',...(fiscal?['Fiscal','']:[])],listed.map(p=>[
      `${e(p.sku)}${p.gtin?`<small>${e(p.gtin)}</small>`:''}`,`${e(p.name)}<small>${p.item_type==='goods'?'Mercadoria':'Serviço'}</small>`,
      e(currency(p.price)),p.item_type==='goods'?p.stock:'—',
      ...(fiscal?[p.item_type==='service'?'—':fiscalReady(JSON.parse(p.profile||'{}'),regime)?chip('Completo','green'):chip('Pendente','amber'),
        link('Editar',root+'/estoque/produto/'+p.id,'chevron')]:[])
    ])):empty('box',low?'Nenhum estoque baixo':'Catálogo vazio',low?'Nenhuma mercadoria com saldo de até três unidades.':'Cadastre a primeira mercadoria ou serviço.')))+
      card('Movimentações recentes',movements.length?dataTable(['Produto','Quantidade','Origem','Data'],movements.map(m=>[
        e(m.name),m.delta>0?'+'+m.delta:m.delta,e(m.description),e(datetime(m.created_at))
      ])):empty('clock','Sem movimentações','As entradas e vendas aparecem aqui.'))
    secondary=card('Cadastrar produto',productForm(ctx,root,undefined,regime))
    if (goods.length) {
      secondary+=card('Dar entrada no estoque',`<form method="post" class="stack">${csrf(ctx)}${idempotency()}
        <input type="hidden" name="action" value="entry">
        ${field('Produto','product',{required:true,choices:goods.map(p=>[p.id,`${p.name} · ${p.stock} no estoque`])})}
        ${field('Quantidade','quantity',{type:'number',required:true})}${button('Registrar entrada','check')}</form>`)
    }
  }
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
  return shell(ctx,paths[path],headline(paths[path],description,path==='estoque'?link('Cadastrar produto','#cadastro-produto','plus','primary'):
    link('Contas a pagar e receber',root+'/financeiro/contas','clock','primary'))+
    flash(url.searchParams.has('salvo')?'Operação registrada.':'')+
    `<div class="form-grid ${path==='estoque'?'stock-grid':''}"><div>${primary}</div><div>${secondary}</div></div>`,
    path==='estoque'?catalogAssets:undefined)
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
    if (!(await run(db,'UPDATE products SET stock=stock-? WHERE company_id=? AND id=? AND stock>=?',quantity,id,product.id,quantity)).changes) {
      conflict('Saldo insuficiente para registrar a venda.')
    }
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
