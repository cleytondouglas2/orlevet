import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import { createApp } from '../src/server.js'
import { digest, newSession, token } from '../src/auth.js'
import { all, insertId, one, openDatabase, openPostgres, run } from '../src/db.js'
import { dateKey } from '../src/care.js'
import { interpretAppointment } from '../src/appointment-assistant.js'
import { transmitSigned } from '../src/fiscal-authorization.js'

const dbUrl=process.env.ORLEVET_TEST_DATABASE_URL
if (dbUrl&&!['127.0.0.1','localhost'].includes(new URL(dbUrl).hostname)) throw new Error('Use um banco de teste local.')
const day=86400000
const future=offset=>dateKey(new Date(Date.now()+day*offset))
const secret='fde8154d29a993155ae3484fcb79b37a3'
const verifyToken='validacao_webhook_orlevet_teste'

async function fixture(t) {
  const db=dbUrl?await openPostgres(dbUrl,{tls:false}):openDatabase(':memory:')
  const sent=[]
  const outcomes=[]
  const server=createApp({db,origin:'https://orlevet.example',allowLoopback:true,paymentKey:Buffer.alloc(32,7),whatsappGateway:{
    async send(settings,token,payload) {
      assert.ok(token==='whatsapp-token-for-automated-test')
      sent.push(payload)
      return outcomes.shift()||{id:'wamid.'+sent.length}
    }
  }}).listen(0,'localhost')
  await once(server,'listening')
  const url='http://localhost:'+server.address().port
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await db.close()})
  const now=Date.now(), suffix=token().slice(0,8).replace(/[^a-z0-9]/gi,'a').toLowerCase()
  const companies=[]
  for (const tail of ['a','b']) companies.push(await insertId(db,'INSERT INTO companies(name,slug,kind,created_at) VALUES (?,?,?,?)',
    'Empresa de teste '+tail,'fluxos-'+suffix+tail,'Clínica veterinária',now))
  const [org,otherOrg]=companies
  const root='/empresa/fluxos-'+suffix+'a', otherRoot='/empresa/fluxos-'+suffix+'b'
  async function login(duty,company=org) {
    const role=['owner','tutor'].includes(duty)?duty:'staff'
    const id=await insertId(db,'INSERT INTO users(name,email) VALUES (?,?)','Conta '+duty,duty+'-'+company+'-'+token().slice(0,9)+'@example.test')
    await run(db,'INSERT INTO members(company_id,user_id,role) VALUES (?,?,?)',company,id,role)
    if (role==='staff') await run(db,'INSERT INTO staff_functions VALUES (?,?,?)',company,id,duty)
    if (duty==='veterinary') await run(db,'INSERT INTO veterinarians(company_id,user_id,crmv) VALUES (?,?,?)',company,id,'SP-'+id)
    const session=await newSession(db,id)
    const {csrf}=await one(db,'SELECT csrf FROM sessions WHERE hash=?',digest(session))
    const cookie='orlevet_session='+session
    return {id,csrf,cookie,get:path=>fetch(url+path,{headers:{cookie},redirect:'manual'}),
      post:(path,fields={})=>fetch(url+path,{method:'POST',headers:{origin:url,cookie},body:new URLSearchParams(Array.isArray(fields)?
        [['csrf',csrf],['operation',token()],...fields]:{csrf,operation:token(),...fields}),redirect:'manual'})}
  }
  const owner=await login('owner'), desk=await login('reception'), vet=await login('veterinary'), secondVet=await login('veterinary')
  const outsider=await login('owner',otherOrg), tutor=await login('tutor')
  async function pet(name,clientPhone='11912345678',consent=0,company=org,account=null) {
    const client=await insertId(db,'INSERT INTO clients(company_id,name,email,phone,whatsapp_consent,created_at) VALUES (?,?,?,?,?,?)',
      company,'Tutor de '+name,'',clientPhone,consent,now)
    if (account) await run(db,'INSERT INTO client_accounts VALUES (?,?,?)',company,client,account.id)
    return {client,id:await insertId(db,'INSERT INTO pets(company_id,client_id,name,species,breed) VALUES (?,?,?,?,?)',company,client,name,'Canina','SRD')}
  }
  const luna=await pet('Luna','11912345678',1,org,tutor), other=await pet('Paciente Oculto','11988888888',1,otherOrg)
  const appointment=(patient,starts,service='Consulta',status='Agendado')=>insertId(db,`INSERT INTO appointments(company_id,pet_id,booked_client_id,service,professional,
    starts_at,veterinarian_id,status) VALUES (?,?,?,?,?,?,?,?)`,org,patient.id,patient.client,service,'Conta veterinary',starts,vet.id,status)
  const phoneId=String(1000000000+org)
  const webhook='/integracoes/whatsapp/fluxos-'+suffix+'a'
  const hook=(id,answer,{from='5511912345678',phone=phoneId,valid=true}={})=>{
    const message={id,from,...(typeof answer==='string'?{button:{payload:answer}}:{text:{body:answer.text}})}
    const data=JSON.stringify({object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:phone},messages:[message]}}]}]})
    return fetch(url+webhook,{method:'POST',body:data,headers:{'content-type':'application/json',
      'x-hub-signature-256':'sha256='+(valid?createHmac('sha256',secret).update(data).digest('hex'):'0'.repeat(64))}})
  }
  const configure=extra=>owner.post(root+'/whatsapp/configurar',Object.entries({
    phone_id:phoneId,graph_version:'v24.0',language:'pt_BR',confirmation_template:'lembrete_agenda',invitation_template:'oferta_encaixe',
    access_token:'whatsapp-token-for-automated-test',app_secret:secret,verify_token:verifyToken,enabled:'1',opens_at:'9',closes_at:'19',...extra
  }).concat(['0','1','2','3','4','5','6'].map(value=>['work_days',value])))
  return {db,url,org,otherOrg,root,otherRoot,owner,desk,vet,secondVet,outsider,tutor,luna,other,pet,appointment,phoneId,hook,webhook,configure,sent,outcomes}
}

