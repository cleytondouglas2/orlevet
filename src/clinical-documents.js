import { all, audit, insertId, one, run, transaction } from './db.js'
import { attempt, digest, requireClinicalIdentity, verifyPassword } from './auth.js'
import { once } from './care.js'
import { clinicalPet, veterinaryRoot } from './veterinary.js'
import { readSigningCertificate, reportSigningError } from './vaccine-cards.js'
import { clinicalPdf, decisionReceipt } from './document-pdf.js'
import { documentTemplates, maxPrescriptionItems, prescriptionFields, termFields } from './document-templates.js'

export const documentsPath=(ctx,pet)=>pet?veterinaryRoot(ctx)+'/paciente/'+pet+'/documentos':veterinaryRoot(ctx)+'/documentos'
export const tutorDocumentsPath=(ctx,pet)=>ctx.base+'/empresa/'+ctx.company.slug+'/meus-animais/'+pet+'/documentos'
const clinicFields='d.id,d.pet_id,d.client_id,d.author_id,d.kind,d.status,d.revision,d.payload,d.created_at,d.updated_at,d.issued_at,d.holder,d.crmv,d.pdf_sha256,d.void_reason'
const decisionFields='s.decision,s.note AS decision_note,s.name AS decision_name,s.decided_at'
const joinedDecisions=' LEFT JOIN clinical_document_decisions s ON s.company_id=d.company_id AND s.document_id=d.id'
const parse=row=>row&&{...row,payload:JSON.parse(row.payload)}
const statusTests={
  rascunhos:"d.status='draft'",
  pendentes:"d.status='issued' AND d.kind<>'receita' AND s.decision IS NULL AND p.client_id=d.client_id",
  respondidos:"s.decision IS NOT NULL",
  receitas:"d.kind='receita' AND d.status='issued'"
}
export const queueFilters={todos:'Todos',rascunhos:'Rascunhos',pendentes:'Aguardando tutor',respondidos:'Respondidos',receitas:'Receitas assinadas'}

export async function documentList(ctx,petId,{filter='',search=''}={}) {
  const where=['d.company_id=?']
  const keys=[ctx.company.id]
  if (petId) {
    where.push('d.pet_id=?')
    keys.push(petId)
  }
  if (Object.hasOwn(statusTests,filter)) where.push(statusTests[filter])
  if (search) {
    where.push('(LOWER(p.name) LIKE LOWER(?) OR LOWER(c.name) LIKE LOWER(?))')
    keys.push('%'+search+'%','%'+search+'%')
  }
  return all(ctx.db,`SELECT d.id,d.pet_id,d.kind,d.status,d.issued_at,d.updated_at,d.author_id,d.holder,d.client_id,
    p.name AS pet,p.client_id AS current_client,c.name AS tutor,${decisionFields} FROM clinical_documents d
    JOIN pets p ON p.company_id=d.company_id AND p.id=d.pet_id
    JOIN clients c ON c.company_id=d.company_id AND c.id=d.client_id
    ${joinedDecisions} WHERE ${where.join(' AND ')} ORDER BY d.updated_at DESC,d.id DESC LIMIT 80`,...keys)
}

export async function openClinicalDocument(ctx,pet,id,errors) {
  const row=await one(ctx.db,`SELECT ${clinicFields},${decisionFields},u.name AS author FROM clinical_documents d
    JOIN users u ON u.id=d.author_id ${joinedDecisions} WHERE d.company_id=? AND d.pet_id=? AND d.id=?`,ctx.company.id,pet,id)
  if (!row) errors.missing()
  return parse(row)
}

function editable(ctx,document,errors) {
  if (document.author_id!==ctx.user.id) errors.forbidden()
  if (document.status!=='draft') errors.conflict('O documento está encerrado. Crie outro para registrar uma nova versão.')
}

function readContent(form,kind,{value,bad}) {
  if (kind!=='receita') {
    return Object.fromEntries([['statement',value(form,'statement',2000,true)],
      ...termFields.map(([key,,max])=>[key,value(form,key,max,true)])])
  }
  const columns=prescriptionFields.map(([key])=>form.getAll(key))
  const count=columns[0].length
  if (count<1||count>maxPrescriptionItems||columns.some(column=>column.length!==count)) bad('Confira os campos de cada medicamento.')
  const items=Array.from({length:count},(_,index)=>{
    const row=new URLSearchParams()
    prescriptionFields.forEach(([key],col)=>row.set(key,columns[col][index]))
    return Object.fromEntries(prescriptionFields.map(([key,,max])=>[key,value(row,key,max,true)]))
  })
  return {items,address:value(form,'address',350,true),instructions:value(form,'instructions',2400)}
}

function checkRevision(ctx,document,errors) {
  if (String(document.revision)!==ctx.form.get('revision')) errors.conflict('Este rascunho foi atualizado. Reabra o documento antes de continuar.')
}

