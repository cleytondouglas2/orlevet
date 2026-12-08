import qrcode from 'qrcode'
import { button, card, chip, dateTime, e, field, flash, headline, icon, link, shell, brand } from './view.js'
import { displayDate, displayTime, workflows } from './care.js'
import { startForm } from './care-pages.js'
import { allowsCareKind, isClinicalOperator, serviceDepartment } from './staff-functions.js'
import { bedsideData, clinicalPhotos } from './clinical-toolkit.js'
import { canVisitCash, displayTicket, hasReception, mobilityRoot, retailCase, tutorVisitData, visitDay, visitQueue, visitRoot } from './connected-visits.js'

export const visitStyles=['/assets/fieldwork.css?v=1']
export const visitScripts=['/assets/jsqr.js','/assets/fieldwork.js?v=1']
export const visitAssets={styles:visitStyles,scripts:visitScripts}
const hidden=(key,value)=>`<input type="hidden" name="${e(key)}" value="${e(value)}">`
export const visitForm=(ctx,action,label,fields='',symbol='check')=>startForm(ctx,mobilityRoot(ctx)+'/acao/'+action,fields+button(label,symbol))
export const issueTag=(ctx,kind,target)=>visitForm(ctx,'emitir-qr','Abrir identificação QR',hidden('kind',kind)+hidden('id',target),'barcode')
export function scanField(label,name,mode='visit') {
  return `<div class="fieldwork-scan" data-scan-field="${e(mode)}"><label class="field"><span>${e(label)}</span>
    <input name="${e(name)}" required maxlength="270" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
    <button type="button" class="button secondary" data-camera>${icon('search')} Usar câmera</button>
    <video playsinline muted hidden></video><p role="status" data-camera-status></p></div>`
}
const grid=(...items)=>'<div class="fieldwork-grid">'+items.join('')+'</div>'
const row=(label,details,actions='')=>`<article class="fieldwork-row"><div><strong>${e(label)}</strong><p>${e(details)}</p></div><div class="fieldwork-actions">${actions}</div></article>`
const list=(items,render,empty='Nenhum registro nesta fila.')=>items.length?items.map(render).join(''):`<p>${e(empty)}</p>`
const group=(title,body)=>`<details class="fieldwork-details"><summary>${e(title)}</summary>${body}</details>`
const cssWrap=content=>`<div class="fieldwork">${content}</div>`
function visitShell(ctx,title,description,content,action='') {
  return shell(ctx,title,cssWrap(`<header class="fieldwork-hero"><div><span>ORLEVET · VISITAS CONECTADAS</span><h1>${e(title)}</h1><p>${e(description)}</p></div>
    <div class="fieldwork-actions">${action}</div></header>`+flash(ctx.url.searchParams.has('salvo')?'Alteração registrada.':'')+content),visitAssets)
}
const qrData=value=>qrcode.toDataURL(value,{width:288,margin:4,errorCorrectionLevel:'M'})
const qrImage=(source,alt)=>`<img class="fieldwork-qr" src="${e(source)}" width="224" height="224" alt="${e(alt)}">`
export function identityPath(ctx,code) { return mobilityRoot(ctx)+'/visita/'+code }

