import { clinicalModule } from './plans.js'
import { all, one } from './db.js'
import { displayDate, displayTime } from './care.js'
import { operationField } from './care-pages.js'
import { decisionLabel, documentTemplates, maxPrescriptionItems, prescriptionFields, termFields } from './document-templates.js'
import { documentList, documentsPath, openClinicalDocument, queueFilters, tutorDocument, tutorDocumentList, tutorDocumentPet, tutorDocumentsPath } from './clinical-documents.js'
import { clinicalPet } from './veterinary.js'
import { button, chip, csrf, e, empty, field, flash, icon, link, shell } from './view.js'

const assets={styles:['/assets/clinical-documents.css?v=2'],scripts:['/assets/clinical-documents.js?v=2']}
const clinicalAssets={...assets,clinicalSection:'documentos'}
const template=kind=>documentTemplates[kind]
const reference=row=>'Documento '+row.id
const portrait=(ctx,pet)=>pet.has_photo&&!ctx.subscriptionLocked?`<img src="${ctx.base}/empresa/${e(ctx.company.slug)}/pacientes/${pet.id}/foto" alt="" width="64" height="64">`:icon('paw')
const patientLine=pet=>[pet.species,pet.breed,pet.tutor,pet.birth_date&&'Nascimento '+displayDate(pet.birth_date)].filter(Boolean).join(' · ')
const pdfLink=(label,url,primary=false)=>`<a class="button ${primary?'primary':'secondary'}" href="${e(url)}" target="_blank" rel="noopener">${icon('file')}${label}</a>`
const notices={
  salvo:'Rascunho salvo. Confira o documento antes de assinar.',
  assinado:'Documento assinado. A via original está disponível para impressão e para o tutor vinculado.',
  registrado:'Decisão registrada. O comprovante já está disponível.',
  cancelado:'Documento cancelado. O histórico foi preservado.'
}
function notice(ctx,document) {
  const code=ctx.url.searchParams.get('status')
  const expected={salvo:document?.status==='draft',assinado:document?.status==='issued',
    registrado:Boolean(document?.decision),cancelado:document?.status==='void'}
  return flash(Object.hasOwn(expected,code)&&expected[code]?notices[code]:'')
}
const statusOf=row=>{
  if (row.status==='void') return chip('Cancelado','gray')
  if (row.status==='draft') return chip('Rascunho','gray')
  if (row.decision) return chip(decisionLabel(row.kind,row.decision),row.kind==='recusa'||row.decision==='declined'?'amber':'green')
  if (row.kind==='receita') return chip('Assinada','green')
  if (row.current_client&&row.current_client!==row.client_id) return chip('Responsável anterior','gray')
  return chip('Aguardando resposta','amber')
}
const content=(ctx,title,body,{tutor=false,kind}={})=>shell(ctx,title,
  `<div class="docs-main${kind?' docs-theme-'+template(kind).tone:''}">${body}</div>`,tutor?assets:clinicalAssets)
function hero(title,subtitle,actions,identity='') {
  return `<header class="docs-hero"><div>${identity}<h1>${e(title)}</h1><p>${e(subtitle)}</p></div>
    ${actions?`<div class="docs-actions">${actions}</div>`:''}</header>`
}
function patientIdentity(ctx,pet) {
  return `<div class="docs-patient"><span class="docs-avatar">${portrait(ctx,pet)}</span>
    <div><strong>${e(pet.name)}</strong><span>${e(patientLine(pet))}</span></div></div>`
}
function rowList(ctx,rows,{pet,tutor=false}={}) {
  if (!rows.length) return empty('file','Nenhum documento nesta lista',tutor?'Os documentos assinados pela clínica aparecem aqui.':'Crie um documento na ficha de um paciente ou ajuste os filtros.')
  return `<ul class="docs-stream">${rows.map(row=>{
    const item=template(row.kind)
    const root=tutor?tutorDocumentsPath(ctx,pet.id):documentsPath(ctx,row.pet_id)
    return `<li><a href="${root}/${row.id}"><span class="docs-symbol docs-${item.tone}">${icon(item.icon)}</span>
      <div class="docs-stream-info"><strong>${e(item.name)}</strong><small>${e([!pet&&row.pet,reference(row),displayTime(row.issued_at||row.updated_at)].filter(Boolean).join(' · '))}</small></div>
      <div class="docs-stream-status">${statusOf(row)}</div><span class="docs-chevron">${icon('chevron')}</span></a></li>`
  }).join('')}</ul>`
}
function typeCards(root) {
  return `<div class="docs-types">${Object.entries(documentTemplates).map(([kind,item])=>`<a class="docs-type" href="${root}/novo?tipo=${kind}">
    <span class="docs-symbol docs-${item.tone}">${icon(item.icon)}</span>
    <div><strong>${e(item.name)}</strong><small>${e(item.caption)}</small></div>${icon('diagonal')}</a>`).join('')}</div>`
}

