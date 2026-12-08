const copyPix=document.querySelector('[data-copy-pix]')
if (copyPix&&navigator.clipboard) {
  copyPix.hidden=false
  copyPix.addEventListener('click',async()=>{
    const field=document.querySelector('[data-pix-code]')
    try {
      await navigator.clipboard.writeText(field.value)
      copyPix.textContent='Código copiado'
    } catch {
      field.focus()
      field.select()
    }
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
    if (manual) status.textContent='Consultando a ArgusPay…'
    try {
      const response=await fetch(paymentCheck.action,{
        method:'POST',body:new URLSearchParams(new FormData(paymentCheck)),
        headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000)
      })
      if (!response.ok||response.redirected) throw new Error('Consulta indisponível')
      const {result}=await response.json()
      if (['pago','expired','failed'].includes(result)) {
        location.replace(location.pathname+'?estado='+result)
        return
      }
      // Reload once to show a QR or copy code if the provider created it asynchronously.
      if (result==='codigo') { location.reload(); return }
      status.textContent=result==='consulta'?'Consulta indisponível no momento.':'Aguardando confirmação da ArgusPay.'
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
