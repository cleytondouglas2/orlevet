'use strict'

const catalog=document.querySelector('.report-catalog')
if (catalog&&matchMedia('(max-width: 800px)').matches) catalog.open=false

const reportSearch=document.querySelector('[data-report-catalog-search]')
if (reportSearch) {
  reportSearch.hidden=false
  const categories=[...document.querySelectorAll('.report-category')]
  const input=reportSearch.querySelector('input')
  const fold=string=>string.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('pt-BR')
  input.addEventListener('input',()=>{
    const query=fold(input.value.trim())
    for (const category of categories) {
      const found=fold(category.querySelector('h3').textContent).includes(query)
      for (const link of category.querySelectorAll('a')) link.hidden=!found&&!fold(link.textContent).includes(query)
      category.hidden=!category.querySelector('a:not([hidden])')
    }
    document.querySelector('[data-report-catalog-empty]').hidden=categories.some(category=>!category.hidden)
  })
}

const library=document.querySelector('[data-report-library]')
if (library) {
  const key='orlevet-relatorios:'+library.dataset.reportLibrary
  const output=library.querySelector('[data-report-views]')
  const feedback=library.querySelector('[data-report-feedback]')
  const form=library.querySelector('form')
  const filters=document.querySelector('[data-report-filters]')
  const allowed=new Set(['tipo','de','ate','grupo','medida','coluna'])
  let views=[]
  try {
    views=JSON.parse(localStorage.getItem(key)||'[]')
    if (!Array.isArray(views)) views=[]
    library.hidden=false
  } catch { /* Storage may be blocked. */ }

  function render() {
    output.replaceChildren()
    for (const [index,view] of views.entries()) {
      if (typeof view?.name!=='string'||typeof view.query!=='string') continue
      const item=document.createElement('li')
      const link=document.createElement('a')
      link.href='?'+new URLSearchParams(view.query).toString()
      link.textContent=view.name
      const remove=document.createElement('button')
      remove.type='button'
      remove.textContent='Remover'
      remove.setAttribute('aria-label','Remover '+view.name)
      remove.addEventListener('click',()=>persist(views.filter((_,i)=>i!==index),'Visualização removida.'))
      item.append(link,remove)
      output.append(item)
    }
  }
  function persist(next,message) {
    try {
      localStorage.setItem(key,JSON.stringify(next))
      views=next
      feedback.textContent=message
      render()
      return true
    } catch {
      feedback.textContent='O navegador bloqueou o salvamento.'
      return false
    }
  }
  form.addEventListener('submit',event=>{
    event.preventDefault()
    const name=form.elements.nome.value.trim().slice(0,60)
    if (!name) return
    const query=new URLSearchParams([...new FormData(filters)].filter(([field])=>allowed.has(field))).toString()
    const next=[{name,query},...views.filter(item=>item?.name!==name)].slice(0,12)
    if (persist(next,'Visualização salva neste navegador. O texto da busca fica de fora.')) form.reset()
  })
  render()
}

document.querySelector('[data-report-print]')?.addEventListener('click',()=>window.print())
