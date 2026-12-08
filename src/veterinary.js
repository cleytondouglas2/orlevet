import { requireClinicalIdentity } from './auth.js'
import { all, audit, insertId, one, run, transaction } from './db.js'
import { careRoot, once } from './care.js'
import { requireBedsideCheck } from './clinical-toolkit.js'

export const categories={
  medication:'Medicamento',antitoxic:'Antitóxico',dewormer:'Vermífugo',antiparasitic:'Antiparasitário',supplement:'Suplemento',other:'Outro'
}
export const flagKinds={
  allergy:'Alergia',reaction:'Reação adversa',condition:'Condição crônica',restriction:'Restrição alimentar',precaution:'Precaução clínica'
}
export const settings={clinic:'Clínica',home:'Em casa',hospital:'Internação'}
export const routes={oral:'Oral',topical:'Tópica',subcutaneous:'Subcutânea',intramuscular:'Intramuscular',
  intravenous:'Intravenosa',ocular:'Ocular',otic:'Otológica',inhaled:'Inalatória',other:'Outra'}
export const veterinaryRoot=ctx=>careRoot(ctx)+'/veterinaria'
export const inOneHour=3600000
const oneDay=24*inOneHour
const local=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
export const clinicalLocal=(time=Date.now())=>local.format(time).replace(' ','T')

function dateTimeInput(text,errors) {
  if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(text||'')||!errors.validDate(text.slice(0,10))) {
    errors.bad('Confira as datas e os horários de Brasília.')
  }
  return Date.parse(text+'-03:00')
}

function whole(text,min,max,label,{bad}) {
  if (!/^\d{1,5}$/.test(text||'')||Number(text)<min||Number(text)>max) bad('Confira '+label+'.')
  return Number(text)
}

function decimal(text,precision,max,label,{bad}) {
  const pattern=new RegExp('^\\d{1,4}(?:[,.]\\d{1,'+precision+'})?$')
  if (!pattern.test(text)) bad('Confira '+label+'.')
  const [integer,fraction='']=text.replace(',','.').split('.')
  const number=Number(integer)*10**precision+Number(fraction.padEnd(precision,'0'))
  if (number>max) bad('Confira '+label+'.')
  return number
}

export async function clinicalPet(ctx,id,{missing},{portrait=false}={}) {
  const pet=await one(ctx.db,`SELECT p.id,p.company_id,p.client_id,p.name,p.species,p.breed,p.birth_date,p.photo IS NOT NULL AS has_photo,
    c.name AS tutor${portrait?',p.photo':''} FROM pets p JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id
    WHERE p.company_id=? AND p.id=?`,ctx.company.id,id)
  if (!pet) missing()
  return pet
}

export async function visitContext(ctx,pet,ids,errors) {
  const {db,company}=ctx
  const {bad,missing,numeric}=errors
  if (ids.appointment&&ids.hospital) bad('Selecione apenas um contexto de atendimento.')
  if (ids.appointment) {
    const visit=await one(db,'SELECT id, starts_at, service, professional, status FROM appointments WHERE company_id=? AND pet_id=? AND id=?',
      company.id,pet,numeric(ids.appointment))
    if (!visit) missing()
    return {appointment:visit,hospital:null}
  }
  if (ids.hospital) {
    const stay=await one(db,`SELECT b.id,b.title,b.finished_at,b.outcome,s.name AS bed FROM care_cases b
      JOIN care_spaces s ON s.company_id=b.company_id AND s.id=b.space_id
      WHERE b.company_id=? AND b.pet_id=? AND b.id=? AND b.kind='hospital'`,company.id,pet,numeric(ids.hospital))
    if (!stay) missing()
    return {appointment:null,hospital:stay}
  }
  return {appointment:null,hospital:null}
}