export async function clinicDocuments(ctx,petId,errors) {
  const search=(ctx.url.searchParams.get('q')||'').trim()
  if (search.length>90) errors.bad('Use até 90 caracteres na pesquisa.')
  const filter=Object.hasOwn(queueFilters,ctx.url.searchParams.get('estado'))?ctx.url.searchParams.get('estado'):'todos'
  const root=documentsPath(ctx,petId)
  const pet=petId?await clinicalPet(ctx,petId,errors):null
  const [rows,matches]=await Promise.all([documentList(ctx,petId,{filter,search}),pet?[]:all(ctx.db,`SELECT p.id,p.name,p.species,p.photo IS NOT NULL AS has_photo,c.name AS tutor FROM pets p
    JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id WHERE p.company_id=?
    AND (LOWER(p.name) LIKE LOWER(?) OR LOWER(c.name) LIKE LOWER(?)) ORDER BY p.name,p.id LIMIT 8`,ctx.company.id,'%'+search+'%','%'+search+'%')])
  const searchForms=pet?'':`<section class="docs-section"><h2>Encontre o paciente</h2>
    <form class="docs-search" method="get" action="${root}">${field('Nome do pet ou tutor','q',{type:'search',value:search,max:90})}
    ${filter==='todos'?'':`<input type="hidden" name="estado" value="${filter}">`}
    ${button('Buscar','search')}</form>
    ${matches.length?`<ul class="docs-patients">${matches.map(p=>`<li><a href="${documentsPath(ctx,p.id)}"><span class="docs-avatar">${portrait(ctx,p)}</span><div>
      <strong>${e(p.name)}</strong><small>${e(p.tutor)} · ${e(p.species)}</small></div>${icon('chevron')}</a></li>`).join('')}</ul>`:
      empty('paw','Nenhum paciente encontrado',search?'Experimente outro nome de pet ou tutor.':'Cadastre um paciente antes de criar receitas ou termos.')}</section>`
  const filters=`<nav class="docs-filters" aria-label="Filtrar documentos">${Object.entries(queueFilters).map(([value,label])=>
    `<a class="button secondary" href="${e(root+'?estado='+value+(search?'&q='+encodeURIComponent(search):'')+'#historico')}"${value===filter?' aria-current="page"':''}>${label}</a>`).join('')}</nav>`
  const recent=`<section class="docs-section" id="historico"><h2>${pet?'Histórico do paciente':'Fila de documentos'}</h2>${filters}${rowList(ctx,rows,{pet})}</section>`
  return content(ctx,'Central de documentos',hero(pet?'Receitas e termos':'Central de documentos',
    pet?'Crie as vias do paciente e acompanhe as decisões do responsável.':'Emita receitas, personalize termos e consulte o retorno dos tutores.',
    pet?link('Ficha veterinária',documentsPath(ctx,petId).replace(/\/documentos$/,''),'paw')+link('Buscar outro paciente',documentsPath(ctx),'search'):
      link('Central veterinária',documentsPath(ctx).replace(/\/documentos$/,''),'grid'),pet?patientIdentity(ctx,pet):'')+searchForms+
    (pet?`<section class="docs-section"><h2>Novo documento</h2>${typeCards(root)}</section>`:'')+recent)
}