async function expect(response,status=303) {
  const r=await response
  assert.equal(r.status,status,r.ok?undefined:(await r.clone().text()).match(/<h1>(.*?)<\/h1>/)?.[1])
  return r
}

test('Tico interprets Brazilian scheduling requests, previews first and writes once under contention',async t=>{
  const x=await fixture(t)
  const tico=x.root+'/parceiro/tico/agendar'
  assert.deepEqual(interpretAppointment('Agende uma consulta para a Luna amanhã à tarde'),
    {day:future(1),service:'Consulta',exact:'',period:'afternoon',patient:'luna'})
  assert.equal(interpretAppointment('Agende o banho da Luna amanhã às 15 e 30').exact,'15:30')
  const preview=await expect(x.desk.post(tico+'/buscar',{q:'Agende uma consulta para a Luna amanhã às 15h'}),200)
  assert.match(preview.headers.get('permissions-policy'),/microphone=\(self\)/)
  assert.match(await preview.text(),/15:00|Confirmar agendamento/)
  assert.equal((await one(x.db,'SELECT COUNT(*) AS n FROM appointments WHERE company_id=?',x.org)).n,0)
  const payload={pet:x.luna.id,service:'Consulta',provider:'vet:'+x.vet.id,starts_at:future(1)+'T15:00'}
  assert.equal((await x.tutor.post(tico+'/confirmar',payload)).status,403)
  assert.equal((await x.desk.post(tico+'/confirmar',{...payload,pet:x.other.id})).status,404)
  assert.equal((await x.vet.post(tico+'/confirmar',{...payload,provider:'vet:'+x.secondVet.id})).status,409)
  const results=await Promise.all([x.desk.post(tico+'/confirmar',payload),x.owner.post(tico+'/confirmar',payload)])
  assert.deepEqual(results.map(r=>r.status).sort(),[303,409])
  assert.equal((await one(x.db,'SELECT COUNT(*) AS n FROM appointments WHERE company_id=?',x.org)).n,1)
  const conflict=await x.desk.post(tico+'/confirmar',{...payload,starts_at:future(1)+'T15:15',provider:'vet:'+x.secondVet.id})
  assert.equal(conflict.status,409)
})

