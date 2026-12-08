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