export function contextSearch(context,tab) {
  const params=new URLSearchParams()
  if (context.hospital) params.set('internacao',context.hospital.id)
  if (context.appointment) params.set('consulta',context.appointment.id)
  if (tab) params.set('aba',tab)
  return params.size?'?'+params:''
}

export const doseQuery=`SELECT s.id,s.scheduled_at,p.id AS plan_id,p.pet_id,p.name,p.dose,p.administration_route,p.setting,p.stopped_at,p.hospital_id,
  a.name AS pet,a.species,o.outcome,o.occurred_at,o.notes,o.crmv AS recorded_crmv,v.name AS recorder
  FROM medication_slots s JOIN medication_plans p ON p.company_id=s.company_id AND p.id=s.plan_id
  JOIN pets a ON a.company_id=p.company_id AND a.id=p.pet_id
  LEFT JOIN medication_outcomes o ON o.company_id=s.company_id AND o.slot_id=s.id
  LEFT JOIN users v ON v.id=o.author_id`
const pending=`p.stopped_at IS NULL AND o.slot_id IS NULL`

export function medicationCounts(ctx,now=Date.now()) {
  return one(ctx.db,`SELECT COUNT(CASE WHEN s.scheduled_at<? THEN 1 END) AS late,
    COUNT(CASE WHEN s.scheduled_at>=? AND s.scheduled_at<=? THEN 1 END) AS soon,
    COUNT(CASE WHEN s.scheduled_at>=? THEN 1 END) AS upcoming
    FROM medication_slots s JOIN medication_plans p ON p.company_id=s.company_id AND p.id=s.plan_id
    LEFT JOIN medication_outcomes o ON o.company_id=s.company_id AND o.slot_id=s.id
    WHERE p.company_id=? AND ${pending} AND s.scheduled_at<=?`,now,now,now+inOneHour,now,ctx.company.id,now+oneDay)
}

export async function medicationQueue(ctx,now=Date.now()) {
  const where=` WHERE p.company_id=? AND ${pending} AND s.scheduled_at`
  const end=now+oneDay
  const [late,next,counts]=await Promise.all([
    all(ctx.db,doseQuery+where+'<? ORDER BY s.scheduled_at,s.id LIMIT 30',ctx.company.id,now),
    all(ctx.db,doseQuery+where+'>=? AND s.scheduled_at<=? ORDER BY s.scheduled_at,s.id LIMIT 30',ctx.company.id,now,end),
    medicationCounts(ctx,now)
  ])
  return {late,next,counts,now}
}

function scheduleTimes(form,errors) {
  const {bad,select,value}=errors
  const mode=select(form,'schedule',['single','interval','specific'])
  if (mode==='specific') {
    const lines=value(form,'times',3000,true).split(/\r?\n/).map(line=>line.trim()).filter(Boolean)
    if (!lines.length||lines.length>120) bad('Informe de 1 a 120 horários, um por linha.')
    const times=lines.map(line=>dateTimeInput(line.replace(' ','T'),errors)).sort((a,b)=>a-b)
    if (new Set(times).size!==times.length) bad('Remova os horários repetidos.')
    return times
  }
  const start=dateTimeInput(form.get('first_at'),errors)
  if (mode==='single') return [start]
  const count=whole(form.get('count'),2,120,'a quantidade de doses entre 2 e 120',errors)
  const hours=whole(form.get('hours'),1,744,'o intervalo em horas',errors)
  return Array.from({length:count},(_,index)=>start+index*hours*inOneHour)
}