test('hospital handoff records an auditable snapshot and another authorized vet acknowledges it',async t=>{
  const x=await fixture(t)
  const now=Date.now()
  const bed=await insertId(x.db,"INSERT INTO care_spaces(company_id,name,kind) VALUES (?,?,'hospital')",x.org,'Leito Azul')
  const hospital=await insertId(x.db,`INSERT INTO care_cases(company_id,pet_id,client_id,space_id,kind,title,created_at)
    VALUES (?,?,?,?,'hospital','Monitoramento de teste',?)`,x.org,x.luna.id,x.luna.client,bed,now)
  const plan=await insertId(x.db,`INSERT INTO medication_plans(company_id,pet_id,hospital_id,author_id,crmv,setting,category,name,dose,administration_route,instructions,created_at)
    VALUES (?,?,?,?,?,'hospital','medication','Medicamento de teste','1 unidade de teste','oral','',?)`,x.org,x.luna.id,hospital,x.vet.id,'SP-'+x.vet.id,now)
  const slot=await insertId(x.db,'INSERT INTO medication_slots(company_id,plan_id,scheduled_at) VALUES (?,?,?)',x.org,plan,now-120000)
  const base=x.root+'/veterinaria/plantao/'+hospital
  await expect(x.desk.get(base),403)
  await expect(x.outsider.get(base.replace(x.root,x.otherRoot)),403)
  assert.match(await (await expect(x.vet.get(base),200)).text(),/Medicamento de teste/)
  await expect(x.vet.post(base+'/registrar',{note:'Rever evolução na próxima visita.'}))
  const snapshot=await one(x.db,'SELECT * FROM hospital_handoffs WHERE company_id=? AND case_id=?',x.org,hospital)
  assert.equal(JSON.parse(snapshot.snapshot).counts.overdue,1)
  await run(x.db,`INSERT INTO medication_outcomes(company_id,slot_id,author_id,crmv,outcome,occurred_at,recorded_at,notes)
    VALUES (?,?,?,?,'given',?,?,'')`,x.org,slot,x.vet.id,'SP-'+x.vet.id,now,now)
  await expect(x.vet.post(base+'/confirmar',{handoff:snapshot.id}),409)
  await expect(x.secondVet.post(base+'/confirmar',{handoff:snapshot.id}))
  assert.match(await (await expect(x.secondVet.get(base),200)).text(),/Lido por/)
  assert.equal(JSON.parse((await one(x.db,'SELECT snapshot FROM hospital_handoffs WHERE id=?',snapshot.id)).snapshot).counts.overdue,1)
  await expect(x.secondVet.post(base+'/confirmar',{handoff:snapshot.id}),409)
})

test('purchase, validated invoice and count agree before posting, with exact lots and repeat-safe receipt',async t=>{
  const x=await fixture(t)
  const now=Date.now(), expires=future(120)
  const item=await insertId(x.db,'INSERT INTO products(company_id,name,sku,price,stock,created_at) VALUES (?,?,?,?,?,?)',x.org,'Ração mercadoria','RACAO',900,2,now)
  const purchase=await insertId(x.db,`INSERT INTO partner_stock_tasks(company_id,product_id,units,kind,status,supplier_cnpj,expected_unit_cents,created_at,updated_at)
    VALUES (?,?,3,'purchase','approved','11111111000101',500,?,?)`,x.org,item,now,now)
  const invoice={issuer:'Fornecedor teste',issuerId:'11111111000101',destination:'22222222000122',key:'1'.repeat(44),issuedAt:new Date(now).toISOString(),
    amount:'18.00',number:876,series:1,operation:'Compra',authorization:'123',items:[{index:1,sku:'A16',name:'Ração',quantity:'3.0000',amount:'18.00',
      unit:'UN',ncm:'23091000',cfop:'5102',lots:[{batch:'L-31',units:'3',expires}]}]}
  await run(x.db,"INSERT INTO fiscal_settings(company_id,profile,secrets,updated_at) VALUES (?,'{}','{}',?)",x.org,now)
  const receipt=await insertId(x.db,`INSERT INTO stock_invoice_receipts(company_id,access_key,source,xml,invoice,settings_updated_at,verified_at)
    VALUES (?,?,'xml','<validado/>',?,?,?)`,x.org,invoice.key,JSON.stringify(invoice),now,now)
  const path=x.root+'/estoque/notas/'+receipt
  const receiptForm={purchase_1:purchase,sku_1:'RACAO',units_1:3,verified_at:now,confirm_receipt:1}
  const preview=await expect(x.owner.post(path+'/conferir',receiptForm),200)
  assert.match(await preview.text(),/difere do custo total aprovado/)
  await expect(x.owner.post(path+'/confirmar',receiptForm),409)
  await expect(x.owner.post(path+'/confirmar',{...receiptForm,units_1:4,cost_note_1:'Ajuste confirmado'}),409)
  await expect(x.outsider.post(path.replace(x.root,x.otherRoot)+'/confirmar',receiptForm),404)
  assert.equal((await one(x.db,'SELECT stock FROM products WHERE id=?',item)).stock,2)
  await Promise.all([expect(x.owner.post(path+'/confirmar',{...receiptForm,cost_note_1:'Custo acordado com fornecedor'})),
    expect(x.owner.post(path+'/confirmar',{...receiptForm,cost_note_1:'Custo acordado com fornecedor'}))])
  assert.equal((await one(x.db,'SELECT stock FROM products WHERE id=?',item)).stock,5)
  assert.deepEqual({...await one(x.db,'SELECT batch,units,expires_on FROM partner_lots WHERE company_id=? AND product_id=?',x.org,item)},{batch:'L-31',units:3,expires_on:expires})
  assert.deepEqual({...await one(x.db,'SELECT status,invoice_receipt_id FROM partner_stock_tasks WHERE id=?',purchase)},{status:'completed',invoice_receipt_id:receipt})
  await expect(x.owner.post(x.root+'/parceiro/acao/receber-estoque',{task:purchase}),409)
})

