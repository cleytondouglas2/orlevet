import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { createApp } from '../src/server.js'
import { all, insertId, one, openDatabase, openPostgres, run } from '../src/db.js'
import { digest, newSession, token } from '../src/auth.js'
import { localDay } from '../src/partner-finance.js'

const databaseUrl=process.env.ORLEVET_TEST_DATABASE_URL
if (databaseUrl&&!['127.0.0.1','localhost'].includes(new URL(databaseUrl).hostname)) throw new Error('Use um banco de teste local.')

async function setup(t) {
  const db=databaseUrl?await openPostgres(databaseUrl,{tls:false}):openDatabase(':memory:')
  const server=createApp({db,origin:'https://orlevet.example',allowLoopback:true}).listen(0,'localhost')
  await once(server,'listening')
  const origin='http://localhost:'+server.address().port
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await db.close()})
  const tag=token().slice(0,10).toLowerCase().replaceAll('_','a')
  const now=Date.now()
  const company=async suffix=>{
    const slug='pt-'+tag+'-'+suffix
    const id=await insertId(db,'INSERT INTO companies(name,slug,kind,created_at) VALUES (?,?,?,?)','Partner '+suffix,slug,'Clínica veterinária',now)
    return {id,slug,path:'/empresa/'+slug+'/parceiro'}
  }
  const primary=await company('primary')
  const other=await company('other')
  const user=async(role,label,c=primary,veterinarian=false)=>{
    const id=await insertId(db,'INSERT INTO users(name,email) VALUES (?,?)',label,tag+'-'+label+'@example.test')
    await run(db,'INSERT INTO members(company_id,user_id,role) VALUES (?,?,?)',c.id,id,role)
    if (veterinarian) await run(db,'INSERT INTO veterinarians(company_id,user_id,crmv) VALUES (?,?,?)',c.id,id,'SP-12345')
    const session=await newSession(db,id)
    const cookie='orlevet_session='+session
    const get=(path=c.path)=>fetch(origin+path,{redirect:'manual',headers:{cookie}})
    const {csrf}=await one(db,'SELECT csrf FROM sessions WHERE hash=?',digest(session))
    const post=(action,fields={},path=c.path+'/acao/'+action)=>fetch(origin+path,{method:'POST',redirect:'manual',
      headers:{cookie,origin},body:new URLSearchParams({csrf,operation:token(),...fields})})
    return {id,get,post}
  }
  const owner=await user('owner','owner',primary,true)
  const vet=await user('owner','destvet',other,true)
  const staff=await user('staff','reception')
  const guardian=await user('tutor','guardian')
  const outsider=await user('tutor','different')
  async function client(account,name) {
    const id=await insertId(db,'INSERT INTO clients(company_id,name,email,phone,consent,created_at) VALUES (?,?,?,?,?,?)',
      primary.id,name,tag+'-'+name+'@example.test','',1,now)
    await run(db,'INSERT INTO client_accounts VALUES (?,?,?)',primary.id,id,account.id)
    return id
  }
  const holder=await client(guardian,'familia')
  await client(outsider,'outra')
  const pet=await insertId(db,'INSERT INTO pets(company_id,client_id,name,species,breed) VALUES (?,?,?,?,?)',primary.id,holder,'Canela teste','Canina','SRD')
  const goods=await insertId(db,"INSERT INTO products(company_id,name,sku,price,stock,created_at,item_type) VALUES (?,?,?,?,?,?,'goods')",
    primary.id,'Produto do portal','PARTNER-01',2000,30,now)
  const service=await insertId(db,"INSERT INTO products(company_id,name,sku,price,created_at,item_type) VALUES (?,?,?,?,?,'service')",
    primary.id,'Banho especial','PARTNER-BANHO',7500,now)
  const visit=(service='Consulta',state='Agendado',date=localDay(2)+'T13:00')=>insertId(db,
    'INSERT INTO appointments(company_id,pet_id,starts_at,service,professional,status) VALUES (?,?,?,?,?,?)',
    primary.id,pet,date,service,'Equipe',state)
  return {db,primary,other,owner,vet,staff,guardian,outsider,holder,pet,goods,service,visit,now,tag,company}
}

