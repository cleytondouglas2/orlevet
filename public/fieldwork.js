const secureCode=/^[\w-]{43}$/
function scanValue(value,mode) {
  const raw=value.trim()
  if (mode==='pickup') return /^(?:orlevet-retirada:)?\d{8}$/.test(raw)?raw.slice(-8):''
  if (mode==='barcode') return /^[A-Za-z0-9._:/ -]{3,64}$/.test(raw)?raw:''
  if (secureCode.test(raw)) return raw
  try {
    const url=new URL(raw)
    if (url.origin!==location.origin||url.search||url.hash) return ''
    const match=(mode==='arrival'?/^\/chegada\/([\w-]{43})$/:/^\/(?:demo\/)?empresa\/[a-z0-9-]+\/mobilidade\/visita\/([\w-]{43})$/).exec(url.pathname)
    return match?.[1]||''
  } catch { return '' }
}

let stopCamera=()=>{}
for (const group of document.querySelectorAll('[data-scan-field]')) {
  const mode=group.dataset.scanField
  const button=group.querySelector('button')
  const input=group.querySelector('input')
  const video=group.querySelector('video')
  const status=group.querySelector('[data-camera-status]')
  const normalize=()=>{
    const parsed=scanValue(input.value,mode)
    if (parsed) input.value=parsed
  }
  input.addEventListener('change',normalize)
  group.closest('form')?.addEventListener('submit',normalize)
  if (!navigator.mediaDevices?.getUserMedia) button.hidden=true
  button.addEventListener('click',async()=>{
    if (!video.hidden) { stopCamera(); return }
    stopCamera()
    const canvas=document.createElement('canvas')
    const context=canvas.getContext('2d',{willReadFrequently:true})
    let stream,detector,cancelled=false,timer
    const close=()=>{
      cancelled=true
      clearTimeout(timer)
      stream?.getTracks().forEach(track=>track.stop())
      video.srcObject=null
      video.hidden=true
      button.textContent='Usar câmera'
      button.disabled=false
    }
    stopCamera=close
    button.disabled=true
    status.textContent='Abrindo câmera…'
    try {
      if ('BarcodeDetector' in window) {
        const supported=await BarcodeDetector.getSupportedFormats()
        const desired=(mode==='barcode'?['ean_13','ean_8','upc_a','upc_e','code_39','code_128']:['qr_code']).filter(item=>supported.includes(item))
        if (desired.length) detector=new BarcodeDetector({formats:desired})
      }
      if (!detector&&(mode==='barcode'||typeof window.jsQR!=='function')) {
        status.textContent='Leitura pela câmera indisponível para este formato. Digite o código ou use um leitor conectado.'
        close()
        return
      }
      stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false})
      if (cancelled) { close(); return }
      video.srcObject=stream
      video.hidden=false
      await video.play()
      status.textContent='Aponte para a identificação.'
      button.textContent='Fechar câmera'
      button.disabled=false
      async function detect() {
        if (cancelled) return
        try {
          if (video.readyState>=2&&video.videoWidth) {
            let raw
            if (detector) raw=(await detector.detect(video))[0]?.rawValue
            else {
              const scale=Math.min(1,640/video.videoWidth)
              canvas.width=Math.round(video.videoWidth*scale)
              canvas.height=Math.round(video.videoHeight*scale)
              context.drawImage(video,0,0,canvas.width,canvas.height)
              const image=context.getImageData(0,0,canvas.width,canvas.height)
              raw=window.jsQR(image.data,image.width,image.height)?.data
            }
            if (cancelled) return
            if (raw) {
              const parsed=scanValue(raw,mode)
              if (parsed) {
                input.value=parsed
                close()
                status.textContent='Código lido. Confira e confirme para continuar.'
                input.focus()
                return
              }
              status.textContent='Esse código é de outro tipo. Leia a identificação indicada.'
            }
          }
          timer=setTimeout(detect,160)
        } catch { close(); status.textContent='A câmera perdeu a leitura. Tente novamente ou digite o código.' }
      }
      detect()
    } catch { close(); status.textContent='Não foi possível usar a câmera. Verifique a permissão ou digite o código.' }
  })
}
window.addEventListener('pagehide',()=>stopCamera())
document.addEventListener('visibilitychange',()=>{if (document.hidden) stopCamera()})

for (const button of document.querySelectorAll('[data-print-visit]')) button.addEventListener('click',()=>window.print())

