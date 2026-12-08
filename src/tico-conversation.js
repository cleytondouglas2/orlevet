import { randomBytes } from 'node:crypto'
import { all, one } from './db.js'
import { dateKey } from './care.js'
import { allowsDutyService, functionOf, isClinicalOperator, serviceDepartment } from './staff-functions.js'
import { listPlans, plans, price, retailModule, trialDays } from './plans.js'
import { medicationCounts } from './veterinary.js'
import { partnerCopilot } from './partner.js'
import { TicoRuntimeError } from './tico-runtime.js'

const minute=60000
const voiceTTL=15*minute
const plain=value=>value.replace(/<[^>]*>/g,' ').replace(/[\u0000-\u001f\u007f-\u009f]/g,' ').replace(/\s+/g,' ').trim()
const normalize=value=>value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'})
const unavailable='Au! Não consegui responder a esta pergunta agora. Toque em Tentar novamente.'
const helpFacts=[
  [/\bagend|marc|encaix|horari|confirm.*atend/,'Em Agenda a equipe organiza os horários. Em Solicitações de agenda a equipe confirma ou recusa pedidos do tutor. Agendar com o Tico abre uma revisão antes de salvar.'],
  [/cadast|equipe|funcionar|perfil|permiss/,'Em Equipe e acessos, o proprietário convida usuários e define as funções. O tutor é cadastrado em Tutores. O paciente é cadastrado em Pacientes e vinculado ao tutor.'],
  [/assin|plano|mensal|preco|pagamento|renov/,'Os preços atuais estão na página pública da Orlevet. O proprietário usa Assinatura para conferir, trocar ou pagar o plano por Pix.'],
  [/\bxml\b|\bsefaz\b|\bnf[ce]*[ -]?e?\b|notas? fisca/,'No plano com varejo, o proprietário usa a Central fiscal. Estoque → Entradas por NF-e confere o XML do fornecedor. A autorização fiscal depende dos dados e do certificado da empresa.'],
  [/\bcaixa\b|pdv|vend/,'No varejo, o PDV exige caixa aberto por um operador autorizado. F2 busca, F4 abre o pagamento e F7 abre o controle de caixa.'],
  [/plantao|prontuar|carteir|vacin|internac|exame/,'Os registros clínicos ficam na Central veterinária. A carteira de vacinação pode ser compartilhada com o tutor. O prontuário requer acesso clínico.'],
  [/whatsapp/,'Em Recepção no WhatsApp, o proprietário configura a conta oficial da Meta, e a recepção acompanha confirmações e remarcações. A integração exige credenciais e consentimento.'],
  [/relat[oó]ri|exporta[rç]|excel/,'Em Relatórios, escolha o assunto, o período, o agrupamento e as colunas. É possível baixar Excel, CSV e PDF ou imprimir. Os resultados respeitam a função da pessoa.'],
  [/estoqu|compra|lote|mercador|produto/,'Estoque registra produtos, lotes e validades. O Portal do Parceiro organiza os pedidos de reposição. Entradas por NF-e faz a conferência fiscal.']
]

function medicalAnswer(text) {
  if (/dificuldade (?:para|de) respirar|nao consegue respirar|sem respirar|convulsao|atropelad|envenenad|sangramento intenso/.test(text))
    return 'Au! Se isso está acontecendo com o seu pet, procure atendimento veterinário de urgência agora. Avise a equipe sobre os sinais e quando começaram.'
  if (/qual (?:remedio|medicamento|dose|dosagem|diagnostico)|(?:posso|devo|quanto) (?:dar|administrar|ministrar)|(?:me |um )?diagnostic[ae]|prescrev|calcule a dose|como (?:tratar|curar)|(?:indique|recomende) (?:um )?(?:remedio|medicamento)/.test(text))
    return 'Au! Um veterinário precisa avaliar seu pet para indicar tratamento ou dose. Posso te ajudar a encontrar a agenda ou a organizar os sinais que você quer contar ao profissional.'
  return ''
}

