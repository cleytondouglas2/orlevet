import sharp from 'sharp'
import { requireClinicalIdentity } from './auth.js'
import { all, audit, insertId, one, run } from './db.js'
import { passPattern, visitDay } from './connected-visits.js'

const ttl=10*60000
const medicalWindow=30*60000
const codes=value=>value.toUpperCase().normalize('NFKC').trim()

async function hospitalPlan(ctx,id,errors) {
  const plan=await one(ctx.db,`SELECT p.*,c.finished_at FROM medication_plans p JOIN care_cases c ON c.company_id=p.company_id AND c.id=p.hospital_id
    WHERE p.company_id=? AND p.id=? AND p.setting='hospital'`,ctx.company.id,id)
  if (!plan) errors.missing()
  return plan
}
const lotsQuery='SELECT id,barcode,batch,expires_on,enabled FROM bedside_lots WHERE company_id=? AND plan_id=? ORDER BY enabled DESC,expires_on,id'
export async function bedsideData(ctx,planId,slotId,errors) {
  await requireClinicalIdentity(ctx,errors)
  const plan=await hospitalPlan(ctx,planId,errors)
  const slot=slotId?await one(ctx.db,`SELECT s.*,o.outcome,b.checked_at,b.variance,l.batch AS checked_batch FROM medication_slots s
    LEFT JOIN medication_outcomes o ON o.company_id=s.company_id AND o.slot_id=s.id
    LEFT JOIN bedside_checks b ON b.company_id=s.company_id AND b.slot_id=s.id AND b.user_id=?
    LEFT JOIN bedside_lots l ON l.company_id=b.company_id AND l.id=b.lot_id
    WHERE s.company_id=? AND s.plan_id=? AND s.id=?`,ctx.user.id,ctx.company.id,plan.id,slotId):null
  if (slotId&&!slot) errors.missing()
  return {plan,slot,lots:await all(ctx.db,lotsQuery,ctx.company.id,plan.id)}
}
export async function bedsideAction(ctx,action,errors) {
  await requireClinicalIdentity(ctx,errors)
  const {db,company,user,form}=ctx
  const plan=await hospitalPlan(ctx,errors.numeric(form.get('plan')),errors)
  if (plan.stopped_at||plan.finished_at) errors.conflict('A prescrição ou a internação já foi encerrada.')
  if (action==='lote-leito') {
    const barcode=codes(errors.value(form,'barcode',64,true))
    const batch=codes(errors.value(form,'batch',60,true))
    const expiry=errors.value(form,'expires',10,true)
    if (!/^[A-Z0-9._:/ -]{3,64}$/.test(barcode)||!errors.validDate(expiry)||expiry<visitDay()) errors.bad('Confira o código e a validade do medicamento.')
    await run(db,`INSERT INTO bedside_lots(company_id,plan_id,barcode,batch,expires_on) VALUES (?,?,?,?,?)
      ON CONFLICT(company_id,plan_id,barcode,batch) DO UPDATE SET expires_on=excluded.expires_on,enabled=1`,company.id,plan.id,barcode,batch,expiry)
    await audit(db,company.id,user.id,'Lote conferido na prescrição hospitalar',plan.id)
    return {plan:plan.id}
  }
  if (action==='desativar-lote-leito') {
    const lot=errors.numeric(form.get('lot'))
    if (!(await run(db,'UPDATE bedside_lots SET enabled=0 WHERE company_id=? AND plan_id=? AND id=?',company.id,plan.id,lot)).changes) errors.missing()
    await audit(db,company.id,user.id,'Lote retirado da conferência hospitalar',lot)
    return {plan:plan.id}
  }
  const slot=errors.numeric(form.get('slot'))
  const row=await one(db,`SELECT s.scheduled_at,o.outcome FROM medication_slots s LEFT JOIN medication_outcomes o
    ON o.company_id=s.company_id AND o.slot_id=s.id WHERE s.company_id=? AND s.plan_id=? AND s.id=?`,company.id,plan.id,slot)
  if (!row||row.outcome) errors.conflict('A dose já foi registrada ou não pertence a essa prescrição.')
  const code=errors.value(form,'patient_code',43,true)
  const visit=passPattern.test(code)&&await one(db,'SELECT case_id,pet_id FROM visit_tags WHERE company_id=? AND code=?',company.id,code)
  if (!visit||visit.case_id!==plan.hospital_id||visit.pet_id!==plan.pet_id) errors.bad('A identificação escaneada pertence a outra internação ou outro paciente.')
  const lot=await one(db,`SELECT id,expires_on FROM bedside_lots WHERE company_id=? AND plan_id=? AND barcode=? AND batch=? AND enabled=1`,
    company.id,plan.id,codes(errors.value(form,'barcode',64,true)),codes(errors.value(form,'batch',60,true)))
  if (!lot) errors.bad('O código do medicamento ou o lote não está vinculado a esta prescrição.')
  if (lot.expires_on<visitDay()) errors.conflict('O lote informado está vencido.')
  const now=Date.now()
  const late=Math.abs(now-row.scheduled_at)>medicalWindow
  const variance=errors.value(form,'variance',300,late)
  await run(db,`INSERT INTO bedside_checks(company_id,slot_id,user_id,lot_id,checked_at,variance) VALUES (?,?,?,?,?,?)
    ON CONFLICT(company_id,slot_id,user_id) DO UPDATE SET lot_id=excluded.lot_id,checked_at=excluded.checked_at,variance=excluded.variance`,
    company.id,slot,user.id,lot.id,now,variance)
  await audit(db,company.id,user.id,'Paciente, medicamento e lote conferidos antes da administração',slot)
  return {plan:plan.id,slot}
}
export async function requireBedsideCheck(ctx,dose,occurred,now,errors) {
  if (dose.setting!=='hospital') return
  const {db,company,user}=ctx
  if (!await one(db,'SELECT 1 FROM bedside_lots WHERE company_id=? AND plan_id=? LIMIT 1',company.id,dose.plan_id)) return
  const check=await one(db,`SELECT b.checked_at,b.variance,c.finished_at FROM bedside_checks b
    JOIN bedside_lots l ON l.company_id=b.company_id AND l.id=b.lot_id AND l.plan_id=? AND l.enabled=1
    JOIN care_cases c ON c.company_id=b.company_id AND c.id=?
    WHERE b.company_id=? AND b.slot_id=? AND b.user_id=? AND b.checked_at>? AND l.expires_on>=?`,
    dose.plan_id,dose.hospital_id,company.id,dose.id,user.id,now-ttl,visitDay())
  if (!check||check.finished_at||occurred<check.checked_at-60000) errors.conflict('Faça a conferência à beira do leito e então informe o horário da administração.')
  if (Math.abs(occurred-dose.scheduled_at)>medicalWindow&&!check.variance) errors.conflict('Registre a justificativa de horário na conferência antes de confirmar.')
}

