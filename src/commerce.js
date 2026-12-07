import { token } from './auth.js'
import { all, one, run, transaction, audit, insertId } from './db.js'
import { button, card, csrf, dataTable, e, empty, field, flash, headline, link, shell } from './view.js'
const currency = cents => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100)
const datetime = date => new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(date)
const paths = { estoque:'Estoque', pdv:'PDV', financeiro:'Financeiro' }
const payments = ['Dinheiro','Pix','Cartão']
const entryTypes = ['Receita','Despesa']
const options = list => list.map(item=>[item,item])
const amountField = label => field(label,'amount',{required:true,max:12,placeholder:'0,00'})
const idempotency = () => `<input type="hidden" name="operation" value="${token()}">`

export async function commercePage(ctx, path) {
  const {db, company, url}=ctx
  const id=company.id
  const root=ctx.base+'/empresa/'+company.slug
  let description, primary, secondary
  const products=await all(db,'SELECT id,name,sku,price,stock FROM products WHERE company_id=? ORDER BY name',id)
  const productField = list => field('Produto','product',{required:true,choices:list.map(p=>[p.id,`${p.name} · ${p.stock} disponível(is)`])})
  const quantityField = label => field(label,'quantity',{type:'number',required:true})
  if (path==='estoque') {
    const movements=await all(db,`SELECT m.*,p.name FROM stock_movements m JOIN products p ON p.company_id=m.company_id AND p.id=m.product_id
      WHERE m.company_id=? ORDER BY m.id DESC LIMIT 25`,id)
    description='Cadastre produtos, acompanhe quantidades e registre entradas.'
    primary=card('Produtos cadastrados',products.length?dataTable(['Código','Produto','Preço','Quantidade'],products.map(p=>[
      e(p.sku),e(p.name),e(currency(p.price)),p.stock
    ])):empty('building','Nenhum produto','Cadastre o primeiro item para começar.'))+
      card('Movimentações recentes',movements.length?dataTable(['Produto','Quantidade','Origem','Data'],movements.map(m=>[
        e(m.name),m.delta>0?'+'+m.delta:m.delta,e(m.description),e(datetime(m.created_at))
      ])):empty('clock','Sem movimentações','As entradas e vendas aparecem aqui.'))
    secondary=card('Cadastrar produto',`<form method="post" class="stack">${csrf(ctx)}
      <input type="hidden" name="action" value="product">
      ${field('Nome','name',{required:true,max:90})}${field('Código interno','sku',{required:true,max:32})}
      ${amountField('Preço de venda (R$)')}${button('Cadastrar produto')}</form>`)
    if (products.length) {
      secondary+=card('Dar entrada no estoque',`<form method="post" class="stack">${csrf(ctx)}${idempotency()}
        <input type="hidden" name="action" value="entry">
        ${productField(products)}${quantityField('Quantidade')}${button('Registrar entrada','check')}</form>`)
    }
  }
  if(path==='pdv') {
    const sales=await all(db,`SELECT s.*,p.name FROM sales s JOIN products p ON p.company_id=s.company_id AND p.id=s.product_id
      WHERE s.company_id=? ORDER BY s.id DESC LIMIT 30`,id)
    const sellable=products.filter(p=>p.stock>0)
    description='Registre vendas recebidas e acompanhe a movimentação de produtos.'
    primary=card('Vendas registradas',sales.length?dataTable(['Produto','Qtd.','Valor','Pagamento registrado','Data'],sales.map(s=>[
      e(s.name),s.quantity,e(currency(s.quantity*s.unit_price)),e(s.payment),e(datetime(s.created_at))
    ])):empty('check','Sem vendas registradas','O histórico aparece após a primeira venda.'))
    secondary=card('Registrar venda',sellable.length?`<form method="post" class="stack">${csrf(ctx)}${idempotency()}
      ${productField(sellable)}${quantityField('Quantidade vendida')}
      ${field('Pagamento já recebido','payment',{required:true,choices:options(payments)})}
      ${button('Registrar venda','check')}</form>`:link('Adicionar produtos ao estoque',root+'/estoque','building'),
      'Registre um pagamento recebido por fora da Orlevet. Esta ação baixa o estoque e lança uma entrada no caixa.')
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
  return shell(ctx,paths[path],headline(paths[path],description)+flash(url.searchParams.has('salvo')?'Operação registrada.':'')+
    `<div class="form-grid"><div>${primary}</div><div>${secondary}</div></div>`)
}

function amount(value,error) {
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
export async function commerceAction(ctx,path,{ value, select, bad, missing, conflict }) {
  const {db,company,user,form}=ctx
  const id=company.id
  const now=Date.now()
  await transaction(db,async ()=>{
    const operation=form.get('operation')
    const action=path==='estoque'?select(form,'action',['product','entry']):path
    if (action==='product') {
      const sku=value(form,'sku',32,true).toUpperCase()
      if (await one(db,'SELECT 1 FROM products WHERE company_id=? AND sku=?',id,sku)) conflict('Este código interno já está em uso.')
      const movementId=await insertId(db,'INSERT INTO products(company_id,name,sku,price,created_at) VALUES (?,?,?,?,?)',id,
        value(form,'name',90,true),sku,amount(value(form,'amount',12,true),bad),now)
      await audit(db,id,user.id,'Produto cadastrado',movementId)
      return
    }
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
    const sale=await insertId(db,'INSERT INTO sales(company_id,product_id,quantity,unit_price,payment,operation,created_at) VALUES (?,?,?,?,?,?,?)',
      id,product.id,quantity,product.price,payment,operation,now)
    await run(db,'INSERT INTO stock_movements(company_id,product_id,sale_id,delta,description,created_at) VALUES (?,?,?,?,?,?)',
      id,product.id,sale,-quantity,'Venda registrada',now)
    await run(db,'INSERT INTO cash_movements(company_id,description,amount,sale_id,created_at,operation) VALUES (?,?,?,?,?,?)',
      id,'Venda registrada · '+product.name,product.price*quantity,sale,now,operation)
    await audit(db,id,user.id,'Venda registrada',sale)
  })
}