export function saveDocument(ctx,petId,id,errors) {
  const {db,company,user,form}=ctx
  return transaction(db,async()=>{
    await requireClinicalIdentity(ctx,errors)
    const pet=await clinicalPet(ctx,petId,errors)
    const current=id?await openClinicalDocument(ctx,petId,id,errors):null
    if (current) {
      editable(ctx,current,errors)
      checkRevision(ctx,current,errors)
    }
    const kind=current?.kind||errors.select(form,'kind',Object.keys(documentTemplates))
    const payload=JSON.stringify(readContent(form,kind,errors))
    const now=Date.now()
    if (!current&&!await once(ctx,errors)) return null
    if (current) {
      await run(db,'UPDATE clinical_documents SET payload=?,client_id=?,updated_at=?,revision=revision+1 WHERE company_id=? AND id=?',
        payload,pet.client_id,now,company.id,id)
    } else {
      id=await insertId(db,`INSERT INTO clinical_documents(company_id,pet_id,client_id,author_id,kind,payload,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?)`,company.id,pet.id,pet.client_id,user.id,kind,payload,now,now)
    }
    await audit(db,company.id,user.id,current?'Rascunho clínico atualizado':'Rascunho clínico criado',id)
    return id
  })
}

const identityOf=(pet,company)=>({
  pet:{name:pet.name,species:pet.species,breed:pet.breed,birth_date:pet.birth_date,tutor:pet.tutor},
  company:{name:company.name,address:company.address,phone:company.phone}
})

export async function printPreview(ctx,petId,id,errors) {
  await requireClinicalIdentity(ctx,errors)
  const document=await openClinicalDocument(ctx,petId,id,errors)
  if (document.status!=='draft') errors.conflict('Abra a via original na página do documento.')
  const pet=await clinicalPet(ctx,petId,errors)
  const pdf=await clinicalPdf({pet,company:ctx.company,document,author:document.author,crmv:ctx.company.crmv,now:Date.now()})
  return Buffer.from(await pdf.save({useObjectStreams:false}))
}

export async function issueDocument(ctx,petId,id,errors) {
  const {company,db,user,form}=ctx
  await requireClinicalIdentity(ctx,errors)
  if (!await attempt(db,'clinical-document-sign:'+company.id+':'+user.id,12,600000)) {
    errors.bad('Foram feitas várias tentativas de assinatura. Aguarde alguns minutos e tente novamente.')
  }
  const document=await openClinicalDocument(ctx,petId,id,errors)
  editable(ctx,document,errors)
  checkRevision(ctx,document,errors)
  const pet=await clinicalPet(ctx,petId,errors)
  if (pet.client_id!==document.client_id) errors.conflict('O responsável mudou. Revise e salve os dados antes de assinar.')
  const credential=await one(db,'SELECT certificate_cpf_proof FROM veterinarians WHERE company_id=? AND user_id=?',company.id,user.id)
  const identity=identityOf(pet,company)
  const {buffer,password}=readSigningCertificate(form,errors)
  const now=Date.now()
  let result
  try {
    result=await ctx.documentSigner({document,pet,company,now,buffer,password,crmv:company.crmv,cpfProof:credential?.certificate_cpf_proof})
  } catch (error) {
    reportSigningError(error,errors)
  } finally {
    buffer.fill(0)
  }
  return transaction(db,async()=>{
    await requireClinicalIdentity(ctx,errors)
    const current=await openClinicalDocument(ctx,petId,id,errors)
    editable(ctx,current,errors)
    checkRevision(ctx,current,errors)
    const currentPet=await clinicalPet(ctx,petId,errors)
    const currentCompany=await one(db,'SELECT name,address,phone,logo FROM companies WHERE id=?',company.id)
    const currentCredential=await one(db,'SELECT certificate_cpf_proof FROM veterinarians WHERE company_id=? AND user_id=?',company.id,user.id)
    const sameLogo=company.logo===null?currentCompany.logo===null:currentCompany.logo&&Buffer.from(company.logo).equals(Buffer.from(currentCompany.logo))
    if (currentPet.client_id!==pet.client_id||JSON.stringify(identityOf(currentPet,currentCompany))!==JSON.stringify(identity)||
      !sameLogo||credential?.certificate_cpf_proof!==currentCredential?.certificate_cpf_proof) {
      errors.conflict('Os dados usados no documento mudaram. Reabra o rascunho e assine a versão atual.')
    }
    await run(db,`UPDATE clinical_documents SET status='issued',issued_at=?,updated_at=?,holder=?,crmv=?,pdf=?,pdf_sha256=?,payload=?,revision=revision+1
      WHERE company_id=? AND id=?`,now,now,result.holder,company.crmv,result.pdf,digest(result.pdf),
      JSON.stringify({...document.payload,identity}),company.id,id)
    await audit(db,company.id,user.id,'Documento clínico assinado',id)
  })
}

