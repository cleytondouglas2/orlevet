import { all, audit, insertId, one, run, transaction } from './db.js'
import { money } from './pdv.js'
import { button, card, chip, csrf, dataTable, e, empty, field, flash, headline, link, shell } from './view.js'

const rootFor=ctx=>ctx.base+'/empresa/'+ctx.company.slug+'/pdv'
const formatTime=timestamp=>new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}).format(timestamp)

export const activeCash=ctx=>one(ctx.db,`SELECT * FROM cash_registers
  WHERE company_id=? AND operator_id=? AND closed_at IS NULL`,ctx.company.id,ctx.user.id)

export async function requireCash(ctx,{conflict}) {
  const drawer=await activeCash(ctx)
  if (!drawer) conflict('Abra um caixa autorizado antes de operar o PDV.')
  return drawer
}

async function permissions(ctx) {
  if (ctx.company.role==='owner') return {open_allowed:1,close_allowed:1}
  return await one(ctx.db,'SELECT open_allowed,close_allowed FROM cash_permissions WHERE company_id=? AND user_id=?',
    ctx.company.id,ctx.user.id)||{}
}

function cashAmount(form,key,bad) {
  const raw=(form.get(key)||'').trim()
  if (!/^\d{1,12}(?:[,.]\d{1,2})?$/.test(raw)) bad('Informe um valor em reais, como 0,00 ou 120,50.')
  const [whole,decimals='']=raw.split(/[,.]/)
  return Number(whole)*100+Number(decimals.padEnd(2,'0'))
}

const lineValue='s.quantity*CAST(s.unit_price AS BIGINT)-s.discount'
function scopedRegisters(ctx,closed) {
  const owner=ctx.company.role==='owner'
  return all(ctx.db,`SELECT r.*,u.name AS operator,ob.name AS opener,cb.name AS closer,
    COALESCE(t.cash,0) AS cash,COALESCE(t.pix,0) AS pix,COALESCE(t.card,0) AS card
    FROM cash_registers r JOIN users u ON u.id=r.operator_id
    JOIN users ob ON ob.id=r.opened_by LEFT JOIN users cb ON cb.id=r.closed_by
    LEFT JOIN (
      SELECT cash_register_id,
        SUM(CASE WHEN s.payment='Dinheiro' THEN ${lineValue} ELSE 0 END) AS cash,
        SUM(CASE WHEN s.payment='Pix' THEN ${lineValue} ELSE 0 END) AS pix,
        SUM(CASE WHEN s.payment='Cartão' THEN ${lineValue} ELSE 0 END) AS card
      FROM sales s WHERE s.company_id=? AND s.cash_register_id IS NOT NULL GROUP BY cash_register_id
    ) t ON t.cash_register_id=r.id
    WHERE r.company_id=? AND (?=1 OR r.operator_id=?) AND r.closed_at IS ${closed?'NOT ':''}NULL
    ORDER BY r.id DESC ${closed?'LIMIT 25':''}`,ctx.company.id,ctx.company.id,owner?1:0,ctx.user.id)
}

export async function cashPage(ctx,error='') {
  const root=rootFor(ctx)
  const owner=ctx.company.role==='owner'
  const [access,open,closed]=await Promise.all([permissions(ctx),scopedRegisters(ctx,false),scopedRegisters(ctx,true)])
  const own=open.find(row=>row.operator_id===ctx.user.id)
  const operators=owner&&access.open_allowed?await all(ctx.db,`SELECT u.id,u.name FROM members m JOIN users u ON u.id=m.user_id
    WHERE m.company_id=? AND m.role IN ('owner','staff') ORDER BY u.name`,ctx.company.id):[]
  const available=operators.filter(person=>!open.some(row=>row.operator_id===person.id))
  const opening=access.open_allowed&&(owner?available.length:!own)
    ? `<form method="post" class="stack" action="${e(root)}/caixa/abrir">${csrf(ctx)}
       ${owner?field('Operador','operator',{required:true,value:ctx.user.id,choices:available.map(person=>[person.id,person.name])}):''}
       ${field('Dinheiro inicial (R$)','opening_cash',{required:true,max:15,inputmode:'decimal',value:'0,00'})}
       ${button('Abrir caixa','check')}</form>`
    : `<p>${access.open_allowed?'Os operadores disponíveis já têm um caixa aberto.':'Solicite a abertura ao administrador ou peça a permissão em Equipe e acessos.'}</p>`
  const active=open.map(r=>`<article class="card section cash-panel"><div class="card-heading"><div><h2>Caixa #${r.id} · ${e(r.operator)}</h2>
    <p>Aberto por ${e(r.opener)} em ${e(formatTime(r.opened_at))}</p></div>${chip('Aberto','green')}</div>
    <dl class="cash-summary"><dt>Dinheiro inicial</dt><dd>${money(r.opening_cash)}</dd><dt>Vendas em dinheiro</dt><dd>${money(r.cash)}</dd>
    <dt>Pix</dt><dd>${money(r.pix)}</dd><dt>Cartão</dt><dd>${money(r.card)}</dd><dt>Dinheiro esperado</dt><dd>${money(r.opening_cash+r.cash)}</dd></dl>
    ${access.close_allowed?`<form method="post" class="stack" action="${e(root)}/caixa/${r.id}/fechar">${csrf(ctx)}
      ${field('Dinheiro contado no caixa (R$)','counted_cash',{required:true,max:15,inputmode:'decimal'})}
      ${button('Conferir e fechar caixa','check')}</form>`:'<p>O fechamento exige autorização em Equipe e acessos.</p>'}
    </article>`).join('')
  const summary=closed.length?dataTable(['Caixa','Operador','Fechado por','Quando','Esperado','Contado','Diferença'],closed.map(r=>[
    '#'+r.id,e(r.operator),e(r.closer),e(formatTime(r.closed_at)),money(r.expected_cash),money(r.counted_cash),money(r.counted_cash-r.expected_cash)
  ])):empty('clock','Nenhum fechamento registrado','Os caixas encerrados aparecem aqui após a conferência.')
  return shell(ctx,'Controle de caixa',headline('Controle de caixa','Abra o caixa, confira os recebimentos e registre o fechamento.',
    own?link('Voltar ao PDV',root,'cart','primary'):link('Ver vendas',rootFor(ctx).replace(/\/pdv$/,'/vendas'),'wallet'))+
    flash(error,'bad')+flash(ctx.url.searchParams.has('aberto')?'Caixa aberto.':ctx.url.searchParams.has('fechado')?'Fechamento registrado.':'')+
    `<div class="form-grid"><div>${active||card('Caixas abertos',empty('wallet','Nenhum caixa aberto','O PDV estará disponível após uma abertura autorizada.'))}</div>
    <div>${card('Abrir caixa',opening)}</div></div>${card('Últimos fechamentos',summary)}`)
}

