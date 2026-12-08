for (const form of document.querySelectorAll('[data-team-function]')) {
  const select=form.elements.namedItem(form.dataset.teamFunction)
  const group=form.querySelector('[data-team-crmv]')
  if (!select||!group) continue
  const crmv=group.querySelector('input')
  const label=group.querySelector('span')
  function update() {
    const show=select.value==='veterinary'||select.value==='owner'
    group.hidden=!show
    crmv.disabled=!show
    const required=select.value==='veterinary'&&form.dataset.teamFunction==='role'
    crmv.required=required
    label.textContent=required?'CRMV · UF e número':'CRMV · UF e número (opcional)'
  }
  select.addEventListener('change',update)
  update()
}
