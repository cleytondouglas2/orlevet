import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import sharp from 'sharp'
import { createApp } from '../src/server.js'
import { digest, newSession, token } from '../src/auth.js'
import { all, insertId, one, openDatabase, openPostgres, run } from '../src/db.js'
import { visitDay } from '../src/connected-visits.js'
import { clinicalLocal } from '../src/veterinary.js'

const databaseUrl=process.env.ORLEVET_TEST_DATABASE_URL
if (databaseUrl&&!['127.0.0.1','localhost'].includes(new URL(databaseUrl).hostname)) throw new Error('Use um banco de teste local.')

async function setup(t) {
  const db=databaseUrl?await openPostgres(databaseUrl,{tls:false}):openDatabase(':memory:')
  const server=createApp({db,origin:'https://orlevet.example',allowLoopback:true}).listen(0,'localhost')
  await once(server,'listening')
  const origin='http://localhost:'+server.address().port
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await db.close()})
  const suffix=token().slice(0,10).replaceAll('_','a').toLowerCase()
  const slug='conectada-'+suffix
  const root='/empresa/'+slug
  const mobility=root+'/mobilidade'
  const now=Date.now()
  const org=await insertId(db,'INSERT INTO companies(name,slug,kind,created_at) VALUES (?,?,?,?)','Clínica Conectada',slug,'Clínica veterinária',now)
  const req=(path,opts={})=>fetch(origin+path,{redirect:'manual',...opts})
  const get=(path,cookie='')=>req(path,{headers:{cookie}})
  const post=(path,fields={},cookie='')=>req(path,{method:'POST',headers:{origin,cookie},body:new URLSearchParams(fields)})
  async function account(role,duty=role,clinical=false) {
    const id=await insertId(db,'INSERT INTO users(name,email) VALUES (?,?)','Conta '+duty,duty+'-'+suffix+'@example.test')
    await run(db,'INSERT INTO members VALUES (?,?,?)',org,id,role)
    if (role==='staff') await run(db,'INSERT INTO staff_functions VALUES (?,?,?)',org,id,duty)
    if (clinical) await run(db,'INSERT INTO veterinarians(company_id,user_id,crmv) VALUES (?,?,?)',org,id,'SP-11223')
    const session=await newSession(db,id)
    const {csrf}=await one(db,'SELECT csrf FROM sessions WHERE hash=?',digest(session))
    const cookie='orlevet_session='+session
    return {id,csrf,get:path=>get(path,cookie),post:(path,fields={})=>post(path,{csrf,operation:token(),...fields},cookie),
      action:(name,fields={})=>post(mobility+'/acao/'+name,{csrf,operation:token(),...fields},cookie)}
  }
  const owner=await account('owner'),desk=await account('staff','reception')
  const vet=await account('staff','veterinary',true),groom=await account('staff','grooming'),hotel=await account('staff','boarding')
  const tutor=await account('tutor'),otherTutor=await account('tutor','outro-tutor')
  async function pet(account,name) {
    const client=await insertId(db,'INSERT INTO clients(company_id,name,email,phone,created_at) VALUES (?,?,?,?,?)',org,'Responsável '+name,'','',now)
    await run(db,'INSERT INTO client_accounts VALUES (?,?,?)',org,client,account.id)
    const id=await insertId(db,'INSERT INTO pets(company_id,client_id,name,species,breed) VALUES (?,?,?,?,?)',org,client,name,'Canina','SRD')
    return {id,client}
  }
  const primary=await pet(tutor,'Marfim segredo'),secondary=await pet(otherTutor,'Pingo segredo')
  const appt=(service,animal=primary.id,hour='10:00')=>insertId(db,'INSERT INTO appointments(company_id,pet_id,service,professional,starts_at) VALUES (?,?,?,?,?)',
    org,animal,service,'Colaborador',visitDay()+'T'+hour)
  return {db,org,root,mobility,owner,desk,vet,groom,hotel,tutor,otherTutor,primary,secondary,appt,get,post,now}
}