const lobby=document.querySelector('[data-lobby-feed]')
if (lobby) {
  let last=''
  let loading=false
  const ticket=lobby.querySelector('[data-ticket]')
  const previous=lobby.querySelector('[data-other-tickets]')
  async function update() {
    if (loading) return
    loading=true
    try {
      const response=await fetch(lobby.dataset.lobbyFeed)
      if (!response.ok) throw new Error()
      const {tickets}=await response.json()
      const current=tickets.join(' · ')
      if (current!==last||!tickets.length) {
        ticket.textContent=tickets[0]||'—'
        previous.textContent=tickets.length>1?'Chamadas anteriores · '+tickets.slice(1).join(' · '):
          tickets.length?'Dirija-se à recepção.':'Aguardando chamada'
        last=current
      }
    } catch { previous.textContent='Conexão indisponível. A recepção pode chamar pela fila interna.';last='' }
    finally { loading=false }
  }
  update()
  setInterval(update,3500)
}

for (const zone of document.querySelectorAll('[data-scale]')) {
  const button=zone.querySelector('[data-scale-connect]')
  const status=zone.querySelector('[data-scale-status]')
  const target=zone.closest('form')?.elements.namedItem('weight')
  if (!('serial' in navigator)||!target) {
    button.disabled=true
    status.textContent='Neste navegador, use a balança em modo teclado ou digite a leitura em kg.'
    continue
  }
  button.addEventListener('click',async()=>{
    let port,reader,timer
    let disconnect
    button.disabled=true
    try {
      port=await navigator.serial.requestPort()
      await port.open({baudRate:Number(zone.querySelector('select').value)})
      reader=port.readable.getReader()
      const decoder=new TextDecoder()
      let buffer=''
      status.textContent='Aguardando uma leitura estável em kg ou g…'
      timer=setTimeout(()=>reader.cancel(),12000)
      disconnect=()=>reader.cancel().catch(()=>{})
      window.addEventListener('pagehide',disconnect,{once:true})
      while (true) {
        const {value,done}=await reader.read()
        if (done) { status.textContent='Nenhuma leitura válida chegou. Confira a unidade, a porta e a velocidade.';break }
        buffer+=decoder.decode(value,{stream:true})
        const lines=buffer.split(/[\r\n]+/)
        buffer=lines.pop().slice(-200)
        let reading=null
        for (const line of lines) {
          if (/\b(?:US|UNSTABLE|INSTAVEL)\b/i.test(line)) continue
          const found=/([+\-]?\s*\d{1,9}(?:[.,]\d{1,3})?)\s*(kg|g)\s*$/i.exec(line)
          if (!found) continue
          const weight=Number(found[1].replace(/\s/g,'').replace(',','.'))/(found[2].toLowerCase()==='g'?1000:1)
          if (weight>=.001&&weight<=5000) reading=weight
        }
        if (reading!==null) {
          target.value=reading.toFixed(3).replace('.',',')
          status.textContent='Leitura de '+target.value+' kg preenchida. Confira na balança antes de salvar.'
          break
        }
      }
    } catch { status.textContent='Não foi possível ler a porta serial. Confira o dispositivo ou use a digitação.' }
    finally {
      clearTimeout(timer)
      if (disconnect) window.removeEventListener('pagehide',disconnect)
      reader?.releaseLock()
      await port?.close().catch(()=>{})
      button.disabled=false
    }
  })
}

