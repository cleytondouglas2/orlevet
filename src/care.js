import {handoff} from './agenda-detail.js'
import {vaccineOptions} from './catalog/pet-vaccines.js'
import {serviceSelection} from './pet-catalog.js'
import { clinicalModule, retailModule } from './plans.js'
import { allowsCareKind } from './staff-functions.js'
import { all, audit, insertId, one, run, transaction } from './db.js'
import { requireClinicalIdentity } from './auth.js'
import { readVaccineLabel } from './vaccine-label.js'
import { attachCareToVisit, closeLinkedVisit, retailCase, ensureVisit, visitByCode } from './connected-visits.js'

export const workflows = {
  grooming: { name:'Banho e tosa', icon:'paw', stages:['Recebido','Em banho','Secagem','Tosa','Finalização','Pronto para retirada','Entregue'] },
  lab: { name:'Exames', icon:'file', clinical:true, stages:['Solicitado','Coletado','Em análise','Validado','Liberado'] },
  hospital: { name:'Internação', icon:'activity', clinical:true, space:'Leito', stages:['Admitido','Em observação','Alta'] },
  boarding: { name:'Hotel e creche', icon:'building', space:'Vaga', stages:['Recebido','Em hospedagem','Entregue'] }
}

export const careKinds = company => Object.keys(workflows).filter(kind=>allowsCareKind(company,kind))
export const careRoot = ctx => ctx.base+'/empresa/'+ctx.company.slug
export const stepName = (item,stage=item.stage) => workflows[item.kind].stages[stage]
export function nextSteps(item) {
  const flow=workflows[item.kind]
  if (item.finished_at||item.stage>=flow.stages.length-1) return []
  return item.kind==='grooming'&&item.stage===2?[3,4]:[item.stage+1]
}

export const dateKey = (time=new Date()) => new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(time)
export const displayDate = day => day?day.split('-').reverse().join('/'):'—'
export const displayTime = time => new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo', dateStyle:'short',timeStyle:'short'}).format(time)

export async function once(ctx,errors) {
  const token=ctx.form.get('operation')
  if (!/^[\w-]{43}$/.test(token||'')) errors.bad('Recarregue o formulário e tente novamente.')
  return (await run(ctx.db,'INSERT INTO operations VALUES (?,?,?) ON CONFLICT DO NOTHING',ctx.company.id,token,Date.now())).changes>0
}

const latestDose = `NOT EXISTS (SELECT 1 FROM preventive_doses newer WHERE newer.company_id=d.company_id
  AND newer.pet_id=d.pet_id AND newer.vaccine_key=d.vaccine_key
  AND (newer.applied_on>d.applied_on OR (newer.applied_on=d.applied_on AND newer.id>d.id)))`

export function preventionQueue(ctx,counts=false) {
  const today=dateKey(new Date(Date.now()+7*86400000))
  const columns=counts?'COUNT(*) AS total':'d.id,d.pet_id,d.name,d.due_on,p.name AS pet'
  const query=counts?one:all
  return query(ctx.db,`SELECT ${columns} FROM preventive_doses d JOIN pets p ON p.company_id=d.company_id AND p.id=d.pet_id
    WHERE d.company_id=? AND d.due_on<=? AND ${latestDose}${counts?'':' ORDER BY d.due_on,d.id LIMIT 50'}`,ctx.company.id,today)
}

export const patientCases = `SELECT b.*,p.name AS pet,s.name AS space FROM care_cases b
  JOIN pets p ON p.company_id=b.company_id AND p.id=b.pet_id
  LEFT JOIN care_spaces s ON s.company_id=b.company_id AND s.id=b.space_id`
export async function getCase(ctx,id,{missing,forbidden}) {
  const item=await one(ctx.db,patientCases+' WHERE b.company_id=? AND b.id=?',ctx.company.id,id)
  if (!item) missing()
  if (!careKinds(ctx.company).includes(item.kind)) forbidden()
  return item
}