async function permit(response,status=303) {
  const r=await response
  assert.equal(r.status,status,r.ok?undefined:(await r.clone().text()).match(/<h1>(.*?)<\/h1>/)?.[1])
  return r
}
const destination=response=>response.headers.get('location')
const lastSegment=path=>path.split('/').at(-1).split('?')[0]

test('arrival pass, kiosk, public calling panel and visit label connect only the intended roles',async t=>{
  const x=await setup(t)
  const appt=await x.appt('Consulta')
  assert.equal((await x.desk.get(x.mobility)).status,200)
  assert.equal((await x.desk.action('ativar-painel')).status,403)
  await permit(x.owner.action('ativar-painel'))
  const board=(await one(x.db,'SELECT code FROM visit_lobby WHERE company_id=?',x.org)).code
  const kiosk='/recepcao/'+board
  const tag=destination(await permit(x.desk.action('emitir-qr',{kind:'appointment',id:appt})))
  const code=lastSegment(tag)
  assert.match(code,/^[\w-]{43}$/)
  assert.equal((await x.tutor.get(tag)).status,404)
  assert.equal((await x.groom.get(tag)).status,404)
  assert.match(await (await x.vet.get(tag)).text(),new RegExp('consulta='+appt))
  assert.equal((await x.otherTutor.action('passe-chegada',{id:appt})).status,404)
  const passResponse=await permit(x.tutor.action('passe-chegada',{id:appt}),200)
  const pass=/\/chegada\/([\w-]{43})/.exec(await passResponse.text())[1]
  assert.equal((await x.get(kiosk+'/totem')).status,200)
  const path=destination(await permit(x.get(kiosk+'/ler?code='+pass)))
  assert.ok(path.endsWith('?totem='+board))
  assert.doesNotMatch(await (await x.get(path)).text(),/Marfim segredo|Responsável/)
  const arrived=await permit(x.post(path),200)
  assert.match(await arrived.text(),/Chegada confirmada/)
  assert.equal((await x.post(path)).status,409)
  assert.deepEqual(await (await x.get(kiosk+'/chamadas')).json(),{tickets:[]})
  await permit(x.desk.action('chamar',{id:appt}))
  const list=await (await x.get(kiosk+'/chamadas')).json()
  assert.equal(list.tickets.length,1)
  assert.match(list.tickets[0],/^A\d+$/)
  assert.doesNotMatch(JSON.stringify(list),/Marfim|Consulta/)
  assert.ok(await one(x.db,'SELECT arrived_at,called_at FROM visit_checkins WHERE company_id=? AND appointment_id=?',x.org,appt))
  await permit(x.owner.action('desativar-painel'))
  assert.equal((await x.get(kiosk+'/chamadas')).status,404)
})

