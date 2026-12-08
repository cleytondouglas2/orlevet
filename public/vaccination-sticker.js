for (const button of document.querySelectorAll('[data-sticker-save]')) {
  button.hidden=false
  button.addEventListener('click',()=>{
    const sticker=button.closest('.vax-dose').querySelector('.vax-sticker')
    const style=getComputedStyle(sticker)
    const accent=style.getPropertyValue('--vax-sticker-accent').trim()
    const surface=style.getPropertyValue('--vax-sticker-paper').trim()
    const canvas=document.createElement('canvas')
    canvas.width=1080
    canvas.height=340
    const context=canvas.getContext('2d')
    const write=(text,x,y,size,width,weight=600,color='#302436')=>{
      context.font=weight+' '+size+'px system-ui, sans-serif'
      context.fillStyle=color
      context.fillText(text,x,y,width)
    }
    const value=selector=>sticker.querySelector(selector).textContent.trim()
    context.fillStyle=surface
    context.fillRect(0,0,1080,340)
    context.fillStyle=accent
    context.fillRect(0,0,1080,22)
    context.fillRect(0,321,1080,19)
    context.strokeStyle=accent
    context.lineWidth=2
    context.setLineDash([7,7])
    context.beginPath()
    context.moveTo(734,48)
    context.lineTo(734,296)
    context.stroke()
    write('ORLEVET · ETIQUETA DIGITAL',39,85,27,660,750,accent)
    write(value('.vax-sticker-name'),39,171,68,658,800)
    write(value('.vax-sticker-maker'),39,225,32,658)
    write('LOTE',771,94,24,264,750,accent)
    write(value('[data-sticker-batch]'),771,138,35,264,780)
    write('VALIDADE DA VACINA',771,202,22,264,750,accent)
    write(value('[data-sticker-expiry]'),771,247,35,264,780)
    canvas.toBlob(blob=>{
      if (!blob) return
      const url=URL.createObjectURL(blob)
      const link=document.createElement('a')
      link.download='etiqueta-orlevet.png'
      link.href=url
      link.click()
      setTimeout(()=>URL.revokeObjectURL(url),1000)
    },'image/png')
  })
}
