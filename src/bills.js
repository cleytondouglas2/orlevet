import { token } from './auth.js'
import { all, audit, insertId, one, run, transaction } from './db.js'
import { careRoot, dateKey, displayDate, displayTime, once } from './care.js'
import { extensionAssets, startForm } from './care-pages.js'
import { money } from './pdv.js'
import { button, card, chip, dataTable, e, empty, field, flash, headline, icon, link, shell } from './view.js'
import { amount } from './commerce.js'

const payments=['Dinheiro','Pix','Cartão','Boleto','Transferência','Outro']
const categories=['Serviços','Mercadorias','Fornecedor','Equipe','Estrutura','Tributos','Outros']
const dirs={payable:'A pagar',receivable:'A receber'}
const filters={all:'Todos',open:'Em aberto',late:'Vencidos',settled:'Liquidados',cancelled:'Cancelados'}
const rootOf=ctx=>careRoot(ctx)+'/financeiro/contas'

export async function billsPage(ctx) {
  const {db,company,url}=ctx
  const root=rootOf(ctx)
  const today=dateKey()
  const selected=Object.hasOwn(filters,url.searchParams.get('estado'))?url.searchParams.get('estado'):'open'
  const pred={
    all:'1=1',open:'t.settled_at IS NULL AND t.cancelled_at IS NULL',
    late:'t.settled_at IS NULL AND t.cancelled_at IS NULL AND t.due_on<?',
    settled:'t.settled_at IS NOT NULL',cancelled:'t.cancelled_at IS NOT NULL'
  }
  const [totals,items,clients]=await Promise.all([
    one(db,`SELECT COALESCE(SUM(CASE WHEN direction='payable' THEN amount ELSE 0 END),0) AS payable,
      COALESCE(SUM(CASE WHEN direction='receivable' THEN amount ELSE 0 END),0) AS receivable,
      COUNT(CASE WHEN due_on<? THEN 1 END) AS late FROM financial_titles
      WHERE company_id=? AND settled_at IS NULL AND cancelled_at IS NULL`,today,company.id),
    all(db,`SELECT t.*,c.name AS client FROM financial_titles t LEFT JOIN clients c ON c.company_id=t.company_id AND c.id=t.client_id
      WHERE t.company_id=? AND ${pred[selected]} ORDER BY t.due_on,t.id DESC LIMIT 100`,company.id,...(selected==='late'?[today]:[])),
    all(db,'SELECT id,name FROM clients WHERE company_id=? ORDER BY name LIMIT 500',company.id)
  ])
  const nav=`<nav class="ext-filters" aria-label="Situação do título">${Object.entries(filters).map(([key,label])=>
    link(label,root+'?estado='+key,'chevron',selected===key?'primary':'secondary')).join('')}</nav>`
  const settle=item=>`<details><summary>Liquidar ou cancelar</summary>${startForm(ctx,root+'/'+item.id+'/liquidar',
    field('Meio já confirmado','payment',{required:true,choices:payments.map(p=>[p,p])})+button('Registrar liquidação','check'))}
    ${startForm(ctx,root+'/'+item.id+'/cancelar',button('Cancelar título','x'))}</details>`
  const table=items.length?dataTable(['Conta','Vencimento','Valor','Situação',''],items.map(item=>[
    `<strong>${e(item.description)}</strong><small>${dirs[item.direction]} · ${e(item.category)}${item.client?' · '+e(item.client):''}</small>`,
    e(displayDate(item.due_on)),e(money(item.amount)),
    item.settled_at?chip('Liquidado','green'):item.cancelled_at?chip('Cancelado','gray'):item.due_on<today?chip('Vencido','rose'):chip('Em aberto','amber'),
    item.settled_at?`${e(item.payment)}<small>${e(displayTime(item.settled_at))}</small>`:item.cancelled_at?'—':settle(item)
  ])):empty('wallet','Sem títulos nesse filtro','Os valores programados aparecem aqui. A liquidação registra o movimento no fluxo de caixa.')
  const fields=field('Tipo','direction',{choices:Object.entries(dirs),required:true})+
    field('Descrição','description',{max:100,required:true})+
    field('Categoria','category',{choices:categories.map(c=>[c,c]),required:true})+
    field('Vencimento','due_on',{type:'date',value:today,required:true})+
    field('Valor (R$)','amount',{max:12,required:true,inputmode:'decimal',placeholder:'0,00'})+
    (clients.length?field('Tutor vinculado (opcional)','client',{choices:clients.map(client=>[client.id,client.name])}):'')+
    button('Criar título')
  const metrics=[['A receber',money(totals.receivable),'wallet'],['A pagar',money(totals.payable),'wallet'],['Títulos vencidos',String(totals.late),'clock']]
  return shell(ctx,'Contas a pagar e receber',headline('Contas a pagar e receber','Organize vencimentos e registre pagamentos e recebimentos confirmados.',link('Fluxo de caixa',careRoot(ctx)+'/financeiro','wallet'))+
    flash(url.searchParams.has('salvo')?'Conta atualizada.':'')+`<div class="ext-cards">${metrics.map(([label,number,symbol])=>
      `<div class="ext-option"><span class="tile lilac">${icon(symbol)}</span><span><strong>${e(number)}</strong><small>${label}</small></span></div>`).join('')}</div>`+
    `<div class="ext-split"><div>${card('Títulos',nav+table)}</div>${card('Nova conta',startForm(ctx,root,fields))}</div>`,extensionAssets)
}

export function billAction(ctx,action,id,errors) {
  const {db,company,user,form}=ctx
  const {value,select,validDate,bad,conflict,missing,numeric}=errors
  return transaction(db,async()=>{
    if (!await once(ctx,errors)) return
    const now=Date.now()
    if (action==='create') {
      const due=value(form,'due_on',10,true)
      if (!validDate(due)) bad('Informe um vencimento válido.')
      const direction=select(form,'direction',Object.keys(dirs))
      const client=form.get('client')?numeric(form.get('client')):null
      if (client&&!await one(db,'SELECT id FROM clients WHERE company_id=? AND id=?',company.id,client)) missing()
      const saved=await insertId(db,`INSERT INTO financial_titles(company_id,client_id,direction,description,category,amount,due_on,created_at,created_by)
        VALUES (?,?,?,?,?,?,?,?,?)`,company.id,client,direction,value(form,'description',100,true),select(form,'category',categories),amount(value(form,'amount',12,true),bad),due,now,user.id)
      await audit(db,company.id,user.id,'Título financeiro criado',saved)
      return
    }
    const bill=await one(db,'SELECT * FROM financial_titles WHERE company_id=? AND id=?',company.id,id)
    if (!bill) missing()
    if (bill.settled_at||bill.cancelled_at) conflict('Este título já foi encerrado.')
    if (action==='cancel') {
      await run(db,'UPDATE financial_titles SET cancelled_at=?,cancelled_by=? WHERE company_id=? AND id=?',now,user.id,company.id,id)
      await audit(db,company.id,user.id,'Título financeiro cancelado',id)
      return
    }
    const payment=select(form,'payment',payments)
    const movement=await insertId(db,`INSERT INTO cash_movements(company_id,description,amount,created_at,operation) VALUES (?,?,?,?,?)`,
      company.id,'Baixa · '+bill.description,bill.amount*(bill.direction==='payable'?-1:1),now,token())
    await run(db,'UPDATE financial_titles SET settled_at=?,settled_by=?,movement_id=?,payment=? WHERE company_id=? AND id=?',
      now,user.id,movement,payment,company.id,id)
    await audit(db,company.id,user.id,'Título financeiro liquidado',id)
  })
}
