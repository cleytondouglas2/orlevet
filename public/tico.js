{
  const widget=document.querySelector('[data-tico-context]')
  if (widget) {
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
    let intro='Au-au! Sou o Tico. Tô aqui pra farejar o que você procura na Orlevet!'
    let introClip='intro'
    let voice=false, audioRequest=0, poseTimer, introTimer
    let topics=[]
    const topic=(clip,label,regex,answer,route)=>({clip,label,regex,answer,route})
    const account=topic('sign-in','Entrar',/entr|log|conta|senha|convite|acess/,'Au! Abra o login para entrar. Se o acesso for novo, use o convite da sua empresa.','/login')

    if (context.kind==='veterinary') {
      intro='Au-au, '+context.first+'! Sou o Tico. Posso aujudar a encontrar a agenda clínica, prontuários, internações e vacinas.'
      const vet=root+'/veterinaria?aba='
      topics=[
        topic(null,'Agenda clínica',/agend|atend|consulta|remarc/,'Au! Abra a agenda para ver seus horários ou remarcar um atendimento.',vet+'agenda'),
        topic(null,'Prontuários',/pacient|pet|animal|tutor|prontuar/,'Fareje pelo nome do pet ou tutor para abrir a ficha veterinária.',vet+'prontuarios'),
        topic(null,'Internações',/intern|leito|alta/,'Aqui ficam os pacientes internados e o mapa de leitos.',vet+'internacoes'),
        topic(null,'Horários de medicação',/medic|dose|horar|vermif/,'Au! Veja quais doses estão atrasadas ou previstas para as próximas horas.',vet+'medicacoes'),
        topic(null,'Vacinação',/vacin|reforc|carteira/,'As carteiras digitais e os reforços ficam no bloco de vacinação.',vet+'vacinas'),
        topic(null,'Exames',/exame|laborator|amostra/,'Use a fila de exames para acompanhar coleta, análise e liberação.',root+'/cuidados?area=lab')
      ]
    } else if (context.kind==='department') {
      const label=context.department==='grooming'?'Banho e tosa':'Hotelzinho e creche'
      intro='Au-au, '+context.first+'! Posso aujudar a acompanhar os pets e os horários do seu setor.'
      topics=[topic(null,label,/pet|banho|tosa|hotel|creche|hosped|etapa/,'Au! Aqui você acompanha a chegada, o andamento e a entrega de cada pet.',root+'/cuidados?area='+context.department),
        topic(null,'Agenda do setor',/agend|horario|reserv/,'Vou mostrar os horários do seu setor.',root+'/agenda'),
        topic(null,'Solicitações de agenda',/solicit|pedido/,'Confira os pedidos dos tutores para seu setor.',root+'/solicitacoes')]
    } else if (context.kind==='workspace') {
      introClip='intro-workspace'
      intro='Au-au, '+context.first+'! Sou o Tico, de plantão na '+context.company+' com as quatro patas. Posso aujudar com o caixa, a agenda e o estoque!'
      topics=[
        topic('cash','Abrir ou fechar caixa',/abrir|fech|troco|caix|permiss|autoriz/,'Au-au! O PDV abre com um caixa autorizado. Na hora de fechar, finalize ou cancele a venda em andamento e informe quanto dinheiro contou. O administrador libera abertura e fechamento em Equipe e acessos.',root+'/pdv/caixa'),
        topic('pdv','Lançar venda no PDV',/pdv|vend|itens|carrinh|pagament/,'Faro de caixa! No terminal, use F2 para buscar, F3 para cancelar e F4 para ir ao pagamento. F7 abre o controle de caixa.',root+'/pdv'),
        topic(context.retail?'agenda':null,'Organizar a agenda',/agend|horario|atend|consulta|marcar/,
          'Bora farejar um horário! A agenda mostra os atendimentos.'+(context.retail?' Após concluir um atendimento, use Cobrar no PDV.':''),root+'/agenda'),
        topic('stock','Consultar estoque',/estoqu|produt|ração|racao|mercadoria|sku|ncm|cest|barcode|codig/,'Au! No estoque você encontra mercadorias e serviços. O administrador pode consultar a ficha fiscal do produto pelo nome ou código de barras.',root+'/estoque'),
        topic('patients','Encontrar pacientes',/pacient|pet|animal|tutor|prontuar/,'Cadastros de pacientes ficam aqui. A equipe com CRMV cadastrado acessa o prontuário pelo paciente.',root+'/pacientes')
      ]
      if (!context.retail) {
        introClip=null
        intro='Au-au, '+context.first+'! Sou o Tico. Posso aujudar a encontrar a agenda e as configurações da clínica.'
        topics=topics.filter(item=>!['cash','pdv','stock'].includes(item.clip))
      }
      if (context.duty==='reception') {
        introClip=null
        intro='Au-au, '+context.first+'! Posso aujudar com a agenda, os cadastros e os encaixes'+(context.retail?' e com seu caixa':'')+'!'
        topics=topics.filter(item=>item.clip!=='stock')
      }
      if (context.role==='owner'&&context.subscription) topics.push(topic(null,'Minha assinatura',/pix|assina|mensal|plano|renov/,'Au! Consulte o prazo e gere o Pix na página Assinatura.',root+'/assinatura'))
      if (context.retail&&context.role==='owner'&&!context.demo) topics.push(topic('invoices','Emitir nota fiscal',/nota|fisc|nf-e|nfc|cfop|cst|csosn/,'Achei! Em NF-e e NFC-e, confira o emitente. Nas vendas de mercadorias, complete a ficha fiscal antes de emitir.',root+'/fiscal'))
      if (context.role==='owner') topics.push(topic('team','Equipe e acessos',/equipe|operador|funcionari/,'Pata na equipe! Abra Equipe e acessos para convidar profissionais e ajustar as permissões.',root+'/equipe'))
      if (context.retail&&(context.role==='owner'||context.review)) topics.push(topic('discount','Aprovar desconto',/descont|retaguarda/,'Os descontos solicitados ficam na retaguarda. Abra a solicitação para conferir o motivo e tomar uma decisão.',root+'/retaguarda'))
    } else if (context.kind==='site') {
      introClip='intro-site'
      intro='Au-au! Eu sou o Tico. Posso mostrar os serviços da '+context.company+' e o caminho para o portal do tutor.'
      topics=[account]
      if (context.services) topics.unshift(topic('services','Ver serviços',/servic|banho|consulta|tosa|vacina/,'Au! Os serviços da empresa estão logo abaixo.','#servicos'))
      if (context.contact) topics.push(topic('contact','Ver contato',/contat|endere|telefon|ligar/,'Farei o caminho! Veja os canais de contato publicados pela empresa.','#contato'))
    } else if (context.kind==='tutor') {
      introClip='intro-tutor'
      intro='Au-au, '+context.first+'! Quer encontrar seus pets ou os atendimentos que a clínica compartilhou?'
      topics=[topic('pets','Meus pets',/pet|anim|pacient|consult|atend|histor/,'Vem comigo! Seu portal reúne os pets vinculados à sua conta e os atendimentos disponíveis.',root)]
    } else if (context.kind==='admin') {
      topics=[topic('admin','Gerenciar empresas',/empresa|cadast|public|site|liber/,'Au! Na área de administração você cadastra empresas e revisa os sites enviados para publicação.',root+'/admin')]
    } else if (context.kind==='subscription') {
      topics=[topic(null,'Renovar acesso',/pix|assina|mensal|plano|renov/,'Au! O painel volta a funcionar assim que o pagamento for confirmado.',root+'/assinatura')]
    } else if (context.kind==='account') {
      topics=[topic('spaces','Meus espaços',/espac|empresa|login|acess/,'Aqui você encontra as empresas e portais vinculados à sua conta.',root+'/espacos')]
    } else {
      topics=[account,topic(null,'Testar por 7 dias',/teste|gratis|cadastro|plano|assina/,'Au-au! Cadastre sua empresa e experimente um dos planos por sete dias.','/cadastro'),topic('product','Conhecer a Orlevet',/recurs|orlevet|pet|agend|venda|sistem|funcion/,'Au-au! Temos agenda, prontuários, controle de estoque, vendas e emissão fiscal. Vem espiar os recursos!','/divulgacao#recursos')]
    }
    let lastClip=introClip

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
    }
    function setVoice(enabled) {
      voice=enabled
      voiceControl.textContent=voice?'Silenciar Tico':'Ouvir o Tico'
      voiceControl.dataset.ticoVoice=voice?'on':'off'
      audioStatus.hidden=true
      if (!voice) stopAudio()
    }
    function audioFailed() {
      setVoice(false)
      audioStatus.hidden=false
    }
    function speak(clip) {
      if (!clip) {stopAudio();return}
      const request=++audioRequest
      audioStatus.hidden=true
      const src='/assets/tico-audio/'+clip+'.mp3?v=3'
      if (audio.getAttribute('src')!==src||audio.error) audio.src=src
      else audio.currentTime=0
      audio.play().catch(()=>{
        if (request===audioRequest) audioFailed()
      })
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
    }
    async function respond(question,selected) {
      message(question,false)
      const normalized=question.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
      const trick=!selected&&[
        [/\b(lat[ea]|latido|latir|au[- ]au)\b/,'bark','Au-au! Latido nanico, presença gigante!'],
        [/\b(pul[ae]|pular|pulinho|truque)\b/,'jump','Au! Ufa... viu meu pulinho? Tô até cansadinho!'],
        [/\b(sent[ae]|sentar|sentado)\b/,'sit','Sentei! Sou pequeno, mas levo o plantão a sério.'],
        [/\b(coc[ae]|cocar|coceira)\b/,'scratch','Peraí... essa orelha merece uma coçadinha.'],
        [/\b(rabinho|balanca|abana)\b/,'idle','Rabinho em serviço!']
      ].find(([pattern])=>pattern.test(normalized)&&normalized.split(/\s+/).length<=6)
      if (!trick&&!selected&&context.copilot&&/resumo|hoje|atras|encaix|mostrar pix|mostr[ae] os pix|concili|vencim|rascunh|preparar mensage/.test(normalized)) {
        try {
          const response=await fetch(root+'/parceiro/tico?'+new URLSearchParams({q:question}))
          if (!response.ok||response.redirected) throw new Error()
          const live=await response.json()
          message(live.text,true,live.url,live.label)
          poseFrame('sit')
          if (voice&&window.speechSynthesis&&window.SpeechSynthesisUtterance) {
            const localVoice=window.speechSynthesis.getVoices().find(candidate=>candidate.localService&&/^pt\b/i.test(candidate.lang))
            if (localVoice) {
              stopAudio()
              window.speechSynthesis.cancel()
              const phrase=new SpeechSynthesisUtterance(live.text)
              phrase.voice=localVoice
              phrase.lang=localVoice.lang
              phrase.pitch=1.45
              phrase.rate=.96
              window.speechSynthesis.speak(phrase)
            }
          }
          return
        } catch { message('Au! A consulta da empresa não abriu agora.',true,root+'/parceiro','Abrir Portal do Parceiro');return }
      }
      const match=selected||topics.find(item=>item.regex.test(normalized))
      const greeting=/\b(oi|ola|au|bom dia)\b/.test(normalized)
      const answer=trick?.[2]||match?.answer||(greeting?intro:'Inclinei a orelhinha aqui. Tente um dos assuntos abaixo que eu mostro o caminho.')
      lastClip=trick?.[1]||(match?match.clip:greeting?introClip:'help')
      message(answer,true,trick?undefined:match?.route,match?.label)
      if (trick) poseFrame(trick[1],'sit',trick[1]==='scratch'?1560:1280)
      else poseFrame('sit')
      if (voice) speak(lastClip)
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
      window.speechSynthesis?.cancel()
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
    widget.hidden=false
    audio.addEventListener('error',()=>{if (voice&&audio.error) audioFailed()})
    launcher.addEventListener('click',()=>{
      if (!chat.hidden) return closeChat()
      openChat()
      if (voice) speak(lastClip)
    })
    widget.querySelector('[data-tico-close]').addEventListener('click',closeChat)
    widget.querySelector('[data-tico-welcome-dismiss]').addEventListener('click',()=>{welcome.hidden=true})
    widget.querySelector('[data-tico-intro-talk]').addEventListener('click',()=>{
      openChat(voiceControl)
      setVoice(true)
      speak(introClip)
    })
    chat.addEventListener('keydown',event=>{if (event.key==='Escape'){event.stopPropagation();closeChat()}})
    voiceControl.addEventListener('click',()=>{
      setVoice(!voice)
      if (voice) speak(lastClip)
    })
    widget.querySelector('[data-tico-form]').addEventListener('submit',event=>{
      event.preventDefault()
      const question=input.value.trim()
      if (!question) return
      input.value=''
      respond(question)
      input.focus()
    })
    if (['workspace','department','site','tutor'].includes(context.kind)) {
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
  }
}
