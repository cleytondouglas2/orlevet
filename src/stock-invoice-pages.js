import { all, one } from './db.js'
import { button, chip, csrf, dataTable, e, empty, field, flash, icon, link } from './view.js'
import { loadSettings } from './fiscal.js'
import { compareStockInvoice, equivalentUnit, reviewWindow, stockInvoice, stockInvoicePath, stockPurchases } from './stock-invoices.js'
import { fiscalHero, fiscalLayout, fiscalPanel } from './fiscal-layout.js'
import { maxInvoiceBytes } from './sefaz-distribution.js'

const localTime=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'})
const currency=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'})
const timestamp=value=>localTime.format(Number(value))
const fiscalRoot=ctx=>ctx.base+'/empresa/'+ctx.company.slug+'/fiscal'
const layout=(ctx,title,markup)=>shell(ctx,title,`<div class="fiscal-workspace">${markup}</div>`,fiscalAssets)

const importTitle='Entradas por NF-e'
const stockLink=root=>link('Voltar ao estoque',root.replace(/\/notas$/,''),'box')

export async function stockInvoicesPage(ctx,error) {
  const root=stockInvoicePath(ctx), fiscal=fiscalRoot(ctx)
  const [settings,history,drafts]=await Promise.all([
    loadSettings(ctx),
    all(ctx.db,`SELECT r.id,r.invoice,r.source,r.received_at FROM stock_invoice_receipts r WHERE r.company_id=?
      AND r.received_at IS NOT NULL ORDER BY r.received_at DESC,r.id DESC LIMIT 25`,ctx.company.id),
    all(ctx.db,`SELECT id,invoice FROM stock_invoice_receipts WHERE company_id=? AND received_at IS NULL AND verified_at>=?
      ORDER BY verified_at DESC LIMIT 10`,ctx.company.id,Date.now()-reviewWindow)
  ])
  const ready=Boolean(settings?.credentials.pfx)
  const sources=ready?`<div class="fiscal-grid fiscal-sources">
    ${fiscalPanel('Enviar XML','Use o arquivo autorizado que o fornecedor enviou.',
      `<form method="post" action="${root}/validar" class="stack" data-stock-xml-form>${csrf(ctx)}
        <input type="hidden" name="source" value="xml"><input type="hidden" name="xml" data-stock-xml>
        <label class="field"><span>Arquivo XML de até 700 KB</span>
          <input type="file" accept=".xml,text/xml,application/xml" required data-stock-file data-max="${maxInvoiceBytes}"></label>
        <p data-file-status role="status" class="fiscal-hint"></p>${button('Validar XML na SEFAZ','upload')}</form>`)}
    ${fiscalPanel('Consultar chave de acesso','Busque o XML diretamente na Distribuição DF-e.',
      `<form method="post" action="${root}/validar" class="stack" data-stock-key-form>${csrf(ctx)}
        <input type="hidden" name="source" value="key">
        ${field('Chave de 44 dígitos','access_key',{max:60,inputmode:'numeric',required:true,placeholder:'Digite ou cole a chave da NF-e'})}
        ${button('Consultar na SEFAZ','search')}</form>`)}
    </div>`:`<div class="fiscal-note">${icon('shield')}<div><strong>Vincule o certificado A1 da empresa</strong>
        <p>O CNPJ do certificado precisa corresponder ao destinatário da NF-e.</p>
        ${link('Configurar certificado',fiscal+'?aba=configurar#certificado','settings','primary')}</div></div>`
  const registered=history.length?dataTable(['NF-e','Fornecedor','Recebimento','Origem',''],history.map(row=>{
    const note=JSON.parse(row.invoice)
    return [`<strong>${note.number}</strong> · série ${note.series}`,e(note.issuer),e(timestamp(row.received_at)),
      chip(row.source==='xml'?'XML':'Chave','violet'),link('Ver entrada',root+'/'+row.id,'chevron')]
  })):empty('box','Nenhuma nota recebida','As notas confirmadas aparecem aqui com o XML oficial.')
  return fiscalLayout(ctx,importTitle,
    fiscalHero('Estoque',importTitle,'Consulte a SEFAZ com o certificado digital da empresa e confira as mercadorias antes de atualizar o saldo.',
      stockLink(root)+link('Central fiscal',fiscal,'file'),'box')+
    (error?`<p class="fiscal-error" role="alert">${e(error)}</p>`:'')+sources+
    `<p class="fiscal-hint">${icon('shield')} A consulta exige NF-e modelo 55 de produção com XML completo liberado pela SEFAZ para este CNPJ.</p>`+
    (drafts.length?fiscalPanel('Conferências em andamento','Abra novamente a nota para concluir a entrada.',
      `<div class="fiscal-actions">${drafts.map(row=>{
        const note=JSON.parse(row.invoice)
        return link('NF-e '+note.number+' · '+note.issuer,root+'/'+row.id,'chevron')
      }).join('')}</div>`):'')+fiscalPanel('Histórico de recebimentos','Consulte as últimas 25 entradas e baixe o XML oficial de cada nota.',registered))
}

