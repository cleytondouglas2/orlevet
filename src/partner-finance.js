import { all, audit, insertId, one, run } from './db.js'
import { careKinds, dateKey } from './care.js'
import { allowsService, retailModule, subscriptionActive, subscriptionColumns } from './plans.js'

const day=86400000
export const partnerRoot=ctx=>ctx.base+'/empresa/'+ctx.company.slug+'/parceiro'
export const localDay=(offset=0)=>dateKey(new Date(Date.now()+offset*day))
export const epoch=value=>+new Date(value+'-03:00')
export const cash=(ctx)=>ctx.company.role==='owner'
export const isVet=ctx=>Boolean(ctx.company.crmv)
export const moneyNumber=(text,errors,minimum=0)=>{
  if (!/^\d{1,6}(?:[.,]\d{1,2})?$/.test(text||'')) errors.bad('Informe um valor em reais com até duas casas decimais.')
  const cents=Math.round(Number(text.replace(',','.'))*100)
  if (cents<minimum) errors.bad('Informe um valor maior que zero.')
  return cents
}
export function integer(text,min,max,errors) {
  if (!/^\d{1,9}$/.test(text||'')||Number(text)<min||Number(text)>max) errors.bad('Informe uma quantidade dentro da faixa indicada.')
  return Number(text)
}

export async function moneyAlerts(ctx) {
  const {db,company:{id}}=ctx
  const cutoff=Date.now()-30*day
  const from=localDay(-30)+'T00:00'
  const [unbilled,grooming,receipts,drawers,notes,materials]=await Promise.all([
    all(db,`SELECT a.id,a.service,a.starts_at,p.name AS pet FROM appointments a JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id
      WHERE a.company_id=? AND a.starts_at>=? AND a.billing_ready=1 AND a.status='Concluído'
      AND NOT EXISTS (SELECT 1 FROM appointment_sales l JOIN sales_carts s ON s.company_id=l.company_id AND s.id=l.cart_id
        WHERE l.company_id=a.company_id AND l.appointment_id=a.id AND l.released_at IS NULL AND s.closed_at IS NOT NULL)
      ORDER BY a.starts_at DESC LIMIT 60`,id,from),
    all(db,`SELECT c.id,c.title,p.name AS pet FROM care_cases c JOIN pets p ON p.company_id=c.company_id AND p.id=c.pet_id
      WHERE c.company_id=? AND c.kind='grooming' AND c.outcome='completed' AND c.finished_at>=?
      AND NOT EXISTS (SELECT 1 FROM partner_case_billing b WHERE b.company_id=c.company_id AND b.case_id=c.id)
      ORDER BY c.finished_at DESC LIMIT 60`,id,cutoff),
    all(db,'SELECT * FROM partner_receipts WHERE company_id=? AND matched_at IS NULL ORDER BY received_on,id LIMIT 60',id),
    all(db,`SELECT r.id,r.closed_at,r.counted_cash,r.expected_cash,u.name AS operator FROM cash_registers r JOIN users u ON u.id=r.operator_id
      WHERE r.company_id=? AND r.closed_at>=? AND r.counted_cash<>r.expected_cash ORDER BY r.closed_at DESC LIMIT 60`,id,cutoff),
    all(db,`SELECT f.id,f.status,f.cart_id,s.amount FROM fiscal_documents f JOIN sales_carts s ON s.company_id=f.company_id AND s.id=f.cart_id
      WHERE f.company_id=? AND f.environment='producao' AND f.updated_at>=?
      AND f.status NOT IN ('autorizado','cancelado') ORDER BY f.updated_at DESC LIMIT 60`,id,cutoff),
    all(db,`SELECT t.*,p.name AS product,c.kind AS case_kind FROM partner_stock_tasks t
      JOIN products p ON p.company_id=t.company_id AND p.id=t.product_id JOIN care_cases c ON c.company_id=t.company_id AND c.id=t.case_id
      WHERE t.company_id=? AND t.kind='consumption' AND t.status='pending' ORDER BY t.id DESC LIMIT 60`,id)
  ])
  return {unbilled:unbilled.filter(item=>allowsService(ctx.company,item.service)),grooming,receipts,drawers,notes,
    materials:materials.filter(item=>careKinds(ctx.company).includes(item.case_kind))}
}

