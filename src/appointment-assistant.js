import { all, audit, insertId, one, run, transaction } from './db.js'
import { requireClinicalIdentity } from './auth.js'
import { careRoot, dateKey, once } from './care.js'
import { startForm } from './care-pages.js'
import { functionOf, memberFunction } from './staff-functions.js'
import { isClinicalVisit, veterinaryMembers } from './veterinary-agenda.js'
import { button, card, chip, dateTime, e, empty, field, flash, headline, link, shell } from './view.js'

export const assistantPath=ctx=>careRoot(ctx)+'/parceiro/tico/agendar'
export const normalizeText=value=>value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim()
const localTime=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'})
const local=timestamp=>localTime.format(timestamp).replace(' ','T')
const halfHour=30*60000
const epoch=time=>Date.parse(time+'-03:00')
const weekdays=['domingo','segunda','terca','quarta','quinta','sexta','sabado']
const shift=(day,days)=>new Date(Date.parse(day+'T12:00:00Z')+days*86400000).toISOString().slice(0,10)
const appointmentServices=[
  [/\bbanho(?: e tosa)?\b|\btosa\b/g,'Banho e tosa'],[/\bhotel(?:zinho)?\b|\bhospedagem\b|\bcreche\b/g,'Hospedagem'],
  [/\bconsulta\b/g,'Consulta'],[/\bretorno\b/g,'Retorno'],[/\bvacinacao\b|\bvacin[ae]\b/g,'Vacinação'],
  [/\bexames?\b/g,'Exame'],[/\bcirurgia\b/g,'Cirurgia'],[/\batendimento domiciliar\b/g,'Atendimento domiciliar']
]

export function interpretAppointment(question,now=Date.now()) {
  let q=normalizeText(question)
  const today=dateKey(new Date(now))
  const service=appointmentServices.find(([pattern])=>q.match(pattern))?.[1]
  for (const [pattern] of appointmentServices) q=q.replace(pattern,' ')
  const date=q.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?\b/)
  const weekday=weekdays.findIndex(day=>new RegExp('\\b'+day+'(?:-feira)?\\b').test(q))
  let day=date?((date[3]||today.slice(0,4))+'-'+date[2].padStart(2,'0')+'-'+date[1].padStart(2,'0')):
    /\bdepois de amanha\b/.test(q)?shift(today,2):/\bamanha\b/.test(q)?shift(today,1):
      weekday!==-1?shift(today,(weekday-new Date(today+'T12:00Z').getUTCDay()+7)%7||7):today
  if (date&&!date[3]&&day<today) day=String(Number(today.slice(0,4))+1)+day.slice(4)
  const time=q.match(/\b([01]?\d|2[0-3])(?:h([0-5]\d)?\b|:([0-5]\d)\b|\s+horas?\b)/)||
    q.match(/\bas\s+([01]?\d|2[0-3])\b(?:\s+e\s+([0-5]\d)\b)?/)
  const exact=time?time[1].padStart(2,'0')+':'+(time[2]||time[3]||'00'):''
  if (time) q=q.slice(0,time.index)+' '+q.slice(time.index+time[0].length)
  const period=/\b(?:a|de|da|pela) tarde\b/.test(q)?'afternoon':/\b(?:a|de|da|pela) noite\b/.test(q)?'evening':
    /\b(?:a|de|da|pela) manha\b/.test(q)?'morning':'day'
  return {day,service,exact,period,patient:q.replace(/\b(?:por favor|para|pra|marque|marcar|agende|agendar|agendamento|encaixe|encaixar|quero|gostaria|um|uma|o|a|as|os|do|da|de|no|na|hoje|depois|amanha|tarde|manha|noite|atendimento|pet|paciente|novo|nova)\b/g,' ')
    .replace(/\b(?:domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:-feira)?\b/g,' ')
    .replace(/\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?\b/g,' ').replace(/\b\d{1,2}(?:h\d{0,2}|:\d{2})\b/g,' ')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim()}
}

const busyAppointments=`FROM appointments WHERE company_id=? AND id<>? AND starts_at>? AND starts_at<?
    AND status IN ('Agendado','Em atendimento') AND (partner_hold_until IS NULL OR partner_hold_until>?)
    AND (pet_id=? OR veterinarian_id=? OR LOWER(professional)=LOWER(?))`