export async function mobilityHome(ctx,errors) {
  if (ctx.company.role==='tutor') return tutorVisitPage(ctx,errors)
  const base=mobilityRoot(ctx)
  const desk=hasReception(ctx)
  const {visits,lobby}=desk?await visitQueue(ctx):{visits:[],lobby:null}
  const department=serviceDepartment(ctx.company)
  return visitShell(ctx,desk?'Chegadas e painel de chamada':'Leitura de visitas',
    desk?'Confirme a chegada, chame a senha e acompanhe o deslocamento do pet entre os setores.':'Use a identificação da visita para abrir a etapa do seu setor.',
    grid(card('Ler a identificação',`<form method="get" action="${base}/ler" class="stack">${scanField('Código ou link da etiqueta','code')}${button('Abrir visita','arrow')}</form>`),
      ...(desk?[card('Painel e totem',lobby?.enabled?`<div class="fieldwork-actions">
        ${link('Abrir painel de chamadas','/recepcao/'+lobby.code,'activity')}${link('Abrir totem','/recepcao/'+lobby.code+'/totem','barcode')}</div>
        ${ctx.company.role==='owner'&&!ctx.demo?group('Configurações dos links',visitForm(ctx,'renovar-painel','Substituir links')+visitForm(ctx,'desativar-painel','Desativar painel e totem','','x')):''}`:
        (ctx.company.role==='owner'&&!ctx.demo?visitForm(ctx,'ativar-painel','Ativar painel e totem','','activity'):'<p>O proprietário pode ativar o painel da recepção.</p>'),
        'O painel exibe só as senhas chamadas. O totem lê o passe temporário emitido no portal do tutor.')]:[]),
      ...(department||desk?[card('Modo offline','<p>Prepare a fila neste dispositivo. O modo offline registra chegadas e etapas de serviço para enviar na reconexão.</p>'+
        link('Preparar para internet instável',base+'/offline','box'))]:[]))+
    (desk?card('Agenda de hoje',list(visits,item=>row(item.pet+' · '+item.service,dateTime(item.starts_at)+' · '+(item.checkin_id?displayTicket(item.checkin_id):item.status),
      (item.code?link('Ver QR',identityPath(ctx,item.code),'barcode'):issueTag(ctx,'appointment',item.id))+
      (item.status==='Agendado'?(item.arrived_at?visitForm(ctx,'chamar','Chamar senha',hidden('id',item.id),'activity'):
      visitForm(ctx,'chegar','Confirmar chegada',hidden('id',item.id),'check')):'')))):''),
    isClinicalOperator(ctx.company)&&!desk?link('Voltar à Central veterinária',visitRoot(ctx)+'/veterinaria','activity'):'')
}

export async function visitPage(ctx,note) {
  const root=visitRoot(ctx)
  const clinical=isClinicalOperator(ctx.company)
  const canCase=note.case_id&&allowsCareKind(ctx.company,note.kind)
  const readyCash=canVisitCash(ctx)&&note.appointment_id
  const condition=note.checkin_id?displayTicket(note.checkin_id)+' · chegada confirmada':note.status||'Visita identificada'
  const url=ctx.origin+identityPath(ctx,note.code)
  const visitCard=card('Etiqueta da visita',`<div class="fieldwork-ticket">${qrImage(await qrData(url),'QR Code da visita')}
    <strong>${e(note.pet)}</strong><p>${e(note.service||(note.kind&&workflows[note.kind].name)||'Atendimento')}</p>
    <button class="button secondary" type="button" data-print-visit>${icon('file')} Imprimir etiqueta</button>
    <details><summary>Mostrar código para digitação</summary><code>${e(note.code)}</code></details></div>`,
    'A leitura exige acesso autorizado ao estabelecimento.')
  const serviceArea=note.service==='Banho e tosa'?'grooming':note.service==='Hospedagem'?'boarding':note.service==='Exame'?'lab':null
  const serviceLink=!note.case_id&&serviceArea&&allowsCareKind(ctx.company,serviceArea)&&['Agendado','Em atendimento'].includes(note.status)?
    link('Iniciar serviço desta visita',root+'/cuidados?area='+serviceArea+'&patient='+note.pet_id+'&visita='+note.code+'#recepcao','plus'):''
  const billing=readyCash&&note.cart_id?note.operator_id===ctx.user.id||ctx.company.role==='owner'&&note.sold_at?
    link(note.sold_at?'Abrir venda':'Abrir cobrança',root+'/pdv/carrinho/'+note.cart_id,'wallet'):chip(note.sold_at?'Pagamento registrado':'Em cobrança','gray'):
    readyCash&&note.billing_ready&&note.status==='Concluído'?startForm(ctx,root+'/pdv/atendimento/'+note.appointment_id,button('Cobrar no PDV','wallet')):''
  const front=hasReception(ctx)&&note.appointment_id&&note.status==='Agendado'&&note.starts_at?.slice(0,10)===visitDay()?
    (note.checkin_id?visitForm(ctx,'chamar','Chamar senha',hidden('id',note.appointment_id),'activity'):
      visitForm(ctx,'chegar','Confirmar chegada',hidden('id',note.appointment_id),'check')):''
  const careLink=canCase?link('Abrir atendimento',root+'/cuidados/atendimento/'+note.case_id,'arrow'):''
  const clinicalLink=clinical&&(!note.service||!['Banho e tosa','Hospedagem'].includes(note.service))&&(!note.kind||['hospital','lab'].includes(note.kind))?
    link('Ficha veterinária',root+'/veterinaria/paciente/'+note.pet_id+(note.kind==='hospital'?'?internacao='+note.case_id:note.appointment_id?'?consulta='+note.appointment_id:''),'activity'):''
  const pickup=canCase&&retailCase(note.kind)?pickupForm(ctx,note.case_id,note):''
  return visitShell(ctx,'Visita de '+note.pet,condition,grid(visitCard,card('Ações da visita',
    `<div class="fieldwork-actions">${front}${careLink}${serviceLink}${clinicalLink}${billing}</div>`+pickup),''),
    link('Ler outro QR',mobilityRoot(ctx),'barcode'))
}

