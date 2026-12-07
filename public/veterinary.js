const patientTabs=document.querySelector('.vet-patient-tabs')
if (patientTabs) {
  const url=new URL(window.location.href)
  const previousTab=url.hash.slice(1)
  if (!url.searchParams.has('aba')&&Array.from(patientTabs.querySelectorAll('[data-patient-tab]')).some(link=>link.dataset.patientTab===previousTab)) {
    url.searchParams.set('aba',previousTab)
    url.hash='abas-ficha'
    window.location.replace(url)
  }
}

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
const overviewLate=document.querySelector('[data-vet-overview-late]')
const overviewSoon=document.querySelector('[data-vet-overview-soon]')
const numberFormat=new Intl.NumberFormat('pt-BR')
function updateBadge(late,soon) {
  if (overviewLate) overviewLate.textContent=numberFormat.format(late)
  if (overviewSoon) overviewSoon.textContent=soon?numberFormat.format(soon)+' na próxima hora':'Ver horários'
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

const certificateInput=document.querySelector('[data-vaccine-certificate]')
if (certificateInput) {
  const form=certificateInput.form
  const encoded=form.querySelector('[data-vaccine-b64]')
  const status=form.querySelector('[data-vaccine-status]')
  const submit=form.querySelector('[data-vaccine-sign]')
  let version=0
  certificateInput.addEventListener('change',()=>{
    const current=++version
    const file=certificateInput.files[0]
    encoded.value=''
    submit.disabled=true
    if (!file) {
      status.textContent=''
      return
    }
    if (file.size>256*1024||!/\.(pfx|p12)$/i.test(file.name)) {
      status.textContent='Selecione um PFX ou P12 de até 256 KB.'
      return
    }
    const reader=new FileReader()
    reader.onload=()=>{
      if (current!==version) return
      encoded.value=String(reader.result).split(',')[1]||''
      submit.disabled=!encoded.value
      status.textContent=encoded.value?'Certificado selecionado.':'Não foi possível ler o certificado.'
    }
    reader.onerror=()=>{
      if (current===version) status.textContent='Não foi possível ler o certificado.'
    }
    reader.readAsDataURL(file)
  })
}