async function saved(response) {
  const result=await response
  assert.equal(result.status,303,(await result.text()).match(/<h1>(.*?)<\/h1>/)?.[1])
  assert.match(result.headers.get('location'),/parceiro\?salvo/)
}

test('portal tabs, live map, simulation and Tico use the active company and its role',async t=>{
  const x=await setup(t)
  for (const section of ['visao','agenda','caixa','estoque','margem','simulador','comparativo','jornadas','rede','recuperacao','tico']) {
    const page=await x.owner.get(x.primary.path+'?aba='+section)
    assert.equal(page.status,200,section+' '+(await page.text()).match(/<h1>(.*?)<\/h1>/)?.[1])
  }
  const prefs=await x.owner.get(x.primary.path+'?aba=simulador&dias=4&capacidade=6&ocupacao=50&ticket=100&variavel=20&fixo=200')
  assert.match(await prefs.text(),/760,00/)
  assert.equal((await x.staff.get(x.primary.path+'?aba=caixa')).status,403)
  assert.equal((await x.guardian.get(x.primary.path+'/ao-vivo')).status,403)
  assert.equal((await x.owner.get(x.other.path)).status,404)
  const appointment=await x.visit('Consulta','Em atendimento',localDay()+'T10:10')
  await saved(x.owner.post('sala',{name:'Sala Horizonte'}))
  const room=await one(x.db,'SELECT id FROM partner_rooms WHERE company_id=?',x.primary.id)
  await saved(x.staff.post('ocupar-sala',{visit:appointment,room:room.id}))
  const live=await x.owner.get(x.primary.path+'/ao-vivo')
  assert.match(await live.text(),/Sala Horizonte[\s\S]*Canela teste/)
  const delay=await x.visit('Consulta','Agendado',localDay()+'T11:45')
  await saved(x.staff.post('avisar-atraso',{visit:delay,message:'Nova previsão às 12h.'}))
  assert.match(await (await x.guardian.get()).text(),/Nova previsão às 12h/)
  assert.doesNotMatch(await (await x.outsider.get()).text(),/Nova previsão às 12h/)
  const tico=await (await x.staff.get(x.primary.path+'/tico?q=mostrar%20pix')).json()
  assert.match(tico.text,/não tem acesso/)
})

test('cancelled slot is held once, only the invited tutor can accept, expired holds release the slot',async t=>{
  const x=await setup(t)
  const day=localDay(2),original=await x.visit('Consulta','Cancelado')
  await saved(x.guardian.post('entrar-lista',{pet:x.pet,service:'Consulta',from:day,to:day,start:'09:00',end:'16:00',notice:30}))
  const waiting=await one(x.db,'SELECT id FROM partner_waitlist WHERE company_id=?',x.primary.id)
  const results=await Promise.all([x.owner.post('convidar',{slot:original,wait:waiting.id}),x.staff.post('convidar',{slot:original,wait:waiting.id})])
  assert.equal(results.filter(r=>r.status===303).length,1)
  const invite=await one(x.db,'SELECT * FROM partner_invitations WHERE company_id=?',x.primary.id)
  assert.equal((await x.outsider.post('aceitar-encaixe',{id:invite.id})).status,404)
  assert.equal((await x.staff.post('',{status:'Em atendimento'},x.primary.path.replace(/\/parceiro$/,'/agenda/'+invite.appointment_id))).status,409)
  await run(x.db,'UPDATE partner_invitations SET expires_at=? WHERE id=?',x.now-1,invite.id)
  await run(x.db,'UPDATE appointments SET partner_hold_until=? WHERE id=?',x.now-1,invite.appointment_id)
  assert.equal((await x.owner.get(x.primary.path+'?aba=agenda')).status,200)
  const expired=await one(x.db,'SELECT status FROM appointments WHERE id=?',invite.appointment_id)
  assert.equal(expired.status,'Cancelado')
  await saved(x.staff.post('convidar',{slot:original,wait:waiting.id}))
  const next=await one(x.db,"SELECT * FROM partner_invitations WHERE company_id=? AND status='offered'",x.primary.id)
  await saved(x.guardian.post('aceitar-encaixe',{id:next.id}))
  assert.deepEqual({...await one(x.db,'SELECT status,partner_hold_until FROM appointments WHERE id=?',next.appointment_id)},
    {status:'Agendado',partner_hold_until:null})
})