export function recentCarts(ctx) {
  return all(ctx.db,`SELECT id,closed_at,payment,amount FROM sales_carts WHERE company_id=? AND closed_at>=?
    ORDER BY closed_at DESC LIMIT 160`,ctx.company.id,Date.now()-90*day)
}
export function matchingCarts(receipt,carts) {
  const date=epoch(receipt.received_on+'T00:00')
  return carts.filter(cart=>cart.amount===receipt.cents&&cart.payment===receipt.method&&
    cart.closed_at>=date-3*day&&cart.closed_at<date+4*day)
}

export async function costing(ctx) {
  const {db,company:{id}}=ctx
  const rows=await all(db,`SELECT p.id,p.name,p.price,m.minutes,m.supplies,m.labor_hour,m.commission_bps,m.fees_bps,
    COALESCE(SUM(s.quantity),0) AS units,COALESCE(SUM(s.quantity*CAST(s.unit_price AS BIGINT)-s.discount),0) AS revenue
    FROM products p LEFT JOIN partner_costs m ON m.company_id=p.company_id AND m.product_id=p.id
    LEFT JOIN sales s ON s.company_id=p.company_id AND s.product_id=p.id AND s.created_at>=?
    WHERE p.company_id=? AND p.item_type='service'
    GROUP BY p.id,p.name,p.price,m.minutes,m.supplies,m.labor_hour,m.commission_bps,m.fees_bps ORDER BY revenue DESC,p.name LIMIT 150`,Date.now()-30*day,id)
  return rows.map(item=>{
    if (item.minutes==null) return item
    const direct=Math.round(item.units*(item.supplies+item.minutes*item.labor_hour/60)+item.revenue*(item.commission_bps+item.fees_bps)/10000)
    const margin=item.revenue-direct
    return {...item,direct,margin,hour:item.units?Math.round(margin*60/(item.units*item.minutes)):null}
  })
}

export async function simulate(ctx,errors) {
  const query=ctx.url.searchParams
  const {id}=ctx.company
  if (!query.has('dias')) return null
  const days=integer(query.get('dias'),1,31,errors)
  const capacity=integer(query.get('capacidade'),1,10000,errors)
  const occupancy=integer(query.get('ocupacao'),1,100,errors)
  const price=moneyNumber(query.get('ticket'),errors,1)
  const variable=moneyNumber(query.get('variavel'),errors)
  const fixed=moneyNumber(query.get('fixo'),errors)
  const from=Date.now()-30*day
  const [orders,appointments]=await Promise.all([
    retailModule(ctx.company)?one(ctx.db,`SELECT COALESCE(SUM(amount),0) AS revenue,COUNT(*) AS n FROM sales_carts WHERE company_id=? AND closed_at>=?`,id,from):null,
    one(ctx.db,`SELECT COUNT(*) AS n FROM appointments WHERE company_id=? AND starts_at>=? AND starts_at<? AND status='Concluído'`,
      id,localDay(-30)+'T00:00',localDay()+'T24:00')
  ])
  const units=Math.floor(days*capacity*occupancy/100)
  return {days,capacity,occupancy,price,variable,fixed,units,revenue:units*price,margin:units*(price-variable)-fixed,
    breakEven:price>variable?Math.ceil(fixed/(price-variable)):null,orders,appointments:appointments.n}
}

