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
  const result=document.querySelector('.partner-copilot-result')
  async function ask() {
    const question=copilot.elements.q.value.trim()
    if (!question) return
    result.textContent='Tico está consultando a operação…'
    const controls=document.querySelectorAll('[data-partner-question], [data-partner-copilot] button')
    controls.forEach(control=>{control.disabled=true})
    try {
      const response=await fetch(copilot.dataset.partnerCopilot+'?'+new URLSearchParams({q:question}))
      if (!response.ok||response.redirected) throw new Error()
      const data=await response.json()
      const paragraph=document.createElement('p')
      paragraph.textContent=data.text
      const link=document.createElement('a')
      link.className='button secondary'
      link.textContent=data.label
      link.href=data.url
      result.replaceChildren(paragraph,link)
    } catch {
      result.textContent='A consulta não foi concluída. Tente de novo enquanto estiver conectado.'
    } finally { controls.forEach(control=>{control.disabled=false}) }
  }
  copilot.addEventListener('submit',event=>{event.preventDefault();ask()})
  for (const shortcut of document.querySelectorAll('[data-partner-question]')) {
    shortcut.addEventListener('click',()=>{copilot.elements.q.value=shortcut.dataset.partnerQuestion;ask()})
  }
}
