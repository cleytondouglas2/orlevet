import { token } from './auth.js'
import { e, icon, csrf, flash, link, layout, chip } from './view.js'

export const money=cents=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100)
export const tenders={
  '01':'Dinheiro','17':'Pix dinâmico','20':'Pix estático','03':'Cartão de crédito','04':'Cartão de débito'
}
export const approved=item=>item.decision==='approved'?item.discount_value:0
export const lineTotal=item=>item.quantity*item.unit_price-approved(item)
const assets={styles:['/assets/pdv.css'],scripts:['/assets/pdv.js']}
const hidden=(name,value)=>`<input type="hidden" name="${name}" value="${e(value)}">`
const actionForm=(ctx,url,action,content,attrs='')=>`<form method="post" action="${e(url)}" ${attrs}>${csrf(ctx)}${hidden('action',action)}${content}</form>`

function salesFrame(ctx,pdvName,content,root,cart) {
  const {user,company}=ctx
  return layout(pdvName,`<a href="#pdv-main" class="skip">Ir para o caixa</a>
    <div class="pos" style="--pos-brand:${e(company.color)}">
      <header class="pos-header"><div class="pos-identity">
        <span class="pos-mark">${company.logo?`<img src="${e(root)}/logo" alt="">`:icon('cart')}</span>
        <div><h1>${e(pdvName)}</h1><p>${e(company.name)}</p></div>
      </div><div class="pos-header-actions">
        <span class="pos-operator">${e(user.name)}</span>
        ${link('Painel de vendas',root+'/vendas','wallet')}
      </div></header>
      <main id="pdv-main" class="pos-wrap">
        ${ctx.demo?'<div class="notice">Modo demonstração · dados fictícios</div>':''}
        ${cart?`<div class="pos-status"><span>Venda #${cart.id}</span>${cart.closed_at?chip('Finalizada','green'):chip('Em andamento','purple')}</div>`:''}
        ${content}
      </main>
    </div>`,assets)
}

export function startPdv(ctx,root,pdvName,open) {
  return salesFrame(ctx,pdvName,`<section class="pos-start">
    <span class="pos-empty-icon">${icon('cart')}</span>
    <h2>${open?'Venda em andamento':'Inicie uma venda'}</h2>
    <p>${open?'Retome os itens já lançados neste caixa.':'Leia o código de barras ou busque um produto para começar.'}</p>
    ${open?link('Retomar venda',root+'/pdv/carrinho/'+open.id,'arrow','primary'):
      actionForm(ctx,root+'/pdv/novo','',`<button class="button primary">${icon('plus')} Iniciar venda</button>`)}
  </section>`,root)
}

function catalogProduct(product) {
  return `<button type="submit" form="pos-product" name="product" value="${product.id}" class="pos-product">
    <span class="pos-product-icon">${icon('box')}</span>
    <span class="pos-product-text"><strong data-product-name>${e(product.name)}</strong>
    <small data-product-code>${e(product.sku)} · ${product.stock} em estoque</small></span>
    <span class="pos-product-end"><b data-product-price>${product.id?money(product.price):''}</b><span class="pos-add-icon">${icon('plus')}</span></span>
  </button>`
}

function catalog(ctx,root,current,products,count) {
  const operation=token()
  const common=hidden('quantity',1)+hidden('operation',operation)
  return `<section class="pos-panel pos-catalog" aria-labelledby="pos-catalog-title">
    <div class="pos-panel-title"><div><h2 id="pos-catalog-title">Produtos</h2><p>Busque por nome, SKU ou código de barras.</p></div>
    <a href="#pos-payment" class="pos-cart-jump">${icon('cart')} Venda · ${count}</a></div>
    ${actionForm(ctx,current,'add',common+`
      <label class="pos-search"><span class="sr-only">Nome, SKU ou código de barras</span>${icon('barcode')}
      <input name="sku" type="search" maxlength="90" required autocomplete="off" autofocus placeholder="Nome, SKU ou código de barras" data-pos-search>
      <kbd>F2</kbd></label>
      <button class="button primary" type="submit">Lançar código</button>`,'class="pos-search-form"')}
    ${actionForm(ctx,current,'add',common,'id="pos-product"')}
    <p class="pos-catalog-status" data-pos-results-status role="status">${products.length?'':'Nenhum produto com estoque disponível.'}</p>
    <div class="pos-products" data-pos-products data-url="${e(root)}/pdv/produtos">${products.map(catalogProduct).join('')}</div>
    <template data-pos-template>${catalogProduct({id:0,name:'',sku:'',stock:0})}</template>
    ${!products.length?link('Abrir estoque',root+'/estoque','box'):''}
  </section>`
}

function line(ctx,current,item,mutable) {
  const locked=item.discount_id && item.decision!=='rejected'
  const status=item.decision==='approved'?chip('Autorizado','green'):
    item.decision==='rejected'?chip('Recusado','rose'):item.discount_id?chip('Em análise','amber'):''
  const controls=mutable?actionForm(ctx,current,'quantity',hidden('item',item.id)+`
    <button type="submit" name="quantity" value="${item.quantity-1}" aria-label="Diminuir quantidade de ${e(item.label)}"
      ${locked||item.quantity<=1?'disabled':''}>${icon('minus')}</button>
    <span aria-label="Quantidade">${item.quantity}</span>
    <button type="submit" name="quantity" value="${item.quantity+1}" aria-label="Aumentar quantidade de ${e(item.label)}"
      ${locked||item.quantity>=item.stock?'disabled':''}>${icon('plus')}</button>`,'class="pos-quantity"'):`<span>${item.quantity} un.</span>`
  const remove=mutable?actionForm(ctx,current,'remove',hidden('item',item.id)+
    `<button class="pos-remove" type="submit" aria-label="Remover ${e(item.label)}" title="Remover item">${icon('trash')}</button>`):''
  const discount=mutable&&!locked?`<details class="pos-discount"><summary>Solicitar desconto</summary>
    ${actionForm(ctx,current,'discount',hidden('item',item.id)+`
      <label class="field"><span>Desconto no item (R$)</span><input name="discount" maxlength="12" inputmode="decimal" required></label>
      <label class="field"><span>Motivo</span><input name="reason" maxlength="180" required></label>
      <button type="submit" class="button secondary">Enviar à retaguarda</button>`,'class="stack"')}</details>`:''
  return `<li class="pos-line"><div class="pos-line-name"><strong>${e(item.label)}</strong>
    <span>${e(item.sku)} · ${money(item.unit_price)} / un.</span></div>
    <div class="pos-line-value"><strong>${money(lineTotal(item))}</strong>${remove}</div>
    <div class="pos-line-options">${controls}${discount}${status}${approved(item)?`<span class="pos-line-discount">−${money(approved(item))}</span>`:''}</div>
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

export function activePdv(ctx,{pdvName,root,cart,items,products,mutable,notice,error}) {
  const current=root+'/pdv/carrinho/'+cart.id
  const total=cart.closed_at?cart.amount:items.reduce((sum,item)=>sum+lineTotal(item),0)
  const gross=items.reduce((sum,item)=>sum+item.quantity*item.unit_price,0)
  const units=items.reduce((sum,item)=>sum+item.quantity,0)
  const pending=items.some(item=>item.discount_id&&!item.decision)
  const receipt=cart.closed_at?`<dl class="pos-totals pos-receipt"><div><dt>Pagamento registrado</dt><dd>${e(tenders[cart.payment_code]||cart.payment)}</dd></div>
    ${cart.cash_received!==null?`<div><dt>Recebido</dt><dd>${money(cart.cash_received)}</dd></div>
    <div><dt>Troco</dt><dd>${money(cart.cash_received-cart.amount)}</dd></div>`:''}</dl>
    <div class="pos-receipt-actions">${actionForm(ctx,root+'/pdv/novo','',`<button class="pos-finish" type="submit">${icon('plus')} Nova venda</button>`)}
    ${ctx.company.role==='owner'&&!ctx.demo?link('Emitir NF-e ou NFC-e',root+'/fiscal/venda/'+cart.id,'file'):''}</div>`:''
  const itemList=`<section class="pos-panel pos-items" aria-labelledby="pos-cart-title"><div class="pos-panel-title">
    <div><h2 id="pos-cart-title">Itens da venda</h2><p>${units} ${units===1?'unidade':'unidades'}</p></div></div>
    ${items.length?`<ul class="pos-lines">${items.map(item=>line(ctx,current,item,mutable)).join('')}</ul>`:
      '<p class="pos-empty-items">Os produtos lançados aparecem aqui.</p>'}
  </section>`
  return salesFrame(ctx,pdvName,flash(error,'bad')+notice+`<div class="pos-grid ${mutable?'':'pos-readonly'}">
    <div class="pos-work">${mutable?catalog(ctx,root,current,products,units):''}${itemList}</div>
    <aside class="pos-payment" id="pos-payment" aria-labelledby="pos-total-title">
      <div class="pos-total-price"><h2 id="pos-total-title">${cart.closed_at?'Total da venda':'Total a pagar'}</h2><strong>${money(total)}</strong></div>
      <dl class="pos-totals"><div><dt>Subtotal</dt><dd>${money(gross)}</dd></div>
      <div><dt>Descontos autorizados</dt><dd>${money(gross-total)}</dd></div></dl>
      ${pending&&mutable?`<p class="pos-pending">Aguardando a retaguarda. <a href="${e(current)}">Atualizar decisão</a></p>`:''}
      ${receipt||(mutable&&items.length?checkout(ctx,current,total,pending):'<p class="pos-checkout-empty">Adicione um produto para registrar o pagamento.</p>')}
    </aside>
  </div>`,root,cart)
}
