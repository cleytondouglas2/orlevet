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
const unavailable='Au! A conversa com IA está indisponível agora. As opções abaixo abrem as áreas da Orlevet.'
const profileNotes={
  owner:'O proprietário administra módulos contratados e gerencia Equipe e acessos. Ajude com navegação, organização e uso.',
  reception:'A recepção usa Agenda, Solicitações de agenda, cadastro de tutores e, se houver varejo, PDV e caixa.',
  veterinary:'A Central veterinária reúne Agenda clínica, Prontuários, Vacinação e Internações. Passagem de plantão reúne registros da internação.',
  grooming:'No ambiente Banho e tosa, abra a fila, receba o pet e registre cada etapa até a entrega.',
  boarding:'Em Hotel e creche, veja o mapa de vagas. Abra o atendimento para registrar entrada, etapas e retirada.',
  tutor:'Em Meus animais, o tutor vê o que a clínica publicou. Para marcar, abra Solicitar atendimento. Use Chegada e retirada para as visitas.'
}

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

function assistanceMessages(ctx,question,history,intent,readout) {
  const company=ctx.company
  const duty=company&&functionOf(company)
  const department=company&&serviceDepartment(company)
  const restricted=duty==='tutor'||Boolean(department)
  const guide=!restricted?helpFacts.find(([pattern])=>pattern.test(intent))?.[1]:''
  const persona='Você é Tico, o cachorrinho assistente da Orlevet. Responda só à última pergunta, em português brasileiro, com simpatia. Escreva até duas frases curtas. Se pedirem um texto, escreva o texto solicitado.'
  const profile=profileNotes[duty]||'A Orlevet é um sistema para clínicas e pet shops. A área pública só tem informações gerais.'
  const publicGuide=company?'':`A Orlevet oferece ${trialDays} dias gratuitos. Depois o acesso fica pausado até o pagamento por Pix. O plano Clínica Veterinária tem agenda clínica, prontuário, vacinação, receitas, exames e internação. Pet Shop tem PDV, estoque, banho e tosa, hotel e creche. O plano Completo tem os dois módulos. Use apenas estes fatos e as orientações fornecidas para falar sobre a plataforma. Não invente funções, preços ou integrações.`
  const q=normalize(question)
  const followUp=/^(?:e\s|para |pra |amanha|hoje|ontem|essa |esse |entao )|\b(?:isso|aquilo|reescreva|resuma|explica melhor|mais curto|meu nome)\b/.test(q)
  const writing=/\b(?:mensagem|rascunho|escreva|redija)\b/.test(q)
  if (readout) return [
    {role:'system',content:'Você é Tico, assistente da Orlevet. Escreva em português brasileiro uma frase curta para apresentar os dados que serão mostrados ao usuário. Use somente o assunto dado. Não inclua números, resultados, previsões, nomes nem instruções clínicas.'},
    {role:'user',content:'Apresente a consulta '+(readout.label?.toLowerCase()||'sobre permissões do perfil')+'.'}
  ]
  return [
    {role:'system',content:[persona,writing?'':publicGuide,guide&&!writing?profile:'',guide&&!writing?'Use esta orientação da Orlevet: '+guide:'',
      writing?'Escreva uma mensagem que a equipe possa copiar. Exemplo de tom: “Oi! Passando pra te lembrar do atendimento. Se precisar de ajuda, é só falar com a gente.” Comece pela mensagem. Evite inventar nomes e horários.':''].filter(Boolean).join(' ')},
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
    for (const [key,value] of tickets) if (value.expires<=now) tickets.delete(key)
    if (tickets.size>=160) tickets.delete(tickets.keys().next().value)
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
      if (!engine) throw new TicoRuntimeError(503,unavailable)
      budget(user?scope:'network:'+(req.socket.remoteAddress||'local'),action,user?16:22)
      if (action==='voz') {
        const token=form.get('token')||''
        if (!/^[A-Za-z0-9_-]{38}$/.test(token)) bad('Identificador de áudio inválido.')
        const ticket=tickets.get(token)
        if (!ticket||ticket.expires<=Date.now()||ticket.scope!==scope) missing()
        try { return {audio:await engine.voice(ticket.text,controller.signal)} }
        catch (error) {
          if (controller.signal.aborted||error instanceof TicoRuntimeError) throw error
          throw new TicoRuntimeError(503,'O áudio desta resposta está indisponível. Você pode tentar ouvir novamente.')
        }
      }
      const {question,history}=conversationHistory(form,bad)
      const intent=scopedIntent(question,history)
      const medical=medicalAnswer(normalize(question))
      const readout=medical?null:await trustedReadout(ctx,intent)
      let text=medical
      if (!text) {
        try {
          const generated=cleanAnswer(await engine.answer(assistanceMessages(ctx,question,history,intent,readout),controller.signal))
          if (readout) {
            // Keep numbers and operational details authoritative even if the model improvises.
            const greeting=/^au\b/i.test(generated)&&!/^au\b/i.test(readout.text)?'Au! ':''
            text=greeting+readout.text
          } else text=generated
          if (!text) throw new TicoRuntimeError(503,unavailable)
        } catch (error) {
          if (controller.signal.aborted) throw error
          if (!readout) throw error instanceof TicoRuntimeError?error:new TicoRuntimeError(503,unavailable)
          text=readout.text
        }
      }
      return {json:{text,token:voiceRequest(scope,text),url:readout?.url,label:readout?.label}}
    } finally {
      res.off('close',stop)
    }
  }
}
