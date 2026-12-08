import {all,one,run} from './db.js'
import {retailModule} from './plans.js'
import {catalogItems,brl} from './pet-catalog.js'
import {serviceTemplates} from './catalog/pet-items.js'
import {vaccineOptions} from './catalog/pet-vaccines.js'
import {button,csrf,e,field,link} from './view.js'

export const agendaScript='/assets/agenda-detail.js?v=2'
export const sectors={'Banho e tosa':'grooming','Hospedagem':'boarding'}
const exams=['Hemograma completo','Contagem de reticulócitos','Bioquímica sérica','Perfil renal','Perfil hepático','Glicemia','Frutosamina','Eletrólitos','Coagulograma','Gasometria','Urinálise','Relação proteína/creatinina urinária','Urocultura e antibiograma','Exame coproparasitológico','Pesquisa de Giardia','Citologia cutânea','Citologia auricular','Citologia aspirativa','Raspado de pele','Cultura bacteriana e antibiograma','Cultura fúngica','Histopatologia','Teste FIV/FeLV','PCR','Sorologia','Radiografia','Ultrassonografia abdominal','Ultrassonografia gestacional','Ecocardiograma','Eletrocardiograma','Aferição de pressão arterial','Tomografia computadorizada','Ressonância magnética','Endoscopia','Otoscopia','Teste lacrimal de Schirmer','Fluoresceína','Tonometria']
const surgery=['Castração (orquiectomia)','Castração (ovariectomia)','Castração (ovariohisterectomia)','Cesariana','Cirurgia para piometra','Ressecção de massa cutânea','Biópsia cirúrgica','Mastectomia','Correção de hérnia','Gastropexia','Gastrotomia','Enterotomia','Ressecção intestinal','Esplenectomia','Cistotomia','Uretrostomia','Extração dentária','Enucleação','Correção de entrópio','Sutura de ferida','Drenagem de abscesso','Amputação de membro','Osteossíntese de fratura','Correção de luxação patelar','Cirurgia do ligamento cruzado cranial','Artrodese','Cirurgia de coluna','Cirurgia de tecidos moles — outra']
const home=['Consulta domiciliar','Retorno domiciliar','Vacinação domiciliar','Coleta domiciliar para exame','Curativo domiciliar','Acompanhamento domiciliar']
const choice=x=>[x,x]
const day=86400000
const startOfMonth=date=>date.slice(0,7)+'-01T00:00'
function daysFrom(date,count){return new Date(Date.parse(date.slice(0,10)+'T12:00Z')+day*count).toISOString().slice(0,10)}
const range=(date)=>[startOfMonth(date),startOfMonth(daysFrom(date.slice(0,7)+'-01',32))]
export const returnLimit=async ctx=>(await one(ctx.db,'SELECT return_limit FROM appointment_preferences WHERE company_id=?',ctx.company.id))?.return_limit||1
export async function checkReturn(ctx,pet,origin,date,errors,ignore=0){
  const row=await one(ctx.db,`SELECT a.starts_at FROM appointments a JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id
    WHERE a.company_id=? AND a.pet_id=? AND a.id=? AND a.service='Consulta' AND a.status='Concluído'
    AND (a.booked_client_id IS NULL OR a.booked_client_id=p.client_id)`,ctx.company.id,pet,origin)
  if(!row||date<=row.starts_at||date.slice(0,10)>daysFrom(row.starts_at,30)) errors.conflict('Selecione uma consulta concluída do mesmo pet, com retorno até 30 dias depois.')
  const used=await one(ctx.db,`SELECT COUNT(*) AS n FROM appointments WHERE company_id=? AND pet_id=? AND service='Retorno'
    AND status IN ('Agendado','Em atendimento','Concluído') AND starts_at>=? AND starts_at<? AND id<>?`,ctx.company.id,pet,...range(date),ignore)
  if(used.n>=await returnLimit(ctx)) errors.conflict('O pet já atingiu o limite de retornos configurado para esse mês.')
}
async function retailChoices(ctx,sector){
  const catalog=(await catalogItems(ctx,sector)).filter(i=>i.active&&i.category!=='extra')
  return [...catalog.map(i=>({key:'p:'+i.id,label:i.name+' · '+brl(i.price),item:i.name,id:i.id})),
    ...serviceTemplates[sector].service.filter(n=>!catalog.some(i=>i.name===n)).map(n=>({key:'s:'+n,label:n+' · sem preço no catálogo',item:n,id:null}))]
}
function clinicalChoices(service,pet){
  return service==='Vacinação'?vaccineOptions(pet?.species,pet?.breed):service==='Exame'?exams:
    service==='Cirurgia'?(['Canina','Felina'].includes(pet?.species)?surgery:[]):service==='Atendimento domiciliar'?home:[]
}
export async function saveAppointmentDetail(ctx,id,service,pet,date,errors){
  const {form:f,db,company}=ctx
  const selected=errors.value(f,'appointment_item',210)
  const custom=errors.value(f,'appointment_custom',120)
  const origin=service==='Retorno'&&f.get('return_origin')?errors.numeric(f.get('return_origin')):null
  const complaint=service==='Consulta'?errors.value(f,'complaint',600):''
  const address=service==='Atendimento domiciliar'?errors.value(f,'visit_address',320):''
  if(f.has('appointment_details')){
    if(service==='Retorno'&&!origin) errors.bad('Vincule uma consulta para agendar o retorno.')
    if(service==='Atendimento domiciliar'&&!address) errors.bad('Informe o endereço do atendimento.')
    if((Object.hasOwn(sectors,service)||['Vacinação','Exame','Cirurgia','Atendimento domiciliar'].includes(service))&&!selected&&!custom)
      errors.bad('Selecione a opção do serviço ou descreva outro item.')
  }
  if(selected&&custom) errors.bad('Escolha uma opção ou descreva outro item.')
  let item=custom,product=null
  if(selected){
    if(Object.hasOwn(sectors,service)){
      const entry=(await retailChoices(ctx,sectors[service])).find(i=>i.key===selected)
      if(!entry) errors.bad('Selecione um item válido deste setor.')
      item=entry.item;product=entry.id
    }else{
      if(!clinicalChoices(service,pet).includes(selected)) errors.bad('Selecione uma opção válida para este serviço e espécie.')
      item=selected
    }
  }
  if(origin) await checkReturn(ctx,pet.id,origin,date,errors,id)
  if(item||complaint||address||origin) await run(db,`INSERT INTO appointment_detail(company_id,appointment_id,item,complaint,address,product_id,origin_id)
    VALUES (?,?,?,?,?,?,?)`,company.id,id,item,complaint,address,product,origin)
}
export async function agendaFields(ctx,patients,services,date){
  const allowed=services.filter(s=>Object.hasOwn(sectors,s)&&retailModule(ctx.company))
  const retail=Object.fromEntries(await Promise.all(allowed.map(async s=>[s,(await retailChoices(ctx,sectors[s])).map(i=>[i.key,i.label])])))
  const origins=services.includes('Retorno')?await all(ctx.db,`SELECT a.id,a.pet_id,a.starts_at FROM appointments a
    JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id WHERE a.company_id=? AND a.service='Consulta' AND a.status='Concluído'
    AND a.starts_at>=? AND a.starts_at<? AND (a.booked_client_id IS NULL OR a.booked_client_id=p.client_id) ORDER BY a.starts_at DESC`,
    ctx.company.id,daysFrom(date,-60)+'T00:00',daysFrom(date,60)+'T24:00'):[]
  const returns=origins.length?await all(ctx.db,`SELECT pet_id,substr(starts_at,1,7) AS month,COUNT(*) AS n FROM appointments
    WHERE company_id=? AND service='Retorno' AND status IN ('Agendado','Em atendimento','Concluído') AND starts_at>=? AND starts_at<?
    GROUP BY pet_id,substr(starts_at,1,7)`,ctx.company.id,startOfMonth(daysFrom(date,-60)),range(daysFrom(date,90))[1]):[]
  const cfg={returns,retail,options:services.filter(s=>['Exame','Atendimento domiciliar'].includes(s)).reduce((acc,s)=>({...acc,[s]:clinicalChoices(s).map(choice)}),{}),
    pets:Object.fromEntries(patients.map(p=>[p.id,Object.fromEntries(services.filter(s=>['Vacinação','Cirurgia'].includes(s)).map(s=>[s,clinicalChoices(s,p).map(choice)]))])),
    origins,limit:origins.length?await returnLimit(ctx):1}
  return `<div data-agenda-details="${e(JSON.stringify(cfg))}" hidden>
    <input type="hidden" name="appointment_details" value="1" disabled>
    <section data-agenda-items hidden>${field('Opção do serviço','appointment_item',{choices:[]})}
      ${field('Outro item (se não estiver na lista)','appointment_custom',{max:120})}</section>
    <section data-agenda-complaint hidden>${field('Queixa principal','complaint',{max:600,multiline:true})}</section>
    <section data-agenda-return hidden>${field('Consulta de origem','return_origin',{choices:[]})}<p data-agenda-return-info></p></section>
    <section data-agenda-home hidden>${field('Endereço da visita','visit_address',{max:320,multiline:true})}</section>
    <p data-agenda-help role="status"></p></div>`
}
export function returnConfig(ctx,root,limit){
  return ctx.company.role==='owner'?`<details class="card section"><summary>Configurar retornos</summary><p>O limite vale por pet e mês. A equipe deve vincular uma consulta concluída há até 30 dias.</p>
    <form method="post" action="${e(root)}/agenda/configurar-retornos" class="stack">${csrf(ctx)}
    ${field('Retornos por pet no mês','return_limit',{choices:[[1,'1 retorno'],[2,'2 retornos']],value:limit,required:true})}${button('Salvar limite','check')}</form></details>`:''
}

export async function handoff(ctx,id,service){
  return one(ctx.db,`SELECT a.id,a.pet_id,a.status,a.veterinarian_id,d.item,d.product_id,d.dose_id FROM appointments a
    LEFT JOIN appointment_detail d ON d.company_id=a.company_id AND d.appointment_id=a.id
    JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id
    WHERE a.company_id=? AND a.id=? AND a.service=? AND a.status IN ('Agendado','Em atendimento')
    AND (a.booked_client_id IS NULL OR a.booked_client_id=p.client_id) AND a.partner_hold_until IS NULL`,ctx.company.id,id,service)
}