function conversationHistory(form,bad) {
  const question=plain(form.get('q')||'')
  if (!question||question.length>450||Buffer.byteLength(question)>1100) bad('Digite uma pergunta com até 450 caracteres.')
  let history
  try { history=JSON.parse(form.get('history')||'[]') }
  catch { bad('Não consegui ler as mensagens anteriores.') }
  if (!Array.isArray(history)||history.length>8||history.some((turn,i)=>!turn||typeof turn!=='object'||
    turn.role!==(i%2?'assistant':'user')||typeof turn.text!=='string'||turn.text.length>650)) bad('Revise o histórico desta conversa.')
  const prior=[]
  let used=0
  for (const turn of history.slice(-6).reverse()) {
    const text=plain(turn.text).slice(0,290)
    used+=Buffer.byteLength(text)
    if (used>840) break
    if (text) prior.push({role:turn.role,text})
  }
  return {question,history:prior.reverse()}
}

function scopedIntent(question,history) {
  const q=normalize(question)
  const previous=history.filter(item=>item.role==='user').at(-1)?.text
  return previous&&/^(?:e |para |pra |amanha|hoje|ontem|essa |esse |entao )/.test(q)?q+' '+normalize(previous):q
}

async function trustedReadout(ctx,q) {
  const {company,db,user}=ctx
  if (!company) {
    if (/\b(precos?|mensalidade|quanto custa|qual (?:e o )?valor)\b/.test(q)&&/plano|orlevet|assinatura|mensalidade/.test(q)) {
      const rows=await listPlans(db)
      return {text:rows.map(row=>plans[row.code].name+': '+price(row.price_cents)+' por mês').join('. ')+'.',
        label:'Ver planos da Orlevet',url:'/#planos'}
    }
    return null
  }
  const duty=functionOf(company)
  const root=ctx.base+'/empresa/'+company.slug
  const countIntent=/\bquant|resumo|\bhoje\b|\bamanha\b|\bontem\b|pendentes|em atraso|atrasad|\bmeus\b|\bminha\b/.test(q)
  const relative=q.match(/\b(hoje|amanha|ontem)\b/)?.[1]||'hoje'
  const offset={ontem:-1,hoje:0,amanha:1}[relative]
  const date=dateKey(new Date(Date.now()+offset*86400000))
  if (/fatur|vendas fechadas|receita do dia/.test(q)&&/quant|valor|qual|diga|resumo|ontem|hoje|amanha/.test(q)) {
    if (duty!=='owner'||!retailModule(company)) return {text:'Seu perfil não tem acesso ao total de vendas da empresa.'}
    const from=Date.parse(date+'T00:00:00-03:00')
    const row=await one(db,`SELECT COUNT(*) AS sales,COALESCE(SUM(amount),0) AS total FROM sales_carts
      WHERE company_id=? AND closed_at>=? AND closed_at<? AND cancelled_at IS NULL`,company.id,from,from+86400000)
    return {text:'Vendas concluídas em '+date.split('-').reverse().join('/')+': '+row.sales+'. Total registrado no PDV: '+money.format(row.total/100)+'.',
      label:'Conferir vendas',url:root+'/vendas'}
  }
  if (countIntent&&/agend|atend|consulta|horari/.test(q)) {
    const tutor=duty==='tutor', vet=duty==='veterinary'
    if (vet&&!isClinicalOperator(company)) return null
    const rows=await all(db,`SELECT a.status,a.service,a.starts_at FROM appointments a JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id
      ${tutor?'JOIN client_accounts ca ON ca.company_id=p.company_id AND ca.client_id=p.client_id AND ca.client_id=a.booked_client_id AND ca.user_id=?':''}
      WHERE a.company_id=? AND a.starts_at>=? AND a.starts_at<? AND a.partner_hold_until IS NULL${vet?' AND a.veterinarian_id=?':''}`,
    ...(tutor?[user.id]:[]),company.id,date+'T00:00',date+'T24:00',...(vet?[user.id]:[]))
    const scoped=rows.filter(item=>allowsDutyService(company,item.service))
    const pending=scoped.filter(item=>item.status==='Agendado')
    const late=relative==='hoje'?pending.filter(item=>Date.parse(item.starts_at+'-03:00')<Date.now()-15*minute).length:0
    return {text:'Em '+date.split('-').reverse().join('/')+' há '+pending.length+' atendimento(s) aguardando início e '+
      scoped.filter(item=>item.status==='Em atendimento').length+' em atendimento.'+(relative==='hoje'?' '+late+' passaram 15 minutos do horário.':''),
    label:tutor?'Abrir portal do tutor':'Conferir agenda',
    url:tutor?root:vet?root+'/veterinaria?aba=agenda&dia='+date:root+'/agenda?dia='+date}
  }
  if (countIntent&&/medic|\bdoses?\b/.test(q)) {
    if (!isClinicalOperator(company)) return null
    const row=await medicationCounts(ctx)
    return {text:'A fila clínica registra '+row.late+' dose(s) atrasada(s) e '+row.soon+' prevista(s) na próxima hora.',
      label:'Conferir fila de medicações',url:root+'/veterinaria?aba=medicacoes'}
  }
  if (/estoque.*(baixo|critico)|produt.*(faltando|estoque baixo)|quant.*estoque/.test(q)) {
    if (duty!=='owner'||!retailModule(company)) return {text:'Seu perfil não tem acesso ao saldo gerencial de estoque.'}
    const row=await one(db,"SELECT COUNT(*) AS total FROM products WHERE company_id=? AND item_type='goods' AND stock<=5",company.id)
    return {text:'Há '+row.total+' mercadoria(s) com saldo de até cinco unidades.',label:'Conferir estoque',url:root+'/estoque'}
  }
  if (['owner','reception'].includes(duty)&&/mostrar pix|pix pendente|concili|lotes? (?:perto|proxim)|(horarios? para|fila de) encaixe|preparar mensagem de retorno/.test(q))
    return partnerCopilot(ctx,ctx.ticoServices,q,{forbidden:()=>{throw new TicoRuntimeError(403,'Seu perfil não tem acesso a essa consulta.')}})
  return null
}

