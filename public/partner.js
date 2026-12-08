const live=document.querySelector('[data-partner-live]')
let loadingLive=false
async function refreshPartner() {
  if (!live||loadingLive||document.hidden||live.matches(':focus-within')) return
  loadingLive=true
  try {
    const response=await fetch(live.dataset.partnerLive)
    if (response.ok&&!response.redirected) live.innerHTML=await response.text()
  } catch { /* Preserve the last successful snapshot. */ }
  finally { loadingLive=false }
}
if (live) setInterval(refreshPartner,30000)

const copilot=document.querySelector('[data-partner-copilot]')
if (copilot) {
  function ask(question) {
    const text=question.trim()
    if (text) document.dispatchEvent(new CustomEvent('tico:perguntar',{detail:text}))
  }
  copilot.addEventListener('submit',event=>{event.preventDefault();ask(copilot.elements.q.value)})
  for (const shortcut of document.querySelectorAll('[data-partner-question]')) {
    shortcut.addEventListener('click',()=>ask(shortcut.dataset.partnerQuestion))
  }
}