test('reconciliation, margin, lots, transfers and purchases are recorded and audited',async t=>{
  const x=await setup(t)
  const cart=await insertId(x.db,`INSERT INTO sales_carts(company_id,operator_id,created_at,closed_at,payment,payment_code,amount)
    VALUES (?,?,?,?,?,?,?)`,x.primary.id,x.owner.id,x.now-1000,x.now,'Pix','17',7500)
  await saved(x.owner.post('importar',{rows:localDay()+';Pix;Comprovante-1;75,00'}))
  const receipt=await one(x.db,'SELECT id FROM partner_receipts WHERE company_id=?',x.primary.id)
  assert.equal((await x.staff.post('conciliar',{receipt:receipt.id,cart})).status,403)
  await saved(x.owner.post('conciliar',{receipt:receipt.id,cart}))
  assert.equal((await one(x.db,'SELECT cart_id FROM partner_receipts WHERE id=?',receipt.id)).cart_id,cart)
  await saved(x.owner.post('custo',{product:x.service,minutes:30,supplies:'5,00',labor:'30,00',commission:10,fees:2}))
  await run(x.db,`INSERT INTO sales(company_id,product_id,quantity,unit_price,payment,operation,created_at) VALUES (?,?,?,?,?,?,?)`,
    x.primary.id,x.service,2,7500,'Pix',token(),x.now)
  assert.match(await (await x.owner.get(x.primary.path+'?aba=margem')).text(),/92,00/)
  await saved(x.owner.post('lote',{product:x.goods,units:15,batch:'Lote 44',expires:localDay(15)}))
  await run(x.db,"INSERT INTO members(company_id,user_id,role) VALUES (?,?,'owner')",x.other.id,x.owner.id)
  const target=await insertId(x.db,`INSERT INTO products(company_id,name,sku,price,stock,created_at) VALUES (?,?,?,?,?,?)`,
    x.other.id,'Produto destino','PARTNER-01',2000,0,x.now)
  await saved(x.owner.post('transferir',{product:x.goods,units:4,destination:x.other.id}))
  assert.equal((await one(x.db,'SELECT stock FROM products WHERE id=?',target)).stock,4)
  assert.equal((await one(x.db,'SELECT units FROM partner_lots WHERE company_id=? AND product_id=?',x.other.id,target)).units,4)
  await saved(x.owner.post('pedido',{product:x.goods,units:6,note:'Reposição conferida'}))
  const purchase=await one(x.db,'SELECT id FROM partner_stock_tasks WHERE company_id=?',x.primary.id)
  await saved(x.owner.post('aprovar-estoque',{task:purchase.id}))
  await saved(x.owner.post('receber-estoque',{task:purchase.id}))
  assert.equal((await one(x.db,'SELECT stock FROM products WHERE id=?',x.goods)).stock,32)
  assert.equal((await x.owner.post('receber-estoque',{task:purchase.id})).status,409)
})

