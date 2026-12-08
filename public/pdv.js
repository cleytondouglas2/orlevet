const scanner=document.querySelector('[data-pos-search]')
const grid=document.querySelector('[data-pos-products]')
const checkout=document.querySelector('.pos-checkout')
const currency=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'})

if (scanner && grid) {
  const templates=Object.fromEntries([...document.querySelectorAll('[data-pos-template]')].map(node=>[node.dataset.posTemplate,node]))
  const status=document.querySelector('[data-pos-results-status]')
  const filters=document.querySelector('[data-pos-filters]')
  let controller, timer, kind=''
  filters.hidden=false
  function queryCatalog() {
    clearTimeout(timer)
    controller?.abort()
    const request=controller=new AbortController()
    const query=scanner.value.trim()
    timer=setTimeout(async()=>{
      const url=new URL(grid.dataset.url,location.origin)
      url.searchParams.set('q',query)
      url.searchParams.set('tipo',kind)
      try {
        const response=await fetch(url,{signal:request.signal})
        if (!response.ok) throw new Error('Busca indisponível')
        const products=await response.json()
        if (request.signal.aborted) return
        grid.replaceChildren(...products.map(product=>{
          const template=templates[product.item_type]||templates.goods
          const result=template.content.firstElementChild.cloneNode(true)
          result.value=product.id
          result.querySelector('[data-product-name]').textContent=product.name
          result.querySelector('[data-product-code]').textContent=product.sku+' · '+(product.item_type==='service'?'Serviço':product.stock+' em estoque')
          result.querySelector('[data-product-price]').textContent=currency.format(product.price/100)
          const fiscal=result.querySelector('[data-product-fiscal]')
          fiscal.textContent=product.fiscalIssue||''
          fiscal.hidden=!product.fiscalIssue
          result.disabled=Boolean(product.fiscalIssue)
          return result
        }))
        status.textContent=products.length===0?'Nenhum item disponível para essa busca.':products.length===36?'Exibindo 36 itens. Digite para refinar a busca.':''
      } catch {
        if (!request.signal.aborted) status.textContent='A busca falhou. Leia um código ou tente digitar novamente.'
      }
    },150)
  }
  scanner.addEventListener('input',queryCatalog)
  for (const button of filters.querySelectorAll('button')) button.addEventListener('click',()=>{
    kind=button.dataset.kind
    for (const option of filters.querySelectorAll('button')) option.setAttribute('aria-pressed',String(option===button))
    queryCatalog()
  })
}

if (checkout) {
  const cashBox=checkout.querySelector('[data-pos-cash]')
  const received=checkout.querySelector('[data-pos-received]')
  const change=checkout.querySelector('[data-pos-change]')
  const total=Number(checkout.dataset.posTotal)
  const updateCash=()=>{
    const tender=checkout.elements.tender.value
    cashBox.hidden=tender!=='01'
    received.setCustomValidity('')
    change.textContent=''
    const value=received.value.trim()
    if (cashBox.hidden || !value) return
    if (!/^\d{1,12}(?:,\d{1,2})?$/.test(value)) {
      received.setCustomValidity('Informe o valor recebido no formato 9,90.')
      return
    }
    const [whole,decimals='']=value.split(',')
    const cents=Number(whole)*100+Number(decimals.padEnd(2,'0'))
    if (cents<total) {
      received.setCustomValidity('O valor recebido precisa cobrir o total.')
      change.textContent='Faltam '+currency.format((total-cents)/100)
    } else change.textContent='Troco '+currency.format((cents-total)/100)
  }
  checkout.addEventListener('change',updateCash)
  received.addEventListener('input',updateCash)
  updateCash()
}

const cancel=document.querySelector('[data-pos-cancel]')
const historyLink=document.querySelector('[data-pos-history]')
const drawerLink=document.querySelector('[data-pos-drawer]')
const focusSearch=()=>{ scanner.focus(); scanner.select() }
const focusCheckout=()=>checkout?.querySelector('[name=tender]').focus()
document.querySelector('[data-action-focus=search]')?.addEventListener('click',event=>{
  if (scanner) { event.preventDefault(); focusSearch() }
})
document.querySelector('[data-action-focus=payment]')?.addEventListener('click',()=>{ focusCheckout() })
if (scanner || checkout) document.addEventListener('keydown',event=>{
  if (event.altKey||event.ctrlKey||event.metaKey||event.shiftKey) return
  if (event.key==='F2' && scanner) {
    event.preventDefault()
    focusSearch()
  }
  if (event.key==='F3' && cancel) {
    event.preventDefault()
    cancel.open=true
    cancel.querySelector('summary').focus()
  }
  if (event.key==='Escape' && cancel?.open) {
    cancel.open=false
    cancel.querySelector('summary').focus()
  }
  if (event.key==='F4' && checkout) {
    event.preventDefault()
    focusCheckout()
  }
  if (event.key==='F8' && historyLink) {
    event.preventDefault()
    location.assign(historyLink.href)
  }
  if (event.key==='F7' && drawerLink) {
    event.preventDefault()
    location.assign(drawerLink.href)
  }
})

const clock=document.querySelector('[data-pos-clock]')
if (clock) {
  const format=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit',second:'2-digit'})
  const tick=()=>{
    const now=new Date()
    clock.dateTime=now.toISOString()
    clock.textContent=format.format(now)
  }
  tick()
  setInterval(tick,1000)
}

const approval=document.querySelector('[data-pos-pending]')
if (approval) {
  const watch=setInterval(async()=>{
    if (document.hidden) return
    try {
      const response=await fetch(approval.dataset.posPending,{signal:AbortSignal.timeout(5000),redirect:'error'})
      if (!response.ok || (await response.json()).pending) return
      clearInterval(watch)
      const active=document.activeElement
      const editing=active===scanner?Boolean(scanner.value):active?.matches('input, textarea, select')
      if (!editing && !checkout?.elements.tender.value) location.reload()
      else approval.querySelector('a').textContent='Decisão disponível. Atualizar venda.'
    } catch { /* The manual refresh stays available. */ }
  },8000)
}

const sefazButton=document.querySelector('[data-pos-sefaz]')
if (sefazButton) {
  const result=document.querySelector('[data-pos-sefaz-status]')
  sefazButton.addEventListener('click',async()=>{
    sefazButton.disabled=true
    result.textContent='Consultando os serviços de produção da SEFAZ…'
    try {
      const response=await fetch(sefazButton.dataset.posSefaz,{signal:AbortSignal.timeout(12000),redirect:'error'})
      if (!response.ok) throw new Error()
      const data=await response.json()
      const labels={operating:'Operando',unavailable:'Indisponível',unknown:'Sem confirmação'}
      result.textContent=data.message||data.uf+' · '+data.results.map(row=>
        (row.model==='nfce'?'NFC-e':'NF-e')+': '+labels[row.state]+(row.code?' ('+row.code+')':'')).join(' · ')
    } catch { result.textContent='Não foi possível confirmar a disponibilidade da SEFAZ.' }
    finally { sefazButton.disabled=false }
  })
}