export function pickupForm(ctx,id,note) {
  if (note.collected_at) return `<p>${chip('Retirada conferida','green')} ${e(note.delegate)} · ${e(displayTime(note.collected_at))}
    ${note.belongings?'<br>Pertences · '+e(note.belongings):''}</p>`
  return group('Conferir retirada',note.delegate?`<p>Pessoa indicada pelo tutor · <strong>${e(note.delegate)}</strong></p>`+
    visitForm(ctx,'retirar','Confirmar entrega',hidden('id',id)+
    scanField('Código de retirada de 8 dígitos','pickup_code','pickup')+
    field('Pertences devolvidos ou “sem pertences”','belongings',{required:true,max:300})+
    `<label class="fieldwork-consent"><input type="checkbox" name="identity" value="1" required> Conferi a identidade da pessoa indicada.</label>`,'check'):
    '<p>O tutor pode autorizar a retirada pelo portal.</p>')
}

async function tutorVisitPage(ctx,errors) {
  const {today,pickups,lobby}=await tutorVisitData(ctx,errors)
  return visitShell(ctx,'Chegada e retirada','Acompanhe a visita do seu pet e informe quem está autorizado a buscá-lo.',
    grid(card('Chegadas de hoje',list(today,item=>row(item.pet,dateTime(item.starts_at)+' · '+item.service,
      item.checkin_id?chip('Senha '+displayTicket(item.checkin_id),'green'):
      item.status==='Agendado'?visitForm(ctx,'chegar-tutor','Confirmar minha chegada',hidden('id',item.id),'check')+
        (lobby?visitForm(ctx,'passe-chegada','Gerar QR para o totem',hidden('id',item.id),'barcode'):''):chip('Em atendimento','blue')))),
    card('Autorizar retirada',list(pickups,item=>row(item.pet,item.kind==='grooming'?'Banho e tosa':'Hotel e creche',
      item.collected_at?chip('Retirada confirmada','green'):
        group('Indicar pessoa autorizada',visitForm(ctx,'codigo-retirada','Gerar código temporário',hidden('id',item.id)+
          field('Nome completo de quem vai retirar','delegate',{required:true,max:90}),'barcode')))),
      'O código vale por 2 horas. Ao gerar um novo, o anterior perde a validade.')))
}
export async function privatePassPage(ctx,result) {
  const pickup=Boolean(result.pickup)
  const title=pickup?'Código de retirada':result.ticket?'Chegada confirmada':'QR de chegada'
  const contents=pickup?`${qrImage(await qrData('orlevet-retirada:'+result.pickup),'Código de retirada')}
    <strong class="fieldwork-ticket-number">${e(result.pickup)}</strong><p>${e(result.delegate)} · válido por 2 horas</p>`:
    result.ticket?`<strong class="fieldwork-ticket-number">${e(displayTicket(result.ticket))}</strong><p>Aguarde ser chamado pela recepção.</p>`:
    `${qrImage(await qrData(result.arrival),'Passe temporário de chegada')}
    <p>Apresente esse QR no totem em até 30 minutos.</p>${link('Abrir passe de chegada',result.arrival,'barcode')}`
  return visitShell(ctx,title,pickup?'Mostre a identificação somente à pessoa autorizada.':'Use a senha para acompanhar a chamada.',
    card(title,`<div class="fieldwork-ticket">${contents}</div>`),link('Voltar às visitas',mobilityRoot(ctx),'arrow'))
}

