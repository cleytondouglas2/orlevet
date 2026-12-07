for (const field of document.querySelectorAll('.vet-schedule select[name=schedule]')) {
  const group=field.closest('.vet-schedule')
  function switchMode() {
    for (const part of group.querySelectorAll('[data-vet-plan-fields]')) {
      const enabled=part.dataset.vetPlanFields.split(' ').includes(field.value)
      part.hidden=!enabled
      for (const input of part.querySelectorAll('input,textarea')) {
        input.disabled=!enabled
        input.required=enabled
      }
    }
  }
  field.addEventListener('change',switchMode)
  switchMode()
}

const alertPanel=document.querySelector('[data-vet-alert]')
const badge=document.querySelector('[data-vet-badge]')
function updateBadge(late,soon) {
  if (!badge) return
  const display=badge.querySelector('[data-vet-number]')
  const count=late+soon
  display.hidden=!count
  display.textContent=count>99?'99+':String(count)
  display.classList.toggle('vet-late',late>0)
  const label=count?`Medicações · ${late} atrasada(s) e ${soon} na próxima hora`:'Horários de medicação'
  badge.setAttribute('aria-label',label)
  badge.title=label
}

if (alertPanel) {
  const content=alertPanel.querySelector('[data-vet-alert-content]')
  const status=alertPanel.querySelector('[data-vet-live-status]')
  let pending=false
  function syncBadge() {
    const stats=content.querySelector('[data-vet-late]')
    if (stats) updateBadge(Number(stats.dataset.vetLate),Number(stats.dataset.vetSoon))
  }
  syncBadge()
  async function refresh() {
    if (pending||document.hidden||content.contains(document.activeElement)) return
    pending=true
    try {
      const response=await fetch(alertPanel.dataset.vetAlert,{cache:'no-store',redirect:'error'})
      if (!response.ok) throw new Error('Sem atualização')
      const html=await response.text()
      if (!content.contains(document.activeElement)) {
        content.innerHTML=html
        syncBadge()
      }
      status.textContent=''
    } catch {
      status.textContent='A atualização automática foi interrompida. Recarregue a página para consultar os horários.'
    } finally {
      pending=false
    }
  }
  window.setInterval(refresh,45000)
  document.addEventListener('visibilitychange',refresh)
} else if (badge) {
  async function countAlerts() {
    if (document.hidden) return
    try {
      const response=await fetch(badge.dataset.vetBadge,{cache:'no-store',redirect:'error'})
      if (!response.ok) return
      const {late,soon}=await response.json()
      if (Number.isInteger(late)&&Number.isInteger(soon)) updateBadge(late,soon)
    } catch {
      badge.title='Consultar horários de medicação'
    }
  }
  countAlerts()
  window.setInterval(countAlerts,45000)
  document.addEventListener('visibilitychange',countAlerts)
}