export async function saveVoiceConsent(ctx,pet,errors) {
  await requireClinicalIdentity(ctx,errors)
  const {db,company,user,form}=ctx
  if (form.get('authorized')!=='1') errors.bad('Registre a autorização do tutor ou responsável antes de usar a transcrição.')
  const patient=await one(db,'SELECT client_id FROM pets WHERE company_id=? AND id=?',company.id,pet)
  if (!patient) errors.missing()
  const appointment=form.get('appointment')?errors.numeric(form.get('appointment')):null
  if (appointment&&!await one(db,'SELECT 1 FROM appointments WHERE company_id=? AND pet_id=? AND id=?',company.id,pet,appointment)) errors.missing()
  const id=await insertId(db,`INSERT INTO visit_voice_consents(company_id,pet_id,client_id,author_id,appointment_id,consented_at)
    VALUES (?,?,?,?,?,?)`,company.id,pet,patient.client_id,user.id,appointment,Date.now())
  await audit(db,company.id,user.id,'Autorização de transcrição declarada pelo veterinário',id)
  return {consent:id}
}

const heading=[['complaint',/^(?:queixa(?: principal)?|motivo(?: da consulta)?)$/i],['history',/^(?:anamnese|hist[oó]ria|hist[oó]rico|antecedentes|tutor relata)$/i],
  ['examination',/^(?:exame(?: f[ií]sico)?|observa[çc][aã]o|sinais vitais)$/i],['plan',/^(?:plano|conduta|orienta[çc][oõ]es|retorno)$/i]]
const signal=[['examination',/\b(?:ao exame|temperatura|frequ[eê]ncia|ausculta|palpa[çc][aã]o|mucosas)\b/i],
  ['plan',/\b(?:orientei|orientamos|orienta[çc][aã]o|retorno em|reavaliar|reavalia[çc][aã]o)\b/i],
  ['complaint',/\b(?:queixa principal|motivo da consulta|veio por)\b/i]]