const formSections={
  receita:[['dados-receita','Responsável','users'],['medicamentos','Medicamentos','file'],['orientacoes','Orientações','activity']],
  termo:[['texto-termo','Texto do termo','file'],['procedimento','Procedimento','activity'],['riscos-cuidados','Riscos e cuidados','shield']]
}

function sectionHeading(title,symbol) {
  return `<h2><span class="docs-symbol">${icon(symbol)}</span>${e(title)}</h2>`
}

function editorSection([id,title,symbol],body) {
  return `<section class="docs-editor-panel" id="${id}">${sectionHeading(title,symbol)}${body}</section>`
}

function formGuide(sections) {
  return `<div class="docs-form-guide">
    <nav class="docs-jump" aria-label="Seções do formulário">${sections.map(([id,label,symbol])=>
      `<a href="#${id}">${icon(symbol)}${label}</a>`).join('')}</nav>
    <div class="docs-progress" data-doc-progress hidden>
      <progress aria-label="Preenchimento dos campos obrigatórios" value="0" max="1"></progress>
      <span role="status" data-doc-progress-label></span>
    </div>
  </div>`
}

function doseFields(values,index,removable=false) {
  return `<fieldset data-rx-item class="docs-rx-item"><legend data-rx-number>Medicamento ${index+1}</legend>
    <div class="docs-form-grid">${prescriptionFields.map(([key,label,max])=>field(label,key,{max,value:values?.[key],required:true})).join('')}</div>
    <button type="button" class="button secondary" data-rx-remove${removable?'':' hidden'}>${icon('trash')} Remover medicamento</button></fieldset>`
}

function contentFields(kind,values,sections) {
  if (kind==='receita') {
    const items=values.items?.length?values.items:[{}]
    return editorSection(sections[0],field('Endereço do responsável','address',{value:values.address,required:true,max:350,autocomplete:'off'}))+
      editorSection(sections[1],`<div class="docs-medicines" data-rx-items data-rx-max="${maxPrescriptionItems}">${items.map((item,i)=>doseFields(item,i)).join('')}</div>
      <template data-rx-template>${doseFields({},0,true)}</template>
      <div><button type="button" class="button secondary" data-rx-add hidden>${icon('plus')} Adicionar medicamento</button></div>`)+
      editorSection(sections[2],field('Orientações complementares','instructions',{value:values.instructions,max:2400,multiline:true})+
        '<p class="docs-help">Para medicamentos sujeitos a controle especial, use o receituário próprio.</p>')
  }
  const render=([key,label,max])=>field(label,key,{max,value:values[key],multiline:true,required:true})
  return editorSection(sections[0],field('Texto apresentado ao responsável','statement',
    {max:2000,value:values.statement??template(kind).text,multiline:true,required:true}))+
    editorSection(sections[1],render(termFields[0]))+
    editorSection(sections[2],termFields.slice(1).map(render).join(''))
}
function formValues(form,kind) {
  if (kind!=='receita') return Object.fromEntries(['statement',...termFields.map(([key])=>key)].map(key=>[key,form.get(key)]))
  return {address:form.get('address'),instructions:form.get('instructions'),items:form.getAll('medicine').slice(0,maxPrescriptionItems).map((_,i)=>
    Object.fromEntries(prescriptionFields.map(([key])=>[key,form.getAll(key)[i]])))}
}