// Only drafting and creative requests go to the small generative model.
const writingIntent=q=>/^(?:(?:oi|ola)\s+)?(?:por favor\s+)?(?:(?:me )?(?:escrev[ae]|redij[ae]|cri[ae]|fac[ae]|elabor[ae]|mont[ae]|sugir[ae])\b.*\b(?:mensagem|rascunho|texto|slogan|frase|legenda|aviso|convite|poema|historia|conto|piada)\b|(?:me )?(?:conte|conta)\b.*\b(?:historia|conto|piada)\b|continue (?:a |o )?(?:historia|conto)|reescreva|reformule)/.test(q.replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim())
function creativeRequest(question,history) {
  const q=normalize(question)
  if (writingIntent(q)) return true
  const prior=history.filter(turn=>turn.role==='user').at(-1)?.text
  return Boolean(prior&&writingIntent(normalize(prior))&&/^(?:e )?(?:conta (?:mais )?uma|faz (?:outro|outra)|mais (?:curto|curta|formal|leve)|pode continuar)[?.! ]*$/.test(q))
}

function completedBathNotice(question) {
  const match=question.match(/^(?:escreva|redija|crie|faça) (?:uma? )?(?:mensagem|aviso)(?: curto| curta)? (?:avisando|informando|dizendo) que o banho (?:do|da) (?:cachorro |cachorra |pet )?([\p{L}][\p{L}'’-]*(?: [\p{L}][\p{L}'’-]*)?) (?:terminou|acabou|foi concluído)[.!?]?$/iu)
  if (!match) return ''
  return 'Olá! O banho de '+match[1]+' já terminou.'
}

const unrelatedToGuide=q=>writingIntent(q)||/\b(?:piada|historia|poema|conto|traduza)\b/.test(q)
function guideFor(ctx,intent) {
  const duty=ctx.company&&functionOf(ctx.company)
  if (duty==='tutor'||(ctx.company&&serviceDepartment(ctx.company))||unrelatedToGuide(intent)) return ''
  if (!/^(?:como|onde) (?:eu )?(?:abro|acesso|configuro|configurar|organizo|organizar|registro|registrar|vejo|ver|encontro|encontrar|uso|usar|funciona|consulto|consultar|fac[o]|fazer)\b/.test(intent)||/\b(?:integracao|integra|api|automatic|extern|terceiro|legal|rejei|erro|falha)/.test(intent)) return ''
  return helpFacts.find(([pattern])=>pattern.test(intent))?.[1]||''
}

