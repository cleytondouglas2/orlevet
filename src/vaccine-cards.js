import {handoff} from './agenda-detail.js'
import { attempt, digest, requireClinicalIdentity } from './auth.js'
import { all, audit, insertId, one, run, transaction } from './db.js'
import { careRoot, displayDate, displayTime, once } from './care.js'
import { extensionAssets, startForm, vaccineForm } from './care-pages.js'
import { clinicalPet, veterinaryRoot } from './veterinary.js'
import { inspectA1, previewVaccinationPdf, signVaccinationPdf } from './vaccine-signature.js'
import { button, card, chip, dataTable, e, empty, field, flash, icon, link, shell } from './view.js'
import { readVaccineLabel } from './vaccine-label.js'
import { vaccineBlocks, vaccineDoses, vaccineLabelField, vaccineOverview, vaccinationScripts, vaccinationStyles } from './vaccine-presentation.js'

const maxCertificate=256*1024
export const vetCardPath=(ctx,pet)=>veterinaryRoot(ctx)+'/paciente/'+pet+'/carteira'
export const tutorCardPath=(ctx,pet)=>careRoot(ctx)+'/meus-animais/'+pet+'/carteira'
const assets={styles:[...extensionAssets.styles,...vaccinationStyles],scripts:vaccinationScripts}
const cardColumns='x.id,x.crmv,x.certificate_holder,x.created_at,x.entry_count,x.revoked_at'
export const standardCardSigner=async input=>{
  const holder=await inspectA1(input.buffer,input.password,input.cpfProof,input.now)
  return {holder,pdf:await signVaccinationPdf({...input,holder})}
}

async function vetCards(ctx,pet) {
  return all(ctx.db,`SELECT ${cardColumns},x.client_id,x.veterinarian_id,x.revocation_reason FROM signed_vaccination_cards x
    WHERE x.company_id=? AND x.pet_id=? ORDER BY x.id DESC LIMIT 50`,ctx.company.id,pet)
}
function tutorLookup(ctx,pet,extra='',target=null) {
  return all(ctx.db,`SELECT ${cardColumns}${extra} FROM signed_vaccination_cards x
    JOIN pets p ON p.company_id=x.company_id AND p.id=x.pet_id AND p.client_id=x.client_id
    JOIN client_accounts a ON a.company_id=p.company_id AND a.client_id=p.client_id
    WHERE x.company_id=? AND x.pet_id=? AND a.user_id=? AND x.revoked_at IS NULL
    ${target?'AND x.id=?':''} ORDER BY x.id DESC LIMIT ${target?'1':'30'}`,ctx.company.id,pet,ctx.user.id,...(target?[target]:[]))
}

function walletHeader(ctx,pet,returnLink,actions='') {
  const photo=careRoot(ctx)+'/pacientes/'+pet.id+'/foto'
  const portrait=pet.has_photo?`<img src="${e(photo)}" alt="${e('Foto de '+pet.name)}" fetchpriority="high">`:`<span aria-hidden="true">${icon('paw')}</span>`
  const editor=careRoot(ctx)+'/pacientes?editar='+pet.id
  return `<header class="vax-hero">${ctx.company.role==='tutor'?`<div class="vax-portrait">${portrait}</div>`:
    `<a class="vax-portrait" href="${e(editor)}" aria-label="${pet.has_photo?'Trocar foto do pet':'Adicionar foto do pet'}">${portrait}</a>`}
    <div class="vax-identity"><p class="vax-clinic">${icon('shield')} ${e(ctx.company.name)}</p><h1>Carteira de vacinação digital</h1>
      <p class="vax-pet">${e(pet.name)}</p><p class="vax-pet-details">${e([pet.species,pet.breed].filter(Boolean).join(' · '))}
      ${pet.birth_date?`<span>Nascimento ${e(displayDate(pet.birth_date))}</span>`:''}</p></div>
    <div class="vax-hero-links">${returnLink}${actions}</div></header>`
}

