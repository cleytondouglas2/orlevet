{
  const widget=document.querySelector('[data-tico-context]')
  if (widget&&window.orlevetTicoVoice) {
    const context=JSON.parse(decodeURIComponent(widget.dataset.ticoContext))
    const launcher=widget.querySelector('[data-tico-open]')
    const dog=widget.querySelector('[data-tico-pose]')
    const chat=widget.querySelector('.tico-chat')
    const welcome=widget.querySelector('[data-tico-welcome]')
    const voiceControl=widget.querySelector('[data-tico-voice]')
    const audio=widget.querySelector('[data-tico-audio]')
    const audioStatus=widget.querySelector('[data-tico-audio-status]')
    const thinking=widget.querySelector('[data-tico-thinking]')
    const log=widget.querySelector('[data-tico-log]')
    const input=widget.querySelector('[name=question]')
    const topicsBox=widget.querySelector('[data-tico-topics]')
    const motion=matchMedia('(prefers-reduced-motion: reduce)')
    const staticFrame='/assets/tico.webp?v=2'
    const frames={idle:'/assets/tico-idle.webp',sit:'/assets/tico-sit.webp',jump:'/assets/tico-jump.webp',
      scratch:'/assets/tico-scratch.webp',bark:'/assets/tico-bark.webp'}
    const root=context.root||''
    let introClip='intro'
    let voice=false, audioRequest=0, poseTimer, introTimer, speech, pendingAnswer, pendingAudio, cachedAudio
    let introPlayed=false
    const history=[]
    const api=(context.chatCsrf?root:'')+'/tico'
    function post(path,fields,signal) {
      return fetch(api+'/'+path,{method:'POST',signal,body:new URLSearchParams({
        ...(context.chatCsrf?{csrf:context.chatCsrf}:{}),...fields
      })})
    }
    let topics=[]
    const topic=(clip,label,route)=>({clip,label,route})
    const account=topic('sign-in','Entrar','/login')
    const visits=topic('visits','Visitas conectadas',root+'/mobilidade')
    const calendar=(label,href)=>topic('calendar',label,href)

    if (context.kind==='veterinary') {
      introClip='intro-vet'
      const vet=root+'/veterinaria?aba='
      topics=[visits,
        calendar('Agenda clínica',vet+'agenda'),
        topic('vet-records','Prontuários',vet+'prontuarios'),
        topic('vet-hospital','Internações',vet+'internacoes'),
        topic('vet-medication','Horários de medicação',vet+'medicacoes'),
        topic('vet-vaccines','Vacinação',vet+'vacinas'),
        topic('vet-tests','Exames',root+'/cuidados?area=lab')
      ]
    } else if (context.kind==='department') {
      const grooming=context.department==='grooming'
      introClip=grooming?'intro-grooming':'intro-boarding'
      topics=[visits,
        topic('department',grooming?'Banho e tosa':'Hotelzinho e creche',root+'/cuidados?area='+context.department),
        calendar('Agenda do setor',root+'/agenda'),
        topic('requests','Solicitações de agenda',root+'/solicitacoes')
      ]
    } else if (context.kind==='workspace') {
      introClip=context.duty==='reception'?'intro-reception':context.retail?'intro-workspace':'intro-clinic'
      topics=[visits,
        topic(context.retail?'agenda':'calendar','Organizar a agenda',root+'/agenda'),
        topic('patients','Encontrar pacientes',root+'/pacientes')
      ]
      if (context.retail) topics.push(
        topic('cash','Abrir ou fechar caixa',root+'/pdv/caixa'),
        topic('pdv','Lançar venda no PDV',root+'/pdv')
      )
      if (context.role==='owner') {
        if (context.retail) topics.push(topic('stock','Consultar estoque',root+'/estoque'))
        if (context.retail&&!context.demo) topics.push(topic('invoices','Emitir nota fiscal',root+'/fiscal'))
        if (context.subscription) topics.push(topic('subscription','Minha assinatura',root+'/assinatura'))
        topics.push(topic('team','Equipe e acessos',root+'/equipe'))
      }
      if (context.retail&&(context.role==='owner'||context.review)) topics.push(topic('discount','Aprovar desconto',root+'/retaguarda'))
    } else if (context.kind==='site') {
      introClip='intro-site'
      topics=[account]
      if (context.services) topics.unshift(topic('services','Ver serviços','#servicos'))
      if (context.contact) topics.push(topic('contact','Ver contato','#contato'))
    } else if (context.kind==='tutor') {
      introClip='intro-tutor'
      topics=[topic('tutor-visits','Chegada e retirada',root+'/mobilidade'),
        topic('pets','Meus pets',root)]
    } else if (context.kind==='admin') {
      topics=[topic('admin','Gerenciar empresas',root+'/admin')]
    } else if (context.kind==='subscription') {
      topics=[topic('renew','Renovar acesso',root+'/assinatura')]
    } else if (context.kind==='account') {
      topics=[topic('spaces','Meus espaços',root+'/espacos')]
    } else {
      topics=[account,topic('try','Testar por 7 dias','/cadastro'),
        topic('product','Conhecer a Orlevet','/divulgacao#recursos')]
    }
    const agendaAssistant=root+'/parceiro/tico/agendar'
    const lines=window.orlevetTicoVoice
    const intro=lines[introClip]
    let lastReply={clip:introClip,text:intro}

    let visibleFrame=dog.querySelector('.tico-frame'), frameRequest=0
    function poseFrame(pose,next,duration=1300) {
      clearTimeout(poseTimer)
      const still=motion.matches||document.hidden
      const path=still?staticFrame:frames[pose]
      dog.dataset.ticoPose=still?'idle':pose
      const request=++frameRequest
      const restore=()=>{
        if (!still&&next) poseTimer=setTimeout(()=>poseFrame(next),duration)
      }
      if (visibleFrame.getAttribute('src')===path) {
        restore()
        return
      }
      const frame=new Image(168,168)
      frame.className='tico-frame'
      frame.alt=''
      frame.decoding='async'
      frame.onload=()=>{
        if (request!==frameRequest) return
        const prior=visibleFrame
        visibleFrame=frame
        if (still) {
          prior.replaceWith(frame)
          frame.classList.add('is-visible')
        } else {
          dog.append(frame)
          // Paint the new image at zero opacity before crossing between poses.
          frame.getBoundingClientRect()
          frame.classList.add('is-visible')
          prior.classList.remove('is-visible')
          setTimeout(()=>prior.remove(),200)
        }
        restore()
      }
      frame.src=path
    }
    function stopAudio() {
      audioRequest++
      pendingAudio?.abort()
      pendingAudio=null
      audio.pause()
      if (speech) {
        speech=null
        window.speechSynthesis?.cancel()
      }
    }
    function setVoice(enabled) {
      voice=enabled
      voiceControl.textContent=voice?'Silenciar Tico':'Ouvir o Tico'
      voiceControl.dataset.ticoVoice=voice?'on':'off'
      voiceControl.setAttribute('aria-pressed',String(voice))
      audioStatus.hidden=true
      if (!voice) stopAudio()
    }
    function audioFailed(request) {
      if (request!==audioRequest||!voice) return
      setVoice(false)
      audioStatus.textContent='O áudio não tocou. Toque em Ouvir o Tico para tentar de novo.'
      audioStatus.hidden=false
    }
    function playClip(clip,request) {
      const src='/assets/tico-audio/'+clip+'.mp3?v=5'
      audio.onerror=()=>audioFailed(request)
      if (audio.getAttribute('src')!==src||audio.error) audio.src=src
      else audio.currentTime=0
      audio.play().catch(()=>audioFailed(request))
    }
    function reportAudio(request,text) {
      if (request!==audioRequest||!voice) return
      audioStatus.textContent=text
      audioStatus.hidden=false
    }
    function playReplyAudio(url,request,text) {
      const retry='Toque em Ouvir resposta na mensagem para reproduzir.'
      audioStatus.hidden=true
      const fallback=()=>{
        if (request===audioRequest&&voice&&!speech&&!speakOnDevice(text,request)) reportAudio(request,retry)
      }
      audio.onerror=fallback
      if (audio.getAttribute('src')!==url||audio.error) audio.src=url
      else audio.currentTime=0
      audio.play().catch(fallback)
    }
    function localVoices() {
      return (window.speechSynthesis?.getVoices()||[]).filter(candidate=>candidate.localService&&/^pt[-_]br$/i.test(candidate.lang))
    }
    function speakOnDevice(text,request) {
      if (!window.speechSynthesis||!window.SpeechSynthesisUtterance) return false
      const voices=localVoices()
      if (!voices.length) return false
      const phrase=new SpeechSynthesisUtterance(text)
      phrase.voice=voices.find(candidate=>candidate.default)||voices[0]
      phrase.lang='pt-BR'
      phrase.pitch=1.06
      phrase.rate=.97
      speech=phrase
      phrase.onend=()=>{if (speech===phrase) speech=null}
      phrase.onerror=()=>{
        if (speech!==phrase) return
        speech=null
        reportAudio(request,'Não consegui reproduzir esta fala. Toque em Ouvir resposta para tentar de novo.')
      }
      try { window.speechSynthesis.speak(phrase);return true }
      catch { speech=null;return false }
    }
    async function speak(reply,manual=false) {
      stopAudio()
      if (!voice||!reply) return
      const request=audioRequest
      audioStatus.hidden=true
      if (!reply.token) {
        if (reply.clip) playClip(reply.clip,request)
        return
      }
      if (cachedAudio?.token===reply.token) return playReplyAudio(cachedAudio.url,request,reply.text)
      // A direct tap can play a local voice even on browsers that block autoplay.
      if (manual&&reply.useDeviceVoice&&speakOnDevice(reply.text,request)) return
      const controller=new AbortController()
      pendingAudio=controller
      let timedOut=false
      const showStatus=setTimeout(()=>reportAudio(request,'Tico está preparando a voz…'),350)
      const timeout=setTimeout(()=>{
        timedOut=true
        controller.abort()
      },localVoices().length?2400:5600)
      try {
        const response=await post('voz',{token:reply.token},controller.signal)
        if (!response.ok||response.redirected||!response.headers.get('content-type')?.startsWith('audio/wav')) throw new Error()
        const file=await response.blob()
        if (controller.signal.aborted||request!==audioRequest) return
        if (cachedAudio) URL.revokeObjectURL(cachedAudio.url)
        cachedAudio={token:reply.token,url:URL.createObjectURL(file)}
        playReplyAudio(cachedAudio.url,request,reply.text)
      } catch {
        if ((!controller.signal.aborted||timedOut)&&request===audioRequest) {
          reply.useDeviceVoice=true
          if (speakOnDevice(reply.text,request)) audioStatus.hidden=true
          else reportAudio(request,'Áudio indisponível no momento. Use Ouvir resposta para tentar de novo.')
        }
      } finally {
        clearTimeout(showStatus)
        clearTimeout(timeout)
        if (pendingAudio===controller) pendingAudio=null
      }
    }
    function answer(reply,route,label) {
      lastReply=reply
      const bubble=message(reply.text,true,route,label)
      if (reply.token) {
        const listen=document.createElement('button')
        listen.type='button'
        listen.className='tico-next'
        listen.textContent='Ouvir resposta'
        listen.addEventListener('click',()=>{setVoice(true);speak(reply,true)})
        bubble.append(listen)
        log.scrollTop=log.scrollHeight
      }
      speak(reply)
    }
    function message(text,agent=true,route,title) {
      const bubble=document.createElement('div')
      bubble.className='tico-bubble'+(agent?'':' tico-user')
      const line=document.createElement('p')
      line.textContent=text
      bubble.append(line)
      if (route) {
        const go=document.createElement('a')
        go.href=route
        go.textContent=title+' →'
        bubble.append(go)
      }
      log.append(bubble)
      if (log.childElementCount>24) log.firstElementChild.remove()
      log.scrollTop=log.scrollHeight
      return bubble
    }
    async function respond(question,selected,retryBubble) {
      pendingAnswer?.abort()
      pendingAnswer=null
      thinking.hidden=true
      retryBubble?.remove()
      if (!retryBubble) message(question,false)
      const normalized=question.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
      const command=normalized.replace(/\b(?:tico|por favor|para mim|pra mim)\b/g,'').replace(/^[\s,!?.]+|[\s,!?.]+$/g,'')
      const trick=!selected&&[
        [/^(?:late|lata|latir|da um latido|au[- ,]+au)$/,'bark'],
        [/^(?:pula|pule|pular|pulinho|da um pulinho|faz um truque)$/,'jump'],
        [/^(?:senta|sente|sentar|sentado)$/,'sit'],
        [/^(?:coce|coca|se coca|se coce|cocar)$/,'scratch'],
        [/^(?:rabinho|balanca o rabinho|abana o rabinho)$/,'idle']
      ].find(([pattern])=>pattern.test(command))
      if (!trick&&!selected&&context.scheduleCsrf&&/\b(?:agend[ae]|agendar|marque|marcar|encaixe|encaixar)\b/.test(normalized)&&
        !/^(?:mostre|quais|quantos|consulte|onde|como)\b/.test(normalized)) {
        const bubble=message('Posso preparar o agendamento. Confira o paciente e escolha um horário antes de confirmar.')
        const form=document.createElement('form')
        form.method='post'
        form.action=agendaAssistant+'/buscar'
        for (const [name,value] of Object.entries({csrf:context.scheduleCsrf,q:question})) {
          const hidden=document.createElement('input')
          hidden.type='hidden'
          hidden.name=name
          hidden.value=value
          form.append(hidden)
        }
        const submit=document.createElement('button')
        submit.className='tico-next'
        submit.textContent='Revisar agendamento →'
        form.append(submit)
        bubble.append(form)
        log.scrollTop=log.scrollHeight
        return
      }
      if (!trick&&!selected) {
        const controller=new AbortController()
        pendingAnswer=controller
        thinking.hidden=false
        stopAudio()
        audioStatus.hidden=true
        let timedOut=false
        const timeout=setTimeout(()=>{
          timedOut=true
          controller.abort()
        },19000)
        const retry=text=>{
          const bubble=message(text)
          const button=document.createElement('button')
          button.type='button'
          button.className='tico-next'
          button.textContent='Tentar novamente'
          button.addEventListener('click',()=>respond(question,null,bubble))
          bubble.append(button)
          log.scrollTop=log.scrollHeight
        }
        try {
          const response=await post('conversa',{q:question,history:JSON.stringify(history)},controller.signal)
          if (response.redirected||!response.headers.get('content-type')?.includes('application/json')) throw new Error()
          const result=await response.json()
          if (controller.signal.aborted) {if (timedOut) throw controller.signal.reason;return}
          poseFrame('sit')
          if (!response.ok) {
            retry(result.error||lines['live-error'])
            return
          }
          if (typeof result.text!=='string'||typeof result.token!=='string') throw new Error()
          history.push({role:'user',text:question},{role:'assistant',text:result.text})
          if (history.length>8) history.splice(0,2)
          answer({text:result.text,token:result.token},result.url,result.label)
        } catch {
          if (pendingAnswer===controller&&(!controller.signal.aborted||timedOut)) retry(lines['live-error'])
        } finally {
          clearTimeout(timeout)
          if (pendingAnswer===controller) {
            pendingAnswer=null
            thinking.hidden=true
          }
        }
        return
      }
      const clip=trick?.[1]||selected.clip
      if (trick) poseFrame(clip,'sit',clip==='scratch'?1560:1280)
      else poseFrame('sit')
      answer({clip,text:lines[clip]},trick?undefined:selected.route,selected?.label)
    }
    function openChat(focusTarget=input) {
      clearTimeout(introTimer)
      welcome.hidden=true
      chat.hidden=false
      launcher.setAttribute('aria-expanded','true')
      launcher.setAttribute('aria-label','Fechar conversa com Tico')
      if (!log.childNodes.length) message(intro)
      poseFrame('sit')
      focusTarget.focus({preventScroll:true})
    }
    function closeChat() {
      chat.hidden=true
      launcher.setAttribute('aria-expanded','false')
      launcher.setAttribute('aria-label','Abrir conversa com Tico')
      stopAudio()
      pendingAnswer?.abort()
      pendingAnswer=null
      thinking.hidden=true
      poseFrame('idle')
      launcher.focus({preventScroll:true})
    }
    for (const item of topics) {
      const control=document.createElement('button')
      control.type='button'
      control.textContent=item.label
      control.addEventListener('click',()=>respond(item.label,item))
      topicsBox.append(control)
    }
    if (context.scheduleCsrf) {
      const assistant=document.createElement('a')
      assistant.href=agendaAssistant
      assistant.textContent='Agendar por voz'
      topicsBox.prepend(assistant)
    }
    widget.hidden=false
    launcher.addEventListener('click',()=>{
      if (!chat.hidden) return closeChat()
      openChat()
      if (!introPlayed) {
        introPlayed=true
        stopAudio()
        poseFrame('bark','sit',850)
        // Start during the click, so Safari can play without waiting for the AI.
        playClip('intro-bark',audioRequest)
      } else if (voice) speak(lastReply)
    })
    widget.querySelector('[data-tico-close]').addEventListener('click',closeChat)
    widget.querySelector('[data-tico-welcome-dismiss]').addEventListener('click',()=>{welcome.hidden=true})
    widget.querySelector('[data-tico-intro-talk]').addEventListener('click',()=>{
      openChat(voiceControl)
      introPlayed=true
      setVoice(true)
      speak({clip:introClip,text:intro})
    })
    chat.addEventListener('keydown',event=>{if (event.key==='Escape'){event.stopPropagation();closeChat()}})
    voiceControl.addEventListener('click',()=>{
      setVoice(!voice)
      if (voice) speak(lastReply,true)
    })
    document.addEventListener('tico:perguntar',event=>{
      const question=String(event.detail||'').trim().slice(0,450)
      if (!question) return
      openChat()
      respond(question)
    })
    widget.querySelector('[data-tico-form]').addEventListener('submit',event=>{
      event.preventDefault()
      const question=input.value.trim()
      if (!question) return
      input.value=''
      respond(question)
      input.focus()
    })
    if (['workspace','department','site','tutor','veterinary'].includes(context.kind)) {
      const identity='orlevet-tico-intro:'+(context.root||location.pathname)
      let first=true
      try {
        first=!sessionStorage.getItem(identity)
        sessionStorage.setItem(identity,'seen')
      } catch { /* Some browsers block session storage. */ }
      if (first) {
        widget.querySelector('[data-tico-intro]').textContent=intro
        welcome.hidden=false
        poseFrame('sit','idle',3600)
        introTimer=setTimeout(()=>{if (!welcome.matches(':focus-within')) welcome.hidden=true},12500)
      }
    }
    if (welcome.hidden) poseFrame('idle')
    const refreshPose=()=>poseFrame(chat.hidden?'idle':'sit')
    document.addEventListener('visibilitychange',refreshPose)
    motion.addEventListener('change',refreshPose)
    window.addEventListener('pagehide',()=>{
      pendingAnswer?.abort()
      stopAudio()
      if (cachedAudio) URL.revokeObjectURL(cachedAudio.url)
      cachedAudio=null
    })
  }
}