export function appointmentConflict(db,company,pet,provider,starts,exclude=0) {
  const timestamp=epoch(starts)
  return one(db,'SELECT 1 '+busyAppointments+' LIMIT 1',company,exclude,local(timestamp-halfHour),local(timestamp+halfHour),
    Date.now(),pet,provider.id,provider.name)
}

export async function availableSlots(db,company,pet,provider,days,{period='day',exact='',limit=5,exclude=0,range}={}) {
  const periods={day:[9,17],morning:[9,12],afternoon:[13,17],evening:[18,20]}
  const [from,to]=range||periods[period]||periods.day
  const now=Date.now()
  const times=exact?[exact]:Array.from({length:(to-from)*2},(_,i)=>String(from+Math.floor(i/2)).padStart(2,'0')+':'+(i%2?'30':'00'))
  const candidates=days.flatMap(day=>times.map(time=>day+'T'+time)).filter(time=>epoch(time)>now+60000).sort()
  if (!candidates.length) return []
  const conflicts=await all(db,'SELECT starts_at '+busyAppointments,company,exclude,local(epoch(candidates[0])-halfHour),
    local(epoch(candidates.at(-1))+halfHour),now,pet,provider.id,provider.name)
  const occupied=conflicts.map(item=>epoch(item.starts_at))
  return candidates.filter(time=>{
    const start=epoch(time)
    return !occupied.some(other=>Math.abs(start-other)<halfHour)
  }).slice(0,limit)
}

async function providers(ctx,service) {
  if (isClinicalVisit(service)) return (await veterinaryMembers(ctx)).filter(item=>functionOf(ctx.company)!=='veterinary'||item.id===ctx.user.id)
    .map(item=>({...item,key:'vet:'+item.id}))
  const rows=await all(ctx.db,`SELECT professional AS name FROM appointments WHERE company_id=? AND service=?
    GROUP BY professional ORDER BY MAX(id) DESC LIMIT 20`,ctx.company.id,service)
  return rows.map(item=>({...item,id:null,key:'name:'+item.name}))
}