export async function vaccineLabelPhoto(ctx,petId,doseId,errors) {
  const tutor=ctx.company.role==='tutor'
  if (!tutor) await requireClinicalIdentity(ctx,errors)
  const holder=tutor?` JOIN pets p ON p.company_id=v.company_id AND p.id=v.pet_id AND p.client_id=v.client_id
    JOIN client_accounts a ON a.company_id=p.company_id AND a.client_id=p.client_id AND a.user_id=?`:''
  const row=await one(ctx.db,`SELECT v.label_image FROM preventive_doses v${holder} WHERE v.company_id=? AND v.pet_id=? AND v.id=?`,
    ...(tutor?[ctx.user.id]:[]),ctx.company.id,petId,doseId)
  if (!row?.label_image) errors.missing()
  return row.label_image
}

export function attachVaccineLabel(ctx,petId,doseId,errors) {
  return transaction(ctx.db,async()=>{
    await requireClinicalIdentity(ctx,errors)
    const pet=await clinicalPet(ctx,petId,errors)
    const dose=await one(ctx.db,'SELECT id FROM preventive_doses WHERE company_id=? AND pet_id=? AND client_id=? AND id=?',ctx.company.id,pet.id,pet.client_id,doseId)
    if (!dose) errors.missing()
    if (!await once(ctx,errors)) return
    const photo=await readVaccineLabel(ctx.form,errors,true)
    await run(ctx.db,'UPDATE preventive_doses SET label_image=? WHERE company_id=? AND pet_id=? AND id=?',photo,ctx.company.id,pet.id,dose.id)
    await audit(ctx.db,ctx.company.id,ctx.user.id,'Foto do rótulo da vacina registrada',dose.id)
  })
}

export async function previewCard(ctx,petId,errors) {
  await requireClinicalIdentity(ctx,errors)
  const pet=await clinicalPet(ctx,petId,errors,{portrait:true})
  const vaccines=await vaccineDoses(ctx,pet,{current:true,photos:true})
  if (!vaccines.length) errors.conflict('Registre ao menos uma aplicação vinculada ao responsável atual para gerar o PDF.')
  const pdf=await previewVaccinationPdf({pet,company:ctx.company,vaccines,now:Date.now()})
  await audit(ctx.db,ctx.company.id,ctx.user.id,'Prévia da carteira de vacinação gerada',pet.id)
  return pdf
}