test('pickup verifies authority and unlocks a linked sale, with the same visit QR after department intake',async t=>{
  const x=await setup(t)
  const appt=await x.appt('Banho e tosa')
  const tag=destination(await permit(x.desk.action('emitir-qr',{kind:'appointment',id:appt})))
  const code=lastSegment(tag)
  assert.match(await (await x.groom.get(tag)).text(),/visita=.+#recepcao/)
  assert.equal((await x.hotel.get(tag)).status,404)
  const opened=destination(await permit(x.groom.post(x.root+'/cuidados/abrir',{kind:'grooming',pet:x.primary.id,title:'Banho da visita',visit:code}))).split('?')[0]
  const caseId=lastSegment(opened)
  const same=destination(await permit(x.groom.action('emitir-qr',{kind:'case',id:caseId})))
  assert.equal(same,tag)
  assert.equal((await x.otherTutor.action('codigo-retirada',{id:caseId,delegate:'Outra pessoa'})).status,404)
  const original=await permit(x.tutor.action('codigo-retirada',{id:caseId,delegate:'Pessoa responsável de teste'}),200)
  const extract=async response=>/fieldwork-ticket-number">(\d{8})</.exec(await response.text())[1]
  const before=await extract(original)
  const rotated=await extract(await permit(x.tutor.action('codigo-retirada',{id:caseId,delegate:'Pessoa responsável de teste'}),200))
  assert.equal((await x.groom.action('retirar',{id:caseId,pickup_code:rotated,identity:1,belongings:'Coleira'})).status,409)
  for (const stage of [1,2,3,4,5]) await permit(x.groom.post(opened+'/avancar',{stage}))
  assert.equal((await x.groom.post(opened+'/avancar',{stage:6})).status,409)
  assert.equal((await x.desk.action('retirar',{id:caseId,pickup_code:rotated,identity:1,belongings:'Coleira'})).status,404)
  if (before!==rotated) assert.equal((await x.groom.action('retirar',{id:caseId,pickup_code:before,identity:1,belongings:'Coleira'})).status,400)
  await permit(x.groom.action('retirar',{id:caseId,pickup_code:rotated,identity:1,belongings:'Coleira devolvida'}))
  assert.equal((await x.groom.action('retirar',{id:caseId,pickup_code:rotated,identity:1,belongings:'Coleira'})).status,409)
  const logged=await one(x.db,'SELECT collected_by,belongings FROM visit_pickups WHERE company_id=? AND case_id=?',x.org,Number(caseId))
  assert.equal(logged.collected_by,x.groom.id)
  assert.equal(logged.belongings,'Coleira devolvida')
  assert.match(await (await x.desk.get(tag)).text(),/Cobrar no PDV/)
})

test('bedside checks reject a different patient, product or lot, and require separate administration',async t=>{
  const x=await setup(t)
  const bed=await insertId(x.db,"INSERT INTO care_spaces(company_id,name,kind) VALUES (?,?,'hospital')",x.org,'Leito teste')
  const hospital=await insertId(x.db,`INSERT INTO care_cases(company_id,pet_id,client_id,space_id,kind,title,created_at)
    VALUES (?,?,?,?,'hospital','Observação',?)`,x.org,x.primary.id,x.primary.client,bed,x.now)
  const plan=await insertId(x.db,`INSERT INTO medication_plans(company_id,pet_id,hospital_id,author_id,crmv,setting,category,name,dose,administration_route,instructions,created_at)
    VALUES (?,?,?,?,?,'hospital','medication','Medicamento teste','Dose vet','oral','',?)`,x.org,x.primary.id,hospital,x.vet.id,'SP-11223',x.now)
  const slot=await insertId(x.db,'INSERT INTO medication_slots(company_id,plan_id,scheduled_at) VALUES (?,?,?)',x.org,plan,x.now-1000)
  const dose=x.root+'/veterinaria/paciente/'+x.primary.id+'/medicacao/'+plan+'/dose/'+slot
  const bedside=x.mobility+'/leito/'+plan+'/'+slot
  assert.equal((await x.desk.get(bedside)).status,403)
  assert.equal((await x.vet.get(bedside)).status,200)
  const tag=lastSegment(destination(await permit(x.vet.action('emitir-qr',{kind:'case',id:hospital}))))
  const other=lastSegment(destination(await permit(x.desk.action('emitir-qr',{kind:'appointment',id:await x.appt('Consulta',x.secondary.id)}))))
  const stock={plan,barcode:'7891234567890',batch:'L-42',expires:visitDay(Date.now()+86400000)}
  await permit(x.vet.action('lote-leito',stock))
  const form={plan,slot,patient_code:tag,barcode:stock.barcode,batch:stock.batch}
  assert.equal((await x.vet.post(dose,{outcome:'given',occurred_at:clinicalLocal()})).status,409)
  for (const wrong of [{patient_code:other},{barcode:'99999999'},{batch:'DIFERENTE'}]) {
    assert.equal((await x.vet.action('conferir-leito',{...form,...wrong})).status,400)
  }
  await permit(x.vet.action('conferir-leito',form))
  assert.equal(await one(x.db,'SELECT outcome FROM medication_outcomes WHERE company_id=? AND slot_id=?',x.org,slot),undefined)
  await permit(x.vet.post(dose,{outcome:'given',occurred_at:clinicalLocal(),notes:'Conferido pelo veterinário'}))
  assert.equal((await one(x.db,'SELECT outcome FROM medication_outcomes WHERE company_id=? AND slot_id=?',x.org,slot)).outcome,'given')
})

test('voice drafts require consent, photographs stay clinical, and offline writes are scoped and idempotent',async t=>{
  const x=await setup(t)
  const voice=x.mobility+'/voz/'+x.primary.id
  assert.equal((await x.desk.post(voice+'/consentir',{authorized:1})).status,403)
  assert.equal((await x.vet.post(voice+'/consentir',{authorized:0})).status,400)
  const result=await (await permit(x.vet.post(voice+'/consentir',{authorized:1}),200)).json()
  const transcript='Queixa: Tosse observada pelo tutor.\nExame físico: Mucosas rosadas.\nConduta: Retorno em sete dias.'
  assert.equal((await x.vet.post(x.mobility+'/voz/'+x.secondary.id+'/organizar',{consent:result.consent,transcript})).status,403)
  const draft=await (await permit(x.vet.post(voice+'/organizar',{consent:result.consent,transcript}),200)).json()
  assert.match(draft.fields.examination,/Mucosas rosadas/)
  assert.match(draft.fields.plan,/sete dias/)
  assert.equal(draft.fields.assessment,undefined)
  assert.equal((await all(x.db,'SELECT id FROM records WHERE company_id=?',x.org)).length,0)
  const photo=await sharp({create:{width:30,height:30,channels:3,background:'#cfa'}}).png().toBuffer()
  const params={pet:x.primary.id,region:'Flanco esquerdo',captured:visitDay(),measurement:'11 mm',photo:'data:image/png;base64,'+photo.toString('base64')}
  assert.equal((await x.desk.action('adicionar-foto',params)).status,403)
  await permit(x.vet.action('adicionar-foto',params))
  await permit(x.vet.action('adicionar-foto',{...params,measurement:'9 mm'}))
  const allPhotos=await all(x.db,'SELECT id FROM clinical_photos WHERE company_id=? ORDER BY id',x.org)
  const gallery=x.mobility+'/fotos/'+x.primary.id
  const html=await (await x.vet.get(gallery)).text()
  assert.match(html,/11 mm/)
  assert.match(html,/9 mm/)
  assert.equal((await x.vet.get(gallery+'/'+allPhotos[0].id)).headers.get('content-type'),'image/jpeg')
  assert.equal((await x.vet.get(x.mobility+'/fotos/'+x.secondary.id+'/'+allPhotos[0].id)).status,404)
  assert.equal((await x.tutor.get(gallery)).status,403)

  const casePath=destination(await permit(x.groom.post(x.root+'/cuidados/abrir',{kind:'grooming',pet:x.primary.id,title:'Fila offline'})))
  const caseId=Number(lastSegment(casePath))
  const bridge=x.mobility+'/offline/fila'
  assert.equal((await x.tutor.get(bridge)).status,403)
  const offline=await (await x.groom.get(bridge)).json()
  assert.ok(offline.cases.some(entry=>entry.id===caseId))
  assert.equal(offline.appointments.length,0)
  const fields={identity:offline.identity,type:'stage',id:caseId,expected_stage:0,stage:1,operation:token()}
  assert.equal((await x.hotel.post(bridge,fields)).status,403)
  await permit(x.groom.post(bridge,fields),200)
  await permit(x.groom.post(bridge,fields),200)
  assert.equal((await x.groom.post(bridge,{...fields,operation:token(),stage:2})).status,409)
  assert.equal((await one(x.db,'SELECT count(*) AS n FROM care_events WHERE company_id=? AND case_id=?',x.org,caseId)).n,2)
})