function documentSummary(row) {
  const identity=row.payload.identity
  const fields=row.kind==='receita'?
    [`<div><dt>Endereço do responsável</dt><dd>${e(row.payload.address)}</dd></div>`,
      ...row.payload.items.map((item,i)=>`<div><dt>${i+1}. ${e(item.medicine)}</dt><dd>${prescriptionFields.slice(1).map(([key,label])=>
        `<span class="docs-prescription-info">${e(label)} · ${e(item[key])}</span>`).join('')}</dd></div>`),
      row.payload.instructions?`<div><dt>Orientações</dt><dd>${e(row.payload.instructions)}</dd></div>`:'']:
    [['statement','Informação ao responsável'],...termFields].map(([key,label])=>`<div><dt>${label}</dt><dd>${e(row.payload[key])}</dd></div>`)
  return `<section class="docs-section docs-document-view">${sectionHeading('Conteúdo do documento','file')}
    ${identity?`<p>${e(identity.company.name)} · ${e(identity.pet.name)} · ${e(identity.pet.tutor)}</p>`:''}
    <dl>${fields.join('')}</dl></section>`
}
export async function documentEditor(ctx,petId,id,kind,errors,{form,message}={}) {
  const pet=await clinicalPet(ctx,petId,errors)
  const root=documentsPath(ctx,petId)
  const document=id?await openClinicalDocument(ctx,petId,id,errors):null
  kind=document?.kind||kind
  if (!Object.hasOwn(documentTemplates,kind)) errors.missing()
  const title=template(kind).name
  const path=id?root+'/'+id:root+'/novo'
  const editable=!document||document.status==='draft'&&document.author_id===ctx.user.id
  const values=form?formValues(form,kind):document?.payload||{}
  const [credential,account]=await Promise.all([
    editable&&document?one(ctx.db,`SELECT certificate_cpf_proof IS NOT NULL AS ready FROM veterinarians
      WHERE company_id=? AND user_id=? AND enabled=1`,ctx.company.id,ctx.user.id):null,
    editable&&kind!=='receita'&&document?one(ctx.db,'SELECT 1 FROM client_accounts WHERE company_id=? AND client_id=?',ctx.company.id,document.client_id):null
  ])
  const sections=formSections[kind==='receita'?'receita':'termo']
  const revision=document?`<input type="hidden" name="revision" value="${document.revision}">`:''
  const action=link('Documentos do paciente',root,'chevron')+(document?.status==='issued'?pdfLink('Abrir e imprimir PDF',path+'/pdf',true):
    document?.status==='draft'?pdfLink('Prévia do PDF',path+'/previa.pdf'):'')
  const about=editable?`<section class="docs-editor-wrap" aria-label="${id?'Editar rascunho':'Preencher documento'}">
    ${formGuide(sections)}
    <form class="docs-editor" method="post" action="${path}">${csrf(ctx)}${revision}${!document?operationField():''}
      <input type="hidden" name="kind" value="${kind}">
      ${contentFields(kind,values,sections)}
      <div class="docs-save-bar docs-actions">${button('Salvar rascunho','check')}${link('Voltar sem salvar',root,'x')}</div></form></section>`:
    documentSummary(document)
  const sign=credential?.ready?`<form method="post" class="stack" action="${path}/assinar">${csrf(ctx)}${revision}
    <label class="field"><span>Certificado pessoal A1 e-CPF (PFX ou P12)</span>
    <input type="file" data-vaccine-certificate accept=".pfx,.p12,application/x-pkcs12" required></label>
    <input type="hidden" name="certificate" data-vaccine-b64>
    ${field('Senha do certificado','certificate_password',{type:'password',max:160,required:true,autocomplete:'off'})}
    <p data-vaccine-status class="docs-help" role="status"></p>
    <button type="submit" class="button primary" data-vaccine-sign disabled>${icon('shield')} Assinar PDF e liberar</button></form>`:
    '<p>Vincule o CPF do titular do e-CPF em Equipe e acessos antes de emitir o documento.</p>'
  const side=document?`<aside class="docs-side">
    <section class="docs-section docs-document-status">${sectionHeading('Situação','clock')}${statusOf(document)}
      <p>${e(document.holder||document.author)}${document.crmv?' · CRMV '+e(document.crmv):''}</p>
      ${document.issued_at?`<p>${e(displayTime(document.issued_at))}</p>`:''}
      ${document.decision?`<p>${e(document.decision_name)} · ${e(displayTime(document.decided_at))}</p>
        ${document.decision_note?`<p class="docs-note">${e(document.decision_note)}</p>`:''}
        ${pdfLink('Comprovante da decisão',path+'/comprovante.pdf')}`:''}
      ${document.void_reason?`<p class="docs-note">${e(document.void_reason)}</p>`:''}
      ${document.status==='void'&&document.issued_at?pdfLink('PDF original arquivado',path+'/pdf'):''}</section>
    ${editable?`<section class="docs-section docs-sign" id="assinar">${sectionHeading('Assinatura digital','shield')}
      <p>Assine a última versão salva. A assinatura libera a via original para impressão e para o portal do responsável.</p>
      ${kind!=='receita'&&!account?'<p>Convide o responsável em Tutores para permitir a resposta pelo portal.</p>':''}
      ${sign}</section>`:''}
    ${document.author_id===ctx.user.id&&document.status!=='void'?`<section class="docs-section"><details><summary>${document.status==='draft'?'Cancelar rascunho':'Cancelar documento emitido'}</summary>
      <form method="post" class="stack" action="${path}/cancelar">${csrf(ctx)}${revision}
      ${field('Motivo do cancelamento','reason',{required:true,max:450,multiline:true})}${button('Confirmar cancelamento','x')}</form></details></section>`:''}
    </aside>`:''
  return content(ctx,title,hero(title,document?reference(document):'Novo documento',action,patientIdentity(ctx,pet))+
    flash(message,'bad')+notice(ctx,document)+`<div class="docs-compose">${about}${side}</div>`,{kind})
}

