const operationPanel=document.querySelector('[data-ops-url]')
if (operationPanel) {
  const indicator=operationPanel.querySelector('[data-ops-updated]')
  let refreshing=false
  async function refresh() {
    if (document.hidden||refreshing) return
    refreshing=true
    try {
      const response=await fetch(operationPanel.dataset.opsUrl,{signal:AbortSignal.timeout(10000),redirect:'error'})
      if (!response.ok) throw new Error('Operação indisponível')
      const status=await response.json()
      if (operationPanel.dataset.opsDay!==status.today) {
        location.reload()
        return
      }
      for (const node of operationPanel.querySelectorAll('[data-ops-value]')) {
        const value=status.values[node.dataset.opsValue]
        if (value!==undefined) node.textContent=value
      }
      indicator.textContent='Atualizado às '+status.at
      delete indicator.parentElement.dataset.offline
    } catch {
      indicator.textContent='Sem atualização ao vivo'
      indicator.parentElement.dataset.offline=''
    } finally {
      refreshing=false
    }
  }
  setInterval(refresh,45000)
  document.addEventListener('visibilitychange',refresh)
}