async function changeCase(ctx,id,action,errors) {
  const {db,company,user,form}=ctx
  const {value,select,bad,conflict}=errors
  const current=await getCase(ctx,id,errors)
  if (current.finished_at) conflict('Este atendimento já foi encerrado.')
  if (form.has('expected_stage')&&String(current.stage)!==form.get('expected_stage')) conflict('A etapa mudou desde a última sincronização. Confira o atendimento antes de continuar.')
  const flow=workflows[current.kind]
  if (flow.clinical) await requireClinicalIdentity(ctx,errors)
  const internal=value(form,'internal_note',1600)
  const shared=value(form,'shared_note',650)
  const noteRequired=action==='note'||action==='cancel'
  if (noteRequired&&!internal&&!shared) bad('Registre uma observação para continuar.')
  let stage=current.stage
  let outcome=null
  if (action==='advance') {
    stage=Number(select(form,'stage',nextSteps(current).map(String)))
    if (stage===flow.stages.length-1) outcome='completed'
    if (outcome&&retailCase(current.kind)&&await one(db,`SELECT 1 FROM visit_pickups r JOIN pets p
      ON p.company_id=r.company_id AND p.client_id=r.client_id AND p.id=? WHERE r.company_id=? AND r.case_id=? AND r.collected_at IS NULL`,
      current.pet_id,company.id,id)) {
      conflict('Confirme a entrega com o código de retirada autorizado pelo tutor.')
    }
  }
  if (action==='cancel') outcome='cancelled'
  if (current.kind==='hospital'&&outcome&&await one(db,`SELECT s.id FROM medication_plans p
    JOIN medication_slots s ON s.company_id=p.company_id AND s.plan_id=p.id
    LEFT JOIN medication_outcomes o ON o.company_id=s.company_id AND o.slot_id=s.id
    WHERE p.company_id=? AND p.hospital_id=? AND p.stopped_at IS NULL AND o.slot_id IS NULL LIMIT 1`,company.id,id)) {
    conflict('Há doses pendentes nesta internação. Registre as administrações ou suspenda a programação antes de encerrar.')
  }
  if (current.kind==='lab'&&shared&&outcome!=='completed'&&action!=='cancel') bad('Para compartilhar o resultado, avance até a etapa Liberado.')
  if (current.kind==='lab'&&outcome==='completed'&&!shared) bad('Informe o resultado ou a orientação que será compartilhada com o tutor.')
  const now=Date.now()
  await run(db,'UPDATE care_cases SET stage=?,finished_at=?,outcome=? WHERE company_id=? AND id=?',
    stage,outcome?now:null,outcome,company.id,id)
  await run(db,'INSERT INTO care_events(company_id,case_id,author_id,stage,internal_note,shared_note,created_at) VALUES (?,?,?,?,?,?,?)',
    company.id,id,user.id,stage,internal,shared,now)
  if (retailCase(current.kind)) await closeLinkedVisit(db,company.id,id,outcome)
  await audit(db,company.id,user.id,action==='note'?'Acompanhamento registrado':outcome==='cancelled'?'Atendimento cancelado':'Etapa de atendimento atualizada',id)
}