export async function cashAction(ctx,action,registerId,errors) {
  const {db,company,user,form}=ctx
  const {numeric,bad,conflict,forbidden,missing}=errors
  const root=rootFor(ctx)
  return transaction(db,async()=>{
    const access=await permissions(ctx)
    const now=Date.now()
    if (action==='open') {
      if (!access.open_allowed) forbidden()
      const operator=company.role==='owner'&&form.get('operator')?numeric(form.get('operator')):user.id
      if (!await one(db,`SELECT 1 FROM members WHERE company_id=? AND user_id=? AND role IN ('owner','staff')`,company.id,operator)) missing()
      if (await one(db,'SELECT 1 FROM cash_registers WHERE company_id=? AND operator_id=? AND closed_at IS NULL',company.id,operator))
        conflict('Este operador já tem um caixa aberto.')
      const id=await insertId(db,`INSERT INTO cash_registers(company_id,operator_id,opened_by,opened_at,opening_cash)
        VALUES (?,?,?,?,?)`,company.id,operator,user.id,now,cashAmount(form,'opening_cash',bad))
      await audit(db,company.id,user.id,'Caixa aberto',id)
      return operator===user.id?root+'?aberto':root+'/caixa?aberto'
    }
    if (!access.close_allowed) forbidden()
    const drawer=await one(db,'SELECT * FROM cash_registers WHERE company_id=? AND id=?',company.id,registerId)
    if (!drawer) missing()
    if (company.role!=='owner'&&drawer.operator_id!==user.id) forbidden()
    if (drawer.closed_at) return root+'/caixa?fechado'
    if (await one(db,`SELECT 1 FROM sales_carts WHERE company_id=? AND operator_id=? AND closed_at IS NULL AND cancelled_at IS NULL`,
      company.id,drawer.operator_id)) conflict('Finalize ou cancele a venda em andamento antes de fechar o caixa.')
    const totals=await one(db,`SELECT COALESCE(SUM(${lineValue}),0) AS cash FROM sales s
      WHERE s.company_id=? AND s.cash_register_id=? AND s.payment='Dinheiro'`,company.id,drawer.id)
    const counted=cashAmount(form,'counted_cash',bad)
    await run(db,`UPDATE cash_registers SET closed_at=?,closed_by=?,counted_cash=?,expected_cash=? WHERE company_id=? AND id=?`,
      now,user.id,counted,drawer.opening_cash+totals.cash,company.id,drawer.id)
    await audit(db,company.id,user.id,'Caixa fechado',drawer.id)
    return root+'/caixa?fechado'
  })
}

export async function grantCashPermissions(ctx,errors) {
  const {db,company,user,form}=ctx
  if (company.role!=='owner') errors.forbidden()
  const member=errors.numeric(form.get('member'))
  await transaction(db,async()=>{
    if (!await one(db,"SELECT 1 FROM members WHERE company_id=? AND user_id=? AND role='staff'",company.id,member)) errors.missing()
    await run(db,`INSERT INTO cash_permissions(company_id,user_id,open_allowed,close_allowed) VALUES (?,?,?,?)
      ON CONFLICT(company_id,user_id) DO UPDATE SET open_allowed=excluded.open_allowed,close_allowed=excluded.close_allowed`,
      company.id,member,Number(form.get('open_allowed')==='1'),Number(form.get('close_allowed')==='1'))
    await audit(db,company.id,user.id,'Permissões de caixa atualizadas',member)
  })
}
