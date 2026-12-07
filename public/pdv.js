const scanner=document.querySelector('[data-pos-search]')
const grid=document.querySelector('[data-pos-products]')
const checkout=document.querySelector('.pos-checkout')
const currency=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'})

if (scanner && grid) {
  const template=document.querySelector('[data-pos-template]')
  const status=document.querySelector('[data-pos-results-status]')
  let controller, timer
  scanner.addEventListener('input',()=>{
    clearTimeout(timer)
    controller?.abort()
    const request=controller=new AbortController()
    const query=scanner.value.trim()
    timer=setTimeout(async()=>{
      const url=new URL(grid.dataset.url,location.origin)
      url.searchParams.set('q',query)
      try {
        const response=await fetch(url,{signal:request.signal})
        if (!response.ok) throw new Error('Busca indisponível')
        const products=await response.json()
        if (request.signal.aborted) return
        grid.replaceChildren(...products.map(product=>{
          const result=template.content.firstElementChild.cloneNode(true)
          result.value=product.id
          result.querySelector('[data-product-name]').textContent=product.name
          result.querySelector('[data-product-code]').textContent=product.sku+' · '+product.stock+' em estoque'
          result.querySelector('[data-product-price]').textContent=currency.format(product.price/100)
          return result
        }))
        status.textContent=products.length===0?'Nenhum produto com estoque encontrado.':products.length===36?'Exibindo 36 produtos. Digite para refinar a busca.':''
      } catch {
        if (!request.signal.aborted) status.textContent='A busca falhou. Leia um código ou tente digitar novamente.'
      }
    },150)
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

if (scanner || checkout) document.addEventListener('keydown',event=>{
  if (event.key==='F2' && scanner) {
    event.preventDefault()
    scanner.focus()
    scanner.select()
  }
  if (event.key==='F4' && checkout) {
    event.preventDefault()
    checkout.querySelector('[name=tender]').focus()
  }
})
