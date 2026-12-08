import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { createApp } from '../src/server.js'
import { digest, newSession, token } from '../src/auth.js'
import { insertId, one, openDatabase, openPostgres, run } from '../src/db.js'

const databaseUrl=process.env.ORLEVET_TEST_DATABASE_URL
if (databaseUrl&&!['127.0.0.1','localhost'].includes(new URL(databaseUrl).hostname)) throw new Error('Use um banco de teste local.')

test('company roles scope landing pages, forms, schedule data and direct service actions',async t=>{
  const db=databaseUrl?await openPostgres(databaseUrl,{tls:false}):openDatabase(':memory:')
  const server=createApp({db,origin:'https://orlevet.example',allowLoopback:true}).listen(0,'localhost')
  await once(server,'listening')
  const origin='http://localhost:'+server.address().port
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await db.close()})
  const suffix=token().slice(0,12).replaceAll('_','a').toLowerCase()
  const slug='funcoes-'+suffix
  const root='/empresa/'+slug
  const now=Date.now()
  const company=await insertId(db,'INSERT INTO companies(name,slug,kind,created_at) VALUES (?,?,?,?)','Clínica Funções',slug,'Clínica veterinária',now)
  const proprietor=await insertId(db,'INSERT INTO users(name,email) VALUES (?,?)','Proprietário','owner-'+suffix+'@example.test')
  await run(db,"INSERT INTO members VALUES (?,?,'owner')",company,proprietor)
  const session=async id=>{
    const value=await newSession(db,id)
    const {csrf}=await one(db,'SELECT csrf FROM sessions WHERE hash=?',digest(value))
    const cookie='orlevet_session='+value
    return {id,get:(path='')=>fetch(origin+root+path,{headers:{cookie},redirect:'manual'}),
      post:(path,fields)=>fetch(origin+root+path,{method:'POST',redirect:'manual',headers:{origin,cookie},
        body:new URLSearchParams({operation:token(),csrf,...fields})})}
  }
  const owner=await session(proprietor)
  const createStaff=async (duty,crmv='')=>{
    const email=duty+'-'+suffix+'@example.test'
    const response=await owner.post('/equipe',{name:'Perfil '+duty,email,role:duty,crmv})
    assert.equal(response.status,200)
    assert.match(await response.text(),/Acesso concedido/)
    const {id}=await one(db,'SELECT id FROM users WHERE email=?',email)
    return session(id)
  }
  const team=await (await owner.get('/equipe')).text()
  for (const option of ['owner','reception','veterinary','grooming','boarding']) assert.match(team,new RegExp('value="'+option+'"'))
  const invalid=await owner.post('/equipe',{name:'Sem função',email:'invalid-'+suffix+'@example.test',role:'staff'})
  assert.equal(invalid.status,400)
  const noCrmv=await owner.post('/equipe',{name:'Sem CRMV',email:'invalid-'+suffix+'@example.test',role:'veterinary'})
  assert.equal(noCrmv.status,400)
  assert.equal(await one(db,'SELECT id FROM users WHERE email=?','invalid-'+suffix+'@example.test'),undefined)
  const reception=await createStaff('reception'),vet=await createStaff('veterinary','SP-12345')
  const groomer=await createStaff('grooming'),hotel=await createStaff('boarding')
  assert.equal((await reception.get()).status,200)
  const receptionHtml=await (await reception.get()).text()
  assert.match(receptionHtml,/<h1>Recepção<\/h1>/)
  assert.match(receptionHtml,/title="Meu caixa"/)
  assert.doesNotMatch(receptionHtml,/title="Equipe e acessos"|title="Estoque e serviços"|title="Financeiro"/)
  const vetHome=await vet.get()
  assert.equal(vetHome.headers.get('location'),root+'/veterinaria')
  assert.match(await (await vet.get('/veterinaria')).text(),/CENTRAL VETERINÁRIA/)
  assert.match(await (await vet.get('/parceiro')).text(),/Jornadas de cuidado/)
  const navigation=[['grooming',groomer,'Banho e tosa'],['boarding',hotel,'Hotelzinho e creche']]
  for(const [duty,account,heading] of navigation) {
    assert.equal((await account.get()).headers.get('location'),root+'/cuidados?area='+duty)
    const page=await (await account.get('/cuidados?area='+duty)).text()
    assert.match(page,new RegExp('title="'+heading+'"'))
    assert.doesNotMatch(page,/title="PDV"|title="Pacientes"|title="Financeiro"|title="Equipe e acessos"/)
  }
  for(const [account,paths] of [[reception,['/financeiro','/estoque','/veterinaria','/cuidados?area=grooming','/cuidados?area=boarding','/parceiro?aba=estoque']],
    [vet,['/pdv','/pdv/caixa','/vendas','/estoque','/financeiro','/agenda','/equipe','/cuidados?area=grooming','/parceiro/ao-vivo','/parceiro/tico?q=caixa']],
    [groomer,['/cuidados?area=boarding','/cuidados?area=lab','/pacientes','/tutores','/pdv','/parceiro']],
    [hotel,['/cuidados?area=grooming','/veterinaria','/vendas','/retaguarda','/equipe']]]) {
    for (const path of paths) assert.equal((await account.get(path)).status,403,path)
  }
  for(const path of ['/agenda','/pdv/caixa','/financeiro','/estoque','/cuidados?area=grooming','/cuidados?area=boarding','/equipe']) {
    assert.equal((await owner.get(path)).status,200,path)
  }

  const client=await insertId(db,'INSERT INTO clients(company_id,name,email,phone,created_at) VALUES (?,?,?,?,?)',company,'Tutor','','',now)
  const pet=async name=>insertId(db,'INSERT INTO pets(company_id,client_id,name,species,breed) VALUES (?,?,?,?,?)',company,client,name,'Canina','SRD')
  const bathPet=await pet('Nome exclusivo do banho'),hotelPet=await pet('Nome exclusivo do hotel')
  const day=new Date(now+7*86400000).toISOString().slice(0,10)
  const appointment=async(petId,service,time)=>insertId(db,'INSERT INTO appointments(company_id,pet_id,service,professional,starts_at) VALUES (?,?,?,?,?)',
    company,petId,service,'Equipe',day+'T'+time)
  const bathVisit=await appointment(bathPet,'Banho e tosa','11:00')
  const stayVisit=await appointment(hotelPet,'Hospedagem','12:00')
  for (const mode of ['dia','semana','mes']) {
    const html=await (await groomer.get('/agenda?dia='+day+'&visao='+mode)).text()
    assert.match(html,/Nome exclusivo do banho/)
    assert.doesNotMatch(html.replace(/<select name="pet"[^>]*>[\s\S]*?<\/select>/g,''),/Nome exclusivo do hotel|Cobrar no PDV/)
  }
  const wrongVisit=await groomer.post('/agenda/'+stayVisit,{status:'Em atendimento'})
  assert.equal(wrongVisit.status,403)
  assert.equal((await hotel.post('/agenda/'+bathVisit,{status:'Em atendimento'})).status,403)
  assert.equal((await groomer.post('/agenda/'+bathVisit,{status:'Em atendimento'})).status,303)
  assert.equal((await groomer.post('/agenda',{pet:hotelPet,service:'Hospedagem',professional:'Só teste',starts_at:day+'T13:00'})).status,400)
  const request=await insertId(db,`INSERT INTO booking_requests(company_id,client_id,pet_id,service,preferred_at,note,created_at)
    VALUES (?,?,?,?,?,?,?)`,company,client,hotelPet,'Hospedagem',day+'T14:00','Solicitação exclusiva do hotel',now)
  assert.doesNotMatch(await (await groomer.get('/solicitacoes')).text(),/Solicitação exclusiva do hotel/)
  assert.match(await (await hotel.get('/solicitacoes')).text(),/Solicitação exclusiva do hotel/)
  assert.equal((await groomer.post('/solicitacoes/'+request+'/recusar',{decision_note:'Não autorizado'})).status,403)
  assert.equal((await groomer.post('/cuidados/abrir',{kind:'boarding',pet:hotelPet,title:'Invasão de escopo'})).status,403)
  const bath=await groomer.post('/cuidados/abrir',{kind:'grooming',pet:bathPet,title:'Banho realizado'})
  assert.equal(bath.status,303)
  const bathCase=bath.headers.get('location').slice(root.length).split('?')[0]
  assert.equal((await hotel.get(bathCase)).status,403)
  assert.equal((await hotel.post(bathCase+'/avancar',{stage:1})).status,403)
  assert.equal((await vet.get(bathCase)).status,403)
  assert.equal((await owner.get(bathCase)).status,200)

  // Cash permissions are explicit and remain limited to the same operator.
  assert.equal((await reception.post('/pdv/caixa/abrir',{opening_cash:'20,00'})).status,303)
  const drawer=await one(db,'SELECT id FROM cash_registers WHERE company_id=? AND operator_id=? AND closed_at IS NULL',company,reception.id)
  assert.ok(drawer)
  assert.equal((await owner.post('/pdv/caixa/abrir',{opening_cash:'0,00',operator:groomer.id})).status,404)
  assert.equal((await owner.post('/equipe/caixa',{member:hotel.id,open_allowed:1})).status,404)
  assert.equal((await groomer.post('/equipe/funcao',{member:groomer.id,function:'owner'})).status,403)
  assert.equal((await owner.post('/equipe/funcao',{member:reception.id,function:'boarding'})).status,409)
  assert.equal((await reception.post('/pdv/caixa/'+drawer.id+'/fechar',{counted_cash:'20,00'})).status,303)
  assert.equal((await owner.post('/equipe/funcao',{member:reception.id,function:'boarding'})).status,303)
  assert.equal((await reception.get()).headers.get('location'),root+'/cuidados?area=boarding')
  assert.equal((await reception.get('/pdv/caixa')).status,403)
  assert.equal((await one(db,'SELECT open_allowed FROM cash_permissions WHERE company_id=? AND user_id=?',company,reception.id)).open_allowed,0)
  assert.equal((await owner.post('/equipe/funcao',{member:reception.id,function:'reception'})).status,303)
  assert.equal((await reception.post('/pdv/caixa/abrir',{opening_cash:'0,00'})).status,303)
  assert.equal((await owner.post('/equipe/crmv',{member:hotel.id,enabled:1,crmv:'SP-9988'})).status,403)
  assert.equal((await owner.post('/equipe/funcao',{member:hotel.id,function:'veterinary',crmv:'RJ-777'})).status,303)
  assert.equal((await hotel.get()).headers.get('location'),root+'/veterinaria')
  await owner.post('/equipe/crmv',{member:hotel.id,enabled:0})
  assert.equal((await hotel.get('/prontuario/'+bathPet)).status,403)
  assert.match(await (await hotel.get()).text(),/Ambiente temporariamente indisponível/)
})
