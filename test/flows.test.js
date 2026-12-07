import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { createApp } from '../src/server.js'
import { one, openDatabase, openPostgres, run, insertId } from '../src/db.js'
import { hashPassword, issueClaim } from '../src/auth.js'
import { seedDemo } from '../src/seed.js'

let server, origin, adminSession, aSession, bSession, staffSession, tutorSession, petId, clientId
const testDatabaseUrl = process.env.ORLEVET_TEST_DATABASE_URL
if (testDatabaseUrl && !['127.0.0.1', 'localhost'].includes(new URL(testDatabaseUrl).hostname)) {
  throw new Error('Os testes PostgreSQL exigem um banco descartável no computador local.')
}
const db = testDatabaseUrl ? await openPostgres(testDatabaseUrl, { tls: false }) : openDatabase(':memory:')
const demoDb = openDatabase(':memory:')
const pass = 'Orlevet example password 2026'
let adminToken
const ownerA = 'owner-a@example.test', ownerB = 'owner-b@example.test'
before(async () => {
  const id=await insertId(db,"INSERT INTO users(name,email,superadmin) VALUES ('Administrador','admin@example.test',1)")
  adminToken=await issueClaim(db,id)
  await seedDemo(demoDb)
  server=createApp({db,demoDb,origin:'https://orlevet.example',allowLoopback:true}).listen(0,'localhost')
  await once(server,'listening')
  origin='http://localhost:'+server.address().port
})
after(async () => {
  if(server?.listening) await new Promise(resolve=>server.close(resolve))
  await db.close()
  demoDb.close()
})
async function get(path, cookie='') {
  const response=await fetch(origin+path,{headers:{cookie},redirect:'manual'})
  return { response, status:response.status, text:await response.text() }
}
function cookieOf(result) {
  return result.response.headers.get('set-cookie').split(';')[0]
}
async function post(path, values, cookie='', from=origin) {
  const response=await fetch(origin+path,{method:'POST',headers:{origin:from,cookie},body:new URLSearchParams(values),redirect:'manual'})
  return { response, status:response.status, text:await response.text() }
}
async function submit(path, values, cookie, formPath=path) {
  const {text}=await get(formPath,cookie)
  const csrf=text.match(/name="csrf" value="([^"]+)"/)?.[1]
  assert.ok(csrf,'token CSRF na página '+formPath)
  return post(path,{...values,csrf},cookie)
}
function claimOf(result) {
  return result.text.match(/\/ativar\/([\w-]{43})/)[1]
}
async function activate(key) {
  const result=await post('/ativar/'+key,{password:pass,confirmation:pass})
  assert.equal(result.status,303,result.text)
  return cookieOf(result)
}
const a='/empresa/alpha'
const b='/empresa/beta'

