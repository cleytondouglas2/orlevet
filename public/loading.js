(() => {
  const overlay=document.querySelector('[data-navigation-loader]')
  if (!overlay) return
  let pending
  let resetTimer
  const reset=()=>{
    clearTimeout(pending)
    clearTimeout(resetTimer)
    overlay.hidden=true
  }
  const arm=event=>{
    queueMicrotask(()=>{
      if (event.defaultPrevented) return
      reset()
      pending=setTimeout(()=>{
        overlay.hidden=false
        resetTimer=setTimeout(reset,30000)
      },340)
    })
  }
  document.addEventListener('click',event=>{
    if (event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey) return
    const anchor=event.target.closest('a[href]')
    if (!anchor||anchor.hasAttribute('download')||(anchor.target&&anchor.target!=='_self')||
        anchor.getAttribute('href').startsWith('#')||anchor.href.startsWith('javascript:')) return
    const url=new URL(anchor.href)
    if (url.origin!==location.origin||url.href===location.href||(/\.(pdf|xml)$/i.test(url.pathname))) return
    if (url.pathname===location.pathname&&url.search===location.search&&url.hash) return
    arm(event)
  })
  document.addEventListener('submit',event=>{
    if (event.target.method==='dialog'||(event.target.target&&event.target.target!=='_self')) return
    if (new URL(event.submitter?.formAction&&event.submitter.hasAttribute('formaction')?
        event.submitter.formAction:event.target.action).origin!==location.origin) return
    arm(event)
  })
  addEventListener('pageshow',reset)
  addEventListener('pagehide',reset)
  addEventListener('keydown',event=>{if (event.key==='Escape') reset()})
})()