test('automation queues are idempotent and only the appropriate role can view and finish assigned work',async t=>{
  const x=await fixture(t)
  const base=x.root+'/automacoes'
  const product=await insertId(x.db,'INSERT INTO products(company_id,name,sku,price,stock,created_at) VALUES (?,?,?,?,?,?)',x.org,'Produto confidencial','LOW',2000,0,Date.now())
  const rule={event:'stock',assignee:x.owner.id,deadline:6,threshold:3}
  await expect(x.desk.post(base+'/criar',rule),403)
  await expect(x.owner.post(base+'/criar',{...rule,assignee:x.desk.id}),400)
  await expect(x.owner.post(base+'/criar',rule))
  await expect(x.owner.post(base+'/atualizar'))
  const tasks=await all(x.db,'SELECT * FROM operation_tasks WHERE company_id=?',x.org)
  assert.equal(tasks.length,1)
  assert.equal(tasks[0].source_id,product)
  assert.match(await (await expect(x.owner.get(base),200)).text(),/Produto confidencial/)
  assert.doesNotMatch(await (await expect(x.desk.get(base),200)).text(),/Produto confidencial/)
  await expect(x.desk.post(base+'/concluir',{id:tasks[0].id,result:'Teste sem acesso'}),403)
  await expect(x.owner.post(base+'/concluir',{id:tasks[0].id,result:'Contagem conferida'}))
  await expect(x.owner.post(base+'/atualizar'))
  assert.equal((await one(x.db,'SELECT COUNT(*) AS n FROM operation_tasks WHERE company_id=?',x.org)).n,1)
  assert.match(await (await expect(x.owner.get(base),200)).text(),/Contagem conferida/)
})

test('a production SEFAZ rejection creates one task with the official reason during the fiscal update',async t=>{
  const x=await fixture(t)
  const now=Date.now()
  const base=x.root+'/automacoes'
  await expect(x.owner.post(base+'/criar',{event:'fiscal',assignee:x.owner.id,deadline:3}))
  const cart=await insertId(x.db,`INSERT INTO sales_carts(company_id,operator_id,created_at,closed_at,payment,payment_code,amount)
    VALUES (?,?,?,?,'Dinheiro','01',1990)`,x.org,x.owner.id,now,now)
  const document=await insertId(x.db,`INSERT INTO fiscal_documents(company_id,cart_id,model,environment,issuer,series,number,reference,status,
    created_at,updated_at,last_sent_at) VALUES (?,?,'nfce','producao',?,1,34,?,'transmitindo',?,?,?)`,x.org,cart,String(x.org).padStart(14,'1'),token(),now,now,now)
  const row=await one(x.db,'SELECT * FROM fiscal_documents WHERE id=?',document)
  const ctx={db:x.db,company:{id:x.org},user:x.owner,sefaz:{authorize:async()=>({code:'806',message:'Operação não permitida neste cenário de teste'})}}
  await transmitSigned(ctx,row,{})
  const task=await one(x.db,'SELECT id,evidence FROM operation_tasks WHERE company_id=? AND source_id=?',x.org,document)
  assert.match(task.evidence,/NFC-e 34.*806.*Operação não permitida/)
  await expect(x.owner.post(base+'/concluir',{id:task.id,result:'Revisão fiscal registrada'}))
  await transmitSigned(ctx,row,{})
  await expect(x.owner.post(base+'/atualizar'))
  assert.equal((await one(x.db,'SELECT COUNT(*) AS n FROM operation_tasks WHERE company_id=? AND source_id=?',x.org,document)).n,1)
})