test('health, activation is single-use, then admin signs in',async ()=>{
  assert.equal((await get('/healthz')).status,200)
  adminSession=await activate(adminToken)
  assert.equal((await get('/ativar/'+adminToken)).status,404)
  assert.match((await get('/admin',adminSession)).text,/Cadastro|Nova empresa/)
  assert.equal((await post('/login',{email:'admin@example.test',password:'wrong'})).status,401)
  const login=await post('/login',{email:'admin@example.test',password:pass})
  assert.equal(login.status,303)
  adminSession=cookieOf(login)
})
test('creates two isolated tenants and provisions owner accounts',async ()=>{
  for (const [name,slug,email] of [['Alpha','alpha',ownerA],['Beta','beta',ownerB]]) {
    const created=await submit('/admin',{name,slug,kind:'Clínica veterinária',owner_name:'Responsável '+name,email},adminSession)
    assert.equal(created.status,200,created.text)
    const session=await activate(claimOf(created))
    if(slug==='alpha') aSession=session
    else bSession=session
  }
  assert.equal((await get(b,aSession)).status,404)
  assert.equal((await get('/admin',aSession)).status,403)
  assert.equal((await get(a,adminSession)).status,404)
  assert.equal((await post(a+'/enviar',{},aSession)).status,403)
  assert.equal((await post(a+'/enviar',{},aSession,'https://outra.example')).status,403)
})
test('validates brand upload and protects published snapshots until approval',async ()=>{
  const logo=readFileSync(new URL('../public/icon-192.png',import.meta.url))
  assert.equal((await submit(a+'/marca',{color:'#8668ec',headline:'Cuidado & confiança',logo:'data:image/png;base64,'+logo.toString('base64')},aSession)).status,303)
  assert.equal((await get(a+'/logo',aSession)).response.headers.get('content-type'),'image/png')
  assert.equal((await get('/site/alpha')).status,404)
  assert.equal((await submit(a+'/enviar',{},aSession,a+'/marca')).status,303)
  const review='/admin/alpha'
  const revision=(await one(db,"SELECT submitted_at FROM companies WHERE slug='alpha'")).submitted_at
  assert.equal((await submit(review+'/publicar',{revision},adminSession,review)).status,303)
  assert.match((await get('/site/alpha')).text,/Cuidado &amp; confiança/)
  assert.equal((await get('/site/alpha/logo')).status,200)
  assert.equal((await submit(a+'/marca',{color:'#123456',headline:'<script>rascunho</script>'},aSession)).status,303)
  assert.match((await get(a+'/rascunho',aSession)).text,/&lt;script&gt;rascunho/)
  assert.doesNotMatch((await get('/site/alpha')).text,/rascunho/)
  assert.equal((await submit(review+'/publicar',{revision},adminSession,review)).status,409)
  assert.equal((await submit(review+'/retirar',{},adminSession,review)).status,303)
  assert.equal((await get('/site/alpha')).status,404)
  assert.equal((await get('/site/alpha/logo')).status,404)
})
test('tutor and pet CRUD scope, no simultaneous slot or cross-tenant pet',async ()=>{
  assert.equal((await submit(a+'/tutores',{name:'Tutor Delta',email:'delta@example.test',document:'12345678901'},aSession)).status,303)
  assert.equal((await submit(a+'/tutores',{name:'Duplicado',document:'12345678901'},aSession)).status,409)
  clientId=(await one(db,"SELECT id FROM clients WHERE name='Tutor Delta'")).id
  assert.doesNotMatch((await get(b+'/tutores',bSession)).text,/Tutor Delta/)
  const pet={name:'Quindim',species:'Canina',client:clientId}
  assert.equal((await submit(b+'/pacientes',pet,bSession)).status,404)
  assert.equal((await submit(a+'/pacientes',pet,aSession)).status,303)
  petId=(await one(db,"SELECT id FROM pets WHERE name='Quindim'")).id
  const slot={pet:petId,service:'Consulta',starts_at:'2027-01-05T09:00',professional:'Dra. Lua'}
  assert.equal((await submit(b+'/agenda',slot,bSession)).status,404)
  const results=await Promise.all([submit(a+'/agenda',slot,aSession),submit(a+'/agenda',{...slot,professional:'DRA. LUA'},aSession)])
  assert.deepEqual(results.map(r=>r.status).sort(),[303,409])
  const appointment=await one(db,'SELECT id FROM appointments WHERE pet_id=?',petId)
  assert.equal((await submit(a+'/agenda/'+appointment.id,{status:'Em atendimento'},aSession)).status,303)
  assert.equal((await submit(a+'/agenda/'+appointment.id,{status:'Concluído'},aSession)).status,303)
  assert.match((await get(a+'/agenda?dia=2027-01-05',aSession)).text,/Concluído/)
})
test('staff is operational only, tutor sees own pets and visits, logs contain no record body',async ()=>{
  const result=await submit(a+'/equipe',{name:'Equipe',email:'staff@example.test',role:'staff'},aSession)
  staffSession=await activate(claimOf(result))
  assert.equal((await get(a+'/agenda',staffSession)).status,200)
  assert.equal((await get(a+'/marca',staffSession)).status,403)
  const access=await submit(a+'/tutores/'+clientId+'/convidar',{},aSession,a+'/tutores')
  tutorSession=await activate(claimOf(access))
  assert.match((await get(a,tutorSession)).text,/Quindim/)
  assert.equal((await get(a+'/tutores',tutorSession)).status,403)
  assert.equal((await get(b,tutorSession)).status,404)
  assert.match((await get('/auditoria',adminSession)).text,/Site publicado/)
  assert.doesNotMatch((await get('/auditoria',adminSession)).text,/12345678901/)
})
test('demo assets and accounts remain separate from the private workspace',async ()=>{
  const demo=await get('/demo')
  assert.equal(demo.status,303)
  const session=cookieOf(demo)
  const preview=await get('/demo/empresa/patasecompanhia',session)
  assert.equal(preview.status,200)
  assert.match(preview.text,/Modo demonstração/)
  assert.match(preview.text,/Atividade da agenda/)
  assert.equal((await get('/empresa/patasecompanhia',aSession)).status,404)
  assert.equal((await get('/admin',session)).status,303)
  assert.equal((await get('/assets/app.css')).status,200)
  assert.equal((await get('/manifest.webmanifest')).status,200)
  assert.ok(await hashPassword(pass))
})