export function publicFieldwork(title,content,scripts=[]) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="robots" content="noindex,nofollow"><link rel="stylesheet" href="/assets/app.css?v=3"><link rel="stylesheet" href="/assets/fieldwork.css?v=1">
    ${scripts.map(script=>`<script defer src="${e(script)}"></script>`).join('')}<title>${e(title)} · Orlevet</title>
    </head><body class="fieldwork-public"><main class="fieldwork public-stage"><span class="brand">${brand}</span>${content}</main></body></html>`
}
export function lobbyPage(lobby,code,mode) {
  const kiosk=mode==='totem'
  return publicFieldwork(kiosk?'Totem de chegada':'Painel de chamadas',`<header class="fieldwork-hero"><div><span>${e(lobby.name)}</span>
    <h1>${kiosk?'Confirme sua chegada':'Painel de chamadas'}</h1><p>${kiosk?'Abra o passe de chegada no portal do tutor e leia o QR.':'Acompanhe aqui a sua senha de atendimento.'}</p></div></header>
    ${kiosk?card('Passe de chegada',`<form class="stack" method="get" action="/recepcao/${code}/ler">${scanField('QR ou link do seu passe','code','arrival')}
      ${button('Abrir passe','arrow')}</form>`):`<section class="fieldwork-call" data-lobby-feed="/recepcao/${code}/chamadas" aria-live="polite">
      <h2>Última chamada</h2><strong data-ticket>—</strong><small data-other-tickets>Aguardando chamada</small></section>`}`,visitScripts)
}
export function arrivalPage(ticket,station=null) {
  return publicFieldwork('Chegada do pet',`<header class="fieldwork-hero"><div><span>RECEPÇÃO</span><h1>${ticket?'Chegada confirmada':'Registrar minha chegada'}</h1>
    <p>${ticket?'Aguarde essa senha aparecer no painel.':'Toque no botão quando você estiver na recepção.'}</p></div></header>
    <section class="fieldwork-call">${ticket?`<strong>${e(displayTicket(ticket))}</strong>`:`<form method="post">${button('Estou na recepção','check')}</form>`}
      ${station?`<a class="button secondary" ${ticket?'data-station-return':''} href="/recepcao/${e(station)}/totem">Voltar ao totem</a>`:''}</section>`,
    station&&ticket?['/assets/fieldwork.js?v=1']:[])
}

export function scaleControl() {
  return `<details class="fieldwork-details" data-scale><summary>Ler de uma balança conectada</summary>
    <p>Use uma balança USB serial que envie leituras em kg ou g. Também é possível digitar o peso ou usar uma balança que envie os números como teclado.</p>
    ${field('Velocidade da porta serial (baud)','scale_baud',{value:'9600',choices:[['9600','9600'],['19200','19200'],['115200','115200']]})}
    <button type="button" class="button secondary" data-scale-connect>${icon('activity')} Ler balança</button>
    <p role="status" data-scale-status></p></details>`
}

export function voiceControl(ctx,pet,context) {
  const base=mobilityRoot(ctx)+'/voz/'+pet
  return `<details class="fieldwork-details" data-voice="${base}" data-csrf="${e(ctx.user.csrf)}" data-appointment="${context.appointment?.id||''}">
    <summary>Organizar consulta por voz</summary>
    <p>Use a transcrição local do navegador, quando compatível, ou cole um texto. Revise o rascunho antes de salvar no prontuário.</p>
    <label class="fieldwork-consent"><input type="checkbox" data-voice-authorized> Confirmo que obtive autorização do tutor para transcrever esta consulta.</label>
    <div class="fieldwork-actions"><button type="button" data-voice-consent class="button secondary">Registrar autorização</button>
      <button type="button" data-voice-start class="button secondary" disabled>Começar a transcrever</button>
      <button type="button" data-voice-stop class="button secondary" disabled>Parar microfone</button></div>
    <label class="field"><span>Transcrição para revisar</span><textarea data-voice-text maxlength="12000" rows="5" disabled></textarea></label>
    <button type="button" data-voice-draft class="button secondary" disabled>Preencher campos como rascunho</button>
    <p data-voice-status role="status"></p></details>`
}

export async function photosPage(ctx,pet,errors) {
  const {patient,photos}=await clinicalPhotos(ctx,pet,errors)
  const path=mobilityRoot(ctx)+'/fotos/'+pet
  const read=(key,index)=>{
    const selected=ctx.url.searchParams.get(key)
    const item=selected?photos.find(p=>String(p.id)===selected):photos[index]
    return item||null
  }
  const before=read('antes',1),after=read('depois',0)
  const options=photos.map(p=>[p.id,displayDate(p.captured_on)+' · '+p.region+' · '+p.author])
  const compare=`<form method="get" class="fieldwork-actions">
    ${field('Foto anterior','antes',{choices:options,value:before?.id})}${field('Foto recente','depois',{choices:options,value:after?.id})}${button('Comparar','search')}</form>`
  const item=(title,photo)=>card(title,photo?
    `<img class="fieldwork-photo" src="${path}/${photo.id}" alt="${e(photo.region+' · '+displayDate(photo.captured_on))}" loading="lazy">
      <p><strong>${e(photo.region)}</strong> · ${e(displayDate(photo.captured_on))}</p>
      ${photo.measurement?'<p>Medida registrada · '+e(photo.measurement)+'</p>':''}${photo.notes?'<p>'+e(photo.notes)+'</p>':''}<small>${e(photo.author)}</small>`:
    '<p>Adicione ou selecione uma foto para comparar.</p>')
  const upload=visitForm(ctx,'adicionar-foto','Salvar fotografia clínica',hidden('pet',pet)+
    field('Região ou identificação da imagem','region',{required:true,max:90})+
    field('Data da foto','captured',{type:'date',required:true,value:visitDay()})+
    field('Medidas observadas','measurement',{max:100,placeholder:'Ex.: 2,1 × 1,4 cm'})+
    field('Observações','notes',{multiline:true,max:1200})+
    `<div data-photo-upload><label class="field"><span>Escolher ou tirar foto</span><input type="file" accept="image/jpeg,image/png,image/webp" required></label>
      <input type="hidden" name="photo"><img class="fieldwork-photo" hidden alt="Prévia da imagem selecionada"><p role="status"></p></div>`,'file')
  return visitShell(ctx,'Fotos clínicas de '+patient.name,'Compare datas e medidas anotadas pela equipe e documente a evolução no prontuário.',
    (photos.length?card('Selecionar fotos',compare):'')+grid(item('Registro anterior',before),item('Registro recente',after))+card('Adicionar foto clínica',upload),
    link('Ficha veterinária',visitRoot(ctx)+'/veterinaria/paciente/'+pet,'activity'))
}

export async function bedsidePage(ctx,planId,slotId,errors) {
  const {plan,slot,lots}=await bedsideData(ctx,planId,slotId,errors)
  const pharmacy=group('Vincular lote à prescrição',visitForm(ctx,'lote-leito','Salvar lote',hidden('plan',planId)+
    scanField('Código de barras do medicamento','barcode','barcode')+field('Lote na embalagem','batch',{required:true,max:60})+
    field('Validade','expires',{type:'date',required:true}),'shield'))
  const open=!plan.finished_at&&!plan.stopped_at
  const checklist=slot&&open&&!slot.outcome?visitForm(ctx,'conferir-leito','Conferir paciente, medicamento e lote',
    hidden('plan',plan.id)+hidden('slot',slot.id)+scanField('Etiqueta QR da internação','patient_code')+
    scanField('Código de barras do medicamento','barcode','barcode')+field('Lote na embalagem','batch',{required:true,max:60})+
    field('Justificativa se o horário estiver fora da janela de 30 min','variance',{max:300,multiline:true}),'check'):''
  const medication=visitRoot(ctx)+'/veterinaria/paciente/'+plan.pet_id+'/medicacao/'+plan.id
  return visitShell(ctx,'Conferência à beira do leito',plan.name+' · '+plan.dose,
    grid(card('Lotes cadastrados',list(lots,l=>row(l.barcode+' · '+l.batch,'Validade '+displayDate(l.expires_on),
      open&&l.enabled?visitForm(ctx,'desativar-lote-leito','Retirar lote',hidden('plan',plan.id)+hidden('lot',l.id),'x'):chip(l.enabled?'Vinculado':'Desativado','gray')))+(open?pharmacy:'')),
    card('Horário de administração',slot?`<p>Programado para <strong>${e(displayTime(slot.scheduled_at))}</strong>.</p>
      ${slot.checked_at?'<p>'+chip('Conferência em '+displayTime(slot.checked_at),'green')+' · lote '+e(slot.checked_batch)+'</p>':''}
      ${checklist}${link('Abrir registro da administração',medication+'?dose='+slot.id+'#dose','activity')}`:
      '<p>Escolha uma dose na tela da prescrição para conferir a identificação e o medicamento.</p>',
      'A conferência fica disponível por 10 minutos para o profissional que escaneou os itens.'))+
      card('Identificação da internação',issueTag(ctx,'case',plan.hospital_id)),
    link('Voltar à prescrição',medication,'arrow'))
}

export function offlinePublicPage(ctx=null) {
  const text=ctx?'Prepare a fila antes de perder a conexão.':'Desbloqueie neste aparelho a fila que você preparou com internet.'
  const root=ctx?mobilityRoot(ctx):''
  const section=`<div class="fieldwork-offline" data-offline="${e(root)}">
    <header class="fieldwork-hero"><div><span>ORLEVET · MODO OFFLINE</span><h1>Fila disponível neste aparelho</h1><p>${text}</p></div></header>
    ${card('Acesso à fila local',`<form class="stack" data-offline-form><label class="field"><span>Frase de acesso da fila (mínimo 10 caracteres)</span>
      <input type="password" name="passphrase" minlength="10" maxlength="100" required autocomplete="off"></label>
      <div class="fieldwork-actions"><button class="button primary" data-offline-unlock>Desbloquear fila</button>
      ${ctx?'<button type="button" class="button secondary" data-offline-prepare>Preparar ou atualizar fila</button>':''}</div></form>
      <p role="status" data-offline-status></p><div class="fieldwork-actions" data-offline-tools hidden>
      <button type="button" class="button primary" data-offline-sync>Sincronizar agora</button>
      <button type="button" class="button secondary" data-offline-lock>Bloquear fila</button></div><p data-offline-count></p>`)}
    <div data-offline-list></div></div>`
  return ctx?shell(ctx,'Modo offline',cssWrap(section),{styles:visitStyles,scripts:['/assets/fieldwork-offline.js?v=1']}):
    publicFieldwork('Modo offline',section,['/assets/fieldwork-offline.js?v=1'])
}
