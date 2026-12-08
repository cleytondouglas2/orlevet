const editor=document.querySelector('.docs-editor')
const progress=document.querySelector('[data-doc-progress]')
function updateDocumentProgress() {
  if (!editor||!progress) return
  const meter=progress.querySelector('progress')
  const label=progress.querySelector('[data-doc-progress-label]')
  const fields=Array.from(editor.querySelectorAll('[required]:not(:disabled)'))
  const filled=fields.filter(field=>field.value.trim()).length
  meter.max=fields.length
  meter.value=filled
  const text=filled+' de '+fields.length+' campos obrigatórios preenchidos'
  if (label.textContent!==text) label.textContent=text
}

if (editor&&progress) {
  progress.hidden=false
  editor.addEventListener('input',updateDocumentProgress)
  editor.addEventListener('change',updateDocumentProgress)
  addEventListener('pageshow',updateDocumentProgress)
  updateDocumentProgress()
}

const list=document.querySelector('[data-rx-items]')
if (list) {
  const add=document.querySelector('[data-rx-add]')
  const template=document.querySelector('[data-rx-template]')
  const max=Number(list.dataset.rxMax)
  function update() {
    const rows=list.querySelectorAll('[data-rx-item]')
    rows.forEach((item,index)=>{
      item.querySelector('[data-rx-number]').textContent='Medicamento '+(index+1)
      item.querySelector('[data-rx-remove]').hidden=rows.length===1
    })
    add.hidden=rows.length>=max
    updateDocumentProgress()
  }
  add.addEventListener('click',()=>{
    if (list.children.length>=max) return
    const item=template.content.cloneNode(true).firstElementChild
    list.append(item)
    update()
    item.querySelector('input').focus()
  })
  list.addEventListener('click',event=>{
    const remove=event.target.closest('[data-rx-remove]')
    if (!remove||list.children.length<=1) return
    remove.closest('[data-rx-item]').remove()
    update()
    add.focus()
  })
  update()
}