test('clinical records are veterinary-only, immutable after finalization and accept audited addenda',async ()=>{
  const result=await submit(a+'/equipe',{name:'Dra. Joana',email:'vet@example.test',role:'staff',crmv:'SP-12345'},aSession)
  const vet=await activate(claimOf(result))
  const root=a+'/prontuario/'+petId
  assert.equal((await get(root,staffSession)).status,403)
  assert.equal((await get(root,tutorSession)).status,403)
  assert.equal((await get(root,adminSession)).status,404)
  const draft={complaint:'Controle de peso',history:'Acompanhamento iniciado.'}
  const created=await submit(root,draft,vet)
  assert.equal(created.status,303)
  const path=created.response.headers.get('location')
  assert.equal((await submit(path,{...draft,finalizar:'1'},vet)).status,303)
  assert.equal((await submit(path,{complaint:'Tentativa de mudança'},vet)).status,409)
  await assert.rejects(async ()=>await run(db,'UPDATE records SET complaint=?','Mudança'),/immutable/)
  await assert.rejects(async ()=>await run(db,'DELETE FROM records'),/immutable/)
  assert.equal((await submit(path+'/complementar',{content:'Retorno programado.'},vet,path)).status,303)
  const view=await get(path,vet)
  assert.match(view.text,/SP-12345/)
  assert.match(view.text,/Retorno programado/)
  assert.doesNotMatch((await get('/auditoria',adminSession)).text,/Retorno programado/)
})

test('PDV replays only once, debits inventory and credits cash atomically',async ()=>{
  const stock=a+'/estoque'
  const pos=a+'/pdv'
  const finances=a+'/financeiro'
  assert.equal((await submit(stock,{action:'product',name:'Petisco',sku:'P001',amount:'19,90'},aSession)).status,303)
  const product=(await one(db,"SELECT id FROM products WHERE sku='P001'")).id
  const operation=char=>char.repeat(43)
  assert.equal((await submit(stock,{action:'entry',product,quantity:'3',operation:operation('a')},aSession)).status,303)
  assert.equal((await submit(stock,{action:'entry',product,quantity:'3',operation:operation('a')},aSession)).status,303)
  assert.equal((await one(db,'SELECT stock FROM products WHERE id=?',product)).stock,3)
  assert.equal((await submit(b+'/pdv',{product,quantity:'1',payment:'Pix',operation:operation('b')},bSession)).status,404)
  const sale={product,quantity:'2',payment:'Pix',operation:operation('b')}
  assert.equal((await submit(pos,sale,staffSession)).status,303)
  assert.equal((await submit(pos,sale,staffSession)).status,303)
  assert.equal((await submit(pos,{...sale,operation:operation('c')},staffSession)).status,409)
  assert.equal((await one(db,'SELECT stock FROM products WHERE id=?',product)).stock,1)
  assert.equal((await one(db,'SELECT count(*) AS count FROM sales')).count,1)
  assert.equal((await one(db,'SELECT amount FROM cash_movements')).amount,3980)
  assert.equal((await get(finances,staffSession)).status,403)
  assert.match((await get(finances,aSession)).text,/39,80/)
  assert.equal((await submit(finances,{description:'Taxa',amount:'4,20',type:'Despesa',operation:operation('d')},aSession)).status,303)
  assert.match((await get(finances,aSession)).text,/35,60/)
})

test('transfer documents the change and does not disclose previous appointment to the new tutor',async ()=>{
  const transfer=a+'/pacientes/'+petId+'/transferir'
  assert.equal((await submit(a+'/tutores',{name:'Novo tutor',email:'new@example.test'},aSession)).status,303)
  const next=(await one(db,"SELECT id FROM clients WHERE email='new@example.test'")).id
  assert.equal((await submit(transfer,{client:next,reason:'Termo A-01'},staffSession,a+'/pacientes')).status,403)
  assert.equal((await submit(transfer,{client:next,reason:'Termo A-01'},aSession,a+'/pacientes')).status,303)
  assert.equal((await one(db,'SELECT previous_client_id FROM tutor_transfers WHERE pet_id=?',petId)).previous_client_id,clientId)
  assert.doesNotMatch((await get(a,tutorSession)).text,/Quindim/)
  const access=await submit(a+'/tutores/'+next+'/convidar',{},aSession,a+'/tutores')
  const nextTutor=await activate(claimOf(access))
  const portal=await get(a,nextTutor)
  assert.match(portal.text,/Quindim/)
  assert.doesNotMatch(portal.text,/05\/01 · 09:00/)
})
