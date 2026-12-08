for (const picker of document.querySelectorAll('[data-label-picker]')) {
  const form=picker.form
  const value=form.elements.namedItem(picker.dataset.labelPicker)
  const field=picker.closest('.vax-photo-field')
  const status=field.querySelector('[data-label-status]')
  const preview=field.querySelector('[data-label-preview]')
  const existingPhoto=preview.getAttribute('src')
  const submit=form.querySelector('button:not([type]),button[type=submit]')
  let version=0
  picker.disabled=false
  picker.addEventListener('change',async()=>{
    const current=++version
    const file=picker.files[0]
    value.value=''
    preview.hidden=true
    preview.removeAttribute('src')
    picker.setCustomValidity('')
    status.textContent=''
    submit.disabled=Boolean(file)
    if (!file) {
      if (existingPhoto) {preview.src=existingPhoto;preview.hidden=false}
      return
    }
    try {
      if (!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15*1024*1024) throw new Error('Invalid file')
      status.textContent='Preparando foto…'
      const image=await createImageBitmap(file)
      if (version!==current) {image.close();return}
      const scale=Math.min(1,1180/Math.max(image.width,image.height))
      const canvas=document.createElement('canvas')
      canvas.width=Math.max(1,Math.round(image.width*scale))
      canvas.height=Math.max(1,Math.round(image.height*scale))
      const context=canvas.getContext('2d')
      try {
        context.fillStyle='#fff'
        context.fillRect(0,0,canvas.width,canvas.height)
        context.drawImage(image,0,0,canvas.width,canvas.height)
      } finally {
        image.close()
      }
      let jpeg=canvas.toDataURL('image/jpeg',.86)
      if (jpeg.length>545000) jpeg=canvas.toDataURL('image/jpeg',.68)
      if (!jpeg.startsWith('data:image/jpeg;base64,')||jpeg.length>545000) throw new Error('Photo too large')
      value.value=jpeg.split(',')[1]
      preview.src=jpeg
      preview.hidden=false
      status.textContent='Foto pronta para salvar.'
      const remove=form.elements.namedItem('remover_foto')
      if (remove) remove.checked=false
    } catch {
      if (version!==current) return
      status.textContent='Selecione uma foto JPG, PNG ou WebP de até 15 MB.'
      picker.setCustomValidity(status.textContent)
    } finally {
      if (version===current) submit.disabled=false
    }
  })
}