export async function careAction(ctx,action,id,errors) {
  const {db,company,user,form}=ctx
  const {value,select,bad,missing,conflict,forbidden,numeric,validDate}=errors
  const root=careRoot(ctx)
  return transaction(db,async()=>{
    if (!await once(ctx,errors)) return root+(id&&['advance','note','cancel'].includes(action)?'/cuidados/atendimento/'+id:'/cuidados')
    const now=Date.now()
    if (['advance','note','cancel'].includes(action)) {
      await changeCase(ctx,id,action,errors)
      return root+'/cuidados/atendimento/'+id+'?salvo'
    }
    if (['space','space-toggle'].includes(action)) {
      if (company.role!=='owner') forbidden()
      const allowed=[...(clinicalModule(company)?['hospital']:[]),...(retailModule(company)?['boarding']:[])]
      if (action==='space') {
        const kind=select(form,'kind',allowed)
        const name=value(form,'name',70,true)
        if (await one(db,'SELECT id FROM care_spaces WHERE company_id=? AND kind=? AND LOWER(name)=LOWER(?)',company.id,kind,name)) conflict('Já existe um espaço com esse nome.')
        const saved=await insertId(db,'INSERT INTO care_spaces(company_id,kind,name) VALUES (?,?,?)',company.id,kind,name)
        await audit(db,company.id,user.id,'Espaço cadastrado',saved)
        return root+'/cuidados?area='+kind+'&salvo'
      }
      const space=await one(db,'SELECT * FROM care_spaces WHERE company_id=? AND id=?',company.id,id)
      if (!space) missing()
      if (!allowed.includes(space.kind)) forbidden()
      if (space.active&&await one(db,'SELECT id FROM care_cases WHERE company_id=? AND space_id=? AND finished_at IS NULL',company.id,id)) conflict('Encerre a ocupação antes de bloquear a vaga.')
      await run(db,'UPDATE care_spaces SET active=? WHERE company_id=? AND id=?',Number(!space.active),company.id,id)
      await audit(db,company.id,user.id,space.active?'Espaço bloqueado':'Espaço liberado',id)
      return root+'/cuidados?area='+space.kind+'&salvo'
    }
    const pet=await one(db,'SELECT id,client_id,species,breed FROM pets WHERE company_id=? AND id=?',company.id,id||numeric(form.get('pet')))
    if (!pet) missing()
    if (action==='start') {
      const kind=select(form,'kind',Object.keys(workflows))
      if (!careKinds(company).includes(kind)) forbidden()
      const flow=workflows[kind]
      if (flow.clinical) await requireClinicalIdentity(ctx,errors)
      const space=flow.space?numeric(form.get('space')):null
      if (space) {
        if (!await one(db,'SELECT id FROM care_spaces WHERE company_id=? AND id=? AND kind=? AND active=1',company.id,space,kind)) missing()
        if (await one(db,'SELECT id FROM care_cases WHERE company_id=? AND space_id=? AND finished_at IS NULL',company.id,space)) conflict('Esse espaço já está ocupado.')
        if (await one(db,'SELECT id FROM care_cases WHERE company_id=? AND pet_id=? AND kind=? AND finished_at IS NULL',company.id,pet.id,kind)) conflict('Este paciente já está nesta fila.')
      }
      const service=({grooming:'Banho e tosa',boarding:'Hospedagem',lab:'Exame'})[kind]
      const linked=form.get('appointment')?numeric(form.get('appointment')):form.get('visit')?(await visitByCode(ctx,form.get('visit'),errors)).appointment_id:null
      const scheduled=linked&&service?await handoff(ctx,linked,service):null
      if(linked&&(!scheduled||scheduled.pet_id!==pet.id)) conflict('O agendamento não está disponível para este paciente e serviço.')
      if(kind==='lab'&&scheduled?.veterinarian_id&&scheduled.veterinarian_id!==user.id&&company.role!=='owner') forbidden()
      if(scheduled?.product_id&&!form.get('service_product')&&!form.get('use_package')) form.set('service_product',String(scheduled.product_id))
      const selected=await serviceSelection(ctx,kind,pet,errors)
      const title=selected?selected.lines[0].name:(value(form,'title',120)||scheduled?.item||value(form,'title',120,true))
      const internal=value(form,'internal_note',1600)
      const target=await insertId(db,`INSERT INTO care_cases(company_id,pet_id,client_id,space_id,kind,title,created_at)
        VALUES (?,?,?,?,?,?,?)`,company.id,pet.id,pet.client_id,space,kind,title,now)
      await run(db,`INSERT INTO care_events(company_id,case_id,author_id,stage,internal_note,created_at)
        VALUES (?,?,?,0,?,?)`,company.id,target,user.id,internal,now)
      if (selected) await run(db,'INSERT INTO pet_case_catalog(company_id,case_id,lines,total,package_case_id,package_product_id) VALUES (?,?,?,?,?,?)',
        company.id,target,JSON.stringify(selected.lines),selected.total,selected.debit?.case||null,selected.debit?.id||null)
      await attachCareToVisit(ctx,form.get('visit')||(linked?await ensureVisit(ctx,'appointment',linked,errors):null),{id:target,kind,petId:pet.id},errors)
      await audit(db,company.id,user.id,'Atendimento aberto em '+flow.name,target)
      return root+'/cuidados/atendimento/'+target+'?salvo'
    }
    if (action==='weight') {
      const measured=value(form,'measured_on',10,true)
      if (!validDate(measured)||measured>dateKey()) bad('Informe uma data de pesagem válida.')
      const weight=value(form,'weight',10,true)
      if (!/^\d{1,4}(?:[,.]\d{1,3})?$/.test(weight)) bad('Informe o peso em kg, por exemplo 4,250.')
      const [kg,dec='']=weight.replace('.',',').split(',')
      const grams=Number(kg)*1000+Number(dec.padEnd(3,'0'))
      if (grams<1||grams>5000000) bad('Informe um peso entre 1 g e 5.000 kg.')
      const saved=await insertId(db,`INSERT INTO patient_weights(company_id,pet_id,client_id,author_id,grams,measured_on,created_at)
        VALUES (?,?,?,?,?,?,?)`,company.id,pet.id,pet.client_id,user.id,grams,measured,now)
      await audit(db,company.id,user.id,'Pesagem registrada',saved)
    }
    if (action==='dose') {
      await requireClinicalIdentity(ctx,errors)
      const custom=value(form,'name',100).replace(/\s+/g,' ')
      const chosen=value(form,'catalog_vaccine',100)
      if (chosen&&!vaccineOptions(pet.species,pet.breed).includes(chosen)) bad('Selecione uma vacina do catálogo desta espécie.')
      if (chosen&&custom) bad('Selecione uma vacina do catálogo ou preencha o nome manualmente.')
      const appt=form.get('vaccine_appointment')?numeric(form.get('vaccine_appointment')):null
      const scheduled=appt?await handoff(ctx,appt,'Vacinação'):null
      if(appt&&(!scheduled||scheduled.pet_id!==pet.id||scheduled.dose_id||scheduled.veterinarian_id&&scheduled.veterinarian_id!==user.id&&company.role!=='owner'))
        conflict('A vacinação agendada não está disponível para este paciente.')
      const name=custom||chosen||scheduled?.item
      if (!name) bad('Selecione ou informe o nome da vacina.')
      const applied=value(form,'applied_on',10,true)
      const due=value(form,'due_on',10)
      const expiry=value(form,'expires_on',10,true)
      if (!validDate(applied)||applied>dateKey()||!validDate(expiry)||expiry<applied||(due&&(!validDate(due)||due<=applied))) {
        bad('Confira as datas da aplicação, da validade do lote e do próximo reforço.')
      }
      const vaccineKey=name.normalize('NFKC').toLocaleLowerCase('pt-BR')
      const batch=value(form,'batch',50,true)
      if (await one(db,'SELECT id FROM preventive_doses WHERE company_id=? AND pet_id=? AND vaccine_key=? AND applied_on=? AND batch=?',
        company.id,pet.id,vaccineKey,applied,batch)) conflict('Já existe uma dose com a mesma vacina, data e lote.')
      const photo=await readVaccineLabel(form,errors)
      const saved=await insertId(db,`INSERT INTO preventive_doses(company_id,pet_id,client_id,author_id,crmv,name,vaccine_key,manufacturer,batch,expires_on,applied_on,due_on,created_at,label_image)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,company.id,pet.id,pet.client_id,user.id,company.crmv,name,vaccineKey,value(form,'manufacturer',90,true),batch,expiry,applied,due||null,now,photo)
      if(appt) await run(db,`INSERT INTO appointment_detail(company_id,appointment_id,dose_id) VALUES (?,?,?)
        ON CONFLICT(company_id,appointment_id) DO UPDATE SET dose_id=excluded.dose_id`,company.id,appt,saved)
      await audit(db,company.id,user.id,'Aplicação preventiva registrada',saved)
    }
    return root+'/cuidados/paciente/'+pet.id+'?salvo'
  })
}