export async function stockData(ctx) {
  const {id}=ctx.company
  const [products,lots,tasks,others]=await Promise.all([
    all(ctx.db,`SELECT p.id,p.name,p.sku,p.stock,COALESCE(SUM(s.quantity),0) AS demand FROM products p
      LEFT JOIN sales s ON s.company_id=p.company_id AND s.product_id=p.id AND s.created_at>=?
      WHERE p.company_id=? AND p.item_type='goods' GROUP BY p.id,p.name,p.sku,p.stock ORDER BY p.name LIMIT 500`,Date.now()-30*day,id),
    all(ctx.db,`SELECT l.*,p.name AS product FROM partner_lots l JOIN products p ON p.company_id=l.company_id AND p.id=l.product_id
      WHERE l.company_id=? AND l.units>0 AND l.expires_on<=? ORDER BY l.expires_on LIMIT 100`,id,localDay(45)),
    all(ctx.db,`SELECT t.*,p.name AS product,c.kind AS case_kind FROM partner_stock_tasks t JOIN products p
      ON p.company_id=t.company_id AND p.id=t.product_id LEFT JOIN care_cases c ON c.company_id=t.company_id AND c.id=t.case_id
      WHERE t.company_id=? ORDER BY CASE WHEN t.status='pending' THEN 0 WHEN t.status='approved' THEN 1 ELSE 2 END,t.id DESC LIMIT 80`,id),
    all(ctx.db,`SELECT c.id,c.name,${subscriptionColumns} FROM companies c JOIN members m ON m.company_id=c.id
      LEFT JOIN platform_subscriptions s ON s.company_id=c.id WHERE m.role='owner' AND m.user_id=? AND c.id<>? ORDER BY c.name LIMIT 50`,ctx.user.id,id)
  ])
  const pending=new Map()
  for (const task of tasks.filter(task=>task.kind==='purchase'&&task.status==='approved')) {
    pending.set(task.product_id,(pending.get(task.product_id)||0)+task.units)
  }
  return {products,lots,tasks:tasks.filter(task=>!task.case_kind||careKinds(ctx.company).includes(task.case_kind)),
    others:others.filter(c=>retailModule(c)&&subscriptionActive(c)),
    suggestions:products.map(p=>({...p,incoming:pending.get(p.id)||0,units:Math.max(0,Math.ceil(p.demand*14/30)-p.stock-(pending.get(p.id)||0))}))
      .filter(p=>p.units>0).sort((a,b)=>b.units-a.units).slice(0,25)}
}

export async function depletePartnerLots(db,companyId,productId,units,batch=null) {
  const lots=await all(db,`SELECT id,units,batch,expires_on FROM partner_lots WHERE company_id=? AND product_id=? AND units>0
    ${batch?' AND batch=?':''} ORDER BY expires_on,id`,companyId,productId,...(batch?[batch]:[]))
  let remaining=units
  const taken=[]
  for (const lot of lots) {
    if (!remaining) break
    const qty=Math.min(lot.units,remaining)
    await run(db,'UPDATE partner_lots SET units=units-? WHERE company_id=? AND id=?',qty,companyId,lot.id)
    taken.push({...lot,units:qty})
    remaining-=qty
  }
  return taken
}

async function findProduct(ctx,productId,errors,kind='goods') {
  const product=await one(ctx.db,'SELECT id,sku,stock FROM products WHERE company_id=? AND id=? AND item_type=?',ctx.company.id,productId,kind)
  if (!product) errors.missing()
  return product
}

async function registerReceipts(ctx,errors) {
  const {form,db,company:{id},user}=ctx
  const raw=errors.value(form,'rows',7000,true).trim().split(/\r?\n/).filter(Boolean)
  if (raw[0]?.trim().toLowerCase()==='data;forma;referência;valor') raw.shift()
  if (!raw.length||raw.length>80) errors.bad('Envie de 1 a 80 linhas.')
  for (const line of raw) {
    const [date,method,reference,amount,...extra]=line.split(';').map(field=>field.trim())
    if (extra.length||!errors.validDate(date)||date>localDay()||!['Pix','Cartão','Dinheiro'].includes(method)||!reference||reference.length>90) {
      errors.bad('Use data AAAA-MM-DD;forma (Pix, Cartão ou Dinheiro);referência;valor em reais.')
    }
    const cents=moneyNumber(amount,errors,1)
    const prior=await one(db,'SELECT cents,received_on FROM partner_receipts WHERE company_id=? AND method=? AND reference=?',id,method,reference)
    if (prior&&(prior.cents!==cents||prior.received_on!==date)) errors.conflict('A referência já foi importada com outra data ou valor.')
    if (!prior) await run(db,'INSERT INTO partner_receipts(company_id,reference,received_on,method,cents,recorded_by) VALUES (?,?,?,?,?,?)',
      id,reference,date,method,cents,user.id)
  }
}

