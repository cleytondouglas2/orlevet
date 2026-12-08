import { token } from './auth.js'
import { e, icon, csrf, flash, link, layout, chip } from './view.js'
import { ticoContext } from './tico.js'
import { sectorStyles } from './sector-design.js'

export const money=cents=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100)
export const tenders={
  '01':'Dinheiro','17':'Pix dinâmico','20':'Pix estático','03':'Cartão de crédito','04':'Cartão de débito'
}
export const approved=item=>item.decision==='approved'?item.discount_value:0
export const lineTotal=item=>item.quantity*item.unit_price-approved(item)
const assets={styles:['/assets/pdv.css?v=5',sectorStyles],scripts:['/assets/pdv.js?v=4']}
const hidden=(name,value)=>`<input type="hidden" name="${name}" value="${e(value)}">`
const actionForm=(ctx,url,action,content,attrs='')=>`<form method="post" action="${e(url)}" ${attrs}>${csrf(ctx)}${hidden('action',action)}${content}</form>`

function salesFrame(ctx,pdvName,content,root,cart) {
  const {user,company}=ctx
  return layout(pdvName,`<a href="#pdv-main" class="skip">Ir para o caixa</a>
    <div class="pos" data-sector="retail" style="--pos-brand:${e(company.color)}">
      <header class="pos-header"><div class="pos-identity">
        <span class="pos-mark">${company.logo?`<img src="${e(root)}/logo" alt="">`:icon('cart')}</span>
        <div><h1>${e(pdvName)}</h1><p>${e(company.name)}</p></div>
      </div><div class="pos-header-actions">
        <div class="pos-operator"><span>${e(user.name)}</span><time data-pos-clock></time></div>
        ${link('Central da empresa',root,'grid')}
      </div></header>
      <main id="pdv-main" class="pos-wrap">
        ${ctx.demo?'<div class="notice">Modo demonstração · dados fictícios</div>':''}
        ${cart?`<div class="pos-status"><span>Venda #${cart.id}</span>${cart.cancelled_at?chip('Cancelada','rose'):cart.closed_at?chip('Finalizada','green'):chip('Em andamento','purple')}</div>`:''}
        ${!ctx.demo?`<div class="pos-sefaz">
          <button type="button" class="button secondary" data-pos-sefaz="${e(root)}/pdv/status-sefaz">${icon('activity')} Consultar SEFAZ</button>
          <p data-pos-sefaz-status role="status"></p></div>`:''}
        ${content}
      </main>
    </div>`,{...assets,assistant:ticoContext(ctx)})
}

export function startPdv(ctx,root,pdvName,open,error,drawer,extra='') {
  const state=drawer?chip('Caixa #'+drawer.id+' aberto','green'):chip('Caixa fechado','amber')
  return salesFrame(ctx,pdvName,flash(error,'bad')+`<section class="pos-launch">
    <div class="pos-launch-copy"><span class="pos-launch-mark">${icon(drawer?'cart':'shield')}</span><div>${state}
      <h2>${drawer?(open?'Venda em andamento':'Frente de caixa'):'Abra o caixa para vender'}</h2>
      <p>${drawer?'Produtos, serviços e cobranças de atendimentos.':'A abertura deve ser feita por um operador autorizado ou pelo administrador da empresa.'}</p>
    </div></div>
    <div class="pos-launch-grid">
      ${drawer?`<div class="pos-launch-tile tile-sale">${icon('cart')}<strong>${open?'Retomar venda':'Nova venda'}</strong>
        ${open?link('Abrir carrinho',root+'/pdv/carrinho/'+open.id,'arrow','primary'):
          actionForm(ctx,root+'/pdv/novo','',`<button class="button primary">${icon('plus')} Iniciar venda</button>`)}</div>`:''}
      <div class="pos-launch-tile tile-cash">${icon('shield')}<strong>Controle de caixa</strong>
        ${link(drawer?'Conferir ou fechar caixa':'Ver abertura do caixa',root+'/pdv/caixa','arrow','primary')}</div>
      <div class="pos-launch-tile tile-history">${icon('wallet')}<strong>Histórico de vendas</strong>
        ${link('Consultar vendas',root+'/vendas','arrow')}</div>
      ${drawer?`<div class="pos-launch-tile tile-clinic">${icon('calendar')}<strong>Atendimentos</strong>
        ${link('Cobrar atendimento',root+'/agenda?cobrancas=1','arrow')}</div>`:''}
    </div>
  </section>`+extra,root)
}

function catalogProduct(product) {
  return `<button type="submit" form="pos-product" name="product" value="${product.id}" class="pos-product${product.item_type==='service'?' pos-service':''}"${product.fiscalIssue?' disabled':''}>
    <span class="pos-product-icon">${icon(product.item_type==='service'?'activity':'box')}</span>
    <span class="pos-product-text"><strong data-product-name>${e(product.name)}</strong>
    <small data-product-code>${e(product.sku)} · ${product.item_type==='service'?'Serviço':product.stock+' em estoque'}</small></span>
    <small data-product-fiscal class="pos-fiscal-block"${product.fiscalIssue?'':' hidden'}>${e(product.fiscalIssue)}</small>
    <span class="pos-product-end"><b data-product-price>${product.id?money(product.price):''}</b><span class="pos-add-icon">${icon('plus')}</span></span>
  </button>`
}

function catalog(ctx,root,current,products,count) {
  const operation=token()
  const common=hidden('quantity',1)+hidden('operation',operation)
  return `<section class="pos-panel pos-catalog" aria-labelledby="pos-catalog-title">
    <div class="pos-panel-title"><div><h2 id="pos-catalog-title">Catálogo</h2><p>Mercadorias e serviços disponíveis para venda.</p></div>
    <a href="#pos-payment" class="pos-cart-jump">${icon('cart')} Venda · ${count}</a></div>
    ${actionForm(ctx,current,'add',common+`
      <label class="pos-search"><span class="sr-only">Nome, SKU ou código de barras</span>${icon('barcode')}
      <input name="sku" type="search" maxlength="90" required autocomplete="off" autofocus placeholder="Nome, SKU ou código de barras" data-pos-search>
      <kbd>F2</kbd></label>
      <button class="button primary" type="submit">Lançar código</button>`,'class="pos-search-form"')}
    ${actionForm(ctx,current,'add',common,'id="pos-product"')}
    <div class="pos-filters" aria-label="Filtrar catálogo" data-pos-filters hidden>
      <button type="button" data-kind="" aria-pressed="true">Tudo</button><button type="button" data-kind="goods" aria-pressed="false">Mercadorias</button>
      <button type="button" data-kind="service" aria-pressed="false">Serviços</button></div>
    <p class="pos-catalog-status" data-pos-results-status role="status">${products.length?'':'Nenhum item disponível.'}</p>
    <div class="pos-products" data-pos-products data-url="${e(root)}/pdv/produtos">${products.map(catalogProduct).join('')}</div>
    ${['goods','service'].map(kind=>`<template data-pos-template="${kind}">${catalogProduct({id:0,name:'',sku:'',stock:0,item_type:kind})}</template>`).join('')}
    ${!products.length?link('Abrir estoque',root+'/estoque','box'):''}
  </section>`
}

function line(ctx,current,item,mutable,pickup) {
  const locked=item.discount_id && item.decision!=='rejected'
  const status=item.decision==='approved'?chip('Autorizado','green'):
    item.decision==='rejected'?chip('Recusado','rose'):item.discount_id?chip('Em análise','amber'):''
  const controls=mutable&&!pickup?actionForm(ctx,current,'quantity',hidden('item',item.id)+`
    <button type="submit" name="quantity" value="${item.quantity-1}" aria-label="Diminuir quantidade de ${e(item.label)}"
      ${locked||item.quantity<=1?'disabled':''}>${icon('minus')}</button>
    <span aria-label="Quantidade">${item.quantity}</span>
    <button type="submit" name="quantity" value="${item.quantity+1}" aria-label="Aumentar quantidade de ${e(item.label)}"
      ${locked||item.quantity>=(item.item_type==='goods'?item.stock:100000)?'disabled':''}>${icon('plus')}</button>`,'class="pos-quantity"'):`<span>${item.quantity} un.</span>`
  const remove=mutable&&!pickup?actionForm(ctx,current,'remove',hidden('item',item.id)+
    `<button class="pos-remove" type="submit" aria-label="Remover ${e(item.label)}" title="Remover item">${icon('trash')}</button>`):''
  const discount=mutable&&!locked?`<details class="pos-discount"><summary>Solicitar desconto</summary>
    ${actionForm(ctx,current,'discount',hidden('item',item.id)+`
      <label class="field"><span>Desconto no item (R$)</span><input name="discount" maxlength="12" inputmode="decimal" required></label>
      <label class="field"><span>Motivo</span><input name="reason" maxlength="180" required></label>
      <button type="submit" class="button secondary">Enviar à retaguarda</button>`,'class="stack"')}</details>`:''
  return `<li class="pos-line"><div class="pos-line-name"><strong>${e(item.label)}</strong>
    <span>${e(item.sku)} · ${item.item_type==='service'?'Serviço · ':''}${money(item.unit_price)} / un.</span></div>
    <div class="pos-line-value"><strong>${money(lineTotal(item))}</strong>${remove}</div>
    <div class="pos-line-options">${controls}${discount}${status}${item.fiscalIssue?chip('Fiscal pendente','amber'):''}${approved(item)?`<span class="pos-line-discount">−${money(approved(item))}</span>`:''}</div>
  </li>`
}

function checkout(ctx,current,total,pending) {
  return actionForm(ctx,current,'close',`
    <fieldset class="pos-tenders"><legend>Pagamento recebido</legend>
      ${['01','17','20','03','04'].map(code=>`<label><input type="radio" name="tender" value="${code}" required>
        <span>${icon(code==='01'?'wallet':code==='17'||code==='20'?'barcode':'credit')}${e(tenders[code])}</span></label>`).join('')}
    </fieldset>
    <div class="pos-cash" data-pos-cash><label class="field"><span>Valor recebido em dinheiro (R$)</span>
      <input name="cash_received" maxlength="15" inputmode="decimal" placeholder="Opcional" data-pos-received></label>
      <p data-pos-change aria-live="polite"></p>
    </div>
    <button type="submit" class="pos-finish" ${pending?'disabled':''}>${icon('check')} Finalizar venda</button>
  `,'class="pos-checkout" data-pos-total="'+total+'"')
}

export function activePdv(ctx,{pdvName,root,cart,items,products,mutable,restricted,notice,error,appointment,pickup,suggested,drawer,fixedService}) {
  const current=root+'/pdv/carrinho/'+cart.id
  const total=cart.closed_at?cart.amount:items.reduce((sum,item)=>sum+lineTotal(item),0)
  const gross=items.reduce((sum,item)=>sum+item.quantity*item.unit_price,0)
  const units=items.reduce((sum,item)=>sum+item.quantity,0)
  const pending=items.some(item=>item.discount_id&&!item.decision)
  const mixed=items.some(item=>item.item_type==='service')&&items.some(item=>item.item_type==='goods')
  const receipt=cart.closed_at?`<dl class="pos-totals pos-receipt"><div><dt>Pagamento registrado</dt><dd>${e(tenders[cart.payment_code]||cart.payment)}</dd></div>
    ${cart.cash_received!==null?`<div><dt>Recebido</dt><dd>${money(cart.cash_received)}</dd></div>
    <div><dt>Troco</dt><dd>${money(cart.cash_received-cart.amount)}</dd></div>`:''}</dl>
    <div class="pos-receipt-actions">${actionForm(ctx,root+'/pdv/novo','',`<button class="pos-finish" type="submit">${icon('plus')} Nova venda</button>`)}
    ${ctx.company.role==='owner'&&!ctx.demo?link(items.some(i=>i.item_type==='service')?'Documentos da venda':'Emitir NF-e ou NFC-e',root+'/fiscal/venda/'+cart.id,'file'):''}</div>`:
    cart.cancelled_at?`<p class="pos-checkout-empty">Venda cancelada antes do pagamento.</p>
      ${actionForm(ctx,root+'/pdv/novo','',`<button class="pos-finish" type="submit">${icon('plus')} Nova venda</button>`)}`:''
  const itemList=`<section class="pos-panel pos-items" aria-labelledby="pos-cart-title"><div class="pos-panel-title">
    <div><h2 id="pos-cart-title">Itens da venda</h2><p>${units} ${units===1?'unidade':'unidades'}</p></div></div>
    ${items.length?`<ul class="pos-lines">${items.map(item=>line(ctx,current,item,mutable&&!fixedService,pickup)).join('')}</ul>`:
      '<p class="pos-empty-items">Os itens lançados aparecem aqui.</p>'}
  </section>`
  const shortcuts=mutable?`<nav class="pos-shortcuts" aria-label="Atalhos do caixa">
    ${pickup||fixedService?'':`<a class="pos-key pos-key-search" href="#pos-catalog-title" data-action-focus="search"><kbd>F2</kbd><span>Buscar item</span>${icon('search')}</a>`}
    <details class="pos-key-cancel" data-pos-cancel><summary class="pos-key"><kbd>F3</kbd><span>Cancelar venda</span>${icon('x')}</summary>
      <div class="pos-cancel-panel"><strong>Cancelar a venda #${cart.id}?</strong><p>${pickup?'O pedido volta para a fila de retirada.':'A venda fica no histórico como cancelada.'}</p>
      ${actionForm(ctx,current,'cancel','<button class="button pos-confirm-cancel" type="submit">Confirmar cancelamento</button>')}</div></details>
    <a class="pos-key pos-key-pay" href="#pos-payment" data-action-focus="payment"><kbd>F4</kbd><span>Receber</span>${icon('credit')}</a>
    <a class="pos-key pos-key-drawer" href="${root}/pdv/caixa" data-pos-drawer><kbd>F7</kbd><span>Meu caixa</span>${icon('shield')}</a>
    <a class="pos-key pos-key-history" href="${root}/vendas" data-pos-history><kbd>F8</kbd><span>Vendas</span>${icon('wallet')}</a>
    </nav>`:''
  const charge=fixedService?`<div class="pos-appointment"><span class="pos-product-icon">${icon('paw')}</span><div><strong>${e(fixedService.pet)} · ${e(fixedService.title)}</strong><p>Valores registrados no atendimento.</p></div></div>`:pickup?`<div class="pos-appointment"><span class="pos-product-icon">${icon('box')}</span><div><strong>Pedido #${pickup.id} · ${e(pickup.tutor)}</strong><p>Retirada no estabelecimento</p></div>
    ${link('Fila de pedidos',root+'/pedidos','arrow')}</div>`:appointment?`<div class="pos-appointment"><span class="pos-product-icon">${icon('paw')}</span><div><strong>${e(appointment.pet)} · ${e(appointment.service)}</strong>
    <p>Atendimento de ${e(appointment.starts_at.slice(0,10).split('-').reverse().join('/'))} às ${e(appointment.starts_at.slice(11,16))}</p></div>
    ${suggested&&!items.some(item=>item.item_type==='service')?`<button type="submit" class="button secondary" form="pos-product" name="product" value="${suggested.id}">
      ${icon('plus')} Lançar ${e(suggested.name)}</button>`:''}</div>`:''
  const restrictedCharge=restricted?`<section class="pos-panel">
    <p>O atendimento vinculado a esta venda está fora do plano atual.</p>
    ${actionForm(ctx,current,'cancel','<button class="button secondary" type="submit">Cancelar venda</button>')}
    </section>`:''
  const cashStatus=drawer?`<div class="pos-drawer-state">${chip('Caixa #'+drawer.id+' aberto','green')}<a href="${root}/pdv/caixa">Abertura e fechamento ${icon('arrow')}</a></div>`:''
  return salesFrame(ctx,pdvName,cashStatus+shortcuts+flash(error,'bad')+notice+charge+restrictedCharge+`<div class="pos-grid ${mutable&&!pickup&&!fixedService?'':'pos-readonly'}">
    ${mutable&&!pickup&&!fixedService?catalog(ctx,root,current,products,units):''}
    <div class="pos-work">${itemList}
    <aside class="pos-payment" id="pos-payment" aria-labelledby="pos-total-title">
      <div class="pos-total-price"><h2 id="pos-total-title">${cart.cancelled_at?'Total cancelado':cart.closed_at?'Total da venda':'Total a pagar'}</h2><strong>${money(total)}</strong></div>
      <dl class="pos-totals"><div><dt>Subtotal</dt><dd>${money(gross)}</dd></div>
      <div><dt>Descontos autorizados</dt><dd>${money(gross-total)}</dd></div></dl>
      ${pending&&mutable?`<p class="pos-pending" data-pos-pending="${e(current)}/estado">Aguardando a retaguarda. <a href="${e(current)}">Atualizar decisão</a></p>`:''}
      ${mixed&&mutable?'<p class="pos-pending">Para emitir NF-e ou NFC-e pela Orlevet, lance as mercadorias em uma venda separada.</p>':''}
      ${mutable&&appointment&&!items.some(item=>item.item_type==='service')?'<p class="pos-pending">Lance o serviço prestado para cobrar o atendimento.</p>':''}
      ${receipt||(mutable&&items.length?checkout(ctx,current,total,pending||items.some(item=>item.fiscalIssue)||(appointment&&!items.some(item=>item.item_type==='service'))):'<p class="pos-checkout-empty">Adicione um item para registrar o pagamento.</p>')}
    </aside></div>
  </div>`,root,cart)
}