export async function tutorDocumentsPage(ctx,petId,id,errors,{message=''}={}) {
  const pet=await tutorDocumentPet(ctx,petId,errors)
  const root=tutorDocumentsPath(ctx,petId)
  const document=id?await tutorDocument(ctx,petId,id,errors):null
  const path=root+'/'+id
  const title=document?template(document.kind).name:'Receitas e termos'
  const home=link('Meus animais',root.split('/meus-animais/')[0],'paw')
  const actions=document?link('Voltar aos documentos',root,'chevron')+(document.status==='issued'?pdfLink('Abrir e imprimir PDF',path+'/pdf',true):''):home
  const general=hero(title,document?reference(document):'Documentos disponibilizados pela clínica.',actions,patientIdentity(ctx,pet))
  if (!document) return content(ctx,title,general+`<section class="docs-section"><h2>Documentos de ${e(pet.name)}</h2>
    ${rowList(ctx,await tutorDocumentList(ctx,petId),{pet,tutor:true})}</section>`,{tutor:true})
  const form=clinicalModule(ctx.company)&&document.kind!=='receita'&&document.status==='issued'&&!document.decision&&!ctx.subscriptionLocked?
    `<form class="stack docs-response" method="post" action="${path}/responder">${csrf(ctx)}
      <input type="hidden" name="checksum" value="${e(document.pdf_sha256)}">
      <p>Leia o termo e registre sua decisão. Se tiver dúvidas, converse com a clínica antes de responder.</p>
      ${field('Sua decisão','decision',{required:true,choices:document.kind==='recusa'?
        [['accepted','Confirmo a recusa descrita'],['declined','Não confirmo a recusa descrita']]:
        [['accepted','Autorizo o que está descrito'],['declined','Não autorizo o que está descrito']]})}
      ${field('Observação (opcional)','note',{max:750,multiline:true})}
      ${field('Confirme sua senha do portal','password',{type:'password',required:true,max:128,autocomplete:'current-password'})}
      ${button('Registrar minha decisão','check')}</form>`:''
  const side=`<section class="docs-section docs-document-status">${sectionHeading(document.kind==='receita'?'Assinatura':'Decisão do responsável','shield')}
    ${statusOf(document)}<p>Assinado por ${e(document.holder)} · CRMV ${e(document.crmv)}</p>
    ${document.decision?`<p>${e(document.decision_name)} · ${e(displayTime(document.decided_at))}</p>
      ${document.decision_note?`<p class="docs-note">${e(document.decision_note)}</p>`:''}
      ${pdfLink('Comprovante da decisão',path+'/comprovante.pdf')}`:''}${form}</section>`
  return content(ctx,title,general+flash(message,'bad')+notice(ctx,document)+`<div class="docs-compose">${documentSummary(document)}<aside class="docs-side">${side}</aside></div>`,{tutor:true,kind:document.kind})
}
