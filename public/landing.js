'use strict'

const explorer=document.querySelector('[data-sector-explorer]')
if (explorer) {
  const list=explorer.querySelector('.sector-tabs')
  const tabs=[...list.querySelectorAll('[data-market-tab]')]
  const panels=[...explorer.querySelectorAll('[data-market-panel]')]
  const select=(index,focus=false)=>{
    tabs.forEach((tab,i)=>{
      const active=i===index
      tab.tabIndex=active?0:-1
      tab.setAttribute('aria-selected',String(active))
      panels[i].hidden=!active
    })
    if (focus) tabs[index].focus()
  }
  list.setAttribute('role','tablist')
  tabs.forEach((tab,i)=>{
    tab.id='tab-'+panels[i].id
    tab.setAttribute('role','tab')
    tab.setAttribute('aria-controls',panels[i].id)
    panels[i].setAttribute('role','tabpanel')
    panels[i].setAttribute('aria-labelledby',tab.id)
    tab.addEventListener('click',event=>{
      event.preventDefault()
      select(i)
    })
    tab.addEventListener('keydown',event=>{
      const next={ArrowLeft:(i+tabs.length-1)%tabs.length,ArrowRight:(i+1)%tabs.length,Home:0,End:tabs.length-1}[event.key]
      if (next===undefined) return
      event.preventDefault()
      select(next,true)
    })
  })
  select(Math.max(0,panels.findIndex(panel=>'#'+panel.id===location.hash)))
}

const tico=document.querySelector('[data-market-tico]')
if (tico&&document.querySelector('[data-tico-open]')) {
  tico.hidden=false
  tico.addEventListener('click',event=>{
    const trigger=event.target.closest('button')
    if (trigger?.dataset.ticoQuestion) {
      document.dispatchEvent(new CustomEvent('tico:perguntar',{detail:trigger.dataset.ticoQuestion}))
    } else if (trigger?.hasAttribute('data-market-tico-open')) {
      const launcher=document.querySelector('[data-tico-open]')
      if (launcher.getAttribute('aria-expanded')!=='true') launcher.click()
      else document.getElementById('tico-question')?.focus()
    }
  })
}