test('official WhatsApp flow checks signatures, consent, number and replay, and reschedules the original appointment',async t=>{
  const x=await fixture(t)
  await expect(x.configure())
  const connection=await expect(fetch(x.url+x.webhook+'?'+new URLSearchParams({'hub.mode':'subscribe','hub.verify_token':verifyToken,'hub.challenge':'12345'})),200)
  assert.equal(await connection.text(),'12345')
  assert.doesNotMatch(await (await expect(x.owner.get(x.root+'/whatsapp'),200)).text(),new RegExp(secret))
  const original=future(3)+'T16:00'
  const first=await x.appointment(x.luna,original)
  await expect(x.desk.post(x.root+'/whatsapp/confirmar',{visit:first}))
  const confirmation=x.sent[0]
  assert.equal(confirmation.template.name,'lembrete_agenda')
  const confirm=confirmation.template.components[1].parameters[0].payload
  const reschedule=confirmation.template.components[2].parameters[0].payload
  await expect(x.hook('wamid.invalid',confirm,{valid:false}),403)
  await expect(x.hook('wamid.foreign',confirm,{from:'5511999999999'}),200)
  await expect(x.hook('wamid.wrong-number',confirm,{phone:'123444444444'}),200)
  assert.equal((await one(x.db,'SELECT tutor_confirmed_at FROM appointments WHERE id=?',first)).tutor_confirmed_at,null)
  await expect(x.hook('wamid.reschedule',reschedule),200)
  await expect(x.hook('wamid.reschedule',reschedule),200)
  await expect(x.owner.post(x.root+'/whatsapp/sincronizar'))
  const options=x.sent.find(payload=>payload.type==='interactive')
  assert.ok(options)
  const reply=options.interactive.action.buttons[0].reply.id
  await expect(x.hook('wamid.choice',reply),200)
  const updated=await one(x.db,'SELECT starts_at,tutor_confirmed_at FROM appointments WHERE id=?',first)
  assert.notEqual(updated.starts_at,original)
  assert.ok(updated.tutor_confirmed_at)
  assert.equal((await one(x.db,'SELECT COUNT(*) AS n FROM appointments WHERE company_id=?',x.org)).n,1)
  await expect(x.hook('wamid.replay-choice',reply),200)
  await expect(x.hook('wamid.stop',{text:'PARAR'}),200)
  assert.equal((await one(x.db,'SELECT whatsapp_consent FROM clients WHERE id=?',x.luna.client)).whatsapp_consent,0)
  const following=await x.appointment(x.luna,future(5)+'T10:00')
  await expect(x.desk.post(x.root+'/whatsapp/confirmar',{visit:following}),409)
})

test('an opening is held for the eligible waitlist client and acceptance updates the same schedule',async t=>{
  const x=await fixture(t)
  await expect(x.configure({automatic_invites:'1'}))
  const former=await x.pet('Outro paciente')
  const formerVisit=await x.appointment(former,future(2)+'T11:15','Consulta','Cancelado')
  const wait=await insertId(x.db,`INSERT INTO partner_waitlist(company_id,pet_id,client_id,service,from_day,to_day,from_time,to_time,notice_min,created_at)
    VALUES (?,?,?,'Consulta',?,?,'09:00','19:00',15,?)`,x.org,x.luna.id,x.luna.client,future(1),future(4),Date.now())
  await expect(x.owner.post(x.root+'/whatsapp/sincronizar'))
  const offer=x.sent[0]
  assert.equal(offer.template.name,'oferta_encaixe')
  const accept=offer.template.components[1].parameters[0].payload
  const invite=await one(x.db,'SELECT id,appointment_id,status FROM partner_invitations WHERE company_id=? AND cancelled_id=?',x.org,formerVisit)
  assert.equal(invite.status,'offered')
  assert.ok((await one(x.db,'SELECT partner_hold_until FROM appointments WHERE id=?',invite.appointment_id)).partner_hold_until)
  await expect(x.hook('wamid.accept-offer',accept),200)
  assert.equal((await one(x.db,'SELECT status FROM partner_invitations WHERE id=?',invite.id)).status,'accepted')
  assert.ok((await one(x.db,'SELECT closed_at FROM partner_waitlist WHERE id=?',wait)).closed_at)
  assert.equal((await one(x.db,'SELECT partner_hold_until FROM appointments WHERE id=?',invite.appointment_id)).partner_hold_until,null)
})

