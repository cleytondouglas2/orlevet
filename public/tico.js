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
    const log=widget.querySelector('[data-tico-log]')
    const input=widget.querySelector('[name=question]')
    const topicsBox=widget.querySelector('[data-tico-topics]')
    const motion=matchMedia('(prefers-reduced-motion: reduce)')
    const staticFrame='/assets/tico.webp?v=2'
    const frames={idle:'/assets/tico-idle.webp',sit:'/assets/tico-sit.webp',jump:'/assets/tico-jump.webp',
      scratch:'/assets/tico-scratch.webp',bark:'/assets/tico-bark.webp'}
    const root=context.root||''
    let introClip='intro'
    let voice=false, audioRequest=0, poseTimer, introTimer, speech, pendingAnswer
    let topics=[]
    const topic=(clip,label,regex,route)=>({clip,label,regex,route})
    const account=topic('sign-in','Entrar',/entr|log|conta|senha|convite|acess/,'/login')
    const visits=topic('visits','Visitas conectadas',/qr|check.?in|chegada|totem|chamada|etiqueta/,root+'/mobilidade')
    const calendar=(label,href)=>topic('calendar',label,/agend|horario|reserv|remarc|consulta|marcar/,href)

    if (context.kind==='veterinary') {
      introClip='intro-vet'
      const vet=root+'/veterinaria?aba='
      topics=[visits,
        calendar('Agenda clínica',vet+'agenda'),
        topic('vet-records','Prontuários',/pacient|pet|animal|tutor|prontuar/,vet+'prontuarios'),
        topic('vet-hospital','Internações',/intern|leito|alta/,vet+'internacoes'),
        topic('vet-medication','Horários de medicação',/medic|dose|vermif/,vet+'medicacoes'),
        topic('vet-vaccines','Vacinação',/vacin|reforc|carteira/,vet+'vacinas'),
        topic('vet-tests','Exames',/exame|laborator|amostra/,root+'/cuidados?area=lab')
      ]
    } else if (context.kind==='department') {
      const grooming=context.department==='grooming'
      introClip=grooming?'intro-grooming':'intro-boarding'
      topics=[visits,
        topic('department',grooming?'Banho e tosa':'Hotelzinho e creche',/pet|banho|tosa|hotel|creche|hosped|etapa/,root+'/cuidados?area='+context.department),
        calendar('Agenda do setor',root+'/agenda'),
        topic('requests','Solicitações de agenda',/solicit|pedido/,root+'/solicitacoes')
      ]
    } else if (context.kind==='workspace') {
      introClip=context.duty==='reception'?'intro-reception':context.retail?'intro-workspace':'intro-clinic'
      topics=[visits,
        topic(context.retail?'agenda':'calendar','Organizar a agenda',/agend|horario|reserv|remarc|consulta|marcar/,root+'/agenda'),
        topic('patients','Encontrar pacientes',/pacient|pet|animal|tutor|prontuar/,root+'/pacientes')
      ]
      if (context.retail) topics.push(
        topic('cash','Abrir ou fechar caixa',/fech|troco|caix|permiss|autoriz/,root+'/pdv/caixa'),
        topic('pdv','Lançar venda no PDV',/pdv|vend|itens|carrinh|pagament/,root+'/pdv')
      )
      if (context.role==='owner') {
        if (context.retail) topics.push(topic('stock','Consultar estoque',/estoqu|produt|racao|mercadoria|sku|ncm|cest|barcode|codig/,root+'/estoque'))
        if (context.retail&&!context.demo) topics.push(topic('invoices','Emitir nota fiscal',/nota|fisc|nf-e|nfc|cfop|cst|csosn/,root+'/fiscal'))
        if (context.subscription) topics.push(topic('subscription','Minha assinatura',/assina|mensal|plano|renov/,root+'/assinatura'))
        topics.push(topic('team','Equipe e acessos',/equipe|operador|funcionari/,root+'/equipe'))
      }
      if (context.retail&&(context.role==='owner'||context.review)) topics.push(topic('discount','Aprovar desconto',/descont|retaguarda/,root+'/retaguarda'))
    } else if (context.kind==='site') {
      introClip='intro-site'
      topics=[account]
      if (context.services) topics.unshift(topic('services','Ver serviços',/servic|banho|consulta|tosa|vacina/,'#servicos'))
      if (context.contact) topics.push(topic('contact','Ver contato',/contat|endere|telefon|ligar/,'#contato'))
    } else if (context.kind==='tutor') {
      introClip='intro-tutor'
      topics=[topic('tutor-visits','Chegada e retirada',/qr|chegada|retirada|senha|busca|totem/,root+'/mobilidade'),
        topic('pets','Meus pets',/pet|anim|pacient|consult|atend|histor/,root)]
    } else if (context.kind==='admin') {
      topics=[topic('admin','Gerenciar empresas',/empresa|cadast|public|site|liber/,root+'/admin')]
    } else if (context.kind==='subscription') {
      topics=[topic('renew','Renovar acesso',/pix|assina|mensal|plano|renov/,root+'/assinatura')]
    } else if (context.kind==='account') {
      topics=[topic('spaces','Meus espaços',/espac|empresa|login|acess/,root+'/espacos')]
    } else {
      topics=[account,topic('try','Testar por 7 dias',/teste|gratis|cadastro|plano|assina/,'/cadastro'),
        topic('product','Conhecer a Orlevet',/recurs|orlevet|pet|agend|venda|sistem|funcion/,'/divulgacao#recursos')]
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
      audioStatus.hidden=false
    }
    function playClip(clip,request) {
      const src='/assets/tico-audio/'+clip+'.mp3?v=4'
      audio.onerror=()=>audioFailed(request)
      if (audio.getAttribute('src')!==src||audio.error) audio.src=src
      else audio.currentTime=0
      audio.play().catch(()=>audioFailed(request))
    }
    function speak(reply) {
      stopAudio()
      if (!voice||!reply) return
      const request=audioRequest
      audioStatus.hidden=true
      if (reply.live&&window.speechSynthesis&&window.SpeechSynthesisUtterance) {
        const choices=window.speechSynthesis.getVoices().filter(candidate=>candidate.localService&&/^pt[-_]br$/i.test(candidate.lang))
        const brazilian=choices.find(candidate=>/felipe|antonio|daniel|male/i.test(candidate.name))||choices.find(candidate=>candidate.default)||choices[0]
        if (brazilian) {
          const phrase=new SpeechSynthesisUtterance(reply.text.replace(/^(?:Au[!.]\s*)/i,'').replace(/\bPix\b/g,'Píks'))
          phrase.voice=brazilian
          phrase.lang='pt-BR'
          phrase.pitch=1.1
          phrase.rate=.96
          speech=phrase
          phrase.onend=()=>{if (speech===phrase) speech=null}
          phrase.onerror=()=>{
            if (speech!==phrase||request!==audioRequest) return
            speech=null
            playClip(reply.clip,request)
          }
          window.speechSynthesis.speak(phrase)
          return
        }
      }
      playClip(reply.clip,request)
    }
    function answer(reply,route,label) {
      lastReply=reply
      message(reply.text,true,route,label)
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
    async function respond(question,selected) {
      pendingAnswer?.abort()
      pendingAnswer=null
      message(question,false)
      const normalized=question.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
      const trick=!selected&&[
        [/\b(lat[ea]|latido|latir|au[- ]au)\b/,'bark'],
        [/\b(pul[ae]|pular|pulinho|truque)\b/,'jump'],
        [/\b(sent[ae]|sentar|sentado)\b/,'sit'],
        [/\b(coc[ae]|cocar|coceira)\b/,'scratch'],
        [/\b(rabinho|balanca|abana)\b/,'idle']
      ].find(([pattern])=>pattern.test(normalized)&&normalized.split(/\s+/).length<=6)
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
      if (!trick&&!selected&&context.copilot&&/resumo|hoje|atras|encaix|mostrar pix|mostr[ae] os pix|concili|vencim|rascunh|preparar mensage/.test(normalized)) {
        const controller=new AbortController()
        pendingAnswer=controller
        stopAudio()
        try {
          const response=await fetch(root+'/parceiro/tico?'+new URLSearchParams({q:question}),{signal:controller.signal})
          if (!response.ok||response.redirected) throw new Error()
          const live=await response.json()
          if (controller.signal.aborted) return
          poseFrame('sit')
          answer({clip:'live-ready',text:live.text,live:true},live.url,live.label)
        } catch {
          if (!controller.signal.aborted) answer({clip:'live-error',text:lines['live-error']},root+'/parceiro','Abrir Portal do Parceiro')
        } finally {
          if (pendingAnswer===controller) pendingAnswer=null
        }
        return
      }
      const match=selected||topics.find(item=>item.regex.test(normalized))
      const greeting=/\b(oi|ola|au|bom dia|boa tarde|boa noite)\b/.test(normalized)
      const clip=trick?.[1]||match?.clip||(greeting?introClip:'help')
      if (trick) poseFrame(clip,'sit',clip==='scratch'?1560:1280)
      else poseFrame('sit')
      answer({clip,text:lines[clip]},trick?undefined:match?.route,match?.label)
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
      if (voice) speak(lastReply)
    })
    widget.querySelector('[data-tico-close]').addEventListener('click',closeChat)
    widget.querySelector('[data-tico-welcome-dismiss]').addEventListener('click',()=>{welcome.hidden=true})
    widget.querySelector('[data-tico-intro-talk]').addEventListener('click',()=>{
      openChat(voiceControl)
      setVoice(true)
      speak({clip:introClip,text:intro})
    })
    chat.addEventListener('keydown',event=>{if (event.key==='Escape'){event.stopPropagation();closeChat()}})
    voiceControl.addEventListener('click',()=>{
      setVoice(!voice)
      if (voice) speak(lastReply)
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
    window.addEventListener('pagehide',()=>{pendingAnswer?.abort();stopAudio()})
  }
}