export function organizeTranscript(transcript) {
  const byField={complaint:[],history:[],examination:[],plan:[]}
  let section=null
  for (const sentence of transcript.split(/\n+|(?<=[.!?])\s+/).map(line=>line.trim()).filter(Boolean)) {
    const marker=/^([^:]{2,35}):\s*(.*)$/.exec(sentence)
    const anchored=marker&&heading.find(([,pattern])=>pattern.test(marker[1]))
    if (anchored) {
      section=anchored[0]
      if (marker[2]) byField[section].push(marker[2])
    } else {
      const field=signal.find(([,pattern])=>pattern.test(sentence))?.[0]
      byField[section||field||'history'].push(sentence)
    }
  }
  const limits={complaint:500,history:4500,examination:4500,plan:4500}
  const entries=Object.entries(byField).map(([field,parts])=>[field,parts.join('\n')])
  return {fields:Object.fromEntries(entries.map(([field,text])=>[field,text.slice(0,limits[field])])),overflow:entries.some(([field,text])=>text.length>limits[field])}
}
export async function voiceDraft(ctx,pet,errors) {
  await requireClinicalIdentity(ctx,errors)
  const consent=errors.numeric(ctx.form.get('consent'))
  const row=await one(ctx.db,`SELECT c.id FROM visit_voice_consents c JOIN pets p ON p.company_id=c.company_id AND p.id=c.pet_id AND p.client_id=c.client_id
    WHERE c.company_id=? AND c.id=? AND c.pet_id=? AND c.author_id=? AND c.consented_at>?`,
    ctx.company.id,consent,pet,ctx.user.id,Date.now()-4*3600000)
  if (!row) errors.forbidden()
  const transcript=errors.value(ctx.form,'transcript',12000,true)
  await audit(ctx.db,ctx.company.id,ctx.user.id,'Rascunho da transcrição organizado para revisão',pet)
  return organizeTranscript(transcript)
}

export async function clinicalPhotos(ctx,pet,errors) {
  await requireClinicalIdentity(ctx,errors)
  const patient=await one(ctx.db,'SELECT id,name FROM pets WHERE company_id=? AND id=?',ctx.company.id,pet)
  if (!patient) errors.missing()
  const photos=await all(ctx.db,`SELECT c.id,c.region,c.captured_on,c.measurement,c.notes,u.name AS author FROM clinical_photos c JOIN users u ON u.id=c.author_id
    WHERE c.company_id=? AND c.pet_id=? ORDER BY c.captured_on DESC,c.id DESC LIMIT 80`,ctx.company.id,pet)
  return {patient,photos}
}
export async function clinicalPhotoFile(ctx,pet,id,errors) {
  await requireClinicalIdentity(ctx,errors)
  const row=await one(ctx.db,'SELECT jpeg FROM clinical_photos WHERE company_id=? AND pet_id=? AND id=?',ctx.company.id,pet,id)
  if (!row) errors.missing()
  return row.jpeg
}
export async function addClinicalPhoto(ctx,pet,errors) {
  await requireClinicalIdentity(ctx,errors)
  const {company,db,user,form}=ctx
  if (!await one(db,'SELECT 1 FROM pets WHERE company_id=? AND id=?',company.id,pet)) errors.missing()
  const day=errors.value(form,'captured',10,true)
  if (!errors.validDate(day)||day>visitDay()) errors.bad('A data da foto precisa ser válida e não pode estar no futuro.')
  const raw=form.get('photo')||''
  const match=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(raw)
  if (!match||raw.length>1000000) errors.bad('Escolha uma imagem JPEG, PNG ou WebP pelo formulário.')
  let jpeg
  try {
    const source=sharp(Buffer.from(match[2],'base64'),{failOn:'warning',limitInputPixels:8000000})
    const info=await source.metadata()
    if (!['jpeg','png','webp'].includes(info.format)||info.pages>1) throw new Error()
    jpeg=await source.rotate().resize(1500,1500,{fit:'inside',withoutEnlargement:true}).flatten({background:'#fff'}).jpeg({quality:75,mozjpeg:true}).toBuffer()
  } catch { errors.bad('O arquivo não pôde ser lido como uma fotografia válida.') }
  if (jpeg.length>500000) errors.bad('A foto ficou acima do limite. Recorte ou reduza a imagem.')
  const id=await insertId(db,`INSERT INTO clinical_photos(company_id,pet_id,author_id,region,captured_on,measurement,notes,jpeg,created_at)
    VALUES (?,?,?,?,?,?,?,?,?)`,company.id,pet,user.id,errors.value(form,'region',90,true),day,
    errors.value(form,'measurement',100),errors.value(form,'notes',1200),jpeg,Date.now())
  await audit(db,company.id,user.id,'Fotografia clínica registrada',id)
  return {photo:id}
}