test('a confirmed rejection can be retried, while an ambiguous response cannot be resent manually',async t=>{
  const x=await fixture(t)
  await expect(x.configure())
  const visit=await x.appointment(x.luna,future(3)+'T10:00')
  x.outcomes.push({status:400,code:132001})
  await expect(x.desk.post(x.root+'/whatsapp/confirmar',{visit}))
  const job=await one(x.db,'SELECT id,status,note FROM whatsapp_outbox WHERE company_id=? AND appointment_id=?',x.org,visit)
  assert.equal(job.status,'failed')
  assert.match(job.note,/132001/)
  x.outcomes.push({status:503})
  await expect(x.desk.post(x.root+'/whatsapp/retentar',{id:job.id}))
  assert.equal((await one(x.db,'SELECT status FROM whatsapp_outbox WHERE id=?',job.id)).status,'review')
  await expect(x.desk.post(x.root+'/whatsapp/retentar',{id:job.id}),409)
  assert.equal(x.sent.length,2)
})

test('pet catalog links editable prices, care quotes, payment and package credits without crossing tenants',async t=>{
  const x=await fixture(t)
  const catalog=x.root+'/catalogo-pet/grooming'
  const care=x.root+'/cuidados'
  assert.match(await (await expect(x.owner.get(catalog),200)).text(),/4 banhos \+ 1 tosa higiênica/)
  assert.match(await (await expect(x.owner.get(x.root+'/catalogo-pet/boarding'),200)).text(),/Diária de hotel/)
  await expect(x.desk.get(catalog),403)
  await expect(x.owner.post(catalog,{action:'save',template:'grooming:service:0',amount:'40,00'}))
  await expect(x.owner.post(catalog,{action:'save',template:'grooming:extra:0',amount:'20,00'}))
  const bath=await one(x.db,"SELECT id FROM products WHERE company_id=? AND name='Banho'",x.org)
  const hydration=await one(x.db,"SELECT id FROM products WHERE company_id=? AND name='Hidratação'",x.org)
  await expect(x.owner.post(catalog,{action:'save',name:'Clube da Luna',category:'package',amount:'129,00',validity:'30',['qty_'+bath.id]:'4'}))
  const pack=await one(x.db,"SELECT id FROM products WHERE company_id=? AND name='Clube da Luna'",x.org)
  await expect(x.outsider.post(x.otherRoot+'/catalogo-pet/grooming',{action:'save',product:String(bath.id),name:'Preço forjado',amount:'1,00'}),404)
  const servicePage=await expect(x.owner.get(care+'?area=grooming'),200)
  assert.match(await servicePage.text(),/Clube da Luna/)
  const entry=await expect(x.owner.post(care+'/abrir',{kind:'grooming',pet:x.luna.id,service_product:pack.id,service_extras:hydration.id}))
  const caseId=Number(entry.headers.get('location').match(/atendimento\/(\d+)/)[1])
  const record=await one(x.db,'SELECT total,lines FROM pet_case_catalog WHERE company_id=? AND case_id=?',x.org,caseId)
  assert.equal(record.total,14900)
  assert.equal(JSON.parse(record.lines)[0].components[0].quantity,4)
  await expect(x.owner.post(catalog,{action:'save',product:String(pack.id),name:'Clube da Luna',amount:'175,00',validity:'30',['qty_'+bath.id]:'4'}))
  const use={kind:'grooming',pet:x.luna.id,use_package:caseId+':'+bath.id}
  await expect(x.owner.post(care+'/abrir',use),409)
  for (const stage of [1,2,4,5,6]) await expect(x.owner.post(care+'/atendimento/'+caseId+'/avancar',{stage}))
  await expect(x.owner.post(x.root+'/pdv/caixa/abrir',{opening_cash:'0,00'}))
  assert.match(await (await expect(x.desk.get(x.root+'/pdv'),200)).text(),/Serviços pet a cobrar/)
  const checkout=x.root+'/pdv/servico-pet/'+caseId
  const sale=await expect(x.owner.post(checkout))
  const url=sale.headers.get('location')
  assert.equal((await expect(x.owner.post(checkout))).headers.get('location'),url)
  const cartId=Number(url.split('/').at(-1))
  assert.deepEqual((await all(x.db,'SELECT unit_price FROM sales_cart_items WHERE company_id=? AND cart_id=? ORDER BY id',x.org,cartId)).map(r=>r.unit_price),[12900,2000])
  await expect(x.owner.post(url,{action:'close',payment:'Dinheiro'}))
  assert.equal((await one(x.db,'SELECT amount FROM sales_carts WHERE id=?',cartId)).amount,14900)
  const secondPet=await x.pet('Outro pet')
  await expect(x.owner.post(care+'/abrir',{...use,pet:secondPet.id}),409)
  const redeemed=await expect(x.owner.post(care+'/abrir',use))
  const used=Number(redeemed.headers.get('location').match(/atendimento\/(\d+)/)[1])
  assert.equal((await one(x.db,'SELECT total FROM pet_case_catalog WHERE company_id=? AND case_id=?',x.org,used)).total,0)
  const scope=await expect(x.owner.get(care+'?area=grooming'),200)
  assert.match(await scope.text(),/3 disponíveis/)
  await expect(x.owner.post(care+'/atendimento/'+used+'/cancelar',{internal_note:'Cancelado pelo tutor'}))
  assert.match(await (await expect(x.owner.get(care+'?area=grooming'),200)).text(),/4 disponíveis/)
})

