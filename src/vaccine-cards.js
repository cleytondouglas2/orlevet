import { attempt, digest, requireClinicalIdentity } from './auth.js'
import { all, audit, insertId, one, run, transaction } from './db.js'
import { careRoot, displayDate, displayTime, once } from './care.js'
import { extensionAssets, startForm, vaccineForm } from './care-pages.js'
import { clinicalPet, veterinaryRoot } from './veterinary.js'
import { inspectA1, previewVaccinationPdf, signVaccinationPdf } from './vaccine-signature.js'
import { button, card, chip, dataTable, e, empty, field, flash, headline, icon, link, shell } from './view.js'

const maxCertificate=256*1024
export const vetCardPath=(ctx,pet)=>veterinaryRoot(ctx)+'/paciente/'+pet+'/carteira'
export const tutorCardPath=(ctx,pet)=>careRoot(ctx)+'/meus-animais/'+pet+'/carteira'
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

async function vaccineRecords(ctx,pet) {
  // Match the same ownership rule used by the tutor's vaccination history.
  return all(ctx.db,`SELECT name,manufacturer,batch,expires_on,applied_on,due_on,crmv FROM preventive_doses
    WHERE company_id=? AND pet_id=? AND client_id=? ORDER BY applied_on DESC,id DESC`,ctx.company.id,pet.id,pet.client_id)
}

export async function previewCard(ctx,petId,errors) {
  await requireClinicalIdentity(ctx,errors)
  const pet=await clinicalPet(ctx,petId,errors)
  const vaccines=await vaccineRecords(ctx,pet)
  if (!vaccines.length) errors.conflict('Registre ao menos uma aplicação vinculada ao responsável atual para gerar o PDF.')
  const pdf=await previewVaccinationPdf({pet,company:ctx.company,vaccines,now:Date.now()})
  await audit(ctx.db,ctx.company.id,ctx.user.id,'Prévia da carteira de vacinação gerada',pet.id)
  return pdf
}

export async function clinicVaccineCardPage(ctx,petId,errors) {
  const pet=await clinicalPet(ctx,petId,errors)
  const path=vetCardPath(ctx,pet.id)
  const [vaccines,cards,credential,account]=await Promise.all([
    vaccineRecords(ctx,pet),vetCards(ctx,pet.id),
    one(ctx.db,'SELECT certificate_cpf_proof IS NOT NULL AS ready FROM veterinarians WHERE company_id=? AND user_id=? AND enabled=1',ctx.company.id,ctx.user.id),
    one(ctx.db,'SELECT 1 FROM client_accounts WHERE company_id=? AND client_id=?',ctx.company.id,pet.client_id)
  ])
  const rows=vaccines.length?dataTable(['Vacina','Aplicação','Fabricante e lote','Validade do lote','Reforço'],vaccines.map(d=>[
    e(d.name),e(displayDate(d.applied_on)),e(d.manufacturer)+' · '+e(d.batch),e(displayDate(d.expires_on)),e(displayDate(d.due_on))
  ])):empty('shield','Nenhuma vacina disponível para emissão','Registre as aplicações em nome do responsável atual.')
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
  const actions=card('Gerar carteira',`<p>${vaccines.length?'Baixe uma prévia em PDF para conferência. Para publicar a carteira no portal do tutor, assine com e-CPF A1.':
    'Registre a primeira aplicação para gerar a carteira de vacinação.'}</p><div class="vet-actions vet-card-actions">
    ${vaccines.length?link('Gerar PDF sem assinatura',path+'/previa.pdf','file','primary')+link('Assinar e liberar ao tutor','#assinar-carteira','shield'):''}${register}</div>`)
  return shell(ctx,'Carteira de vacinação digital',headline('Carteira de vacinação digital',pet.name+' · '+pet.tutor,
    link('Voltar a Vacinas',veterinaryRoot(ctx)+'/paciente/'+pet.id+'?aba=vacinas#abas-ficha','paw'))+
    flash(ctx.url.searchParams.has('assinada')?(account?'Carteira assinada e liberada no portal.':'Carteira assinada. Vincule a conta do tutor para disponibilizar o acesso.'):
      ctx.url.searchParams.has('retirada')?'Carteira retirada do portal.':ctx.url.searchParams.has('vacina-registrada')?'Vacina registrada na carteira.':'')+
    actions+
    `<details class="vet-form" id="registrar-vacina"${ctx.url.searchParams.has('registrar')?' open':''}><summary>Registrar aplicação</summary>${vaccineForm(ctx,path+'/vacina')}</details>`+
    card('Aplicações para o responsável atual',rows)+
    `<div id="assinar-carteira" class="vet-anchor">${card('Assinatura digital',access+(!vaccines.length?'<p>Registre uma aplicação para habilitar a assinatura.</p>':'')+
      (account?'':'<p>Convide o responsável em Tutores para habilitar o acesso à carteira assinada no portal.</p>')+issue)}</div>`+
    card('Documentos emitidos',statuses),{...extensionAssets,clinicalSection:'vacinas'})
}