function quickAnswer(ctx,question,intent) {
  const q=normalize(question).replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim()
  const direct=q.replace(/^(?:oi |ola )?tico /,'').replace(/ tico$/,'')
  if (/^(?:qual (?:e )?(?:o )?(?:seu|teu) nome|como (?:voce|vc) se chama|como (?:e )?seu nome|quem e (?:voce|vc|o tico)|quem (?:e|eh) tico|quem (?:e|eh) voce)$/.test(direct)||/^(?:quem|como) (?:e|eh) (?:o )?tico$/.test(q))
    return {text:'Au! Meu nome é Tico, o assistente da Orlevet.'}
  if (/^(?:de onde (?:voce |vc )?(?:veio|e)|quem (?:te criou|criou voce)|qual (?:e )?a sua origem)$/.test(direct))
    return {text:'Au! Fui criado pela Orlevet para ajudar clínicas veterinárias e pet shops. Sou um cachorrinho virtual!'}
  // Match a whole greeting so "Olá, como emito uma nota?" still gets its real answer.
  const greeting=q.replace(/\btico\b/g,' ').replace(/\s+/g,' ').trim()
  const hello='(?:o+i+|ola+|opa|e ai|bom dia|boa tarde|boa noite)'
  const howAreYou='(?:tudo bem|tudo bom|tudo certo|tudo joia|como vai|como (?:voce|vc) (?:esta|ta))'
  if (new RegExp('^(?:'+hello+'(?: '+howAreYou+')?|'+howAreYou+')$').test(greeting))
    return {text:'Au! Tudo bem por aqui. E com você? Como posso te ajudar?'}
  if (/^(?:(?:me )?conte|conta|pode contar|me diga) (?:uma )?piada(?: curta)? (?:sobre |de |com )?(?:um )?(?:cachorro|cao|cachorros)$/.test(q))
    return {text:'Au! Por que o cachorro virou DJ? Porque sabia dar play no latido!'}
  if (/^(?:que|qual) nome (?:eu )?(?:posso dar|devo dar|voce sugere) (?:a|para|pra) (?:(?:um|uma|meu|minha|o|a) )?(?:cachorr[oa]|cao|cadela|gat[oa]|pet)(?: [a-z]+){0,2}$/.test(q))
    return {text:'Au! Que tal Nino, Pipoca ou Bento? Se o seu pet é preto, Ônix ou Sombra também combinam.',petName:true}
  if (/^(?:(?:tico|oi|ola) )?(?:qual (?:e )?a diferenca entre|diferenca entre|compare|o que muda entre) (?:uma? )?(?:coleira e (?:uma? )?peitoral|peitoral e (?:uma? )?coleira)(?: (?:de|para) (?:um |o )?(?:cachorro|cao|pet))?$/.test(q))
    return {text:'A coleira fica no pescoço. O peitoral envolve o tórax e distribui a pressão da guia pelo corpo. O ajuste correto é importante nos dois casos.'}
  if (ctx.company||unrelatedToGuide(q)) return null
  if (/\b(?:equipe|funcionarios|colaboradores)\b/.test(q)&&/\b(?:permissoes|acessos diferentes|niveis de acesso|funcoes diferentes)\b/.test(q))
    return {text:'Sim. O proprietário convida cada pessoa em Equipe e acessos e define sua função. Recepção, veterinário, banho e tosa e hotel têm acesso às ferramentas da própria função.'}
  if (/\b(?:qual|quais) (?:o |os )?planos?\b/.test(q)&&/banho e tosa|hotel|creche/.test(q)&&!/\b(?:quanto|preco|valor)\b/.test(q))
    return {text:'Os planos Pet Shop e Completo incluem banho e tosa, hotel e creche.',label:'Ver planos',url:'/#planos'}
  if (/\b(?:o que (?:eu )?preciso|quais (?:os )?requisitos|como (?:configuro|configurar))\b/.test(q)&&/\b(?:nf e|nfe|nfc e|nfce|notas? fisca(?:l|is))\b/.test(q)&&!/\b(?:nfs e|nfse|notas? (?:fisca(?:l|is) )?de servicos?)\b/.test(q))
    return {text:'Na Central Fiscal, configure os dados do emitente, o certificado digital A1, a numeração e a tributação dos produtos. Para NFC-e, configure também o CSC quando exigido pela sua UF e teste em homologação.'}
  if (/\b(?:logomarca|logotipo|logo)\b/.test(q)&&/\b(?:usar|colocar|personalizar|enviar|empresa)\b/.test(q)&&!/\b(?:integracao|integra|extern|automatic)/.test(q))
    return {text:'O proprietário pode enviar o logotipo, personalizar as cores e configurar o site da empresa para publicação.'}
  if (/^(?:(?:oi|ola) )?(?:o que (?:voce|vc|o tico) (?:faz|pode fazer)|como (?:voce|vc|o tico) (?:pode )?(?:me )?ajuda[r]?|como funciona (?:a )?orlevet)$/.test(q))
    return {text:'Posso explicar os planos e mostrar como a Orlevet ajuda com agenda, prontuário, vendas e banho e tosa. Sobre qual área você quer saber?',label:'Conhecer a Orlevet',url:'/#recursos'}
  if (/\bbanho e tosa\b/.test(q)&&/^(?:(?:oi|ola) )?(?:como|onde) (?:eu )?(?:organizo|organizar|vejo|ver|acompanho|acompanhar|encontro|encontrar|funciona) (?:a )?fila\b/.test(q))
    return {text:'Abra o ambiente Banho e tosa para ver a fila. Ao receber o pet, abra o atendimento e registre cada etapa até a entrega.'}
  if (/\b(?:nfs e|nfse|notas? (?:fisca(?:l|is) )?de servicos?)\b/.test(q))
    return {text:'Para notas de serviço (NFS-e), use o emissor aplicável à empresa. A Central Fiscal da Orlevet emite NF-e e NFC-e para vendas de mercadorias.'}
  if (/\b(?:notas? fisca(?:l|is)|nf e|nfe|nfc e|nfce)\b/.test(q)&&/\b(?:emit[ei]|emissao|tem|faz|suporta|oferece)\b/.test(q)&&!/\b(?:erro|falha|rejei|cancel|xml|corrig|ajuste|devolu|automatic|integracao|api|extern|inclui|qual)/.test(q))
    return {text:'Sim. A Orlevet emite NF-e e NFC-e para vendas de mercadorias nos planos Pet Shop e Completo, após a configuração fiscal da empresa.',label:'Ver planos',url:'/#planos'}
  if (/\b(?:teste(?: gratuito| gratis)?|periodo de teste|7 dias)\b/.test(q)&&/^(?:como|quanto|tem|posso|qual|o que|e )/.test(q))
    return {text:`Você pode testar a Orlevet por ${trialDays} dias sem cobrança automática. Depois, o acesso fica pausado até a confirmação do pagamento por Pix.`,label:'Testar grátis',url:'/cadastro'}
  if (/^(?:como|qual|quais|tem|o que|e )/.test(q)&&/\bplanos?\b/.test(intent)&&!/\b(?:preco|precos|valor|quanto|mensalidade|pagamento|pix|assinatura|trocar|mudar|renovar)\b/.test(q)) {
    const retail=/pet shop|petshop|loja|varejo/.test(q)
    const clinical=/clinica|veterinari/.test(q)
    const plan=retail&&clinical||/completo/.test(q)?plans.completo:retail?plans.petshop:clinical?plans.clinica:null
    if (plan) return {text:plan.name+': '+plan.features.join('; ')+'.',label:'Ver planos',url:'/#planos'}
  }
  return null
}