test('vaccine choice is filtered by pet species and a product model fills only the name',async t=>{
  const x=await fixture(t)
  const wallet=x.root+'/veterinaria/paciente/'+x.luna.id+'/carteira'
  const page=await expect(x.vet.get(wallet+'?registrar'),200)
  const html=await page.text()
  assert.match(html,/Polivalente canina V10/)
  assert.doesNotMatch(html,/Tríplice felina V3/)
  const input={manufacturer:'Fabricante de teste',batch:'TESTE-1',expires_on:future(90),applied_on:future(0)}
  await expect(x.vet.post(wallet+'/vacina',{...input,catalog_vaccine:'Leucemia viral felina (FeLV)'}),400)
  await expect(x.vet.post(wallet+'/vacina',{...input,catalog_vaccine:'Polivalente canina V10'}))
  assert.equal((await one(x.db,'SELECT name FROM preventive_doses WHERE company_id=? AND pet_id=?',x.org,x.luna.id)).name,'Polivalente canina V10')
  await expect(x.vet.post(wallet+'/vacina',{...input,batch:'OUTRO',name:'Vacina informada no rótulo'}))
  const modelPage=await expect(x.owner.get(x.root+'/catalogo-pet/produtos?q=peitoral'),200)
  const target=(await modelPage.text()).match(/href="([^"]*modelo=[^"]*)"/)[1].replaceAll('&amp;','&')
  const stock=await expect(x.owner.get(target),200)
  assert.match(await stock.text(),/name="name"[^>]*value="Peitoral"/)
  assert.equal((await one(x.db,'SELECT COUNT(*) AS n FROM products WHERE company_id=?',x.org)).n,0)
})

test('boarding uses its own catalog and multiplies the agreed price by the stay quantity',async t=>{
  const x=await fixture(t)
  const hotel=x.root+'/catalogo-pet/boarding'
  await expect(x.owner.post(hotel,{action:'save',template:'boarding:service:1',amount:'85,50'}))
  const overnight=await one(x.db,"SELECT id FROM products WHERE company_id=? AND name='Pernoite'",x.org)
  const room=await insertId(x.db,"INSERT INTO care_spaces(company_id,kind,name) VALUES (?,'boarding','Vaga A')",x.org)
  await expect(x.owner.post(x.root+'/cuidados/abrir',{kind:'grooming',pet:x.luna.id,service_product:overnight.id}),400)
  const entry=await expect(x.owner.post(x.root+'/cuidados/abrir',{kind:'boarding',pet:x.luna.id,space:room,service_product:overnight.id,service_quantity:'3'}))
  const id=Number(entry.headers.get('location').match(/atendimento\/(\d+)/)[1])
  assert.equal((await one(x.db,'SELECT total FROM pet_case_catalog WHERE company_id=? AND case_id=?',x.org,id)).total,25650)
})