export async function clinicVaccineCardPage(ctx,petId,errors) {
  const pet=await clinicalPet(ctx,petId,errors)
  const path=vetCardPath(ctx,pet.id)
  const [vaccines,cards,credential,account]=await Promise.all([
    vaccineDoses(ctx,pet,{current:true}),vetCards(ctx,pet.id),
    one(ctx.db,'SELECT certificate_cpf_proof IS NOT NULL AS ready FROM veterinarians WHERE company_id=? AND user_id=? AND enabled=1',ctx.company.id,ctx.user.id),
    one(ctx.db,'SELECT 1 FROM client_accounts WHERE company_id=? AND client_id=?',ctx.company.id,pet.client_id)
  ])
  const requested=ctx.url.searchParams.get('agenda')
  const candidate=/^\d{1,12}$/.test(requested||'')?await handoff(ctx,Number(requested),'Vacinação'):null
  const scheduled=candidate&&candidate.pet_id===pet.id&&!candidate.dose_id&&(!candidate.veterinarian_id||candidate.veterinarian_id===ctx.user.id||ctx.company.role==='owner')?candidate:null
  const activeCard=cards.find(item=>item.client_id===pet.client_id&&!item.revoked_at)
  const photoPath=id=>path+'/rotulo/'+id
  const rows=vaccineBlocks(vaccines,{photoPath,labelEditor:d=>`<details class="vax-photo-edit"><summary>${d.has_label?'Trocar foto do rótulo':'Anexar foto do rótulo'}</summary>
    ${startForm(ctx,photoPath(d.id),vaccineLabelField(true)+button('Salvar foto','upload'))}</details>`})
  const statuses=cards.length?dataTable(['Emissão','Assinante','Aplicações','Portal',''],cards.map(item=>[
    e(displayTime(item.created_at)),`${e(item.certificate_holder)}<small>CRMV ${e(item.crmv)}</small>`,item.entry_count,
    item.revoked_at?`${chip('Retirada','gray')}<small>${e(item.revocation_reason)}</small>`:
      item.client_id!==pet.client_id?chip('Responsável anterior','gray'):account?chip('Liberada','green'):chip('Aguardando acesso do tutor','amber'),
    link('Baixar PDF',path+'/'+item.id+'/pdf','file')+
      (!item.revoked_at&&(item.veterinarian_id===ctx.user.id||ctx.company.role==='owner')?`<details><summary>Retirar do portal</summary>${
        startForm(ctx,path+'/'+item.id+'/retirar',field('Motivo','reason',{required:true,max:450})+button('Confirmar retirada','x'))}</details>`:'')
  ])):empty('file','Nenhum documento assinado','As carteiras emitidas ficam disponíveis para consulta nesta ficha.')
  const access=credential?.ready?'':`<p>Para liberar a via assinada, o administrador precisa vincular o CPF do titular do e-CPF em <strong>Equipe e acessos → Acesso veterinário</strong>.</p>
    ${ctx.company.role==='owner'?link('Configurar acesso veterinário',careRoot(ctx)+'/equipe#acesso-veterinario','settings'):''}`
  const issue=credential?.ready&&vaccines.length?startForm(ctx,path+'/assinar',`
    <p>O PDF assinado reúne as aplicações do responsável atual e fica disponível no portal para a conta vinculada.</p>
    <label class="field"><span>Certificado pessoal A1 e-CPF (PFX ou P12, com cadeia)</span>
    <input type="file" data-vaccine-certificate accept=".pfx,.p12,application/x-pkcs12" required></label>
    <input type="hidden" name="certificate" data-vaccine-b64>
    ${field('Senha do certificado','certificate_password',{type:'password',required:true,max:160,autocomplete:'off'})}
    <p class="vet-live-status" role="status" data-vaccine-status></p>
    <button class="button primary" type="submit" data-vaccine-sign disabled>${icon('shield')} Assinar e liberar no portal</button>`):''
  const register=link(vaccines.length?'Registrar aplicação':'Registrar primeira aplicação',path+'?registrar#registrar-vacina','plus',vaccines.length?'secondary':'primary')
  const signLink=link('Assinar e liberar ao tutor','#assinar-carteira','shield','primary')
  const actions=walletHeader(ctx,pet,link('Voltar a Vacinas',veterinaryRoot(ctx)+'/paciente/'+pet.id+'?aba=vacinas#abas-ficha','paw'),
    register+(vaccines.length?signLink:''))
  return shell(ctx,'Carteira de vacinação digital',`<div class="vax-wallet">`+actions+
    flash(ctx.url.searchParams.has('assinada')?(account?'Carteira assinada e liberada no portal.':'Carteira assinada. Vincule a conta do tutor para disponibilizar o acesso.'):
      ctx.url.searchParams.has('retirada')?'Carteira retirada do portal.':ctx.url.searchParams.has('vacina-registrada')?'Vacina registrada na carteira.':
      ctx.url.searchParams.has('foto-salva')?'Foto do rótulo salva. Emita uma nova via assinada para incluir a foto no PDF.':'')+
    vaccineOverview(vaccines)+
    (ctx.url.searchParams.has('registrar')?`<section id="registrar-vacina" class="vet-anchor">${card('Registrar aplicação',vaccineForm(ctx,path+'/vacina',pet,scheduled))}</section>`:'')+
    `<section class="vax-applications"><h2>Vacinas aplicadas</h2>${rows}</section>`+
    (vaccines.length?`<div class="vax-wallet-actions"><div><strong>${activeCard?'Última via assinada':'Gerar carteira'}</strong>
      <span>${activeCard?e(activeCard.certificate_holder)+' · CRMV '+e(activeCard.crmv)+' · '+e(displayTime(activeCard.created_at)):'Use o e-CPF A1 para publicar a via assinada no portal do tutor.'}</span></div>
      <div class="vet-actions">${activeCard?link('Baixar PDF assinado',path+'/'+activeCard.id+'/pdf','file'):''}${link('Gerar PDF sem assinatura',path+'/previa.pdf','file')}
      </div></div>`:'')+
    `<div id="assinar-carteira" class="vet-anchor">${card('Assinatura digital',access+(!vaccines.length?'<p>Registre uma aplicação para habilitar a assinatura.</p>':'')+
      (account?'':'<p>Convide o responsável em Tutores para habilitar o acesso à carteira assinada no portal.</p>')+issue)}</div>`+
    card('Documentos emitidos',statuses)+`</div>`,{...assets,clinicalSection:'vacinas'})
}