export async function appointmentAssistant(ctx,services,action,errors) {
  const {db,company,user,form}=ctx
  if (!['owner','reception','veterinary','grooming','boarding'].includes(functionOf(company))||!services.length) errors.forbidden()
  if (action==='commit') {
    const day=await transaction(db,async()=>{
      const member=await memberFunction(db,company.id,user.id)
      if (!member||functionOf(member)!==functionOf(company)) errors.forbidden()
      if (functionOf(company)==='veterinary') await requireClinicalIdentity(ctx,errors)
      const starts=errors.startsAt(form)
      if (!await once(ctx,errors)) return starts.slice(0,10)
      if (epoch(starts)<=Date.now()||starts.slice(0,10)>shift(dateKey(),90)) errors.bad('Escolha uma data futura nos próximos 90 dias.')
      const pet=await one(db,'SELECT id,client_id FROM pets WHERE company_id=? AND id=?',company.id,errors.numeric(form.get('pet')))
      if (!pet) errors.missing()
      const service=errors.select(form,'service',services)
      const list=await providers(ctx,service)
      const provider=list.find(item=>item.key===form.get('provider'))||
        (!isClinicalVisit(service)&&!list.length?{id:null,name:errors.value(form,'professional',90,true)}:null)
      if (!provider) errors.conflict('O profissional precisa estar disponível para esse serviço.')
      if (await appointmentConflict(db,company.id,pet.id,provider,starts)) errors.conflict('O pet ou o profissional já tem outro atendimento nessa faixa. Confira novos horários.')
      const saved=await insertId(db,`INSERT INTO appointments(company_id,pet_id,booked_client_id,service,professional,starts_at,veterinarian_id)
        VALUES (?,?,?,?,?,?,?)`,company.id,pet.id,pet.client_id,service,provider.name,starts,provider.id)
      await audit(db,company.id,user.id,'Agendamento confirmado pelo Tico',saved)
      return starts.slice(0,10)
    })
    return {redirect:(functionOf(company)==='veterinary'?careRoot(ctx)+'/veterinaria?aba=agenda&dia=':careRoot(ctx)+'/agenda?dia=')+day+'&salvo'}
  }
  const path=assistantPath(ctx)
  const question=form?.get('q')?.trim().slice(0,240)||''
  const details=interpretAppointment(question)
  const selectedService=form?.get('service')||details.service||''
  const day=form?.get('day')||details.day
  const patient=(form?.get('patient')||details.patient).slice(0,90)
  const current=errors.validDate(day)&&day>=dateKey()&&day<=shift(dateKey(),90)
  let result=''
  if (form&&patient&&services.includes(selectedService)&&current) {
    const query=normalizeText(patient).split(/\s+/)
    const pets=(await all(db,`SELECT p.id,p.name,c.name AS tutor FROM pets p JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id
      WHERE p.company_id=? ORDER BY p.name,p.id`,company.id)).filter(p=>query.every(term=>normalizeText(p.name).includes(term))).slice(0,25)
    const options=await providers(ctx,selectedService)
    if (!pets.length) result=empty('paw','Nenhum paciente encontrado','Confira o nome do pet e tente novamente.')
    else if (!options.length&&isClinicalVisit(selectedService)) result=empty('users','Sem veterinário habilitado','Confira o registro do profissional em Equipe e acessos.')
    else {
      const slotOptions=await Promise.all(options.slice(0,8).map(async provider=>({
        provider,slots:await availableSlots(db,company.id,pets[0].id,provider,[day],{period:details.period,exact:details.exact,limit:3})
      })))
      const suggestions=pets.length===1?slotOptions.flatMap(({provider,slots})=>slots.map(time=>[provider,time])):[]
      const common='<input type="hidden" name="service" value="'+e(selectedService)+'">'+field('Paciente','pet',{required:true,choices:pets.map(p=>[p.id,p.name+' · '+p.tutor]),value:pets.length===1?pets[0].id:''})
      const cards=suggestions.length?`<div class="workflow-option-grid">${suggestions.map(([provider,time])=>startForm(ctx,path+'/confirmar',
        `<strong>${e(dateTime(time))}</strong><span>${e(provider.name)}</span><input type="hidden" name="provider" value="${e(provider.key)}">
        <input type="hidden" name="starts_at" value="${e(time)}">${common}${button('Confirmar agendamento','check')}`)).join('')}</div>`:''
      const fallback=startForm(ctx,path+'/confirmar',common+field('Horário confirmado (Brasília)','starts_at',{required:true,type:'datetime-local',value:day+'T'+(details.exact||'09:00')})+
        (options.length?field('Profissional','provider',{choices:options.map(item=>[item.key,item.name]),required:true}):
          field('Profissional','professional',{max:90,required:true}))+button('Confirmar agendamento','check'))
      result=card('Revise antes de agendar',`<p>${pets.length>1?'Há mais de um paciente com esse nome. Escolha pelo tutor.':
        cards?'Estes horários estão livres na agenda. Confira a escala antes de confirmar.':'A busca não encontrou horários no intervalo. Você pode conferir outro horário.'}</p>${cards}<details${cards?'':' open'}><summary>Escolher outro horário ou profissional</summary>${fallback}</details>`)
    }
  }
  const search=startForm(ctx,path+'/buscar',`<label class="field"><span>Comando para o Tico</span><input maxlength="240" name="q" data-appointment-speech
    placeholder="Agende uma consulta para a Luna amanhã à tarde" value="${e(question)}"></label>
    <button type="button" class="button secondary" data-appointment-mic hidden>Falar com o Tico</button>
    <p data-appointment-feedback class="workflow-hint" role="status"></p>${button('Interpretar e buscar','search')}`)
  const filter=startForm(ctx,path+'/buscar',field('Nome do paciente','patient',{value:patient,required:true,max:90})+
    field('Serviço','service',{value:selectedService,required:true,choices:services.map(item=>[item,item])})+
    field('Dia','day',{value:current?day:dateKey(),type:'date',required:true})+button('Consultar horários','calendar'))
  return {html:shell(ctx,'Agendar com o Tico',headline('Agendar com o Tico','Diga ou digite quem você quer agendar. A equipe escolhe o horário e confirma.')+
    (form&&!current?flash('Escolha um dia dentro dos próximos 90 dias.'):'' )+
    '<div class="workflow-columns">'+card('Comando do Tico',search)+card('Ajustar a busca',filter)+'</div>'+result,
    {styles:['/assets/workflows.css?v=1'],scripts:['/assets/workflows.js?v=1']})}
}