async function addObservation(ctx,pet,context,now,errors) {
  const {company,user,form,db}=ctx
  const {value,bad}=errors
  const timestamp=dateTimeInput(form.get('observed_at'),errors)
  if (timestamp>now) bad('Informe um horário de aferição já ocorrido.')
  if (context.hospital?.finished_at) bad('Selecione uma internação ativa para registrar novos sinais.')
  const temp=value(form,'temperature',5)
  const tempTenths=temp?decimal(temp,1,999,'a temperatura',errors):null
  const measure=(field,min,max,label)=>form.get(field)?whole(form.get(field),min,max,label,errors):null
  const heart=measure('heart_rate',1,999,'a frequência cardíaca')
  const breathing=measure('respiratory_rate',1,999,'a frequência respiratória')
  const systolic=measure('systolic',1,999,'a pressão sistólica')
  const diastolic=measure('diastolic',1,999,'a pressão diastólica')
  const oxygen=measure('oxygen',0,100,'a saturação entre 0 e 100%')
  const pain=measure('pain',0,10,'a escala de dor entre 0 e 10')
  const weight=value(form,'weight',10)
  const grams=weight?decimal(weight,3,5000000,'o peso em kg',errors):null
  const notes=value(form,'notes',1700)
  if (grams===0) bad('Informe um peso positivo.')
  if ((systolic===null)!==(diastolic===null)||systolic!==null&&systolic<diastolic) bad('Informe a pressão sistólica e a diastólica com valores consistentes.')
  const measures=[tempTenths,heart,breathing,systolic,diastolic,oxygen,pain,grams]
  if (measures.every(item=>item===null)&&!notes) bad('Informe ao menos uma medida ou observação clínica.')
  const saved=await insertId(db,`INSERT INTO clinical_observations(company_id,pet_id,appointment_id,hospital_id,author_id,crmv,observed_at,created_at,
    temp_tenths,heart_rate,respiratory_rate,systolic,diastolic,oxygen_pct,pain_score,weight_grams,notes)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,company.id,pet.id,context.appointment?.id||null,context.hospital?.id||null,user.id,company.crmv,timestamp,now,
    ...measures,notes)
  if (grams!==null) {
    await run(db,`INSERT INTO patient_weights(company_id,pet_id,client_id,author_id,grams,measured_on,created_at) VALUES (?,?,?,?,?,?,?)`,
      company.id,pet.id,pet.client_id,user.id,grams,clinicalLocal(timestamp).slice(0,10),now)
  }
  await audit(db,company.id,user.id,'Evolução veterinária registrada',saved)
}

async function addPlan(ctx,pet,context,now,errors) {
  const {company,user,form,db}=ctx
  const {select,value,bad}=errors
  const setting=select(form,'setting',Object.keys(settings))
  const category=select(form,'category',Object.keys(categories))
  if (context.hospital?.finished_at) bad('Abra uma ficha sem vínculo hospitalar para programar cuidados após a alta.')
  if ((setting==='hospital')!==Boolean(context.hospital)) bad('Use a internação ativa ao programar uma medicação hospitalar.')
  const times=scheduleTimes(form,errors)
  const plan=await insertId(db,`INSERT INTO medication_plans(company_id,pet_id,appointment_id,hospital_id,author_id,crmv,setting,category,name,dose,administration_route,instructions,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,company.id,pet.id,context.appointment?.id||null,context.hospital?.id||null,user.id,company.crmv,setting,category,
    value(form,'name',120,true),value(form,'dose',120,true),select(form,'route',Object.keys(routes)),value(form,'instructions',1600),now)
  for (const time of times) {
    await run(db,'INSERT INTO medication_slots(company_id,plan_id,scheduled_at) VALUES (?,?,?)',company.id,plan,time)
  }
  await audit(db,company.id,user.id,'Plano de medicação registrado',plan)
}

async function resolveFlag(ctx,pet,id,now,{value,missing,conflict}) {
  const {db,company,user,form}=ctx
  const reason=value(form,'reason',600,true)
  const flag=await one(db,'SELECT resolved_at FROM clinical_flags WHERE company_id=? AND pet_id=? AND id=?',company.id,pet.id,id)
  if (!flag) missing()
  if (flag.resolved_at) conflict('Este alerta já foi encerrado.')
  await run(db,'UPDATE clinical_flags SET resolved_at=?,resolved_by=?,resolution=? WHERE company_id=? AND id=?',now,user.id,reason,company.id,id)
  await audit(db,company.id,user.id,'Alerta clínico encerrado',id)
}

async function stopPlan(ctx,pet,id,now,{value,missing,conflict}) {
  const {db,company,user,form}=ctx
  const plan=await one(db,'SELECT stopped_at FROM medication_plans WHERE company_id=? AND pet_id=? AND id=?',company.id,pet.id,id)
  if (!plan) missing()
  if (plan.stopped_at) conflict('Este plano já está suspenso.')
  const next=await one(db,`SELECT s.id FROM medication_slots s LEFT JOIN medication_outcomes o ON o.company_id=s.company_id AND o.slot_id=s.id
    WHERE s.company_id=? AND s.plan_id=? AND o.slot_id IS NULL LIMIT 1`,company.id,id)
  if (!next) conflict('Todos os horários deste plano já foram encerrados.')
  await run(db,'UPDATE medication_plans SET stopped_at=?,stopped_by=?,stop_reason=? WHERE company_id=? AND id=?',
    now,user.id,value(form,'reason',600,true),company.id,id)
  await audit(db,company.id,user.id,'Plano de medicação suspenso',id)
}

async function documentDose(ctx,pet,id,planId,now,errors) {
  const {db,company,user,form}=ctx
  const {select,value,bad,missing,conflict}=errors
  const dose=await one(db,doseQuery+' WHERE p.company_id=? AND p.pet_id=? AND p.id=? AND s.id=?',company.id,pet.id,planId,id)
  if (!dose) missing()
  if (dose.outcome) conflict('Esta dose já tem um registro.')
  if (dose.stopped_at) conflict('O plano está suspenso.')
  const outcome=select(form,'outcome',['given','omitted'])
  const occurred=dateTimeInput(form.get('occurred_at'),errors)
  if (occurred>now) bad('Informe um horário que já ocorreu.')
  if (outcome==='given') await requireBedsideCheck(ctx,dose,occurred,now,errors)
  const notes=value(form,'notes',1000,outcome==='omitted'||dose.setting==='home')
  await run(db,`INSERT INTO medication_outcomes(company_id,slot_id,author_id,crmv,outcome,occurred_at,recorded_at,notes)
    VALUES (?,?,?,?,?,?,?,?)`,company.id,id,user.id,company.crmv,outcome,occurred,now,notes)
  await audit(db,company.id,user.id,outcome==='given'?'Administração de medicação registrada':'Não administração registrada',id)
}

export function veterinaryAction(ctx,petId,action,target,errors,planId) {
  const {db,company,user,form}=ctx
  const {select,value}=errors
  return transaction(db,async()=>{
    await requireClinicalIdentity(ctx,errors)
    const pet=await clinicalPet(ctx,petId,errors)
    const context=await visitContext(ctx,pet.id,{appointment:form.get('appointment'),hospital:form.get('hospital')},errors)
    const suffix=contextSearch(context)
    if (!await once(ctx,errors)) return suffix
    const now=Date.now()
    if (action==='observe') await addObservation(ctx,pet,context,now,errors)
    if (action==='plan') await addPlan(ctx,pet,context,now,errors)
    if (action==='flag') {
      const id=await insertId(db,`INSERT INTO clinical_flags(company_id,pet_id,author_id,crmv,kind,title,details,created_at) VALUES (?,?,?,?,?,?,?,?)`,
        company.id,pet.id,user.id,company.crmv,select(form,'kind',Object.keys(flagKinds)),value(form,'title',100,true),value(form,'details',1300),now)
      await audit(db,company.id,user.id,'Alerta clínico registrado',id)
    }
    if (action==='resolve') await resolveFlag(ctx,pet,target,now,errors)
    if (action==='stop') await stopPlan(ctx,pet,target,now,errors)
    if (action==='dose') await documentDose(ctx,pet,target,planId,now,errors)
    return suffix
  })
}