export async function financeAction(ctx,action,errors) {
  const {form,db,company,user}=ctx
  const {id}=company
  const {numeric,value,conflict,missing,forbidden,bad}=errors
  const moves=action==='material'
  if (!retailModule(company)||(!cash(ctx)&&!moves)) forbidden()
  let target=''
  if (action==='importar') await registerReceipts(ctx,errors)
  if (action==='conciliar') {
    target=numeric(form.get('receipt'))
    const receipt=await one(db,'SELECT * FROM partner_receipts WHERE company_id=? AND id=? AND matched_at IS NULL',id,target)
    const cart=await one(db,'SELECT id,amount,payment,closed_at FROM sales_carts WHERE company_id=? AND id=? AND closed_at IS NOT NULL',id,numeric(form.get('cart')))
    if (!receipt||!cart) missing()
    if (!matchingCarts(receipt,[cart]).length) conflict('Venda fora da janela ou com valor ou forma de pagamento divergente.')
    if (await one(db,'SELECT 1 FROM partner_receipts WHERE company_id=? AND cart_id=?',id,cart.id)) conflict('Venda já conciliada.')
    await run(db,'UPDATE partner_receipts SET cart_id=?,matched_at=?,matched_by=? WHERE company_id=? AND id=?',cart.id,Date.now(),user.id,id,target)
  }
  if (action==='vincular-venda') {
    target=numeric(form.get('case'))
    const cart=numeric(form.get('cart'))
    const service=await one(db,`SELECT id FROM care_cases WHERE company_id=? AND id=? AND kind='grooming' AND outcome='completed'`,id,target)
    if (!service||!await one(db,'SELECT id FROM sales_carts WHERE company_id=? AND id=? AND closed_at IS NOT NULL',id,cart)) missing()
    if (!(await run(db,'INSERT INTO partner_case_billing VALUES (?,?,?) ON CONFLICT DO NOTHING',id,target,cart)).changes) conflict('Atendimento ou venda já vinculado.')
  }
  if (action==='custo') {
    target=numeric(form.get('product'))
    await findProduct(ctx,target,errors,'service')
    const minutes=integer(form.get('minutes'),1,1440,errors)
    const supplies=moneyNumber(form.get('supplies'),errors)
    const labor=moneyNumber(form.get('labor'),errors)
    const commission=integer(form.get('commission'),0,100,errors)*100
    const fees=integer(form.get('fees'),0,100,errors)*100
    if (commission+fees>10000) bad('Comissão e taxas somadas não podem passar de 100%.')
    await run(db,`INSERT INTO partner_costs VALUES (?,?,?,?,?,?,?) ON CONFLICT(company_id,product_id) DO UPDATE SET
      minutes=excluded.minutes,supplies=excluded.supplies,labor_hour=excluded.labor_hour,commission_bps=excluded.commission_bps,fees_bps=excluded.fees_bps`,
      id,target,minutes,supplies,labor,commission,fees)
  }
  if (action==='lote'||action==='pedido'||action==='material') {
    const product=await findProduct(ctx,numeric(form.get('product')),errors)
    const units=integer(form.get('units'),action==='lote'?0:1,100000000,errors)
    if (action==='lote') {
      const batch=value(form,'batch',70,true)
      const expires=value(form,'expires',10,true)
      if (!errors.validDate(expires)) bad('Informe a validade do lote.')
      const other=await one(db,'SELECT COALESCE(SUM(units),0) AS n FROM partner_lots WHERE company_id=? AND product_id=? AND batch<>?',id,product.id,batch)
      if (other.n+units>product.stock) conflict('O saldo dos lotes excederia o estoque cadastrado.')
      await run(db,`INSERT INTO partner_lots(company_id,product_id,batch,expires_on,units) VALUES (?,?,?,?,?)
        ON CONFLICT(company_id,product_id,batch) DO UPDATE SET expires_on=excluded.expires_on,units=excluded.units`,id,product.id,batch,expires,units)
      target=product.id
    } else {
      const caseId=action==='material'?numeric(form.get('case')):null
      if (caseId) {
        const item=await one(db,'SELECT kind FROM care_cases WHERE company_id=? AND id=?',id,caseId)
        if (!item||!careKinds(company).includes(item.kind)) missing()
      }
      target=await insertId(db,`INSERT INTO partner_stock_tasks(company_id,product_id,case_id,units,kind,note,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?)`,id,product.id,caseId,units,caseId?'consumption':'purchase',value(form,'note',400),Date.now(),Date.now())
      if (action==='pedido') {
        const supplier=value(form,'supplier_cnpj',18).replace(/[.\/\s-]/g,'')
        if (supplier&&!/^\d{14}$/.test(supplier)) bad('Informe os 14 dígitos do CNPJ do fornecedor.')
        const price=value(form,'expected_unit',10)
        if (supplier||price) await run(db,'UPDATE partner_stock_tasks SET supplier_cnpj=?,expected_unit_cents=? WHERE company_id=? AND id=?',
          supplier||null,price?moneyNumber(price,errors,1):null,id,target)
      }
    }
  }
  if (['aprovar-estoque','receber-estoque','cancelar-estoque'].includes(action)) {
    target=numeric(form.get('task'))
    const task=await one(db,`SELECT t.*,c.kind AS case_kind FROM partner_stock_tasks t LEFT JOIN care_cases c ON c.company_id=t.company_id AND c.id=t.case_id
      WHERE t.company_id=? AND t.id=?`,id,target)
    if (!task||task.case_kind&&!careKinds(company).includes(task.case_kind)) missing()
    const now=Date.now()
    let status='cancelled'
    const incoming=action==='receber-estoque'
    if (incoming&&task.kind!=='purchase'||task.status!==(incoming?'approved':'pending')&&!(action==='cancelar-estoque'&&task.status==='approved')) {
      conflict('Esta operação já mudou de situação.')
    }
    if (incoming&&(task.supplier_cnpj||task.expected_unit_cents!==null)) conflict('Receba este pedido pela conferência de NF-e no estoque.')
    if (action==='aprovar-estoque'&&task.kind==='purchase') status='approved'
    if (incoming||action==='aprovar-estoque'&&task.kind==='consumption') {
      const delta=incoming?task.units:-task.units
      await stockDelta(db,id,task.product_id,delta,incoming?'Recebimento de pedido '+task.id:'Consumo em atendimento '+task.case_id,errors)
      if (!incoming) await depletePartnerLots(db,id,task.product_id,task.units)
      status='completed'
    }
    await run(db,'UPDATE partner_stock_tasks SET status=?,updated_at=? WHERE company_id=? AND id=?',status,now,id,target)
  }
  if (action==='transferir') {
    const product=await findProduct(ctx,numeric(form.get('product')),errors)
    const dest=numeric(form.get('destination'))
    const units=integer(form.get('units'),1,100000000,errors)
    const branch=await one(db,`SELECT c.id,${subscriptionColumns} FROM companies c JOIN members m ON m.company_id=c.id
      LEFT JOIN platform_subscriptions s ON s.company_id=c.id WHERE c.id=? AND m.user_id=? AND m.role='owner'`,dest,user.id)
    if (!branch||dest===id||!retailModule(branch)||!subscriptionActive(branch)) forbidden()
    const to=await one(db,"SELECT id FROM products WHERE company_id=? AND sku=? AND item_type='goods'",dest,product.sku)
    if (!to) conflict('Cadastre a mesma mercadoria com o mesmo SKU na unidade de destino.')
    const expired=await one(db,`SELECT id FROM partner_lots WHERE company_id=? AND product_id=? AND units>0 AND expires_on<? LIMIT 1`,id,product.id,localDay())
    if (expired) conflict('Conferir lotes vencidos antes de transferir esta mercadoria.')
    await stockDelta(db,id,product.id,-units,'Transferência para unidade '+dest,errors)
    const taken=await depletePartnerLots(db,id,product.id,units)
    await stockDelta(db,dest,to.id,units,'Transferência da unidade '+id,errors)
    for (const lot of taken) {
      const existing=await one(db,'SELECT expires_on FROM partner_lots WHERE company_id=? AND product_id=? AND batch=?',dest,to.id,lot.batch)
      if (existing&&existing.expires_on!==lot.expires_on) conflict('O lote no destino tem validade diferente. Confira antes de transferir.')
      await run(db,`INSERT INTO partner_lots(company_id,product_id,batch,expires_on,units) VALUES (?,?,?,?,?)
        ON CONFLICT(company_id,product_id,batch) DO UPDATE SET units=partner_lots.units+excluded.units`,dest,to.id,lot.batch,lot.expires_on,lot.units)
    }
    target=product.id
    await audit(db,dest,user.id,'Portal parceiro · transferência recebida',to.id)
  }
  await audit(db,id,user.id,'Portal parceiro · '+action,target)
}

async function stockDelta(db,companyId,product,delta,note,errors) {
  if (!(await run(db,'UPDATE products SET stock=stock+? WHERE company_id=? AND id=? AND stock BETWEEN ? AND ?',
    delta,companyId,product,Math.max(0,-delta),Math.min(100000000,100000000-delta))).changes) errors.conflict('Saldo insuficiente ou limite de estoque excedido.')
  await run(db,'INSERT INTO stock_movements(company_id,product_id,delta,description,created_at) VALUES (?,?,?,?,?)',
    companyId,product,delta,note,Date.now())
}