export function withdrawDocument(ctx,pet,id,errors) {
  return transaction(ctx.db,async()=>{
    await requireClinicalIdentity(ctx,errors)
    const row=await openClinicalDocument(ctx,pet,id,errors)
    if (row.author_id!==ctx.user.id) errors.forbidden()
    if (row.status==='void') errors.conflict('Este documento já foi cancelado.')
    checkRevision(ctx,row,errors)
    const reason=errors.value(ctx.form,'reason',450,true)
    await run(ctx.db,"UPDATE clinical_documents SET status='void',void_reason=?,updated_at=?,revision=revision+1 WHERE company_id=? AND id=?",
      reason,Date.now(),ctx.company.id,id)
    await audit(ctx.db,ctx.company.id,ctx.user.id,'Documento clínico cancelado',id)
  })
}

const tutorScope=` JOIN pets p ON p.company_id=d.company_id AND p.id=d.pet_id AND p.client_id=d.client_id
  JOIN client_accounts a ON a.company_id=d.company_id AND a.client_id=d.client_id`
const visible="(d.status='issued' OR (d.status='void' AND s.decision IS NOT NULL))"
export async function tutorDocumentPet(ctx,id,errors) {
  const pet=await one(ctx.db,`SELECT p.id,p.name,p.breed,p.species,p.birth_date,p.photo IS NOT NULL AS has_photo,c.name AS tutor FROM pets p
    JOIN client_accounts a ON a.company_id=p.company_id AND a.client_id=p.client_id
    JOIN clients c ON c.company_id=a.company_id AND c.id=a.client_id WHERE p.company_id=? AND p.id=? AND a.user_id=?`,ctx.company.id,id,ctx.user.id)
  if (!pet) errors.missing()
  return pet
}

export function tutorDocumentList(ctx,pet) {
  return all(ctx.db,`SELECT d.id,d.pet_id,d.kind,d.status,d.issued_at,d.updated_at,d.holder,${decisionFields} FROM clinical_documents d
    ${tutorScope} ${joinedDecisions} WHERE d.company_id=? AND d.pet_id=? AND a.user_id=? AND ${visible}
    ORDER BY d.issued_at DESC,d.id DESC LIMIT 80`,ctx.company.id,pet,ctx.user.id)
}

export async function tutorDocument(ctx,pet,id,errors) {
  const row=await one(ctx.db,`SELECT ${clinicFields},${decisionFields} FROM clinical_documents d ${tutorScope}
    ${joinedDecisions} WHERE d.company_id=? AND d.pet_id=? AND a.user_id=? AND d.id=? AND ${visible}`,ctx.company.id,pet,ctx.user.id,id)
  if (!row) errors.missing()
  return parse(row)
}

export async function answerDocument(ctx,pet,id,errors) {
  const {db,user,company,form}=ctx
  const document=await tutorDocument(ctx,pet,id,errors)
  const decision=errors.select(form,'decision',['accepted','declined'])
  const note=errors.value(form,'note',750)
  const password=form.get('password')||''
  form.delete('password')
  if (document.kind==='receita'||document.status!=='issued'||document.decision) errors.conflict('Este documento não está aberto para resposta.')
  const account=await one(db,'SELECT name,password FROM users WHERE id=?',user.id)
  if (!await attempt(db,'clinical-document-decision:'+user.id,10,600000)||
      !password||password.length>128||!await verifyPassword(password,account?.password)) {
    errors.bad('Confira sua senha. Se exceder o limite de tentativas, aguarde alguns minutos.')
  }
  return transaction(db,async()=>{
    const current=await tutorDocument(ctx,pet,id,errors)
    if (current.status!=='issued'||current.decision||current.pdf_sha256!==form.get('checksum')) {
      errors.conflict('A situação deste termo mudou. Consulte a versão atual antes de responder.')
    }
    await run(db,`INSERT INTO clinical_document_decisions(company_id,document_id,user_id,name,decision,note,pdf_sha256,decided_at)
      VALUES (?,?,?,?,?,?,?,?)`,company.id,id,user.id,account.name,decision,note,current.pdf_sha256,Date.now())
    await audit(db,company.id,user.id,'Decisão do tutor registrada: '+decision,id)
  })
}

export async function issuedDocumentFile(ctx,pet,id,errors,{receipt=false}={}) {
  const tutor=ctx.company.role==='tutor'
  if (!tutor) await requireClinicalIdentity(ctx,errors)
  const document=tutor?await tutorDocument(ctx,pet,id,errors):await openClinicalDocument(ctx,pet,id,errors)
  if (!document.issued_at||tutor&&document.status!=='issued'&&!receipt) errors.missing()
  if (receipt) {
    const decision=await one(ctx.db,'SELECT * FROM clinical_document_decisions WHERE company_id=? AND document_id=?',ctx.company.id,id)
    if (!decision||decision.pdf_sha256!==document.pdf_sha256) errors.missing()
    return decisionReceipt({...document.payload.identity,document,decision})
  }
  const file=await one(ctx.db,'SELECT pdf FROM clinical_documents WHERE company_id=? AND pet_id=? AND id=?',ctx.company.id,pet,id)
  if (!file?.pdf||digest(file.pdf)!==document.pdf_sha256) errors.conflict('A integridade do documento não pôde ser validada.')
  await audit(ctx.db,ctx.company.id,ctx.user.id,'Via de documento clínico consultada',id)
  return file.pdf
}