const expectedUnits=(item,product)=>{
  const units=Number(item.quantity), unit=equivalentUnit(item.unit)
  return Number.isInteger(units)&&(product?.unit?unit===equivalentUnit(product.unit):unit==='UN')?String(units):''
}
const quantity=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:4})
export async function stockInvoiceReview(ctx,id,errors,error) {
  const root=stockInvoicePath(ctx)
  const row=await stockInvoice(ctx,id)
  if (!row) errors.missing()
  const received=Boolean(row.received_at)
  const invoice=JSON.parse(row.invoice)
  const status=received?null:await one(ctx.db,'SELECT updated_at FROM fiscal_settings WHERE company_id=?',ctx.company.id)
  const stale=!received&&(row.verified_at<Date.now()-reviewWindow||status?.updated_at!==row.settings_updated_at)
  const products=!received&&!stale?await all(ctx.db,`SELECT p.name,p.sku,p.gtin,f.profile FROM products p LEFT JOIN fiscal_products f
    ON f.company_id=p.company_id AND f.product_id=p.id WHERE p.company_id=? AND p.item_type='goods' ORDER BY p.name`,ctx.company.id):[]
  const canonical=gtin=>gtin?.replace(/^0+/,'')
  const byGtin=new Map(products.filter(p=>p.gtin).map(p=>[canonical(p.gtin),p]))
  const bySku=new Map(products.map(p=>[p.sku,p]))
  const purchases=!received&&!stale?await stockPurchases(ctx):[]
  const comparisons=ctx.form&&!received&&!stale&&!error?new Map((await compareStockInvoice(ctx,invoice,errors)).map(item=>[item.index,item])):new Map()
  const allocations=new Map(received?JSON.parse(row.allocations).map(item=>[item.index,item]):[])
  const canConfirm=!received&&!stale&&products.length
  const items=`<ol class="fiscal-invoice-lines">${invoice.items.map(item=>{
    const matched=byGtin.get(canonical(item.gtin))
    const selected=ctx.form?.get('sku_'+item.index)??matched?.sku
    const product=bySku.get(selected)
    const unit=product?.profile?JSON.parse(product.profile).unidade_comercial:null
    const units=ctx.form?.get('units_'+item.index)??expectedUnits(item,{unit})
    const allocation=allocations.get(item.index)
    const comparison=comparisons.get(item.index)
    const matching=purchases.filter(order=>order.sku===selected&&(!order.supplier_cnpj||order.supplier_cnpj===invoice.issuerId))
    const suggested=matching.length===1?matching[0].id:''
    return `<li><div class="fiscal-line-title"><div><small>Item ${item.index} · Cód. fornecedor ${e(item.sku)}</small><h3>${e(item.name)}</h3>
      <p>${e(quantity.format(Number(item.quantity)))} ${e(item.unit)} na NF-e · NCM ${e(item.ncm)} · CFOP ${e(item.cfop)}
      ${item.gtin?' · GTIN '+e(item.gtin):''}${item.amount?' · Valor bruto '+e(currency.format(Number(item.amount))):''}</p></div>
      ${allocation?chip('+'+quantity.format(allocation.units)+' em estoque','green'):matched?chip('GTIN encontrado','violet'):''}</div>
      ${item.lots?.length?`<ul>${item.lots.map(lot=>`<li>Lote ${e(lot.batch)} · ${e(quantity.format(Number(lot.units)))} ${e(item.unit)} · Vence ${e(lot.expires.split('-').reverse().join('/'))}</li>`).join('')}</ul>`:''}
      ${comparison?`<p>${comparison.problems.length?chip('Divergência a resolver','rose'):chip('Conferido','green')}</p>
      <ul>${[...comparison.problems,...comparison.differences].map(message=>'<li>'+e(message)+'</li>').join('')}</ul>`:''}
      ${allocation?`<p>SKU vinculado ${e(allocation.sku)}${allocation.purchase?' · Pedido #'+allocation.purchase:''}</p>
      ${[allocation.conversion,allocation.reason,allocation.batchNote].filter(Boolean).map(note=>'<p>'+e(note)+'</p>').join('')}`:canConfirm?`<div class="fiscal-line-fields">
        ${field('SKU no estoque','sku_'+item.index,{max:32,required:true,value:selected,list:'fiscal-inventory-products',placeholder:'Busque pelo código interno'})}
        ${field('Contagem física em unidades de estoque','units_'+item.index,{max:8,required:true,value:units,inputmode:'numeric'})}
        ${purchases.length?field('Pedido aprovado','purchase_'+item.index,{max:12,value:ctx.form?.get('purchase_'+item.index)??suggested,inputmode:'numeric',list:'stock-purchase-list'}):''}
        ${field('Conversão de unidade, se necessário','conversion_'+item.index,{max:200,value:ctx.form?.get('conversion_'+item.index)})}
        ${purchases.length?field('Justificativa se o valor bruto divergir','cost_note_'+item.index,{max:300,value:ctx.form?.get('cost_note_'+item.index)}):''}
        ${item.lots?.length?field('Observação se a contagem de lotes divergir','batch_note_'+item.index,{max:220,value:ctx.form?.get('batch_note_'+item.index)}):''}
      </div>`:''}</li>`
  }).join('')}</ol>`
  const actions=link('Voltar às entradas',root,'chevron')+(received?link('Baixar XML oficial',root+'/'+id+'/xml','file','primary'):'')
  const info=fiscalPanel('Dados conferidos','Informações obtidas do XML da SEFAZ.',`<dl class="fiscal-facts">
    <div><dt>Fornecedor</dt><dd>${e(invoice.issuer)}</dd><dd>${e(invoice.issuerId)}</dd></div>
    <div><dt>CNPJ destinatário</dt><dd>${e(invoice.destination)}</dd></div>
    <div><dt>Emissão</dt><dd>${e(timestamp(Date.parse(invoice.issuedAt)))}</dd></div>
    <div><dt>Valor da nota</dt><dd>${e(currency.format(Number(invoice.amount)))}</dd></div>
    <div><dt>Natureza da operação</dt><dd>${e(invoice.operation)}</dd></div>
    <div><dt>Protocolo SEFAZ</dt><dd>${e(invoice.authorization)}</dd></div>
    <div class="fiscal-facts-wide"><dt>Chave de acesso</dt><dd class="fiscal-key">${e(invoice.key)}</dd></div></dl>`)
  const form=canConfirm?`<form method="post" action="${root}/${id}/confirmar" class="stack fiscal-receive">${csrf(ctx)}
    <input type="hidden" name="verified_at" value="${row.verified_at}">
    <datalist id="fiscal-inventory-products">${products.map(p=>`<option value="${e(p.sku)}" label="${e(p.name)}"></option>`).join('')}</datalist>
    <datalist id="stock-purchase-list">${purchases.map(order=>`<option value="${order.id}" label="${e(order.sku+' · '+order.name+' · '+order.units+' un.'+
      (order.expected_unit_cents!==null?' · '+currency.format(order.expected_unit_cents/100)+'/un.':'')+(order.supplier_cnpj?' · '+order.supplier_cnpj:''))}"></option>`).join('')}</datalist>
    ${items}
    <button class="button secondary" formaction="${root}/${id}/conferir" formnovalidate>${icon('search')} Comparar nota, pedido e contagem</button>
    <div class="fiscal-confirm"><label class="check-field"><input type="checkbox" name="confirm_receipt" value="1" required>
      Conferi os produtos e as quantidades recebidas, incluindo conversões de caixas, pacotes ou unidades fracionadas.</label>
    ${button('Confirmar entrada no estoque','check')}</div></form>`:items
  const message=received?`<div class="fiscal-note">${icon('check')}<p>Entrada registrada em ${e(timestamp(row.received_at))}. Os saldos já foram atualizados.</p></div>`:
    stale?`<div class="fiscal-note">${icon('clock')}<div><p>Consulte a chave de acesso novamente para renovar a conferência.</p>
    <form method="post" action="${root}/validar">${csrf(ctx)}<input type="hidden" name="source" value="key">
      <input type="hidden" name="access_key" value="${e(invoice.key)}">${button('Consultar novamente','search')}</form></div></div>`:
    `<div class="fiscal-note">${icon('shield')}<p>Destinatário conferido com o certificado A1. A consulta vale por 20 minutos para concluir a entrada.</p></div>`
  return fiscalLayout(ctx,'NF-e '+invoice.number,
    fiscalHero('Estoque · Entrada fiscal','NF-e '+invoice.number+' · Série '+invoice.series,
      received?'Recebimento concluído':'Conferência da mercadoria',actions,'box')+
    flash(ctx.url.searchParams.has('recebida')?'Entrada confirmada.':'')+
    (error?`<p class="fiscal-error" role="alert">${e(error)}</p>`:'')+message+info+
    fiscalPanel('Conferência de compras',received?'Itens e quantidades lançados nesta entrada.':
      'Vincule o pedido aprovado de cada mercadoria, compare com o XML oficial e informe a contagem física antes de receber.',
    (!received&&!stale?`<div class="fiscal-actions">${link('Cadastrar mercadoria em outra aba',root.replace(/\/notas$/,'')+'?acao=cadastrar#form-produto','plus')
      .replace('<a ', '<a target="_blank" rel="noopener" ')}</div>`:'')+form))
}