export function readSigningCertificate(form,errors) {
  const data=form.get('certificate')||''
  const password=form.get('certificate_password')||''
  form.delete('certificate')
  form.delete('certificate_password')
  if (!password||password.length>160||data.length>4*Math.ceil(maxCertificate/3)||!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    errors.bad('Envie o PFX/P12 com até 256 KB e a senha do certificado.')
  }
  const buffer=Buffer.from(data,'base64')
  if (buffer.length<64||buffer.length>maxCertificate||buffer.toString('base64')!==data) {
    buffer.fill(0)
    errors.bad('Arquivo de certificado inválido.')
  }
  return {buffer,password}
}

export function reportSigningError(error,errors) {
  const known=/^(Vincule o CPF|Não foi possível abrir o certificado\.|Use um certificado pessoal A1|O CPF do certificado|A cadeia do certificado)/
  errors.bad(known.test(error?.message||'')?error.message:'Não foi possível assinar o PDF. Confira o certificado e tente novamente.')
}

export async function signCard(ctx,petId,errors) {
  const {company,user,form,db}=ctx
  await requireClinicalIdentity(ctx,errors)
  if (!await attempt(db,'vaccination-sign:'+company.id+':'+user.id,10,600000)) {
    errors.bad('Foram feitas várias tentativas de assinatura. Aguarde alguns minutos e tente novamente.')
  }
  const {buffer,password}=readSigningCertificate(form,errors)
  try {
    return await transaction(db,async()=>{
      await requireClinicalIdentity(ctx,errors)
      const pet=await clinicalPet(ctx,petId,errors,{portrait:true})
      if (!await once(ctx,errors)) return
      const credential=await one(db,'SELECT certificate_cpf_proof FROM veterinarians WHERE company_id=? AND user_id=?',company.id,user.id)
      const vaccines=await vaccineDoses(ctx,pet,{current:true,photos:true})
      if (!vaccines.length) errors.bad('Registre ao menos uma aplicação vinculada ao responsável atual.')
      const now=Date.now()
      let result
      try {
        result=await ctx.cardSigner({pet,company,vaccines,crmv:company.crmv,cpfProof:credential.certificate_cpf_proof,now,buffer,password})
      } catch (error) {
        // Never log a certificate parser error or request content.
        reportSigningError(error,errors)
      }
      const signed=await insertId(db,`INSERT INTO signed_vaccination_cards(company_id,pet_id,client_id,veterinarian_id,crmv,certificate_holder,created_at,entry_count,pdf_sha256,pdf)
        VALUES (?,?,?,?,?,?,?,?,?,?)`,company.id,pet.id,pet.client_id,user.id,company.crmv,result.holder,now,vaccines.length,digest(result.pdf),result.pdf)
      await audit(db,company.id,user.id,'Carteira de vacinação assinada e liberada',signed)
    })
  } finally {
    buffer.fill(0)
  }
}

