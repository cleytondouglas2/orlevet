const pixDialog=document.querySelector('[data-pix-dialog]')
const openPix=document.querySelector('[data-pix-open]')
let refreshPix=false
if (pixDialog&&typeof pixDialog.showModal==='function') {
  const closePix=pixDialog.querySelector('[data-pix-close]')
  function showPix() {
    if (refreshPix) {
      location.reload()
      return
    }
    if (!pixDialog.open) pixDialog.showModal()
  }
  pixDialog.removeAttribute('open')
  closePix.hidden=false
  openPix.hidden=false
  openPix.addEventListener('click',showPix)
  closePix.addEventListener('click',()=>pixDialog.close())
  pixDialog.addEventListener('close',()=>openPix.focus({preventScroll:true}))
  showPix()
}

const copyPix=document.querySelector('[data-copy-pix]')
if (copyPix) {
  const field=document.querySelector('[data-pix-code]')
  const preview=document.querySelector('[data-pix-preview]')
  const copyStatus=document.querySelector('[data-pix-copy-status]')
  copyPix.hidden=false
  copyPix.addEventListener('click',async()=>{
    let copied=false
    try {
      await navigator.clipboard.writeText(field.value)
      copied=true
    } catch {
      preview.hidden=true
      field.hidden=false
      field.focus({preventScroll:true})
      field.setSelectionRange(0,field.value.length)
      try {
        copied=document.execCommand('copy')
      } catch {
        // The selected field still allows copying from the browser's native menu.
      }
    }
    if (copied&&!field.hidden) {
      copyPix.focus({preventScroll:true})
      field.hidden=true
      preview.hidden=false
    }
    copyStatus.textContent=copied?'Código Pix copiado.':'Mantenha pressionado o campo selecionado para copiar o código.'
  })
}

const paymentCheck=document.querySelector('[data-pix-check]')
if (paymentCheck) {
  const status=document.querySelector('[data-pix-status]')
  const button=paymentCheck.querySelector('button')
  let checking=false
  let timer
  const schedule=()=>{timer=setTimeout(()=>{ if (!document.hidden) check(); else schedule() },16000)}
  async function check(manual=false) {
    if (checking) return
    clearTimeout(timer)
    checking=true
    button.disabled=true
    if (manual) status.textContent='Verificando pagamento…'
    try {
      const response=await fetch(paymentCheck.action,{
        method:'POST',body:new URLSearchParams(new FormData(paymentCheck)),
        headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)
      })
      if (!response.ok||response.redirected) throw new Error('Consulta indisponível')
      const {result}=await response.json()
      if (['pago','expired','failed','cancelado','pago_cancelado'].includes(result)) {
        location.replace(location.pathname+'?estado='+result+(result==='cancelado'?'#compare-plans':''))
        return
      }
      // Reload once to show a QR or copy code if the provider created it asynchronously.
      if (result==='codigo') {
        if (pixDialog?.open||!openPix||openPix.hidden) { location.reload(); return }
        refreshPix=true
      }
      status.textContent=result==='consulta'?'Consulta indisponível no momento.':'Aguardando pagamento'
    } catch {
      status.textContent='Não foi possível consultar agora. Tente novamente.'
    }
    checking=false
    button.disabled=false
    schedule()
  }
  paymentCheck.addEventListener('submit',event=>{event.preventDefault();check(true)})
  schedule()
}