test('agenda records service details, links reception and vaccines, and limits returns per pet and month',async t=>{
  const x=await fixture(t)
  const agenda=x.root+'/agenda', care=x.root+'/cuidados'
  const base={pet:x.luna.id,professional:'Recepção',appointment_details:'1'}
  const schedule=(service,day,time,extra={})=>x.owner.post(agenda,{...base,service,starts_at:day+'T'+time,...extra})
  const today=future(0)
  const past=future(-5)
  await expect(x.owner.post(x.root+'/catalogo-pet/grooming',{action:'save',template:'grooming:service:0',amount:'55,00'}))
  const bath=await one(x.db,"SELECT id FROM products WHERE company_id=? AND name='Banho'",x.org)
  await expect(schedule('Banho e tosa',today,'10:00',{appointment_item:'p:'+bath.id}))
  const lookup=service=>one(x.db,`SELECT a.id,d.* FROM appointments a LEFT JOIN appointment_detail d ON d.company_id=a.company_id AND d.appointment_id=a.id
    WHERE a.company_id=? AND a.service=? ORDER BY a.id DESC LIMIT 1`,x.org,service)
  const booking=await lookup('Banho e tosa')
  const html=await (await expect(x.owner.get(agenda+'?dia='+today),200)).text()
  assert.match(html,/agenda-detail\.js\?v=2/)
  const config=JSON.parse(html.match(/data-agenda-details="([^"]+)"/)[1].replaceAll('&quot;','"').replaceAll('&#39;',"'").replaceAll('&amp;','&'))
  assert.ok(config.retail['Banho e tosa'].some(([key])=>key==='p:'+bath.id))
  assert.ok(config.pets[x.luna.id]['Vacinação'].some(([name])=>name.includes('V10')))
  assert.match(html,/data-agenda-complaint hidden/)
  assert.match(html,/data-agenda-return hidden/)
  assert.match(html,new RegExp('agendamento='+booking.id))
  await expect(x.owner.post(care+'/abrir',{kind:'grooming',pet:x.luna.id,appointment:booking.id}))
  assert.equal((await one(x.db,'SELECT total FROM pet_case_catalog WHERE company_id=?',x.org)).total,5500)
  assert.equal((await one(x.db,'SELECT appointment_id FROM visit_tags WHERE company_id=?',x.org)).appointment_id,booking.id)
  await expect(schedule('Vacinação',today,'11:00',{appointment_item:'Leucemia viral felina (FeLV)'}),400)
  await expect(schedule('Vacinação',today,'11:00',{appointment_item:'Polivalente canina V10',veterinarian:x.vet.id}))
  const vaccine=await lookup('Vacinação')
  const wallet=x.root+'/veterinaria/paciente/'+x.luna.id+'/carteira'
  const card=await expect(x.vet.get(wallet+'?registrar&agenda='+vaccine.id),200)
  assert.match(await card.text(),/Prevista na agenda: Polivalente canina V10/)
  const dose={vaccine_appointment:vaccine.id,manufacturer:'Teste',batch:'LOTE',expires_on:future(90),applied_on:today}
  await expect(x.vet.post(wallet+'/vacina',dose))
  assert.ok((await lookup('Vacinação')).dose_id)
  await expect(x.vet.post(wallet+'/vacina',{...dose,batch:'REPETIDO'}),409)
  await expect(schedule('Consulta',past,'11:30',{complaint:'Relato do tutor'}))
  const consult=await lookup('Consulta')
  assert.equal(consult.complaint,'Relato do tutor')
  await run(x.db,"UPDATE appointments SET status='Concluído' WHERE id=?",consult.id)
  await expect(x.desk.post(agenda+'/configurar-retornos',{return_limit:'2'}),403)
  await expect(x.owner.post(agenda+'/configurar-retornos',{return_limit:'2'}))
  await expect(schedule('Retorno',today,'12:00',{return_origin:consult.id}))
  await expect(schedule('Retorno',today,'12:30',{return_origin:consult.id}))
  await expect(schedule('Retorno',today,'13:00',{return_origin:consult.id}),409)
  assert.equal((await lookup('Retorno')).origin_id,consult.id)
  await expect(schedule('Exame',today,'14:00',{appointment_item:'Hemograma completo',veterinarian:x.vet.id}))
  const exam=await lookup('Exame')
  const lab=await expect(x.vet.get(care+'?area=lab&agendamento='+exam.id),200)
  assert.match(await lab.text(),/Hemograma completo/)
  await expect(x.secondVet.post(care+'/abrir',{kind:'lab',pet:x.luna.id,appointment:exam.id}),403)
  await expect(x.vet.post(care+'/abrir',{kind:'lab',pet:x.luna.id,appointment:exam.id}))
  assert.equal((await one(x.db,"SELECT title FROM care_cases WHERE company_id=? AND kind='lab'",x.org)).title,'Hemograma completo')
  await expect(schedule('Cirurgia',today,'15:00',{appointment_item:'Castração (orquiectomia)'}))
  await expect(schedule('Atendimento domiciliar',today,'16:00',{appointment_item:'Consulta domiciliar',visit_address:'Endereço de teste'}))
  assert.equal((await lookup('Atendimento domiciliar')).address,'Endereço de teste')
})