export async function signCard(ctx,petId,errors) {
  const {company,user,form,db}=ctx
  await requireClinicalIdentity(ctx,errors)
  if (!await attempt(db,'vaccination-sign:'+company.id+':'+user.id,10,600000)) {
    errors.bad('Foram feitas várias tentativas de assinatura. Aguarde alguns minutos e tente novamente.')
  }
  const data=form.get('certificate')||''
  const password=form.get('certificate_password')||''
  form.delete('certificate')
  form.delete('certificate_password')
  if (!password||password.length>160||data.length>4*Math.ceil(maxCertificate/3)||!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    errors.bad('Envie o PFX/P12 com até 256 KB e a senha do certificado.')
  }
  const buffer=Buffer.from(data,'base64')
  try {
    if (buffer.length<64||buffer.length>maxCertificate||buffer.toString('base64')!==data) errors.bad('Arquivo de certificado inválido.')
    return await transaction(db,async()=>{
      await requireClinicalIdentity(ctx,errors)
      const pet=await clinicalPet(ctx,petId,errors)
      if (!await once(ctx,errors)) return
      const credential=await one(db,'SELECT certificate_cpf_proof FROM veterinarians WHERE company_id=? AND user_id=?',company.id,user.id)
      const vaccines=await vaccineRecords(ctx,pet)
      if (!vaccines.length) errors.bad('Registre ao menos uma aplicação vinculada ao responsável atual.')
      const now=Date.now()
      let result
      try {
        result=await ctx.cardSigner({pet,company,vaccines,crmv:company.crmv,cpfProof:credential.certificate_cpf_proof,now,buffer,password})
      } catch (error) {
        // Never log a certificate parser error or request content.
        const known=/^(Vincule o CPF|Não foi possível abrir o certificado\.|Use um certificado pessoal A1|O CPF do certificado|A cadeia do certificado)/
        errors.bad(known.test(error?.message||'')?error.message:'Não foi possível assinar o PDF. Confira o certificado e tente novamente.')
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
  const pet=await one(ctx.db,`SELECT p.id,p.name,p.species FROM pets p JOIN client_accounts a ON a.company_id=p.company_id AND a.client_id=p.client_id
    WHERE p.company_id=? AND p.id=? AND a.user_id=?`,ctx.company.id,petId,ctx.user.id)
  if (!pet) errors.missing()
  const cards=await tutorLookup(ctx,pet.id)
  return shell(ctx,'Carteira de vacinação',headline('Carteira de vacinação',pet.name+' · '+pet.species,
    link('Voltar ao meu pet',careRoot(ctx)+'/meus-animais/'+pet.id,'paw'))+
    card('Documentos assinados',cards.length?dataTable(['Emissão','Médico-veterinário','Aplicações','Documento'],cards.map(c=>[
      e(displayTime(c.created_at)),e(c.certificate_holder)+' · CRMV '+e(c.crmv),c.entry_count,
      link('Baixar PDF assinado',tutorCardPath(ctx,pet.id)+'/'+c.id+'/pdf','file','primary')
    ])):empty('shield','Nenhuma carteira assinada disponível','O documento aparece aqui assim que for emitido pelo veterinário.')),extensionAssets)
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