for (const area of document.querySelectorAll('[data-voice]')) {
  const consentBtn=area.querySelector('[data-voice-consent]')
  const start=area.querySelector('[data-voice-start]')
  const stop=area.querySelector('[data-voice-stop]')
  const draft=area.querySelector('[data-voice-draft]')
  const status=area.querySelector('[data-voice-status]')
  const transcript=area.querySelector('[data-voice-text]')
  const recordForm=area.closest('form')
  let consentId,recognition
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition
  const localCapable=Recognition&&'processLocally' in Recognition.prototype&&typeof Recognition.available==='function'
  async function send(action,body) {
    const response=await fetch(area.dataset.voice+'/'+action,{method:'POST',
      body:new URLSearchParams({csrf:area.dataset.csrf,...body})})
    if (!response.ok||response.redirected) throw new Error()
    return response.json()
  }
  consentBtn.addEventListener('click',async()=>{
    if (!area.querySelector('[data-voice-authorized]').checked) {
      status.textContent='Confirme que obteve autorização do tutor.'
      return
    }
    consentBtn.disabled=true
    try {
      const result=await send('consentir',{authorized:'1',appointment:area.dataset.appointment})
      consentId=result.consent
      transcript.disabled=false
      draft.disabled=false
      start.disabled=!localCapable
      area.querySelector('[data-voice-authorized]').disabled=true
      status.textContent=localCapable?'Autorização registrada. Inicie o microfone ou cole a transcrição.':
        'Autorização registrada. Este navegador não oferece transcrição local em tempo real. Você pode colar uma transcrição.'
    } catch { consentBtn.disabled=false;status.textContent='A autorização não foi registrada. Verifique a conexão e tente novamente.' }
  })
  start.addEventListener('click',async()=>{
    if (!consentId||!localCapable||recognition) return
    const settings={langs:['pt-BR'],processLocally:true}
    start.disabled=true
    try {
      const available=await Recognition.available(settings)
      if (available==='downloadable'||available==='downloading') {
        const installed=await Recognition.install(settings)
        status.textContent=installed?'Português disponível. Toque novamente para iniciar.':'O pacote de português não pôde ser instalado. Cole uma transcrição.'
        start.disabled=false
        return
      }
      if (available!=='available') throw new Error()
      const local=new Recognition()
      recognition=local
      local.lang='pt-BR'
      local.processLocally=true
      local.continuous=true
      local.interimResults=false
      local.onresult=event=>{
        const lines=Array.from(event.results).slice(event.resultIndex).filter(result=>result.isFinal).map(result=>result[0].transcript.trim())
        transcript.value=[transcript.value.trim(),...lines].filter(Boolean).join('\n').slice(0,12000)
        if (transcript.value.length===12000) local.stop()
      }
      local.onerror=()=>{status.textContent='O microfone ou a transcrição local está indisponível. Você pode colar um texto.'}
      local.onend=()=>{recognition=null;start.disabled=false;stop.disabled=true}
      local.start()
      stop.disabled=false
      status.textContent='Transcrição local em andamento.'
    } catch { recognition=null;start.disabled=false;status.textContent='Transcrição local indisponível em português. Cole um texto para organizar.' }
  })
  stop.addEventListener('click',()=>{recognition?.stop();status.textContent='Revise a transcrição antes de preencher o rascunho.'})
  window.addEventListener('pagehide',()=>recognition?.abort())
  draft.addEventListener('click',async()=>{
    if (!transcript.value.trim()) { status.textContent='Adicione a transcrição antes de organizar o rascunho.';return }
    draft.disabled=true
    try {
      const result=await send('organizar',{consent:consentId,transcript:transcript.value})
      let preserved=0
      for (const [name,text] of Object.entries(result.fields)) {
        const field=recordForm.elements.namedItem(name)
        if (!text||!field) continue
        if (field.value.trim()) preserved++
        else field.value=text
      }
      status.textContent='Revise os campos preenchidos e complete o que faltar antes de salvar.'+
        (preserved?' Campos já anotados foram preservados.':'')+
        (result.overflow?' Alguns trechos ficaram acima do limite dos campos. A transcrição completa continua aqui.':'')
    } catch { status.textContent='Não foi possível organizar o rascunho. Sua transcrição continua disponível nesta tela.' }
    finally { draft.disabled=false }
  })
}

for (const group of document.querySelectorAll('[data-photo-upload]')) {
  const picker=group.querySelector('input[type=file]')
  const target=group.querySelector('input[type=hidden]')
  const preview=group.querySelector('img')
  const status=group.querySelector('[role=status]')
  let revision=0
  picker.addEventListener('change',async()=>{
    const current=++revision
    target.value=''
    preview.hidden=true
    const file=picker.files[0]
    if (!file) return
    try {
      if (file.size>20000000||!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error()
      const bitmap=await createImageBitmap(file)
      if(current!==revision){bitmap.close();return}
      const scale=Math.min(1,1500/Math.max(bitmap.width,bitmap.height))
      const canvas=document.createElement('canvas')
      canvas.width=Math.max(1,Math.round(bitmap.width*scale))
      canvas.height=Math.max(1,Math.round(bitmap.height*scale))
      const context=canvas.getContext('2d',{alpha:false})
      context.fillStyle='#fff'
      context.fillRect(0,0,canvas.width,canvas.height)
      context.drawImage(bitmap,0,0,canvas.width,canvas.height)
      bitmap.close()
      const photo=canvas.toDataURL('image/jpeg',.76)
      if (photo.length>900000||!photo.startsWith('data:image/jpeg;base64,')) throw new Error()
      target.value=photo
      preview.src=photo
      preview.hidden=false
      status.textContent='Foto pronta. Confira e salve.'
      picker.setCustomValidity('')
    } catch { if (current===revision) { picker.setCustomValidity('Escolha uma fotografia JPEG, PNG ou WebP de até 20 MB.');status.textContent=picker.validationMessage } }
  })
  group.closest('form')?.addEventListener('submit',event=>{
    if (!target.value) {
      event.preventDefault()
      status.textContent='Escolha uma foto e aguarde a prévia aparecer.'
    }
  })
}

const stationReturn=document.querySelector('[data-station-return]')
if (stationReturn) setTimeout(()=>location.replace(stationReturn.href),18000)