function assistanceMessages(question,history) {
  const followUp=/^(?:e\s|continue|reescreva|reformule|faz (?:outro|outra)|mais |pode continuar)/.test(normalize(question))
  return [
    {role:'system',content:'Escreva textos curtos em português brasileiro. Use os dados do pedido sem inventar nomes, horários, preços ou funções do sistema.'},
    ...(followUp?history.slice(-4):[]).map(turn=>({role:turn.role,content:turn.text})),
    {role:'user',content:question}
  ]
}

function cleanAnswer(text) {
  const cleaned=plain(text.split(/\n\s*(?:usuário|user|pergunta|explicação do sistema):/i)[0]
    .replace(/https?:\/\/\S+|www\.\S+/gi,'').replace(/[*#`_]|\p{Extended_Pictographic}|\uFE0F/gu,''))
  const snippets=cleaned.match(/[^.!?]+[.!?]+(?=\s|$)/g)
  if (snippets?.length&&snippets.join('').trim().length>=38) return snippets.slice(0,3).map(part=>part.trim()).join(' ').slice(0,450)
  return cleaned.length<=450?cleaned:cleaned.slice(0,450).replace(/\s+\S*$/,'')+'…'
}

export function ticoConversation(engine) {
  const tickets=new Map()
  const usage=new Map()
  const audioCache=new Map()
  let audioBytes=0

  function removeAudio(token) {
    const cached=audioCache.get(token)
    if (cached) audioBytes-=cached.length
    audioCache.delete(token)
  }

  function budget(scope,type,limit) {
    const now=Date.now()
    if (usage.size>=2000) for (const [key,value] of usage) if (value.until<=now) usage.delete(key)
    const key=type+':'+scope
    const prior=usage.get(key)
    if (prior?.until>now) {
      if (prior.count>=limit) throw new TicoRuntimeError(429,'Au! Muitas mensagens em pouco tempo. Dá um minutinho e tenta de novo.')
      prior.count+=1
      return
    }
    if (usage.size>=2200) usage.delete(usage.keys().next().value)
    usage.set(key,{count:1,until:now+minute})
  }

  function voiceRequest(scope,text) {
    const now=Date.now()
    for (const [key,value] of tickets) if (value.expires<=now) {tickets.delete(key);removeAudio(key)}
    if (tickets.size>=160) {
      const oldest=tickets.keys().next().value
      tickets.delete(oldest)
      removeAudio(oldest)
    }
    const token=randomBytes(28).toString('base64url')
    tickets.set(token,{scope,text,expires:now+voiceTTL})
    return token
  }

  return async function request(ctx,action,{bad,missing}) {
    const {req,res,user,company,form}=ctx
    const controller=new AbortController()
    const stop=()=>{if (!res.writableEnded) controller.abort()}
    res.once('close',stop)
    const scope=user?[ctx.base||'public',company?.id||0,user.id].join(':'):'visitor'
    try {
      budget(user?scope:'network:'+(req.socket.remoteAddress||'local'),action,user?16:22)
      if (action==='voz') {
        const token=form.get('token')||''
        if (!/^[A-Za-z0-9_-]{38}$/.test(token)) bad('Identificador de áudio inválido.')
        const ticket=tickets.get(token)
        if (!ticket||ticket.expires<=Date.now()||ticket.scope!==scope) missing()
        try {
          const cached=audioCache.get(token)
          if (cached) return {audio:cached}
          if (!engine) throw new Error()
          const audio=await engine.voice(ticket.text,controller.signal)
          if (audio.length<=1024*1024&&tickets.get(token)===ticket) {
            removeAudio(token)
            while (audioBytes+audio.length>3*1024*1024) removeAudio(audioCache.keys().next().value)
            audioCache.set(token,audio)
            audioBytes+=audio.length
          }
          return {audio}
        } catch (error) {
          if (controller.signal.aborted) throw error
          throw new TicoRuntimeError(503,'O áudio desta resposta está indisponível. Você pode tentar ouvir novamente.')
        }
      }
      const {question,history}=conversationHistory(form,bad)
      const intent=scopedIntent(question,history)
      const creative=creativeRequest(question,history)
      const direct=quickAnswer(ctx,question,intent)
      const medical=medicalAnswer(normalize(question))
      const reply=medical&&!direct?.petName?{text:medical}:direct||(creative?null:await trustedReadout(ctx,intent))
      let text=reply?.text||(creative?completedBathNotice(question):'')
      if (!text&&!creative) text=guideFor(ctx,intent)||
        'Au! Não tenho uma informação confirmada sobre isso. Se for sobre a Orlevet, diga qual tela ou função você quer usar que eu tento te orientar.'
      if (!text) {
        try {
          if (!engine) throw new Error()
          text=cleanAnswer(await engine.answer(assistanceMessages(question,history),controller.signal))
          if (!text) throw new Error()
        } catch (error) {
          if (controller.signal.aborted) throw error
          const guide=guideFor(ctx,intent)
          if (!guide) throw new TicoRuntimeError(503,unavailable)
          text=guide
        }
      }
      return {json:{text,token:voiceRequest(scope,text),url:reply?.url,label:reply?.label}}
    } finally {
      res.off('close',stop)
    }
  }
}