export function revokeCard(ctx,pet,id,errors) {
  return transaction(ctx.db,async()=>{
    await requireClinicalIdentity(ctx,errors)
    const item=await one(ctx.db,`SELECT id,veterinarian_id,revoked_at FROM signed_vaccination_cards WHERE company_id=? AND pet_id=? AND id=?`,ctx.company.id,pet,id)
    if (!item) errors.missing()
    if (item.veterinarian_id!==ctx.user.id&&ctx.company.role!=='owner') errors.forbidden()
    if (!await once(ctx,errors)) return
    if (item.revoked_at) errors.conflict('A carteira já foi retirada.')
    const reason=errors.value(ctx.form,'reason',450,true)
    await run(ctx.db,'UPDATE signed_vaccination_cards SET revoked_at=?,revoked_by=?,revocation_reason=? WHERE company_id=? AND id=?',
      Date.now(),ctx.user.id,reason,ctx.company.id,id)
    await audit(ctx.db,ctx.company.id,ctx.user.id,'Carteira de vacinação retirada do portal',id)
  })
}

export async function tutorVaccineCardPage(ctx,petId,errors) {
  const pet=await one(ctx.db,`SELECT p.id,p.name,p.species,p.breed,p.birth_date,p.client_id,p.photo IS NOT NULL AS has_photo FROM pets p JOIN client_accounts a ON a.company_id=p.company_id AND a.client_id=p.client_id
    WHERE p.company_id=? AND p.id=? AND a.user_id=?`,ctx.company.id,petId,ctx.user.id)
  if (!pet) errors.missing()
  const [cards,vaccines]=await Promise.all([tutorLookup(ctx,pet.id),vaccineDoses(ctx,pet,{current:true})])
  const path=tutorCardPath(ctx,pet.id)
  const recent=cards[0]
  const signature=recent?`<div class="vax-wallet-actions vax-signature"><span class="vax-dose-icon">${icon('shield')}</span>
    <div><strong>Última carteira assinada digitalmente</strong><span>${e(recent.certificate_holder)} · CRMV ${e(recent.crmv)} · ${e(displayTime(recent.created_at))}</span></div>
    ${link('Baixar PDF assinado',path+'/'+recent.id+'/pdf','file','primary')}</div>`:''
  return shell(ctx,'Carteira de vacinação digital',`<div class="vax-wallet">`+walletHeader(ctx,pet,link('Voltar ao meu pet',careRoot(ctx)+'/meus-animais/'+pet.id,'paw'))+
    vaccineOverview(vaccines)+signature+`<section class="vax-applications"><h2>Vacinas aplicadas</h2>${vaccineBlocks(vaccines,{photoPath:id=>path+'/rotulo/'+id})}</section>`+
    card('Documentos assinados',cards.length?dataTable(['Emissão','Médico-veterinário','Aplicações','Documento'],cards.map(c=>[
      e(displayTime(c.created_at)),e(c.certificate_holder)+' · CRMV '+e(c.crmv),c.entry_count,
      link('Baixar PDF assinado',path+'/'+c.id+'/pdf','file','primary')
    ])):empty('shield','Nenhuma carteira assinada disponível','O documento aparece aqui assim que for emitido pelo veterinário.'))+`</div>`,assets)
}

export async function vaccineCardFile(ctx,pet,id,errors) {
  let file
  if (ctx.company.role==='tutor') [file]=await tutorLookup(ctx,pet,',x.pdf,x.pdf_sha256',id)
  else {
    await requireClinicalIdentity(ctx,errors)
    file=await one(ctx.db,'SELECT id,pdf,pdf_sha256 FROM signed_vaccination_cards WHERE company_id=? AND pet_id=? AND id=?',ctx.company.id,pet,id)
  }
  if (!file) errors.missing()
  if (digest(file.pdf)!==file.pdf_sha256) errors.conflict('O documento não pôde ser validado.')
  await audit(ctx.db,ctx.company.id,ctx.user.id,'Carteira de vacinação assinada baixada',file.id)
  return file.pdf
}
