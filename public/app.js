const root = document.documentElement
if (localStorage.getItem('orlevet-theme') === 'dark') root.dataset.theme = 'dark'
document.querySelector('.theme-toggle')?.addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'
  localStorage.setItem('orlevet-theme', root.dataset.theme)
})
const workspace = document.querySelector('.workspace')
const toggle = document.querySelector('.nav-toggle')
toggle?.addEventListener('click', () => {
  const mobile = matchMedia('(max-width: 760px)').matches
  const isOpen = workspace.classList.toggle(mobile ? 'menu-open' : 'collapsed')
  toggle.setAttribute('aria-expanded', String(mobile ? isOpen : !isOpen))
})
const search = document.querySelector('#quick-search')
const input = document.querySelector('#quick-input')
const results = document.querySelector('#quick-results')
const pages = [...document.querySelectorAll('.sidebar nav a')]
function filterPages() {
  const normalize = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const value = normalize(input.value.trim())
  const matching = pages.filter(page => normalize(page.textContent).includes(value))
  results.replaceChildren(...matching.map(page => {
    const link = document.createElement('a')
    link.href = page.href
    link.textContent = page.textContent.trim()
    return link
  }))
  if (!matching.length) results.textContent = 'Nenhuma página encontrada.'
}
function openSearch() {
  if (!search || search.open) return
  search.showModal()
  filterPages()
  input.focus()
}
document.querySelector('[data-search]')?.addEventListener('click', openSearch)
input?.addEventListener('input', filterPages)
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && search) {
    event.preventDefault()
    openSearch()
  }
})
const logoFile = document.querySelector('#logo-file')
const logoData = document.querySelector('#logo-data')
const logoPreview = document.querySelector('#logo-preview')
logoFile?.addEventListener('change', async () => {
  const form = logoFile.form
  const submit = form.querySelector('button')
  const file = logoFile.files[0]
  logoData.value = ''
  logoFile.setCustomValidity('')
  if (!file) return
  submit.disabled = true
  try {
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      throw new Error('Selecione PNG, JPEG ou WebP de até 5 MB.')
    }
    const image = await createImageBitmap(file)
    if (logoFile.files[0] !== file) { image.close(); return }
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 384 / Math.max(image.width, image.height))
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    image.close()
    logoData.value = canvas.toDataURL('image/png')
    const preview = new Image()
    preview.src = logoData.value
    preview.alt = 'Prévia da logomarca'
    logoPreview.replaceChildren(preview)
    const remove = form.querySelector('[name="remove_logo"]')
    if (remove) remove.checked = false
  } catch (error) {
    logoFile.setCustomValidity(error.message || 'Não foi possível abrir a imagem.')
    logoFile.reportValidity()
  } finally {
    if (logoFile.files[0] === file) submit.disabled = false
  }
})
if ('serviceWorker' in navigator && document.querySelector('link[rel="manifest"]')) {
  navigator.serviceWorker.register('/sw.js').catch(()=>{})
}

const fiscalCertificate = document.querySelector('[data-fiscal-certificate]')
if (fiscalCertificate) {
  const form = fiscalCertificate.form
  let reading = false
  let revision = 0
  form.addEventListener('submit', event => {
    if (reading) event.preventDefault()
  })
  fiscalCertificate.addEventListener('change', () => {
    const edit = ++revision
    const file = fiscalCertificate.files[0]
    const target = form.querySelector('[data-fiscal-certificate-data]')
    const submit = form.querySelector('button[type="submit"], button:not([type])')
    target.value = ''
    fiscalCertificate.setCustomValidity('')
    reading = false
    if (submit) submit.disabled = false
    if (!file) return
    if (file.size > 250000 || !/\.(pfx|p12)$/i.test(file.name)) {
      fiscalCertificate.setCustomValidity('Selecione um arquivo .pfx ou .p12 de até 250 KB.')
      fiscalCertificate.reportValidity()
      return
    }
    reading = true
    if (submit) submit.disabled = true
    const reader = new FileReader()
    reader.addEventListener('loadend', () => {
      if (edit !== revision) return
      reading = false
      if (submit) submit.disabled = false
      if (reader.error || typeof reader.result !== 'string') {
        fiscalCertificate.setCustomValidity('O certificado não pôde ser lido.')
        return
      }
      target.value = reader.result.split(',')[1] || ''
    })
    reader.readAsDataURL(file)
  })
}
