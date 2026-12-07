{
  const widget=document.querySelector('[data-tico-context]')
  if (widget) {
    const context=JSON.parse(decodeURIComponent(widget.dataset.ticoContext))
    const launcher=widget.querySelector('[data-tico-open]')
    const dog=widget.querySelector('[data-tico-pose]')
    const chat=widget.querySelector('.tico-chat')
    const welcome=widget.querySelector('[data-tico-welcome]')
    const voiceControl=widget.querySelector('[data-tico-voice]')
    const log=widget.querySelector('[data-tico-log]')
    const input=widget.querySelector('[name=question]')
    const topicsBox=widget.querySelector('[data-tico-topics]')
    const motion=matchMedia('(prefers-reduced-motion: reduce)')
    const synth=window.speechSynthesis
    const staticFrame='/assets/tico.webp?v=2'
    const frames={idle:'/assets/tico-idle.webp',sit:'/assets/tico-sit.webp',jump:'/assets/tico-jump.webp',
      scratch:'/assets/tico-scratch.webp',bark:'/assets/tico-bark.webp'}
    const root=context.root||''
    let intro='Au-au! Sou o Tico. Tô aqui pra farejar o que você procura na Orlevet!'
    let voice=false, poseTimer, introTimer, lastReply=intro
    let topics=[]
    const topic=(label,regex,answer,route)=>({label,regex,answer,route})
    const account=topic('Entrar',/entr|log|conta|senha|convite|acess/,'Au! Abra o login para entrar. Se o acesso for novo, use o convite da sua empresa.','/login')

    if (context.kind==='workspace') {
      intro='Au-au, '+context.first+'! Sou o Tico, de plantão na '+context.company+' com as quatro patas. Posso aujudar com o caixa, a agenda e o estoque!'
      topics=[
        topic('Abrir ou fechar caixa',/abrir|fech|troco|caix|permiss|autoriz/,'Au-au! O PDV abre com um caixa autorizado. Na hora de fechar, finalize ou cancele a venda em andamento e informe quanto dinheiro contou. O administrador libera abertura e fechamento em Equipe e acessos.',root+'/pdv/caixa'),
        topic('Lançar venda no PDV',/pdv|vend|itens|carrinh|pagament/,'Faro de caixa! No terminal, use F2 para buscar, F3 para cancelar e F4 para ir ao pagamento. F7 abre o controle de caixa.',root+'/pdv'),
        topic('Organizar a agenda',/agend|horario|atend|consulta|marcar/,'Bora farejar um horário! A agenda mostra os atendimentos. Após concluir um atendimento, use Cobrar no PDV.',root+'/agenda'),
        topic('Consultar estoque',/estoqu|produt|ração|racao|mercadoria|sku|ncm|cest|barcode|codig/,'Au! No estoque você encontra mercadorias e serviços. O administrador pode consultar a ficha fiscal do produto pelo nome ou código de barras.',root+'/estoque'),
        topic('Encontrar pacientes',/pacient|pet|animal|tutor|prontuar/,'Cadastros de pacientes ficam aqui. A equipe com CRMV cadastrado acessa o prontuário pelo paciente.',root+'/pacientes')
      ]
      if (context.role==='owner'&&!context.demo) topics.push(topic('Emitir nota fiscal',/nota|fisc|nf-e|nfc|cfop|cst|csosn/,'Achei! Em NF-e e NFC-e, confira o emitente. Nas vendas de mercadorias, complete a ficha fiscal antes de emitir.',root+'/fiscal'))
      if (context.role==='owner') topics.push(topic('Equipe e acessos',/equipe|operador|funcionari/,'Pata na equipe! Abra Equipe e acessos para convidar profissionais e ajustar as permissões.',root+'/equipe'))
      if (context.role==='owner'||context.review) topics.push(topic('Aprovar desconto',/descont|retaguarda/,'Os descontos solicitados ficam na retaguarda. Abra a solicitação para conferir o motivo e tomar uma decisão.',root+'/retaguarda'))
    } else if (context.kind==='site') {
      intro='Au-au! Eu sou o Tico. Posso mostrar os serviços da '+context.company+' e o caminho para o portal do tutor.'
      topics=[account]
      if (context.services) topics.unshift(topic('Ver serviços',/servic|banho|consulta|tosa|vacina/,'Au! Os serviços da empresa estão logo abaixo.','#servicos'))
      if (context.contact) topics.push(topic('Ver contato',/contat|endere|telefon|ligar/,'Farei o caminho! Veja os canais de contato publicados pela empresa.','#contato'))
    } else if (context.kind==='tutor') {
      intro='Au-au, '+context.first+'! Quer encontrar seus pets ou os atendimentos que a clínica compartilhou?'
      topics=[topic('Meus pets',/pet|anim|pacient|consult|atend|histor/,'Vem comigo! Seu portal reúne os pets vinculados à sua conta e os atendimentos disponíveis.',root)]
    } else if (context.kind==='admin') {
      topics=[topic('Gerenciar empresas',/empresa|cadast|public|site|liber/,'Au! Na área de administração você cadastra empresas e revisa os sites enviados para publicação.',root+'/admin')]
    } else if (context.kind==='account') {
      topics=[topic('Meus espaços',/espac|empresa|login|acess/,'Aqui você encontra as empresas e portais vinculados à sua conta.',root+'/espacos')]
    } else {
      topics=[account,topic('Conhecer a Orlevet',/recurs|orlevet|pet|agend|venda|sistem|funcion/,'Au-au! Temos agenda, prontuários, controle de estoque, vendas e emissão fiscal. Vem espiar os recursos!','/divulgacao#recursos')]
    }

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
    const speak=message=>{
      if (!synth||!window.SpeechSynthesisUtterance) return
      synth.cancel()
      const speech=new SpeechSynthesisUtterance(message)
      speech.lang='pt-BR'
      const brazilian=synth.getVoices().filter(item=>item.lang.toLowerCase().replace('_','-')==='pt-br')
      const pt=brazilian.find(item=>/natural|premium|enhanced|luciana|francisca/i.test(item.name))||brazilian[0]
      if (pt) speech.voice=pt
      speech.pitch=1.13
      speech.rate=0.97
      synth.speak(speech)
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
      if (agent) lastReply=text
    }
    function respond(question,selected) {
      message(question,false)
      const normalized=question.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
      const trick=!selected&&[
        [/\b(lat[ea]|latido|latir|au au)\b/,'bark','Au! Au-au! Latido nanico, presença gigante.'],
        [/\b(pul[ae]|pular|pulinho|truque)\b/,'jump','Um, dois... au! Viu meu pulinho?'],
        [/\b(sent[ae]|sentar|sentado)\b/,'sit','Sentei! Sou pequeno, mas levo o plantão a sério.'],
        [/\b(coc[ae]|cocar|coceira)\b/,'scratch','Peraí... essa orelha merece uma coçadinha.'],
        [/\b(rabinho|balanca|abana)\b/,'idle','Rabinho em serviço!']
      ].find(([pattern])=>pattern.test(normalized)&&normalized.split(/\s+/).length<=6)
      const match=selected||topics.find(item=>item.regex.test(normalized))
      const answer=trick?.[2]||match?.answer||(/\b(oi|ola|au|bom dia)\b/.test(normalized)?intro:
        'Inclinei a orelhinha aqui. Tente um dos assuntos abaixo que eu mostro o caminho.')
      message(answer,true,trick?undefined:match?.route,match?.label)
      if (trick) poseFrame(trick[1],'sit',trick[1]==='scratch'?1560:1280)
      else poseFrame('sit')
      if (voice) speak(answer)
    }
    function openChat() {
      clearTimeout(introTimer)
      welcome.hidden=true
      chat.hidden=false
      launcher.setAttribute('aria-expanded','true')
      launcher.setAttribute('aria-label','Fechar conversa com Tico')
      if (!log.childNodes.length) message(intro)
      poseFrame('sit')
      input.focus({preventScroll:true})
    }
    function closeChat() {
      chat.hidden=true
      launcher.setAttribute('aria-expanded','false')
      launcher.setAttribute('aria-label','Abrir conversa com Tico')
      synth?.cancel()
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
    voiceControl.hidden=!synth||!window.SpeechSynthesisUtterance
    widget.querySelector('[data-tico-intro-talk]').hidden=voiceControl.hidden
    launcher.addEventListener('click',()=>chat.hidden?openChat():closeChat())
    widget.querySelector('[data-tico-close]').addEventListener('click',closeChat)
    widget.querySelector('[data-tico-welcome-dismiss]').addEventListener('click',()=>{welcome.hidden=true})
    widget.querySelector('[data-tico-intro-talk]').addEventListener('click',()=>{poseFrame('sit','idle',3800);speak(intro)})
    chat.addEventListener('keydown',event=>{if (event.key==='Escape'){event.stopPropagation();closeChat()}})
    voiceControl.addEventListener('click',()=>{
      voice=!voice
      voiceControl.setAttribute('aria-pressed',String(voice))
      voiceControl.setAttribute('aria-label',voice?'Desativar voz do Tico':'Ativar voz do Tico')
      if (voice) {poseFrame('sit');speak(lastReply)}
      else synth.cancel()
    })
    widget.querySelector('[data-tico-form]').addEventListener('submit',event=>{
      event.preventDefault()
      const question=input.value.trim()
      if (!question) return
      input.value=''
      respond(question)
      input.focus()
    })
    if (context.kind==='workspace'||context.kind==='site'||context.kind==='tutor') {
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