test('journey response, recovery conversion and clinical referral keep tutor consent and data boundaries',async t=>{
  const x=await setup(t)
  await saved(x.owner.post('criar-jornada',{pet:x.pet,kind:'Alta hospitalar',due:localDay(1)+'T13:00',question:'Como foi a alimentação?',instructions:'A equipe revisou estas orientações.'}))
  const journey=await one(x.db,'SELECT id FROM partner_journeys WHERE company_id=?',x.primary.id)
  await run(x.db,'UPDATE partner_journeys SET due_at=? WHERE id=?',localDay(-1)+'T13:00',journey.id)
  assert.equal((await x.outsider.post('responder-jornada',{id:journey.id,answer:'Indevido',attention:1})).status,404)
  await saved(x.guardian.post('responder-jornada',{id:journey.id,answer:'Gostaria de falar com a equipe.',attention:1}))
  assert.match(await (await x.owner.get(x.primary.path+'?aba=jornadas')).text(),/Pede atenção/)
  await saved(x.owner.post('revisar-jornada',{id:journey.id}))
  await saved(x.staff.post('rascunho-contato',{pet:x.pet,service:'Retorno',kind:'quote',message:'Podemos continuar com o orçamento 123?'}))
  const recovery=await one(x.db,'SELECT id FROM partner_recoveries WHERE company_id=?',x.primary.id)
  assert.doesNotMatch(await (await x.guardian.get()).text(),/orçamento 123/)
  await saved(x.staff.post('enviar-contato',{id:recovery.id}))
  await saved(x.guardian.post('responder-contato',{id:recovery.id,starts_at:localDay(2)+'T14:00'}))
  const got=await one(x.db,'SELECT status,booking_id FROM partner_recoveries WHERE id=?',recovery.id)
  assert.equal(got.status,'responded')
  assert.ok(got.booking_id)
  await saved(x.vet.post('publicar-rede',{join:1,specialties:'Odontologia',capacity:'Consulte a recepção'}))
  const doc=await insertId(x.db,`INSERT INTO clinical_documents(company_id,pet_id,client_id,author_id,kind,payload,status,created_at,updated_at,issued_at,holder,crmv,pdf,pdf_sha256)
    VALUES (?,?,?,?,?,?,'issued',?,?,?,?,?,?,?)`,x.primary.id,x.pet,x.holder,x.owner.id,'exames','{}',x.now,x.now,x.now,'Test Veterinário','SP-12345',Buffer.from('%PDF-fixture'),'fixture-hash')
  await saved(x.owner.post('encaminhar',{pet:x.pet,target:x.other.id,document:doc,specialty:'Odontologia',reason:'Segredo compartilhado com autorização.'}))
  const referral=await one(x.db,'SELECT id FROM partner_referrals WHERE company_id=?',x.primary.id)
  const file=x.other.path+'/anexo/'+referral.id
  assert.equal((await x.vet.get(file)).status,404)
  assert.doesNotMatch(await (await x.vet.get(x.other.path+'?aba=rede')).text(),/Segredo compartilhado/)
  await saved(x.guardian.post('autorizar-rede',{id:referral.id,consent:1}))
  assert.equal((await x.vet.get(file)).status,200)
  await saved(x.vet.post('aceitar-rede',{id:referral.id,reply:'Horário reservado pela equipe de destino.'}))
  assert.match(await (await x.guardian.get()).text(),/Horário reservado/)
  await saved(x.guardian.post('revogar-rede',{id:referral.id}))
  assert.equal((await x.vet.get(file)).status,404)
})

test('benchmark is hidden until enough comparable companies have opted in',async t=>{
  const x=await setup(t)
  await saved(x.owner.post('comparar',{join:1}))
  for (let index=0;index<20;index++) await x.visit('Consulta',index<2?'Faltou':'Concluído',localDay(-4)+'T10:00')
  assert.match(await (await x.owner.get(x.primary.path+'?aba=comparativo')).text(),/Aguardando pelo menos cinco/)
  for (let index=0;index<5;index++) {
    const org=await x.company('cohort-'+index)
    await run(x.db,'INSERT INTO partner_preferences(company_id,benchmark,updated_at) VALUES (?,?,?)',org.id,1,x.now)
    const client=await insertId(x.db,'INSERT INTO clients(company_id,name,email,phone,created_at) VALUES (?,?,?,?,?)',org.id,'cohort','','',x.now)
    const pet=await insertId(x.db,'INSERT INTO pets(company_id,client_id,name,species,breed) VALUES (?,?,?,?,?)',org.id,client,'Anonymous','Canina','SRD')
    for (let n=0;n<20;n++) await run(x.db,`INSERT INTO appointments(company_id,pet_id,service,professional,starts_at,status) VALUES (?,?,?,?,?,?)`,
      org.id,pet,'Consulta','Cohort',localDay(-7)+'T10:00',n<4?'Faltou':'Concluído')
  }
  const html=await (await x.owner.get(x.primary.path+'?aba=comparativo')).text()
  assert.match(html,/Mediana agrupada/)
  assert.match(html,/20%/)
  assert.doesNotMatch(html,/cohort-4|Anonymous/)
  assert.equal((await all(x.db,'SELECT id FROM partner_recoveries WHERE company_id=?',x.primary.id)).length,0)
})
