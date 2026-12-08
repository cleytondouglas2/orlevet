import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomBytes, verify } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { createApp } from '../src/server.js'
import { sefazIssuer, nfeNamespace } from '../src/sefaz-soap.js'
import { SignedXml } from 'xml-crypto'
import { DOMParser } from '@xmldom/xmldom'
import { all, one, openDatabase, openPostgres, run, insertId } from '../src/db.js'
import { hashPassword, issueClaim } from '../src/auth.js'
import { seedDemo } from '../src/seed.js'
import forge from 'node-forge'
import { PDFDocument, PDFName } from 'pdf-lib'
import sharp from 'sharp'
import { inspectA1, signVaccinationPdf } from '../src/vaccine-signature.js'
import { billingKey, reconcilePlanPayments } from '../src/subscriptions.js'
import { argusPay } from '../src/argus-pay.js'
import { clinicalPdf } from '../src/document-pdf.js'
import { signPreparedPdf } from '../src/vaccine-signature.js'
import { dateKey } from '../src/care.js'

let signatureFixture
const testCardSigner=async input=>{
  const holder=await inspectA1(input.buffer,input.password,input.cpfProof,input.now,[signatureFixture.root])
  return {holder,pdf:await signVaccinationPdf({...input,holder})}
}

let server, origin, adminSession, aSession, bSession, staffSession, tutorSession, petId, clientId
const testDocumentSigner=async input=>{
  const holder=await inspectA1(input.buffer,input.password,input.cpfProof,input.now,[signatureFixture.root])
  return {holder,pdf:await signPreparedPdf(await clinicalPdf({...input,holder}),{...input,holder,reason:'Documento veterinário'})}
}
const testDatabaseUrl = process.env.ORLEVET_TEST_DATABASE_URL
if (testDatabaseUrl && !['127.0.0.1', 'localhost'].includes(new URL(testDatabaseUrl).hostname)) {
  throw new Error('Os testes PostgreSQL exigem um banco descartável no computador local.')
}
const db = testDatabaseUrl ? await openPostgres(testDatabaseUrl, { tls: false }) : openDatabase(':memory:')
const demoDb = openDatabase(':memory:')
const pass = 'Orlevet example password 2026'
const sampleTax={codigo_ncm:'23091000',cfop:'5102',unidade_comercial:'UN',icms_origem:'0',icms_csosn:'102',
  pis_situacao_tributaria:'07',cofins_situacao_tributaria:'07'}
let adminToken, cartForFiscal
const originalFiscalKey=process.env.FISCAL_ENCRYPTION_KEY
process.env.FISCAL_ENCRYPTION_KEY=randomBytes(32).toString('base64url')
const calls=[]
const productLookups=[]
const mockProductLookup=async(term,kind)=>{
  productLookups.push({term,kind})
  if (term!=='3182550704625' && term!=='Royal Canin Indoor') return {state:'not_found',items:[]}
  return {state:'found',items:[{name:'Royal Canin Indoor 2 kg',gtin:'3182550704625',brand:'Royal Canin',quantity:'2 kg',
    categories:['en:cat-food'],source:'Open Pet Food Facts',url:'https://world.openpetfoodfacts.org/product/3182550704625'}]}
}
const outgoing=new Map()
let sefazDown=false, svcActive=false, rejectOffline=false
const mockSefaz=sefazIssuer(async(url,action,payload)=>{
  const service=action.slice(0,action.lastIndexOf('/'))
  const space='http://www.w3.org/2003/05/soap-envelope'
  if (action.endsWith('/consultaCadastro')) {
    calls.push({operation:'registry',url,payload})
    return `<s:Envelope xmlns:s="${space}"><s:Body><consultaCadastroResponse xmlns="${service}"><consultaCadastroResult>
      <retConsCad xmlns="${nfeNamespace}" versao="2.00"><infCons><cStat>112</cStat><xMotivo>Consulta com registros</xMotivo>
      <UF>SP</UF><CNPJ>11444777000161</CNPJ>
      <infCad><IE>001234567890</IE><CNPJ>11444777000161</CNPJ><UF>SP</UF><cSit>1</cSit><indCredNFe>1</indCredNFe></infCad>
      <infCad><IE>999999999999</IE><CNPJ>11444777009999</CNPJ><UF>SP</UF><cSit>1</cSit><indCredNFe>1</indCredNFe></infCad>
      </infCons></retConsCad></consultaCadastroResult></consultaCadastroResponse></s:Body></s:Envelope>`
  }
  const environment=payload.match(/<tpAmb>([12])<\/tpAmb>/)?.[1]
  assert.ok(environment)
  const note=(root,body)=>`<s:Envelope xmlns:s="${space}"><s:Body><nfeResultMsg xmlns="${service}">
    <${root} xmlns="${nfeNamespace}" versao="4.00"><tpAmb>${environment}</tpAmb>${body}</${root}>
    </nfeResultMsg></s:Body></s:Envelope>`
  const result=(root,code,message,extra='')=>note(root,`<cStat>${code}</cStat><xMotivo>${message}</xMotivo>${extra}`)
  const protocol=(key,digest,code='100')=>`<protNFe versao="4.00"><infProt><tpAmb>${environment}</tpAmb><verAplic>TESTE</verAplic>
    <chNFe>${key}</chNFe><dhRecbto>2026-12-07T23:24:00-03:00</dhRecbto><nProt>135261234567891</nProt>
    <digVal>${digest}</digVal><cStat>${code}</cStat><xMotivo>${code==='100'?'Autorizado o uso da NF-e':'Rejeição de teste'}</xMotivo></infProt></protNFe>`
  if (action.endsWith('/nfeStatusServicoNF')) {
    calls.push({operation:'status',url})
    const svc=url.includes('sefazvirtual.fazenda.gov.br')
    if (sefazDown&&(!svc||!svcActive)) return result('retConsStatServ',svc?'114':'109','Servico Paralisado')
    return result('retConsStatServ','107','Servico em Operacao')
  }
  if (action.endsWith('/nfeRetAutorizacaoLote')) {
    const key=Array.from(outgoing.keys()).find(key=>key.slice(20,22)==='65')
    calls.push({operation:'receipt',key})
    return result('retConsReciNFe','104','Lote processado',protocol(key,outgoing.get(key)))
  }
  if (action.endsWith('/nfeConsultaNF')) {
    const key=payload.match(/<chNFe>(\d{44})<\/chNFe>/)[1]
    calls.push({operation:'consult',key})
    return result('retConsSitNFe','217','NF-e nao localizada',`<chNFe>${key}</chNFe>`)
  }
  const key=payload.match(/Id="NFe(\d{44})"/)[1]
  const digest=payload.match(/<DigestValue>([^<]+)<\/DigestValue>/)[1]
  const model=key.slice(20,22)
  const past=calls.filter(call=>call.operation==='emit'&&call.model===model).length
  calls.push({operation:'emit',url,key,model,payload})
  outgoing.set(key,digest)
  if (model==='65'&&key[34]==='9') {
    return result('retEnviNFe','104','Lote processado',protocol(key,digest,rejectOffline?'806':'100'))
  }
  if (model==='65') {
    return result('retEnviNFe','103','Lote recebido','<infRec><nRec>351000000000001</nRec></infRec>')
  }
  if (past===0) return result('retEnviNFe','104','Lote processado',protocol(key,digest,'286'))
  if (past===1) throw new Error('ligação interrompida no cenário de teste')
  return result('retEnviNFe','104','Lote processado',protocol(key,digest))
})
let returnedInvoice
const distributionRequests=[]
const mockDistribution={
  inspect:(credentials,cnpj)=>{
    assert.ok(credentials.pfx)
    return {cnpj}
  },
  lookup:async request=>{
    distributionRequests.push(request)
    return returnedInvoice
  }
}
let paymentStatus='pending'
let wrongPaymentAmount=false
let temporaryArgusFailure=false
const pixRequests=[]
const multipleCharges=new Map()
let flexiblePix=false
const mockArgus=argusPay(async(url,options)=>{
  const body=options.body&&JSON.parse(options.body)
  const request={url,method:options.method,headers:options.headers,body}
  pixRequests.push(request)
  if (body&&temporaryArgusFailure) throw new Error('Gateway temporarily disconnected')
  if (flexiblePix) {
    if (body) {
      const id='mwc_plan_'+(multipleCharges.size+1)
      const record={id,amount_cents:body.amount_cents,status:'pending',pix_copy_paste:'000201TEST-PLAN-PIX-'+id}
      multipleCharges.set(id,record)
      return Response.json(record)
    }
    const found=multipleCharges.get(url.split('/').at(-1))
    return found?Response.json(found):new Response(null,{status:404})
  }
  return Response.json({
    id:'mwc_checkout_1',amount_cents:wrongPaymentAmount?5990:7990,status:paymentStatus,
    pix_copy_paste:'000201PIX-ORLEVET-TESTE'
  })
})
const ownerA = 'owner-a@example.test', ownerB = 'owner-b@example.test'
before(async () => {
  const id=await insertId(db,"INSERT INTO users(name,email,superadmin) VALUES ('Administrador','admin@example.test',1)")
  adminToken=await issueClaim(db,id)
  await seedDemo(demoDb)
  server=createApp({db,demoDb,origin:'https://orlevet.example',allowLoopback:true,sefaz:mockSefaz,cardSigner:testCardSigner,documentSigner:testDocumentSigner,
    publicProductLookup:mockProductLookup,argusGateway:mockArgus,distribution:mockDistribution}).listen(0,'localhost')
  await once(server,'listening')
  origin='http://localhost:'+server.address().port
})
after(async () => {
  if(server?.listening) await new Promise(resolve=>server.close(resolve))
  await db.close()
  demoDb.close()
  if (originalFiscalKey===undefined) delete process.env.FISCAL_ENCRYPTION_KEY
  else process.env.FISCAL_ENCRYPTION_KEY=originalFiscalKey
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

test('the public landing page links to the private sign-in flow',async ()=>{
  const page=await get('/')
  assert.equal(page.status,200)
  assert.match(page.text,/data-tico-context/)
  assert.equal((await get('/assets/tico.webp')).response.headers.get('content-type'),'image/webp')
  assert.match(page.text,/Sua clínica e seu pet shop/)
  assert.match(page.text,/<link rel="canonical" href="https:\/\/orlevet\.example\/">/)
  assert.match(page.text,/href="\/login"/)
  assert.equal((await get('/divulgacao')).status,200)
  assert.equal((await get('/assets/orlevet-veterinaria.webp')).response.headers.get('content-type'),'image/webp')
  assert.equal((await get('/login')).status,200)
})

test('Tico voice clips support the byte ranges used by mobile audio players',async ()=>{
  const page=await get('/')
  assert.match(page.text,/<audio data-tico-audio preload="none">/)
  assert.match(page.text,/<script defer src="\/assets\/tico-voice\.js\?v=\d+"><\/script><script defer src="\/assets\/tico\.js\?v=\d+">/)
  const voices=JSON.parse(readFileSync(new URL('../src/catalog/tico-voice.json',import.meta.url),'utf8'))
  const script=await get('/assets/tico-voice.js')
  assert.equal(script.status,200)
  assert.equal(script.text,`window.orlevetTicoVoice = Object.freeze(${JSON.stringify(voices)});\n`)
  for (const name of Object.keys(voices)) {
    const file=await fetch(origin+'/assets/tico-audio/'+name+'.mp3',{method:'HEAD'})
    assert.equal(file.status,200,name)
    assert.equal(file.headers.get('content-type'),'audio/mpeg',name)
    assert.ok(Number(file.headers.get('content-length'))>1000,name)
  }
  const bark=await fetch(origin+'/assets/tico-audio/intro-bark.mp3',{headers:{Range:'bytes=0-31'}})
  assert.equal(bark.status,206)
  assert.equal(bark.headers.get('content-type'),'audio/mpeg')
  const url=origin+'/assets/tico-audio/intro.mp3'
  const full=await fetch(url)
  const clip=Buffer.from(await full.arrayBuffer())
  assert.equal(full.status,200)
  assert.equal(full.headers.get('content-type'),'audio/mpeg')
  assert.equal(full.headers.get('accept-ranges'),'bytes')
  assert.ok(clip.length>1000)
  const head=await fetch(url,{method:'HEAD'})
  assert.equal(head.status,200)
  assert.equal(head.headers.get('content-length'),String(clip.length))
  for (const [range,start,end] of [['bytes=0-1',0,1],['bytes=-2',clip.length-2,clip.length-1]]) {
    const response=await fetch(url,{headers:{range}})
    assert.equal(response.status,206)
    assert.equal(response.headers.get('content-range'),`bytes ${start}-${end}/${clip.length}`)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),clip.subarray(start,end+1))
  }
  const invalid=await fetch(url,{headers:{range:`bytes=${clip.length}-`}})
  assert.equal(invalid.status,416)
  assert.equal(invalid.headers.get('content-range'),`bytes */${clip.length}`)
})

test('health, activation is single-use, then admin signs in',async ()=>{
  assert.equal((await get('/healthz')).status,200)
  const activationPath='/ativar/'+adminToken
  const activationPage=await get(activationPath)
  assert.equal(activationPage.status,200)
  assert.equal(activationPage.response.headers.get('referrer-policy'),'strict-origin')
  for (const from of ['null','https://outra.example']) {
    assert.equal((await post(activationPath,{password:pass,confirmation:pass},'',from)).status,403)
  }
  adminSession=await activate(adminToken)
  assert.equal((await get('/',adminSession)).response.headers.get('location'),'/admin')
  assert.equal((await get(activationPath)).status,404)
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
  const result=await submit(a+'/equipe',{name:'Equipe',email:'staff@example.test',role:'reception'},aSession)
  staffSession=await activate(claimOf(result))
  const operator=(await one(db,"SELECT id FROM users WHERE email='staff@example.test'")).id
  assert.equal((await submit(a+'/equipe/caixa',{member:operator},aSession,a+'/equipe')).status,303)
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
  assert.match(preview.text,/Central de operação/)
  assert.equal((await get('/empresa/patasecompanhia',aSession)).status,404)
  assert.equal((await get('/admin',session)).status,303)
  assert.equal((await get('/assets/app.css')).status,200)
  assert.equal((await get('/manifest.webmanifest')).status,200)
  assert.ok(await hashPassword(pass))
})

test('clinical records are veterinary-only, immutable after finalization and accept audited addenda',async ()=>{
  const result=await submit(a+'/equipe',{name:'Dra. Joana',email:'vet@example.test',role:'veterinary',crmv:'SP-12345'},aSession)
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
  assert.equal((await submit(stock,{action:'product',name:'Petisco',sku:'P001',amount:'19,90',...sampleTax},aSession)).status,303)
  const product=(await one(db,"SELECT id FROM products WHERE sku='P001'")).id
  const operation=char=>char.repeat(43)
  assert.equal((await submit(stock,{action:'entry',product,quantity:'3',operation:operation('a')},aSession)).status,303)
  assert.equal((await submit(stock,{action:'entry',product,quantity:'3',operation:operation('a')},aSession)).status,303)
  assert.equal((await one(db,'SELECT stock FROM products WHERE id=?',product)).stock,3)
  assert.match((await get(pos,staffSession)).text,/Abra o caixa para vender/)
  assert.equal((await get(pos+'/produtos',staffSession)).status,409)
  assert.equal((await submit(pos+'/novo',{},staffSession,pos+'/caixa')).status,409)
  assert.equal((await submit(pos+'/caixa/abrir',{opening_cash:'0'},staffSession,pos+'/caixa')).status,403)
  const staff=(await one(db,"SELECT id FROM users WHERE email='staff@example.test'")).id
  assert.equal((await submit(a+'/equipe/caixa',{member:staff,open_allowed:'1'},aSession,a+'/equipe')).status,303)
  assert.equal((await submit(pos+'/caixa/abrir',{opening_cash:'100,00'},staffSession,pos+'/caixa')).status,303)
  assert.equal((await submit(pos+'/caixa/abrir',{opening_cash:'0'},aSession,pos+'/caixa')).status,303)
  assert.equal((await submit(b+'/pdv/caixa/abrir',{opening_cash:'0'},bSession,b+'/pdv/caixa')).status,303)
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

test('multi-item PDV gates the discount, calculates net totals and prevents repeat checkout',async ()=>{
  const stock=a+'/estoque'
  await submit(stock,{action:'product',name:'Areia',sku:'P002',amount:'31,00',...sampleTax},aSession)
  const product=(await one(db,"SELECT id FROM products WHERE sku='P002'")).id
  assert.equal((await submit(stock,{action:'entry',product,quantity:'4',operation:'x'.repeat(43)},aSession)).status,303)
  const started=await submit(a+'/pdv/novo',{},staffSession,a+'/pdv')
  assert.equal(started.status,303)
  const cart=started.response.headers.get('location')
  cartForFiscal=Number(cart.split('/').at(-1))
  assert.equal((await submit(cart,{action:'add',sku:'P001',quantity:1},staffSession)).status,303)
  assert.equal((await submit(cart,{action:'add',product,quantity:2},staffSession)).status,303)
  const item=await one(db,'SELECT id FROM sales_cart_items WHERE cart_id=? AND product_id=?',cartForFiscal,product)
  assert.equal((await submit(cart,{action:'discount',item:item.id,discount:'5,00',reason:'Campanha local'},staffSession)).status,303)
  const request=await one(db,'SELECT id FROM sales_discounts WHERE item_id=?',item.id)
  assert.deepEqual(JSON.parse((await get(cart+'/estado',staffSession)).text),{pending:true})
  assert.equal((await get(b+'/pdv/carrinho/'+cartForFiscal+'/estado',bSession)).status,404)
  assert.equal((await get(a+'/retaguarda',staffSession)).status,403)
  assert.equal((await submit(a+'/retaguarda/'+request.id,{decision:'approved'},staffSession,cart)).status,403)
  assert.equal((await submit(b+'/retaguarda/'+request.id,{decision:'approved'},bSession,b+'/retaguarda')).status,404)
  assert.equal((await submit(cart,{action:'close',payment:'Dinheiro'},staffSession)).status,409)
  assert.match((await get(a+'/retaguarda',aSession)).text,/Campanha local/)
  assert.equal((await submit(a+'/retaguarda/'+request.id,{decision:'approved'},aSession,a+'/retaguarda')).status,303)
  assert.deepEqual(JSON.parse((await get(cart+'/estado',staffSession)).text),{pending:false})
  assert.match((await get(cart,staffSession)).text,/Autorizado/)
  assert.equal((await submit(cart,{action:'close',payment:'Dinheiro'},staffSession)).status,303)
  assert.equal((await submit(cart,{action:'close',payment:'Dinheiro'},staffSession)).status,303)
  assert.equal((await one(db,'SELECT count(*) AS total FROM sales WHERE cart_id=?',cartForFiscal)).total,2)
  assert.equal((await one(db,'SELECT amount FROM sales_carts WHERE id=?',cartForFiscal)).amount,7690)
  assert.equal((await one(db,'SELECT amount FROM cash_movements WHERE operation=?','carrinho:'+cartForFiscal)).amount,7690)
  assert.equal((await get(b+'/pdv/carrinho/'+cartForFiscal,bSession)).status,404)
  assert.match((await get(a+'/vendas',aSession)).text,/Painel de vendas/)
  const staff=(await one(db,"SELECT id FROM users WHERE email='staff@example.test'")).id
  assert.equal((await submit(a+'/equipe/retaguarda',{member:staff,access:'grant'},aSession,a+'/equipe')).status,303)
  assert.equal((await get(a+'/retaguarda',staffSession)).status,200)
  assert.equal((await submit(a+'/equipe/retaguarda',{member:staff,access:'revoke'},aSession,a+'/equipe')).status,303)
  assert.equal((await get(a+'/retaguarda',staffSession)).status,403)
  assert.equal((await submit(a+'/retaguarda/configurar',{pdv_name:'Caixa Alpha'},aSession,a+'/retaguarda')).status,303)
  assert.match((await get(a+'/pdv',staffSession)).text,/Caixa Alpha/)
})

test('direct NF-e and NFC-e are signed, preserve separate numbers, and reconcile a lost response without a new key',async ()=>{
  const temp=mkdtempSync(join(tmpdir(),'orlevet-sefaz-direct-'))
  let pfx, publicCert
  const certPassword='test-certificate-pass'
  try {
    const cert=join(temp,'test.pem'), key=join(temp,'test.key'), pfxFile=join(temp,'test.pfx')
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=Orlevet test',
      '-addext','subjectAltName=otherName:2.16.76.1.3.3;UTF8:11444777000161','-keyout',key,'-out',cert],{stdio:'ignore'})
    execFileSync('openssl',['pkcs12','-export','-inkey',key,'-in',cert,'-out',pfxFile,'-passout','pass:'+certPassword],{stdio:'ignore'})
    pfx=readFileSync(pfxFile).toString('base64')
    publicCert=readFileSync(cert,'utf8')
  } finally { rmSync(temp,{recursive:true,force:true}) }
  const fiscal=a+'/fiscal'
  const profile={
    cnpj:'11.444.777/0001-61',nome:'Alpha Fiscal',nome_fantasia:'Alpha',inscricao_estadual:'001.234.567.890',
    logradouro:'Rua do Teste',numero:'1',bairro:'Centro',municipio:'São Paulo',codigo_municipio:'3550308',uf:'SP',cep:'01001000',
    regime_tributario:'1',natureza:'Venda de mercadoria',pfx,pfx_password:certPassword,
    id_csc_homologacao:'000001',csc_homologacao:'codigo-csc-de-teste',qr_version_homologacao:'3',
    serie_nfce_homologacao:'2',numero_nfce_homologacao:'40',serie_nfe_homologacao:'3',numero_nfe_homologacao:'70',
    serie_nfce_producao:'1',numero_nfce_producao:'50',serie_nfe_producao:'4',numero_nfe_producao:'150'
  }
  assert.equal((await submit(fiscal+'/configurar',profile,staffSession,a+'/pdv')).status,403)
  assert.equal((await submit(fiscal+'/configurar',{...profile,codigo_municipio:'3304557'},aSession,fiscal)).status,400)
  assert.equal((await submit(fiscal+'/configurar',{...profile,inscricao_estadual:''},aSession,fiscal)).status,303)
  const lookup=await submit(fiscal+'/consultar-ie',{},aSession,fiscal)
  assert.match(lookup.text,/Usar esta IE/)
  assert.match(lookup.text,/data-use-registration="001234567890"/)
  assert.match((await get(fiscal,aSession)).text,/Informe a Inscrição Estadual do emitente/)
  assert.equal((await submit(fiscal+'/configurar',profile,aSession,fiscal)).status,303)
  const record=await one(db,'SELECT secrets FROM fiscal_settings')
  assert.doesNotMatch(record.secrets,/codigo-csc-de-teste|test-certificate-pass/)
  assert.doesNotMatch((await get(fiscal+'?aba=configurar',aSession)).text,/Focus NFe|codigo-csc-de-teste|test-certificate-pass/)
  const registration=await submit(fiscal+'/consultar-ie',{},aSession,fiscal)
  assert.equal(registration.status,200,registration.text)
  assert.match(registration.text,/IE informada corresponde a uma inscrição habilitada/)
  assert.match(registration.text,/001234567890/)
  assert.doesNotMatch(registration.text,/999999999999/)
  assert.equal(calls[0].url,'https://nfe.fazenda.sp.gov.br/ws/cadconsultacadastro4.asmx')
  assert.match(calls[0].payload,/<ConsCad[^>]+versao="2.00"><infCons><xServ>CONS-CAD<\/xServ><UF>SP<\/UF><CNPJ>11444777000161<\/CNPJ>/)
  const health=await submit(fiscal+'/verificar-servico',{model:'nfce',environment:'homologacao'},aSession,fiscal)
  assert.equal(health.status,200,health.text)
  assert.match(health.text,/107 Servico em Operacao/)
  assert.equal(calls.find(call=>call.operation==='status').url,'https://homologacao.nfce.fazenda.sp.gov.br/ws/NFeStatusServico4.asmx')
  const fiscalCart=fiscal+'/venda/'+cartForFiscal
  const pendingTax=await one(db,"SELECT id,company_id FROM products WHERE sku='P001'")
  await run(db,'UPDATE fiscal_products SET profile=? WHERE company_id=? AND product_id=?',
    JSON.stringify({codigo_ncm:'23091000'}),pendingTax.company_id,pendingTax.id)
  assert.equal((await submit(fiscalCart,{model:'nfce',environment:'homologacao'},aSession)).status,409)
  for (const product of await all(db,`SELECT DISTINCT s.product_id,p.sku FROM sales s
    JOIN products p ON p.company_id=s.company_id AND p.id=s.product_id WHERE s.cart_id=?`,cartForFiscal)) {
    const url=fiscal+'/produto/'+product.product_id
    assert.equal((await submit(url,{codigo_ncm:'23091000',cfop:'5102',unidade_comercial:'UN',icms_origem:'0',
      pis_situacao_tributaria:'07',cofins_situacao_tributaria:'07',...(product.sku==='P002'?{
        icms_cst:'60',icms_csosn:'500',codigo_cest:'2200100',cfop_nfce:'5405',icms_valor_retido_st:'1,25',icms_base_calculo_retido_st:'12,50',
        icms_aliquota_final:'10,00',fcp_base_calculo_retido_st:'10,00',fcp_percentual_retido_st:'2,00',fcp_valor_retido_st:'0,20',
        base_valores_fiscais:'unit'
      }:{icms_situacao_tributaria:'102'})},aSession)).status,303)
  }
  const draftPath=fiscal+'/previa/'+cartForFiscal
  const preview=await submit(draftPath,{model:'nfce',environment:'homologacao'},aSession,fiscalCart)
  assert.equal(preview.status,200,preview.text)
  assert.match(preview.text,/Prévia sem valor fiscal/)
  assert.match(preview.text,/<strong>IE 001234567890<\/strong>/)
  assert.doesNotMatch(preview.text,/Protocolo de autorização|QR Code de consulta da NFC-e/)
  assert.equal((await one(db,'SELECT count(*) AS count FROM fiscal_documents')).count,0)
  assert.ok(!calls.some(call=>call.operation==='emit'))
  assert.equal((await submit(draftPath,{model:'nfce',environment:'homologacao'},staffSession,a+'/pdv')).status,403)
  const emitNfce=await submit(fiscalCart,{model:'nfce',environment:'homologacao'},aSession)
  assert.equal(emitNfce.status,303,emitNfce.text)
  const nfce=await one(db,"SELECT * FROM fiscal_documents WHERE model='nfce'")
  assert.equal(nfce.status,'processando_autorizacao')
  assert.equal((await submit(fiscalCart,{model:'nfce',environment:'homologacao'},aSession)).status,409)
  const emissions=()=>calls.filter(c=>c.operation==='emit')
  assert.equal(emissions().length,1)
  assert.equal(emissions()[0].url,'https://homologacao.nfce.fazenda.sp.gov.br/ws/NFeAutorizacao4.asmx')
  assert.match(nfce.signed_xml,/<vDesc>5.00<\/vDesc>/)
  assert.match(nfce.signed_xml,/<CFOP>5405<\/CFOP>/)
  assert.match(nfce.signed_xml,/<CSOSN>500<\/CSOSN>/)
  assert.match(nfce.signed_xml,/<vICMSSTRet>2.50<\/vICMSSTRet>/)
  assert.match(nfce.signed_xml,/<vFCPSTRet>0.40<\/vFCPSTRet>/)
  assert.match(nfce.signed_xml,/<vNF>76.90<\/vNF>/)
  assert.match(nfce.signed_xml,new RegExp(nfce.sefaz_key+'\\|3\\|2'))
  assert.match(nfce.signed_xml,/NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO/)
  assert.equal(nfce.number,40)
  assert.match(nfce.signed_xml,/<IE>001234567890<\/IE>/)
  const signatureOf=xml=>new DOMParser().parseFromString(xml,'application/xml').getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#','Signature')[0]
  const signer=new SignedXml({publicCert,getCertFromKeyInfo:()=>null,idAttributes:['Id']})
  signer.loadSignature(signatureOf(nfce.signed_xml))
  assert.equal(signer.checkSignature(nfce.signed_xml),true)
  assert.equal((await submit(fiscal+'/consultar/'+nfce.id,{},aSession,fiscal)).status,303)
  assert.equal((await one(db,'SELECT status FROM fiscal_documents WHERE id=?',nfce.id)).status,'autorizado')
  const buyer={model:'nfe',environment:'producao',buyer_id:'52998224725',buyer_name:'Comprador',
    buyer_ie_type:'9',buyer_street:'Rua A',buyer_number:'1',buyer_district:'Centro',buyer_city:'São Paulo',buyer_city_code:'3550308',
    buyer_state:'SP',buyer_zip:'01001000'}
  assert.equal((await submit(fiscalCart,buyer,aSession)).status,400)
  const nfePreview=await submit(draftPath,buyer,aSession,fiscalCart)
  assert.equal(nfePreview.status,200,nfePreview.text)
  assert.match(nfePreview.text,/Prévia sem valor fiscal/)
  assert.match(nfePreview.text,/Comprador/)
  assert.equal((await one(db,'SELECT count(*) AS count FROM fiscal_documents')).count,1)
  const approved={...buyer,confirm_production:'1'}
  const emitNfe=await submit(fiscalCart,approved,aSession)
  assert.equal(emitNfe.status,303,emitNfe.text)
  assert.match((await get(fiscalCart,aSession)).text,/286/)
  assert.equal((await submit(fiscalCart,approved,aSession)).status,303)
  const nfe=await one(db,"SELECT * FROM fiscal_documents WHERE model='nfe'")
  assert.equal(nfe.status,'indeterminado')
  assert.equal(nfe.number,150)
  assert.match(nfe.signed_xml,/<CFOP>5102<\/CFOP>/)
  assert.match(nfe.signed_xml,/<CPF>52998224725<\/CPF>/)
  assert.equal(emissions()[1].url,'https://nfe.fazenda.sp.gov.br/ws/nfeautorizacao4.asmx')
  assert.equal((await submit(fiscalCart,approved,aSession)).status,409)
  assert.equal((await submit(fiscal+'/reenviar/'+nfe.id,{confirm_retry:'1'},aSession,fiscal)).status,409)
  await run(db,'UPDATE fiscal_documents SET last_sent_at=? WHERE id=?',Date.now()-61000,nfe.id)
  assert.equal((await submit(fiscal+'/consultar/'+nfe.id,{},aSession,fiscal)).status,303)
  assert.equal((await submit(fiscal+'/reenviar/'+nfe.id,{confirm_retry:'1'},aSession,fiscal)).status,303)
  assert.equal(emissions()[2].key,emissions()[3].key)
  assert.equal(emissions()[2].payload,emissions()[3].payload)
  assert.equal((await get(fiscal+'/arquivo/'+nfe.id+'/xml',staffSession)).status,403)
  assert.equal((await get(b+'/fiscal/arquivo/'+nfe.id+'/xml',bSession)).status,404)
  for (const note of [nfce,nfe]) {
    const xml=await get(fiscal+'/arquivo/'+note.id+'/xml',aSession)
    assert.equal(xml.status,200,xml.text)
    assert.match(xml.text,/<nfeProc/)
    assert.match(xml.text,/<nProt>135261234567891<\/nProt>/)
    assert.match(xml.text,/<IE>001234567890<\/IE>/)
    const visual=await get(fiscal+'/visualizar/'+note.id,aSession)
    assert.equal(visual.status,200,visual.text)
    assert.match(visual.text,/IE 001234567890/)
    assert.match(visual.text,/135261234567891/)
    assert.equal((await get(b+'/fiscal/visualizar/'+note.id,bSession)).status,404)
    if (note.model==='nfce') {
      assert.match(visual.text,/data:image\/png;base64,/)
      assert.match(visual.text,/QR Code de consulta da NFC-e/)
    }
    const getPdf=await get(fiscal+'/arquivo/'+note.id+'/danfe?visualizar=1',aSession)
    assert.match(getPdf.response.headers.get('content-disposition'),/^inline;/)
    assert.equal(getPdf.status,200,getPdf.text.slice(0,300))
    assert.match(getPdf.text,/^%PDF/)
  }
})

test('NFC-e queues a signed contingency note, preserves its key when fixing a rejection, and NF-e requires an active SVC',async()=>{
  const company=(await one(db,"SELECT id FROM companies WHERE slug='alpha'")).id
  const operator=(await one(db,'SELECT id FROM users WHERE email=?',ownerA)).id
  const product=await insertId(db,`INSERT INTO products(company_id,name,sku,price,stock,created_at) VALUES (?,?,?,?,?,?)`,
    company,'Mercadoria teste contingência','CONT-001',1990,10,Date.now())
  await run(db,'INSERT INTO fiscal_products VALUES (?,?,?)',company,product,JSON.stringify(sampleTax))
  const sale=async()=>{
    const id=await insertId(db,`INSERT INTO sales_carts(company_id,operator_id,created_at,closed_at,payment,payment_code,amount)
      VALUES (?,?,?,?,'Dinheiro','01',1990)`,company,operator,Date.now()-1000,Date.now())
    await run(db,`INSERT INTO sales_cart_items(company_id,cart_id,product_id,label,sku,quantity,unit_price)
      VALUES (?,?,?,'Mercadoria teste contingência','CONT-001',1,1990)`,company,id,product)
    await run(db,`INSERT INTO sales(company_id,product_id,quantity,unit_price,payment,operation,created_at,cart_id)
      VALUES (?,?,1,1990,'Dinheiro',?,?,?)`,company,product,'contingencia-teste-'+id,Date.now(),id)
    return id
  }
  const fiscal=a+'/fiscal'
  const coupon=await sale()
  const buyer={model:'nfe',environment:'homologacao',buyer_id:'52998224725',buyer_name:'Comprador',
    buyer_ie_type:'9',buyer_street:'Rua A',buyer_number:'1',buyer_district:'Centro',buyer_city:'São Paulo',
    buyer_city_code:'3550308',buyer_state:'SP',buyer_zip:'01001000'}
  const invoice=await sale()
  sefazDown=true
  try {
    const availability=JSON.parse((await get(a+'/pdv/status-sefaz',staffSession)).text)
    assert.equal(availability.uf,'SP')
    assert.ok(availability.results.every(row=>row.state==='unavailable'&&row.code==='109'))
    assert.equal((await get(a+'/pdv/status-sefaz',tutorSession)).status,403)
    const before=calls.filter(call=>call.operation==='emit').length
    const created=await submit(fiscal+'/venda/'+coupon,{model:'nfce',environment:'homologacao'},aSession)
    assert.equal(created.status,303,created.text)
    const queued=await one(db,'SELECT * FROM fiscal_documents WHERE cart_id=?',coupon)
    assert.equal(queued.status,'contingencia')
    assert.equal(queued.emission_type,'9')
    assert.equal(queued.sefaz_key[34],'9')
    assert.equal(queued.last_sent_at,null)
    assert.match(queued.signed_xml,/<tpEmis>9<\/tpEmis>/)
    assert.match(queued.signed_xml,/<dhCont>[^<]+<\/dhCont><xJust>/)
    const qr=queued.signed_xml.match(/<qrCode>([^<]+)<\/qrCode>/)[1].split('?p=')[1].split('|')
    const pem='-----BEGIN CERTIFICATE-----\n'+queued.signed_xml.match(/<X509Certificate>([^<]+)/)[1]+'\n-----END CERTIFICATE-----'
    assert.equal(verify('RSA-SHA1',Buffer.from(qr.slice(0,-1).join('|')),pem,Buffer.from(qr.at(-1),'base64')),true)
    assert.equal(calls.filter(call=>call.operation==='emit').length,before)
    assert.match((await get(fiscal+'?aba=documentos&situacao=contingencia',aSession)).text,/Contingência · Aguardando autorização/)
    assert.match((await get(fiscal+'/visualizar/'+queued.id,aSession)).text,/NFC-e emitida em contingência e pendente de autorização/)
    const pdf=await get(fiscal+'/arquivo/'+queued.id+'/danfe',aSession)
    assert.equal(pdf.status,200,pdf.text.slice(0,300))
    assert.match(pdf.text,/^%PDF/)
    assert.equal((await submit(fiscal+'/reenviar/'+queued.id,{confirm_retry:'1'},aSession,fiscal)).status,409)
    assert.equal(calls.filter(call=>call.operation==='emit').length,before)
    assert.equal((await submit(fiscal+'/venda/'+invoice,buyer,aSession)).status,409)
    assert.equal((await one(db,'SELECT count(*) AS n FROM fiscal_documents WHERE cart_id=?',invoice)).n,0)
    svcActive=true
    const thruSvc=await submit(fiscal+'/venda/'+invoice,buyer,aSession)
    assert.equal(thruSvc.status,303,thruSvc.text)
    const viaSvc=await one(db,'SELECT * FROM fiscal_documents WHERE cart_id=?',invoice)
    assert.equal(viaSvc.status,'autorizado')
    assert.equal(viaSvc.sefaz_key[34],'6')
    assert.equal(calls.filter(call=>call.operation==='emit').at(-1).url,
      'https://hom.sefazvirtual.fazenda.gov.br/NFeAutorizacao4/NFeAutorizacao4.asmx')
    sefazDown=false
    rejectOffline=true
    assert.equal((await submit(fiscal+'/reenviar/'+queued.id,{confirm_retry:'1'},aSession,fiscal)).status,303)
    const rejected=await one(db,'SELECT * FROM fiscal_documents WHERE id=?',queued.id)
    assert.equal(rejected.status,'erro_autorizacao')
    assert.equal(rejected.authority_code,'806')
    assert.match((await get(fiscal+'?aba=documentos&situacao=rejeitadas',aSession)).text,/Código 806/)
    await run(db,'UPDATE fiscal_products SET profile=? WHERE company_id=? AND product_id=?',
      JSON.stringify({...sampleTax,informacoes_adicionais_item:'Complemento da ficha fiscal revisada'}),company,product)
    const rebuilt=await submit(fiscal+'/reconstruir/'+queued.id,{confirm_retry:'1'},aSession,fiscal)
    assert.equal(rebuilt.status,303,rebuilt.text)
    const now=await one(db,'SELECT * FROM fiscal_documents WHERE id=?',queued.id)
    assert.equal(now.status,'contingencia')
    assert.equal(now.sefaz_key,queued.sefaz_key)
    assert.equal(now.fiscal_emitted_at,queued.fiscal_emitted_at)
    assert.notEqual(now.digest,queued.digest)
    assert.match(now.signed_xml,/Complemento da ficha fiscal revisada/)
    assert.equal((await one(db,'SELECT authority_code FROM fiscal_xml_revisions WHERE document_id=?',queued.id)).authority_code,'806')
    rejectOffline=false
    assert.equal((await submit(fiscal+'/reenviar/'+queued.id,{confirm_retry:'1'},aSession,fiscal)).status,303)
    const authorized=await one(db,'SELECT status,access_key FROM fiscal_documents WHERE id=?',queued.id)
    assert.equal(authorized.status,'autorizado')
    assert.equal(authorized.access_key,queued.sefaz_key)
  } finally { sefazDown=false;svcActive=false;rejectOffline=false }
})

test('stock captures fiscal fields and the redesigned PDV handles barcode scans and cash change',async ()=>{
  const stock=b+'/estoque'
  const catalog=await get(stock+'/ncm?q=2309.10.00',bSession)
  assert.equal(catalog.status,200)
  assert.equal(JSON.parse(catalog.text).results[0].code,'23091000')
  assert.match(JSON.parse(catalog.text).results[0].description,/cães ou gatos/)
  assert.equal((await get(a+'/estoque/ncm?q=23091000',staffSession)).status,403)
  const barcode='7891234567895'
  const draft={action:'product',name:'Ração de teste',sku:'BETA-PDV',amount:'20,00',gtin:barcode,codigo_ncm:'2309.10.00'}
  assert.match((await get(stock,bSession)).text,/Consultar tabela oficial do Siscomex/)
  assert.equal((await submit(stock,{...draft,gtin:'7891234567890'},bSession)).status,400)
  assert.equal((await submit(stock,draft,bSession)).status,303)
  const product=await one(db,"SELECT id,company_id FROM products WHERE sku='BETA-PDV'")
  const edit=stock+'/produto/'+product.id
  assert.equal((await get(a+'/estoque/produto/'+product.id,aSession)).status,404)
  assert.match((await get(stock,bSession)).text,/Bloqueado no PDV/)
  assert.match((await get(stock+'?q=racao+de+teste',bSession)).text,/class="stock-item service-tone-rose"/)
  assert.match((await get(stock+'?q='+barcode,bSession)).text,/BETA-PDV/)
  assert.doesNotMatch((await get(stock+'?visao=servicos&q=BETA-PDV',bSession)).text,/class="stock-item service-tone-/)
  assert.equal((await submit(stock,{...draft,sku:'BETA-DUP',gtin:'0'+barcode},bSession)).status,409)
  assert.equal((await submit(stock,{action:'entry',product:product.id,quantity:1,operation:'w'.repeat(43)},bSession)).status,303)
  const blockedCart=(await submit(b+'/pdv/novo',{},bSession,b+'/pdv')).response.headers.get('location')
  const blockedList=JSON.parse((await get(b+'/pdv/produtos?q='+barcode,bSession)).text)
  assert.match(blockedList[0].fiscalIssue,/Complete NCM/)
  assert.equal((await submit(blockedCart,{action:'add',sku:barcode,quantity:1},bSession)).status,409)
  assert.equal((await submit(blockedCart,{action:'add',product:product.id,quantity:1},bSession)).status,409)
  assert.equal((await submit(edit,{...draft,cfop:'5102',unidade_comercial:'UN',icms_origem:'0',
    icms_situacao_tributaria:'102',pis_situacao_tributaria:'07',cofins_situacao_tributaria:'07'},bSession)).status,303)
  const profile=JSON.parse((await one(db,'SELECT profile FROM fiscal_products WHERE product_id=?',product.id)).profile)
  assert.equal(profile.codigo_ncm,'23091000')
  assert.equal(profile.cfop,'5102')
  assert.match((await get(stock,bSession)).text,/Completo/)
  await submit(stock,{action:'entry',product:product.id,quantity:4,operation:'z'.repeat(43)},bSession)
  const stocked=await get(stock+'?acao=entrada&produto='+product.id,bSession)
  assert.match(stocked.text,/id="form-entrada" open/)
  assert.match(stocked.text,/Entrada manual/)
  assert.doesNotMatch((await get(stock+'?baixo=1&q=BETA-PDV',bSession)).text,/class="stock-item service-tone-/)

  const list=await get(b+'/pdv/produtos?q='+barcode,bSession)
  assert.equal(JSON.parse(list.text)[0].id,product.id)
  assert.deepEqual(JSON.parse((await get(a+'/pdv/produtos?q='+barcode,aSession)).text),[])
  const cart=blockedCart
  assert.match((await get(cart,bSession)).text,/Lançar código/)
  const scan={action:'add',sku:barcode,quantity:1,operation:'a'.repeat(43)}
  assert.equal((await submit(cart,scan,bSession)).status,303)
  assert.equal((await submit(cart,scan,bSession)).status,303)
  assert.equal((await submit(cart,{...scan,sku:'0'+barcode,operation:'b'.repeat(43)},bSession)).status,303)
  const item=await one(db,'SELECT id,quantity FROM sales_cart_items WHERE product_id=?',product.id)
  assert.equal(item.quantity,2)
  assert.equal((await submit(cart,{action:'quantity',item:item.id,quantity:3},bSession)).status,303)
  assert.equal((await submit(cart,{action:'close',tender:'01',cash_received:'50,00'},bSession)).status,400)
  assert.equal((await submit(cart,{action:'close',tender:'01',cash_received:'100,00'},bSession)).status,303)
  assert.match((await get(cart,bSession)).text,/Troco<\/dt><dd>R\$\s40,00/)
  assert.equal((await one(db,'SELECT stock FROM products WHERE id=?',product.id)).stock,2)
})

test('the operation dashboard isolates its figures and routes a finished appointment through a service sale',async ()=>{
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date())
  const company=await one(db,"SELECT id FROM companies WHERE slug='alpha'")
  const appointment=await insertId(db,`INSERT INTO appointments(company_id,pet_id,service,professional,starts_at,status)
    VALUES (?,?,?,?,?,'Em atendimento')`,company.id,petId,'Consulta','Equipe de teste',today+'T08:07')
  const route=a+'/pdv/atendimento/'+appointment
  const legacy=await insertId(db,`INSERT INTO appointments(company_id,pet_id,service,professional,starts_at,status)
    VALUES (?,?,?,?,?,'Concluído')`,company.id,petId,'Consulta','Equipe de teste',today+'T08:08')
  const clinicStock=a+'/estoque'
  assert.equal((await submit(a+'/pdv/atendimento/'+legacy,{},staffSession,a+'/agenda')).status,409)
  assert.equal((await submit(route,{},staffSession,a+'/agenda')).status,409)
  assert.equal((await submit(a+'/agenda/'+appointment,{status:'Concluído'},staffSession,a+'/agenda')).status,303)
  const panel=await get(a,aSession)
  assert.match(panel.text,/Central de operação/)
  assert.match(panel.text,/Radar da operação/)
  const live=JSON.parse((await get(a+'/operacao/ao-vivo',aSession)).text)
  assert.ok(live.values.unbilled>=1)
  assert.ok(Object.hasOwn(live.values,'revenue'))
  const staff=JSON.parse((await get(a+'/operacao/ao-vivo',staffSession)).text)
  assert.ok(!Object.hasOwn(staff.values,'revenue'))
  assert.ok(!Object.hasOwn(staff.values,'pending'))
  assert.equal((await get(a+'/operacao/ao-vivo',tutorSession)).status,403)
  assert.match((await get(a+'/inteligencia',aSession)).text,/Histórico em formação/)
  assert.match((await get(a+'/agenda?cobrancas=1',aSession)).text,/08:07/)
  assert.doesNotMatch((await get(a+'/agenda?cobrancas=1',aSession)).text,/08:08/)
  const service={action:'product',name:'Consulta',sku:'CON-TESTE',amount:'85,00',item_type:'service'}
  assert.equal((await submit(clinicStock,{...service,codigo_ncm:'23091000'},aSession)).status,400)
  assert.equal((await submit(clinicStock,service,aSession)).status,303)
  const item=await one(db,"SELECT id FROM products WHERE sku='CON-TESTE'")
  const catalog=await get(a+'/pdv/produtos?tipo=service',staffSession)
  assert.deepEqual(JSON.parse(catalog.text).map(product=>product.id),[item.id])
  assert.equal((await submit(b+'/pdv/atendimento/'+appointment,{},bSession,b+'/agenda')).status,404)
  const opened=await submit(route,{},staffSession,a+'/agenda?cobrancas=1')
  assert.equal(opened.status,303)
  const cart=opened.response.headers.get('location')
  assert.match((await get(cart,staffSession)).text,/Lançar Consulta/)
  assert.equal((await submit(route,{},aSession,a+'/agenda')).status,409)
  assert.equal((await submit(cart,{action:'cancel'},staffSession)).status,303)
  assert.match((await get(cart,staffSession)).text,/Venda cancelada antes do pagamento/)
  assert.equal((await submit(cart,{action:'add',product:item.id,quantity:1},staffSession)).status,409)
  const resumed=await submit(route,{},staffSession,a+'/agenda?cobrancas=1')
  const fresh=resumed.response.headers.get('location')
  assert.ok(fresh&&fresh!==cart)
  const goods=await one(db,"SELECT id FROM products WHERE sku='P002'")
  assert.equal((await submit(fresh,{action:'add',product:goods.id,quantity:1},staffSession)).status,303)
  assert.equal((await submit(fresh,{action:'close',tender:'01'},staffSession)).status,409)
  assert.equal((await submit(fresh,{action:'add',product:item.id,quantity:1},staffSession)).status,303)
  assert.equal((await submit(fresh,{action:'close',tender:'01'},staffSession)).status,303)
  const id=Number(fresh.split('/').at(-1))
  assert.equal((await one(db,'SELECT amount FROM sales_carts WHERE id=?',id)).amount,11600)
  assert.equal((await one(db,'SELECT count(*) AS total FROM stock_movements WHERE product_id=?',item.id)).total,0)
  assert.equal((await one(db,'SELECT stock FROM products WHERE id=?',item.id)).stock,0)
  assert.equal((await one(db,'SELECT stock FROM products WHERE id=?',goods.id)).stock,1)
  assert.equal((await submit(route,{},staffSession,a+'/agenda')).response.headers.get('location'),fresh)
  assert.doesNotMatch((await get(a+'/agenda?cobrancas=1',aSession)).text,/08:07/)
  const fiscal=await get(a+'/fiscal/venda/'+id,aSession)
  assert.match(fiscal.text,/Esta venda contém serviços/)
  assert.doesNotMatch(fiscal.text,/Transmitir documento/)
  assert.equal((await submit(a+'/fiscal/venda/'+id,{model:'nfce',environment:'homologacao'},aSession)).status,409)
})

test('stock NF-e verifies the tenant and official XML, and receives authenticated items exactly once',async()=>{
  const notes=a+'/estoque/notas'
  const cnpj='11444777000161', unrelated='12345678000195'
  const makeInvoice=(sequence,recipient=cnpj)=>{
    const number=String(sequence).padStart(9,'0')
    const stem='352612'+unrelated+'55'+'001'+number+'1'+'41234567'
    const sum=[...stem].reverse().reduce((total,n,i)=>total+Number(n)*(2+i%8),0)
    const check=11-sum%11
    const key=stem+(check>=10?0:check)
    const xml=`<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${key}"><ide>
      <cUF>35</cUF><natOp>Venda de mercadoria</natOp><mod>55</mod><serie>1</serie><nNF>${sequence}</nNF>
      <dhEmi>2026-12-07T19:24:00-03:00</dhEmi><tpAmb>1</tpAmb></ide>
      <emit><CNPJ>${unrelated}</CNPJ><xNome>Fornecedor de teste</xNome></emit><dest><CNPJ>${recipient}</CNPJ></dest>
      <det nItem="1"><prod><cProd>FORN-A</cProd><cEAN>SEM GTIN</cEAN><xProd>Ração &amp; Pet</xProd><NCM>23091000</NCM>
      <CFOP>5102</CFOP><uCom>UN</uCom><qCom>3.0000</qCom></prod></det>
      <det nItem="2"><prod><cProd>FORN-B</cProd><cEAN>SEM GTIN</cEAN><xProd>Fardo de teste</xProd><NCM>23091000</NCM>
      <CFOP>5102</CFOP><uCom>CX</uCom><qCom>1.5000</qCom></prod></det>
      <total><ICMSTot><vNF>39.80</vNF></ICMSTot></total></infNFe></NFe>
      <protNFe><infProt><tpAmb>1</tpAmb><chNFe>${key}</chNFe><nProt>135261234567891</nProt>
      <digVal>abcd</digVal><cStat>100</cStat></infProt></protNFe></nfeProc>`
    return {key,xml}
  }
  const upload=xml=>({source:'xml',xml:Buffer.from(xml).toString('base64')})
  const {id:companyId}=await one(db,"SELECT id FROM companies WHERE slug='alpha'")
  const {id:productId,stock,sku}=await one(db,"SELECT id,stock,sku FROM products WHERE company_id=? AND sku='P002'",companyId)
  assert.match((await get(a+'/estoque',aSession)).text,/Entradas por NF-e/)
  assert.equal((await get(notes,staffSession)).status,403)
  assert.equal((await submit(notes+'/validar',{source:'key',access_key:'1'.repeat(44)},aSession,notes)).status,400)
  assert.equal((await submit(notes+'/validar',upload(makeInvoice(81,unrelated).xml),aSession,notes)).status,409)
  assert.equal(distributionRequests.length,0)
  const first=makeInvoice(82)
  returnedInvoice=makeInvoice(82,unrelated).xml
  assert.equal((await submit(notes+'/validar',{source:'key',access_key:first.key},aSession,notes)).status,409)
  returnedInvoice=first.xml
  assert.equal((await submit(notes+'/validar',upload(first.xml.replace('3.0000','4.0000')),aSession,notes)).status,409)
  const check=await submit(notes+'/validar',upload(first.xml),aSession,notes)
  assert.equal(check.status,303,check.text)
  const path=check.response.headers.get('location')
  assert.equal((await get(path.replace(a,b),bSession)).status,404)
  assert.equal((await get(path+'/xml',aSession)).status,404)
  const review=await get(path,aSession)
  assert.match(review.text,/Ração &amp; Pet/)
  assert.match(review.text,/1,5 CX na NF-e/)
  assert.equal((await one(db,'SELECT stock FROM products WHERE id=?',productId)).stock,stock)
  const verified_at=review.text.match(/name="verified_at" value="(\d+)"/)[1]
  const csrf=review.text.match(/name="csrf" value="([^"]+)"/)[1]
  const approval={csrf,verified_at,confirm_receipt:'1',sku_1:sku,units_1:'3',sku_2:sku,units_2:'12'}
  assert.equal((await post(path+'/confirmar',{...approval,units_2:'1.5'},aSession)).status,400)
  assert.equal((await one(db,'SELECT stock FROM products WHERE id=?',productId)).stock,stock)
  const confirms=await Promise.all([post(path+'/confirmar',approval,aSession),post(path+'/confirmar',approval,aSession)])
  confirms.forEach(result=>assert.equal(result.status,303,result.text))
  assert.equal((await one(db,'SELECT stock FROM products WHERE id=?',productId)).stock,stock+15)
  assert.equal((await one(db,"SELECT count(*) AS count FROM stock_movements WHERE company_id=? AND description LIKE 'Entrada por NF-e 82%'",companyId)).count,1)
  assert.equal((await get(path+'/xml',aSession)).text,first.xml)
  assert.equal((await get(path.replace(a,b)+'/xml',bSession)).status,404)
  assert.equal((await submit(notes+'/validar',{source:'key',access_key:first.key},aSession,notes)).response.headers.get('location'),path)
  const second=makeInvoice(83)
  returnedInvoice=second.xml
  const keyCheck=await submit(notes+'/validar',{source:'key',access_key:second.key},aSession,notes)
  assert.equal(keyCheck.status,303,keyCheck.text)
  assert.equal((await one(db,'SELECT source FROM stock_invoice_receipts WHERE access_key=?',second.key)).source,'key')
  assert.equal(distributionRequests.at(-1).cnpj,cnpj)
})

test('tax lookup uses tenant product profiles, exact public barcodes and official classification candidates',async ()=>{
  const url=(root,kind,q,external=true)=>root+'/estoque/consulta-fiscal?'+new URLSearchParams({tipo:kind,q,publico:external?'1':'0'})
  const barcode='7891234567895'
  const catalog=await get(url(b,'barcode',barcode),bSession)
  assert.equal(catalog.status,200,catalog.text)
  const exact=JSON.parse(catalog.text)
  assert.equal(exact.matches[0].sku,'BETA-PDV')
  assert.equal(exact.matches[0].fiscal.cfop,'5102')
  assert.equal(exact.publicState,'skipped')
  const alternative=await get(url(b,'name','racao de TESTE'),bSession)
  assert.equal(alternative.status,200,alternative.text)
  assert.equal(JSON.parse(alternative.text).matches[0].fiscal.codigo_ncm,'23091000')
  assert.equal(productLookups.length,0)
  assert.deepEqual(JSON.parse((await get(url(a,'barcode',barcode,false),aSession)).text).matches,[])
  assert.equal((await get(url(a,'name','Raçao para cães'),staffSession)).status,403)
  assert.equal((await get(url(a,'barcode','7891234567890'),aSession)).status,400)
  const publicBar=JSON.parse((await get(url(a,'barcode','3182550704625'),aSession)).text)
  assert.equal(publicBar.publicItems[0].gtin,'3182550704625')
  assert.equal(publicBar.publicItems[0].classifications[0].code,'23091000')
  assert.equal(publicBar.publicItems[0].classifications[0].cest[0].code,'2200100')
  assert.equal(publicBar.publicItems[0].fiscal,undefined)
  const publicName=JSON.parse((await get(url(a,'name','Royal Canin Indoor'),aSession)).text)
  assert.equal(publicName.publicItems[0].source,'Open Pet Food Facts')
  assert.equal(publicName.publicItems[0].classifications[0].code,'23091000')
  assert.equal(productLookups[0].kind,'barcode')
  assert.equal(productLookups[1].kind,'name')
  const publicCest=JSON.parse((await get(url(a,'ncm','2309.10.00'),aSession)).text)
  assert.ok(publicCest.cest.some(item=>item.code==='2200100'))
  const ncm=JSON.parse((await get(a+'/estoque/ncm?q=23040010',aSession)).text)
  assert.match(ncm.results[0].description,/pellets/)
  assert.doesNotMatch(ncm.results[0].description,/<\/?i>/)
  const editor=await get(b+'/fiscal/produto/'+exact.matches[0].id,bSession)
  assert.match(editor.text,/data-product-lookup/)
  assert.match(editor.text,/data-cest-url/)
  assert.match(editor.text,/<select name="icms_cst"/)
  assert.match(editor.text,/<select name="icms_csosn"[^>]*>.*?value="102" selected/)
  assert.match(editor.text,/name="ibs_cbs_classificacao_tributaria"/)
})

test('cash closing is separately authorized, reconciles cash and locks the operator terminal',async ()=>{
  const company=(await one(db,"SELECT id FROM companies WHERE slug='alpha'")).id
  const operator=(await one(db,"SELECT id FROM users WHERE email='staff@example.test'")).id
  const drawer=await one(db,'SELECT * FROM cash_registers WHERE company_id=? AND operator_id=? AND closed_at IS NULL',company,operator)
  const cash=a+'/pdv/caixa'
  const close=cash+'/'+drawer.id+'/fechar'
  const counted={counted_cash:'293,00'}
  assert.equal((await submit(close,counted,staffSession,cash)).status,403)
  assert.equal((await submit(b+'/pdv/caixa/'+drawer.id+'/fechar',counted,bSession,b+'/pdv/caixa')).status,404)
  const pending=await submit(a+'/pdv/novo',{},staffSession,a+'/pdv')
  assert.equal(pending.status,303)
  assert.equal((await submit(close,counted,aSession,cash)).status,409)
  const cart=pending.response.headers.get('location')
  assert.equal((await submit(cart,{action:'cancel'},staffSession)).status,303)
  assert.equal((await submit(a+'/equipe/caixa',{member:operator,close_allowed:'1'},aSession,a+'/equipe')).status,303)
  assert.equal((await submit(close,counted,staffSession,cash)).status,303)
  assert.equal((await submit(close,counted,staffSession,cash)).status,303)
  const result=await one(db,'SELECT * FROM cash_registers WHERE id=?',drawer.id)
  assert.equal(result.expected_cash,29290)
  assert.equal(result.counted_cash,29300)
  assert.equal(result.closed_by,operator)
  assert.match((await get(cash,staffSession)).text,/0,10/)
  assert.equal((await get(a+'/pdv/produtos',staffSession)).status,409)
  assert.equal((await submit(a+'/pdv',{product:1,quantity:1,payment:'Dinheiro',operation:'k'.repeat(43)},staffSession,cash)).status,409)
  assert.equal((await get(a+'/pdv/carrinho/'+cartForFiscal,staffSession)).status,200)
  assert.equal((await submit(cash+'/abrir',{opening_cash:'20,00'},staffSession,cash)).status,403)
  assert.equal((await submit(cash+'/abrir',{operator,opening_cash:'20,00'},aSession,cash)).status,303)
  const opened=await one(db,'SELECT * FROM cash_registers WHERE company_id=? AND operator_id=? AND closed_at IS NULL',company,operator)
  assert.equal(opened.opening_cash,2000)
  assert.equal((await get(a+'/pdv/produtos',staffSession)).status,200)
})

const nextOp=()=>randomBytes(32).toString('base64url')
const act=(path,values,cookie,formPath,operation=nextOp())=>submit(path,{...values,operation},cookie,formPath)
const futureDay=offset=>new Date(Date.now()+offset*86400000).toISOString().slice(0,10)
let carePet

test('care keeps private notes private and enforces clinical scope, bed occupancy and vaccination history',async ()=>{
  const company=(await one(db,"SELECT id FROM companies WHERE slug='alpha'")).id
  const vet=cookieOf(await post('/login',{email:'vet@example.test',password:pass}))
  assert.equal((await submit(a+'/pacientes',{name:'Avelã',species:'Canina',client:clientId},aSession)).status,303)
  carePet=(await one(db,"SELECT id FROM pets WHERE company_id=? AND name='Avelã'",company)).id
  const care=a+'/cuidados'
  const patient=care+'/paciente/'+carePet
  const portal=a+'/meus-animais/'+carePet
  const dose={name:'Antirrábica',manufacturer:'Fabricante de teste',batch:'L1',applied_on:'2025-06-01',expires_on:'2027-12-01',due_on:'2025-12-01'}
  assert.equal((await act(patient+'/vacina',dose,staffSession,patient)).status,403)
  assert.equal((await act(patient+'/vacina',dose,vet,patient)).status,303)
  assert.match((await get(care,vet)).text,/Antirrábica/)
  assert.doesNotMatch((await get(care,staffSession)).text,/Antirrábica/)
  assert.equal((await act(patient+'/vacina',{...dose,batch:'L2',applied_on:'2025-12-12',due_on:futureDay(90)},vet,patient)).status,303)
  assert.doesNotMatch((await get(care,vet)).text,/Antirrábica/)
  assert.equal((await act(patient+'/pesagem',{weight:'4,250',measured_on:'2025-12-12'},staffSession,patient)).status,303)
  const publicPatient=await get(portal,tutorSession)
  assert.match(publicPatient.text,/Antirrábica/)
  assert.match(publicPatient.text,/4,25 kg/)
  assert.equal((await get(b+'/cuidados/paciente/'+carePet,bSession)).status,404)

  const groomer=await activate(claimOf(await submit(a+'/equipe',{name:'Tosa',email:'groomer@example.test',role:'grooming'},aSession)))
  const boarder=await activate(claimOf(await submit(a+'/equipe',{name:'Hotel',email:'boarder@example.test',role:'boarding'},aSession)))
  const grooming=await act(care+'/abrir',{kind:'grooming',pet:carePet,title:'Higiene da Avelã',internal_note:'ANOTACAO INTERNA AVALIACAO'},groomer,care+'?area=grooming')
  assert.equal(grooming.status,303)
  const groomingPath=grooming.response.headers.get('location').split('?')[0]
  assert.equal((await act(groomingPath+'/avancar',{stage:'3'},groomer,groomingPath)).status,400)
  assert.equal((await act(groomingPath+'/avancar',{stage:'1',shared_note:'Avelã já entrou em banho.'},groomer,groomingPath)).status,303)
  assert.match((await get(care+'?area=grooming&etapa=1',groomer)).text,/Higiene da Avelã/)
  assert.doesNotMatch((await get(care+'?area=grooming&etapa=0',groomer)).text,/Higiene da Avelã/)
  assert.match((await get(groomingPath,groomer)).text,/Voltar ao painel/)
  assert.match((await get(portal,tutorSession)).text,/Avelã já entrou em banho/)
  assert.doesNotMatch((await get(portal,tutorSession)).text,/ANOTACAO INTERNA AVALIACAO/)
  assert.equal((await get(groomingPath,tutorSession)).status,403)

  const boarding=care+'?area=boarding'
  assert.equal((await act(care+'/espacos',{kind:'boarding',name:'Jardim A'},boarder,boarding)).status,403)
  assert.equal((await act(care+'/espacos',{kind:'boarding',name:'Jardim A'},aSession,boarding)).status,303)
  const slot=(await one(db,"SELECT id FROM care_spaces WHERE company_id=? AND name='Jardim A'",company)).id
  assert.match((await get(boarding+'&vaga='+slot,boarder)).text,/value="\d+" selected>Jardim A/)
  const stay=await act(care+'/abrir',{kind:'boarding',pet:carePet,space:slot,title:'Estadia na creche'},boarder,boarding)
  assert.equal(stay.status,303)
  const stayPath=stay.response.headers.get('location').split('?')[0]
  assert.match((await get(boarding,boarder)).text,/service-space-ocupada/)
  assert.equal((await act(stayPath+'/avancar',{stage:'1'},boarder,stayPath)).status,303)
  assert.equal((await act(stayPath+'/avancar',{stage:'2'},boarder,stayPath)).status,303)
  assert.match((await get(boarding,boarder)).text,/service-space-livre/)

  assert.equal((await act(care+'/espacos',{kind:'hospital',name:'Leito A'},aSession,care+'?area=hospital')).status,303)
  const space=(await one(db,"SELECT id FROM care_spaces WHERE company_id=? AND name='Leito A'",company)).id
  const admit={kind:'hospital',pet:carePet,space,title:'Observação'}
  assert.equal((await act(care+'/abrir',admit,staffSession,patient)).status,403)
  const opened=await act(care+'/abrir',admit,vet,care+'?area=hospital')
  assert.equal(opened.status,303)
  const casePath=opened.response.headers.get('location').split('?')[0]
  assert.equal((await get(casePath,aSession)).status,403)
  assert.doesNotMatch((await get(care+'?area=hospital',aSession)).text,/Avelã/)
  assert.equal((await act(care+'/espacos/'+space,{},aSession,care+'?area=hospital')).status,409)
  assert.equal((await act(care+'/abrir',admit,vet,care)).status,409)
  assert.equal((await act(casePath+'/avancar',{stage:'1',shared_note:'Em observação, com boletim disponível.'},vet,casePath)).status,303)
  assert.equal((await act(casePath+'/avancar',{stage:'2',shared_note:'A equipe autorizou a alta.'},vet,casePath)).status,303)
  assert.match((await get(portal,tutorSession)).text,/A equipe autorizou a alta/)
  assert.equal((await act(care+'/espacos/'+space,{},aSession,care+'?area=hospital')).status,303)

  const lab=await act(care+'/abrir',{kind:'lab',pet:carePet,title:'Hemograma',internal_note:'Detalhe clínico restrito'},vet,care+'?area=lab')
  assert.equal(lab.status,303)
  const labPath=lab.response.headers.get('location').split('?')[0]
  assert.doesNotMatch((await get(portal,tutorSession)).text,/Hemograma|Detalhe clínico/)
  assert.equal((await act(labPath+'/anotar',{shared_note:'Publicação sem validação'},vet,labPath)).status,400)
  for (const stage of [1,2,3]) assert.equal((await act(labPath+'/avancar',{stage:String(stage)},vet,labPath)).status,303)
  assert.equal((await act(labPath+'/avancar',{stage:'4'},vet,labPath)).status,400)
  assert.equal((await act(labPath+'/avancar',{stage:'4',shared_note:'Resultado validado e disponível para revisão.'},vet,labPath)).status,303)
  assert.match((await get(portal,tutorSession)).text,/Resultado validado/)
  assert.doesNotMatch((await get(portal,tutorSession)).text,/Detalhe clínico/)
})

test('tutor requests a real appointment and staff confirmation shares the same scheduling conflict controls',async ()=>{
  const root=a+'/solicitacoes'
  const day=futureDay(35)
  const form={pet:carePet,service:'Retorno',starts_at:day+'T10:00',note:'Prefiro pela manhã.'}
  const anonymous=await get(root)
  const loginPath=anonymous.response.headers.get('location')
  assert.match(loginPath,/\/login\?continuar=/)
  const signed=await post(loginPath,{email:'delta@example.test',password:pass})
  assert.equal(signed.response.headers.get('location'),root)
  assert.equal((await act(root,form,tutorSession,root)).status,303)
  assert.equal((await act(root,form,tutorSession,root)).status,409)
  const booking=await one(db,"SELECT id FROM booking_requests WHERE pet_id=? AND status='pending'",carePet)
  assert.ok(booking)
  assert.equal((await one(db,'SELECT COUNT(*) AS total FROM appointments WHERE pet_id=?',carePet)).total,0)
  assert.equal((await act(root+'/'+booking.id+'/confirmar',{professional:'Dra. Lua',starts_at:form.starts_at},tutorSession,root)).status,403)
  assert.equal((await submit(a+'/agenda',{pet:petId,service:'Consulta',starts_at:form.starts_at,professional:'Dra. Lua'},staffSession)).status,303)
  const stale={professional:'DRA. LUA',starts_at:form.starts_at}
  assert.equal((await act(root+'/'+booking.id+'/confirmar',stale,staffSession,root)).status,409)
  const confirmed={...stale,starts_at:day+'T11:00'}
  assert.equal((await act(root+'/'+booking.id+'/confirmar',confirmed,staffSession,root)).status,303)
  const visible=(await get(root,tutorSession)).text
  assert.match(visible,/Confirmado/)
  assert.match(visible,/11:00/)
  assert.match((await get(a+'/agenda?dia='+day+'&visao=semana',staffSession)).text,/Avelã/)
  assert.match((await get(a+'/agenda?dia='+day+'&visao=mes',staffSession)).text,/Avelã/)
})

test('financial titles settle once and affect the existing cash flow only after payment',async ()=>{
  const root=a+'/financeiro/contas'
  const company=(await one(db,"SELECT id FROM companies WHERE slug='alpha'")).id
  const form={direction:'payable',description:'Fatura de material de teste',category:'Fornecedor',amount:'21,90',due_on:'2025-12-01'}
  assert.equal((await get(root,staffSession)).status,403)
  assert.equal((await act(root,form,aSession,root)).status,303)
  assert.match((await get(root+'?estado=vencido',aSession)).text,/Contas a pagar e receber/)
  assert.match((await get(root+'?estado=late',aSession)).text,/Fatura de material de teste/)
  const item=await one(db,'SELECT id FROM financial_titles WHERE company_id=? AND description=?',company,form.description)
  assert.equal((await one(db,'SELECT COUNT(*) AS total FROM cash_movements WHERE company_id=? AND description=?',company,'Baixa · '+form.description)).total,0)
  const settle=root+'/'+item.id+'/liquidar'
  const operation=nextOp()
  const results=await Promise.all([act(settle,{payment:'Pix'},aSession,root,operation),act(settle,{payment:'Pix'},aSession,root,operation)])
  assert.equal(results[0].status,303)
  assert.equal(results[1].status,303)
  assert.equal((await act(settle,{payment:'Pix'},aSession,root)).status,409)
  assert.equal((await one(db,'SELECT amount FROM cash_movements WHERE company_id=? AND description=?',company,'Baixa · '+form.description)).amount,-2190)
  assert.match((await get(a+'/financeiro',aSession)).text,/Fatura de material de teste/)
})

test('public catalogue opt-in and pickup requests flow through the authorized PDV to delivery',async ()=>{
  const company=(await one(db,"SELECT id FROM companies WHERE slug='alpha'")).id
  const orders=a+'/pedidos'
  const portal=a+'/compras'
  const review='/admin/alpha'
  assert.equal((await submit(a+'/marca',{color:'#6246cb',headline:'Pet shop da Alpha'},aSession)).status,303)
  assert.equal((await submit(a+'/enviar',{},aSession,a+'/marca')).status,303)
  const revision=(await one(db,'SELECT submitted_at FROM companies WHERE id=?',company)).submitted_at
  assert.equal((await submit(review+'/publicar',{revision},adminSession,review)).status,303)
  assert.equal((await get('/site/alpha/loja')).status,404)
  const productId=await insertId(db,`INSERT INTO products(company_id,name,sku,price,stock,created_at) VALUES (?,?,?,?,?,?)`,
    company,'Biscoito de retirada','RETIRADA-1',2990,6,Date.now())
  await run(db,'INSERT INTO fiscal_products VALUES (?,?,?)',company,productId,JSON.stringify(sampleTax))
  assert.equal((await act(orders+'/catalogo/'+productId,{description:'<svg>Item público',published:'1'},staffSession,orders)).status,403)
  assert.equal((await act(orders+'/catalogo/'+productId,{description:'<svg>Item público',published:'1'},aSession,orders)).status,303)
  const catalog=await get('/site/alpha/loja')
  assert.equal(catalog.status,200)
  assert.match(catalog.text,/Biscoito de retirada/)
  assert.match(catalog.text,/&lt;svg&gt;Item público/)
  assert.doesNotMatch(catalog.text,/RETIRADA-1/)
  assert.equal((await act(portal,{product:productId,quantity:'2'},tutorSession,portal)).status,303)
  const order=await one(db,'SELECT id FROM store_orders WHERE company_id=? AND product_id=?',company,productId)
  assert.equal((await one(db,'SELECT stock FROM products WHERE id=?',productId)).stock,6)
  const charge=orders+'/'+order.id+'/cobrar'
  const paid=await act(charge,{},staffSession,orders)
  assert.equal(paid.status,303)
  const cart=paid.response.headers.get('location')
  assert.match((await get(cart,staffSession)).text,/Retirada no estabelecimento/)
  assert.equal((await act(orders+'/'+order.id+'/entregar',{},staffSession,orders)).status,409)
  assert.equal((await submit(cart,{action:'add',product:productId,quantity:'1'},staffSession)).status,409)
  assert.equal((await submit(cart,{action:'cancel'},staffSession)).status,303)
  assert.equal((await one(db,'SELECT cart_id FROM store_orders WHERE id=?',order.id)).cart_id,null)
  const fresh=(await act(charge,{},staffSession,orders)).response.headers.get('location')
  assert.notEqual(fresh,cart)
  assert.equal((await submit(fresh,{action:'close',tender:'17'},staffSession)).status,303)
  assert.equal((await one(db,'SELECT stock FROM products WHERE id=?',productId)).stock,4)
  assert.match((await get(portal,tutorSession)).text,/aguardando retirada/)
  assert.equal((await act(orders+'/'+order.id+'/entregar',{},staffSession,orders)).status,303)
  assert.match((await get(portal,tutorSession)).text,/Retirado/)
})

function veterinaryTime(offsetMinutes) {
  return new Date(Date.now()+(offsetMinutes-180)*60000).toISOString().slice(0,16)
}

test('veterinary patient view links consultation, private alerts, vitals, vaccination and medication administration',async ()=>{
  const vet=cookieOf(await post('/login',{email:'vet@example.test',password:pass}))
  const company=(await one(db,"SELECT id FROM companies WHERE slug='alpha'")).id
  const consult=(await one(db,'SELECT id FROM appointments WHERE company_id=? AND pet_id=? ORDER BY id DESC LIMIT 1',company,carePet)).id
  const root=a+'/veterinaria'
  const patient=root+'/paciente/'+carePet
  const context=patient+'?consulta='+consult
  assert.equal((await get(root,staffSession)).status,403)
  assert.equal((await get(root,tutorSession)).status,403)
  assert.equal((await get(root+'/contagem',aSession)).status,403)
  assert.equal((await get(b+'/veterinaria/paciente/'+carePet,vet)).status,404)
  const search=await get(root+'?q=Avel%C3%A3',vet)
  assert.match(search.text,/Avelã/)
  assert.match(search.text,/Horários de medicação/)
  const initial=(await get(context,vet)).text
  assert.match(initial,/<section class="vet-patient-panel" id="evolucao"/)
  assert.match(initial,/href="[^"\n]+\/carteira">.*Carteira de vacinação/)
  for (const tab of ['alertas','medicacoes','evolucao','anamnese','vacinas','prontuarios']) {
    const html=(await get(context+'&aba='+tab,vet)).text
    assert.deepEqual([...html.matchAll(/class="vet-patient-panel" id="([a-z]+)"/g)].map(match=>match[1]),[tab])
    assert.match(html,new RegExp('href="[^"\\n]*consulta='+consult+'&amp;aba='+tab+'#abas-ficha" aria-current="page"'))
    assert.equal(html.includes('Antirrábica'),tab==='vacinas')
  }

  const card=a+'/prontuario/'+carePet
  const newRecord=await submit(card,{complaint:'Reavaliação vinculada à consulta',appointment:consult},vet,card+'?consulta='+consult)
  assert.equal(newRecord.status,303)
  const reference=(await one(db,'SELECT appointment_id FROM clinical_record_contexts WHERE company_id=? AND pet_id=?',company,carePet))
  assert.equal(reference.appointment_id,consult)
  assert.match((await get(newRecord.response.headers.get('location'),vet)).text,/Consulta · Retorno/)
  const invalidConsult=(await one(db,'SELECT id FROM appointments WHERE company_id=? AND pet_id<>? LIMIT 1',company,carePet)).id
  assert.equal((await get(patient+'?consulta='+invalidConsult,vet)).status,404)

  const notes={kind:'allergy',title:'Reação a componente fictício',details:'Registro clínico interno da Avelã',appointment:consult}
  assert.equal((await act(patient+'/alerta',notes,staffSession,a+'/agenda')).status,403)
  const alertSaved=await act(patient+'/alerta',notes,vet,context+'&aba=alertas')
  assert.equal(alertSaved.response.headers.get('location'),context+'&aba=alertas&salvo#abas-ficha')
  const alert=(await one(db,'SELECT id FROM clinical_flags WHERE company_id=? AND pet_id=?',company,carePet)).id
  assert.match((await get(patient+'?aba=alertas',vet)).text,/Reação a componente fictício/)
  assert.doesNotMatch((await get(a+'/meus-animais/'+carePet,tutorSession)).text,/Registro clínico interno/)
  assert.equal((await act(patient+'/alerta/'+alert+'/encerrar',{reason:'Registro revisto pelo veterinário.'},vet,patient)).status,303)
  assert.match((await get(patient+'?aba=alertas',vet)).text,/Alertas encerrados/)
  const observation={observed_at:veterinaryTime(-1),appointment:consult,temperature:'38,4',heart_rate:'100',respiratory_rate:'20',
    systolic:'123',diastolic:'76',oxygen:'99',pain:'2',weight:'4,5',notes:'Medições do dia na consulta.'}
  assert.equal((await act(patient+'/evolucao',{...observation,diastolic:'150'},vet,context)).status,400)
  assert.equal((await act(patient+'/evolucao',observation,vet,context)).response.headers.get('location'),context+'&aba=evolucao&salvo#abas-ficha')
  const measurement=await one(db,'SELECT * FROM clinical_observations WHERE company_id=? AND pet_id=?',company,carePet)
  assert.equal(measurement.temp_tenths,384)
  assert.equal(measurement.appointment_id,consult)
  assert.equal(measurement.weight_grams,4500)
  assert.match((await get(patient,vet)).text,/123\/76 mmHg/)
  assert.match((await get(a+'/cuidados/paciente/'+carePet,staffSession)).text,/4,5 kg/)

  const ordered={appointment:consult,setting:'clinic',category:'dewormer',name:'Produto fictício de teste',dose:'Dose preenchida para teste',
    route:'oral',instructions:'Anotação fictícia do veterinário',schedule:'interval',first_at:veterinaryTime(-15),hours:'1',count:'2'}
  assert.equal((await act(patient+'/prescricao',ordered,staffSession,a+'/agenda')).status,403)
  assert.equal((await act(patient+'/prescricao',{...ordered,appointment:invalidConsult},vet,context)).status,404)
  const createToken=nextOp()
  await Promise.all([act(patient+'/prescricao',ordered,vet,context,createToken),act(patient+'/prescricao',ordered,vet,context,createToken)])
  const plans=await all(db,'SELECT * FROM medication_plans WHERE company_id=? AND pet_id=?',company,carePet)
  assert.equal(plans.length,1)
  const plan=plans[0]
  assert.equal(plan.category,'dewormer')
  const slots=await all(db,'SELECT id,scheduled_at FROM medication_slots WHERE company_id=? AND plan_id=? ORDER BY scheduled_at',company,plan.id)
  assert.equal(slots.length,2)
  assert.equal(slots[1].scheduled_at-slots[0].scheduled_at,3600000)

  const summary=JSON.parse((await get(root+'/contagem',vet)).text)
  assert.deepEqual(summary,{late:1,soon:1,upcoming:1})
  assert.match((await get(root+'/alertas',vet)).text,/Produto fictício de teste/)
  assert.match((await get(patient+'?aba=medicacoes',vet)).text,/Vermífugo/)
  const planPath=patient+'/medicacao/'+plan.id
  const dosePath=planPath+'/dose/'+slots[0].id
  assert.equal((await get(planPath+'?dose='+slots[0].id,vet)).status,200)
  assert.equal((await act(dosePath,{outcome:'given',occurred_at:veterinaryTime(10)},vet,planPath)).status,400)
  const given={outcome:'given',occurred_at:veterinaryTime(-3),notes:'Administração clínica registrada.'}
  const results=await Promise.all([act(dosePath,given,vet,planPath),act(dosePath,given,vet,planPath)])
  assert.deepEqual(results.map(r=>r.status).sort(),[303,409])
  assert.equal((await one(db,'SELECT COUNT(*) AS total FROM medication_outcomes WHERE company_id=? AND slot_id=?',company,slots[0].id)).total,1)
  const omitted=planPath+'/dose/'+slots[1].id
  assert.equal((await act(omitted,{outcome:'omitted',occurred_at:veterinaryTime(-1)},vet,planPath)).status,400)
  assert.equal((await act(omitted,{outcome:'omitted',occurred_at:veterinaryTime(-1),notes:'Horário encerrado por decisão do veterinário.'},vet,planPath)).status,303)
  assert.deepEqual(JSON.parse((await get(root+'/contagem',vet)).text),{late:0,soon:0,upcoming:0})
  assert.match((await get(planPath+'?dose='+slots[1].id,vet)).text,/Não administrada/)
  assert.doesNotMatch((await get(a+'/meus-animais/'+carePet,tutorSession)).text,/Produto fictício/)
})

test('hospital doses stay scoped to the active stay and require a decision before discharge',async ()=>{
  const vet=cookieOf(await post('/login',{email:'vet@example.test',password:pass}))
  const company=(await one(db,"SELECT id FROM companies WHERE slug='alpha'")).id
  const care=a+'/cuidados'
  const patient=a+'/veterinaria/paciente/'+carePet
  const space=(await one(db,"SELECT id FROM care_spaces WHERE name='Leito A' AND company_id=?",company)).id
  assert.equal((await act(care+'/espacos/'+space,{},aSession,care+'?area=hospital')).status,303)
  const admission=await act(care+'/abrir',{kind:'hospital',pet:carePet,space,title:'Internação para acompanhamento'},vet,care+'?area=hospital')
  assert.equal(admission.status,303)
  const casePath=admission.response.headers.get('location').split('?')[0]
  const hospitalId=casePath.split('/').at(-1)
  const context=patient+'?internacao='+hospitalId
  assert.match((await get(casePath,vet)).text,/Central veterinária/)
  assert.match((await get(context,vet)).text,/Internação ativa/)
  const time=veterinaryTime(120)
  const order={hospital:hospitalId,category:'antitoxic',setting:'hospital',name:'Antitóxico fictício de teste',dose:'Dose preenchida para teste',
    route:'oral',schedule:'specific',times:time+'\n'+veterinaryTime(240)}
  assert.equal((await act(patient+'/prescricao',{...order,times:time+'\n'+time},vet,context)).status,400)
  assert.equal((await act(patient+'/prescricao',{...order,hospital:''},vet,context)).status,400)
  assert.equal((await act(patient+'/prescricao',order,vet,context)).status,303)
  const plan=await one(db,'SELECT id FROM medication_plans WHERE company_id=? AND hospital_id=?',company,Number(hospitalId))
  const path=patient+'/medicacao/'+plan.id
  assert.match((await get(context+'&aba=medicacoes',vet)).text,/Antitóxico/)
  assert.equal((await act(casePath+'/avancar',{stage:'1'},vet,casePath)).status,303)
  assert.equal((await act(casePath+'/avancar',{stage:'2'},vet,casePath)).status,409)
  assert.equal((await act(casePath+'/cancelar',{internal_note:'Motivo registrado'},vet,casePath)).status,409)
  assert.equal((await act(path+'/suspender',{reason:'Programação conciliada antes da alta.'},vet,path)).status,303)
  assert.match((await get(path,vet)).text,/Suspensa/)
  assert.equal((await act(casePath+'/avancar',{stage:'2'},vet,casePath)).status,303)
  assert.equal((await act(patient+'/prescricao',order,vet,context)).status,400)
  assert.equal((await get(path,staffSession)).status,403)
})

test('company owners can enable or suspend an existing veterinary credential without losing clinical history',async ()=>{
  const vet=cookieOf(await post('/login',{email:'vet@example.test',password:pass}))
  const userId=(await one(db,"SELECT id FROM users WHERE email='vet@example.test'")).id
  const company=(await one(db,"SELECT id FROM companies WHERE slug='alpha'")).id
  const team=a+'/equipe'
  assert.equal((await submit(team+'/crmv',{member:userId,enabled:'0'},vet,a+'/veterinaria')).status,403)
  assert.equal((await submit(b+'/equipe/crmv',{member:userId,enabled:'0'},bSession,b+'/equipe')).status,404)
  assert.equal((await submit(team+'/crmv',{member:userId,enabled:'0'},aSession,team)).status,303)
  assert.equal((await get(a+'/veterinaria',vet)).status,403)
  assert.equal((await get(a+'/prontuario/'+carePet,vet)).status,403)
  assert.equal((await submit(team+'/crmv',{member:userId,enabled:'1',crmv:'SP-12345'},aSession,team)).status,303)
  assert.equal((await get(a+'/veterinaria/paciente/'+carePet,vet)).status,200)
  assert.ok((await one(db,'SELECT COUNT(*) AS total FROM medication_plans WHERE company_id=? AND author_id=?',company,userId)).total>=2)
})

test('veterinary agenda starts on the day, assigns clinicians and reschedules without replacing the consultation',async ()=>{
  const vetLogin=await post('/login',{email:'vet@example.test',password:pass})
  assert.equal(vetLogin.status,303)
  const vet=cookieOf(vetLogin)
  const company=(await one(db,"SELECT id FROM companies WHERE slug='alpha'")).id
  const clinician=(await one(db,"SELECT id FROM users WHERE email='vet@example.test'")).id
  const day=futureDay(42)
  const root=a+'/veterinaria'
  const today=dateKey()
  const selfBooking=root+'/agenda/agendar'
  const newVisit=root+'?aba=agenda&novo'
  const clinicalVisit={pet:carePet,service:'Retorno',starts_at:today+'T10:57'}
  assert.equal((await get(a,vet)).response.headers.get('location'),root)
  assert.equal((await get(root,staffSession)).status,403)
  assert.equal((await get(root,tutorSession)).status,403)
  assert.equal((await get(a+'/operacao',vet)).status,403)
  assert.match((await get(a,aSession)).text,/equipe#acesso-veterinario/)
  assert.equal((await act(selfBooking,{...clinicalVisit,service:'Banho e tosa'},vet,newVisit)).status,400)
  assert.equal((await act(selfBooking,clinicalVisit,vet,newVisit)).status,303)
  const nonClinical=await insertId(db,`INSERT INTO appointments(company_id,pet_id,service,professional,starts_at,veterinarian_id)
    VALUES (?,?,?,?,?,?)`,company,carePet,'Banho e tosa','Dra. Joana',today+'T11:57',clinician)
  const overview=(await get(root,vet)).text
  assert.match(overview,/Meus atendimentos de hoje/)
  assert.match(overview,/10:57/)
  assert.doesNotMatch(overview,/\b11:57\b|Banho e tosa|title="PDV"/)
  assert.deepEqual([...overview.matchAll(/data-vet-block="([a-z]+)"/g)].map(item=>item[1]),['agenda','internacoes','medicacoes','prontuarios','vacinas','exames','documentos'])
  assert.doesNotMatch((await get(root+'?aba=agenda&agenda=equipe',vet)).text,/Banho e tosa/)
  assert.equal((await act(root+'/agenda/'+nonClinical+'/iniciar',{},vet,newVisit)).status,404)
  const lab=await get(a+'/cuidados?area=lab',vet)
  assert.equal(lab.status,200)
  assert.match(lab.text,/veterinary-workspace/)
  assert.doesNotMatch(lab.text,/Banho e tosa|title="PDV"/)
  for (const tab of ['internacoes','medicacoes','prontuarios','vacinas']) {
    assert.equal((await get(root+'?aba='+tab,vet)).status,200)
  }
  const params={pet:carePet,service:'Consulta',starts_at:day+'T09:00',veterinarian:clinician}
  assert.equal((await submit(a+'/agenda',params,staffSession)).status,303)
  const appointment=await one(db,'SELECT id,professional,booked_client_id FROM appointments WHERE company_id=? AND veterinarian_id=? AND starts_at=?',
    company,clinician,params.starts_at)
  assert.ok(appointment.id)
  assert.equal(appointment.professional,'Dra. Joana')
  const calendar=root+'?aba=agenda&dia='+day
  assert.match((await get(calendar,vet)).text,/Avelã/)
  assert.equal((await submit(a+'/agenda',{...params,starts_at:day+'T10:00'},staffSession)).status,303)
  const target=root+'/agenda/'+appointment.id
  assert.equal((await act(target+'/remarcar',{starts_at:day+'T10:00',reason:'Teste de conflito'},vet,calendar)).status,409)
  assert.equal((await act(target+'/remarcar',{starts_at:day+'T10:30',reason:'Horário ajustado com o responsável'},vet,calendar)).status,303)
  const updated=await one(db,'SELECT starts_at,booked_client_id FROM appointments WHERE company_id=? AND id=?',company,appointment.id)
  assert.equal(updated.starts_at,day+'T10:30')
  assert.equal(updated.booked_client_id,appointment.booked_client_id)
  const change=await one(db,'SELECT * FROM veterinary_appointment_events WHERE company_id=? AND appointment_id=?',company,appointment.id)
  assert.equal(change.previous_at,params.starts_at)
  assert.equal(change.kind,'rescheduled')
  assert.match((await get(a,tutorSession)).text,/10:30/)
  assert.equal((await act(target+'/iniciar',{},vet,calendar)).status,303)
  assert.equal((await act(target+'/concluir',{},vet,calendar)).status,303)
  assert.equal((await one(db,'SELECT billing_ready FROM appointments WHERE id=?',appointment.id)).billing_ready,1)
})

function makeSigningFixture(cpf,password) {
  const {pki,asn1}=forge
  const rootKey=pki.rsa.generateKeyPair(2048)
  const leafKey=pki.rsa.generateKeyPair(2048)
  const root=pki.createCertificate()
  root.publicKey=rootKey.publicKey
  root.serialNumber='01'
  root.validity.notBefore=new Date(Date.now()-3600000)
  root.validity.notAfter=new Date(Date.now()+7*86400000)
  root.setSubject([{name:'commonName',value:'Raiz fictícia da suíte Orlevet'}])
  root.setIssuer(root.subject.attributes)
  root.setExtensions([{name:'basicConstraints',cA:true,critical:true},{name:'keyUsage',keyCertSign:true,cRLSign:true}])
  root.sign(rootKey.privateKey,forge.md.sha256.create())
  const leaf=pki.createCertificate()
  leaf.publicKey=leafKey.publicKey
  leaf.serialNumber='02'
  leaf.validity.notBefore=root.validity.notBefore
  leaf.validity.notAfter=root.validity.notAfter
  leaf.setSubject([{name:'commonName',value:'Joana Veterinária Teste:'+cpf}])
  leaf.setIssuer(root.subject.attributes)
  const node=(t,constructed,value,tag=asn1.Class.UNIVERSAL)=>asn1.create(tag,t,constructed,value)
  const sequence=value=>node(asn1.Type.SEQUENCE,true,value)
  const oid=value=>node(asn1.Type.OID,false,asn1.oidToDer(value).getBytes())
  const der=value=>asn1.toDer(value).getBytes()
  const individual=node(0,true,[oid('2.16.76.1.3.1'),
    node(0,true,[node(asn1.Type.OCTETSTRING,false,'01011990'+cpf+'00000000000')],asn1.Class.CONTEXT_SPECIFIC)],asn1.Class.CONTEXT_SPECIFIC)
  leaf.setExtensions([{name:'basicConstraints',cA:false},{name:'keyUsage',digitalSignature:true},
    {id:'2.5.29.17',value:der(sequence([individual]))},
    {id:'2.5.29.32',value:der(sequence([sequence([oid('2.16.76.1.2.1.99')])]))}])
  leaf.sign(rootKey.privateKey,forge.md.sha256.create())
  const certificate=forge.pkcs12.toPkcs12Asn1(leafKey.privateKey,[leaf,root],password,{algorithm:'3des'})
  return {root:pki.certificateFromPem(pki.certificateToPem(root)),base64:Buffer.from(der(certificate),'binary').toString('base64')}
}

function verifyPdf(bytes,root) {
  const range=bytes.toString('latin1').match(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/)
  assert.ok(range)
  const [start,left,right,last]=range.slice(1).map(Number)
  assert.equal(start,0)
  assert.equal(right+last,bytes.length)
  const encoded=bytes.subarray(left+1,right-1).toString('ascii')
  const raw=Buffer.from(encoded,'hex')
  assert.equal(raw[0],0x30)
  const n=raw[1]&0x7f
  const length=raw[1]<128?2+raw[1]:2+n+raw.readUIntBE(2,n)
  const tmp=mkdtempSync(join(tmpdir(),'orlevet-doc-signature-'))
  try {
    const cms=join(tmp,'signature.der'), payload=join(tmp,'document.bin'), ca=join(tmp,'root.pem')
    writeFileSync(cms,raw.subarray(0,length))
    writeFileSync(payload,Buffer.concat([bytes.subarray(0,left),bytes.subarray(right,right+last)]))
    writeFileSync(ca,forge.pki.certificateToPem(root))
    execFileSync('openssl',['cms','-verify','-binary','-inform','DER','-in',cms,'-content',payload,'-CAfile',ca,'-purpose','any','-out',join(tmp,'verified.bin')],{stdio:'pipe'})
  } finally {
    rmSync(tmp,{recursive:true,force:true})
  }
}

test('signed vaccine card verifies as a detached PDF signature and is available only to the current linked tutor',async ()=>{
  const cpf='52998224725'
  const password='Senha fictícia do e-CPF'
  signatureFixture=makeSigningFixture(cpf,password)
  const vet=cookieOf(await post('/login',{email:'vet@example.test',password:pass}))
  const company=(await one(db,"SELECT id FROM companies WHERE slug='alpha'")).id
  const clinician=(await one(db,"SELECT id FROM users WHERE email='vet@example.test'")).id
  const path=a+'/veterinaria/paciente/'+carePet+'/carteira'
  const portal=a+'/meus-animais/'+carePet+'/carteira'
  const pfx={certificate:signatureFixture.base64,certificate_password:password}
  assert.match((await get(path,vet)).text,/Antirrábica/)
  assert.match((await get(path,vet)).text,/Gerar PDF sem assinatura/)
  const preview=await fetch(origin+path+'/previa.pdf',{headers:{cookie:vet}})
  assert.equal(preview.status,200)
  assert.equal(preview.headers.get('content-type'),'application/pdf')
  assert.equal(preview.headers.get('cache-control'),'no-store')
  const draft=Buffer.from(await preview.arrayBuffer())
  assert.match((await PDFDocument.load(draft)).getTitle(),/prévia sem assinatura/)
  assert.doesNotMatch(draft.toString('latin1'),/\/ByteRange/)
  assert.equal((await get(path+'/previa.pdf',staffSession)).status,403)
  assert.equal((await get(path+'/previa.pdf',tutorSession)).status,403)
  assert.equal((await get(path+'/previa.pdf')).status,303)
  const withoutDose=path.replace('/'+carePet+'/','/'+petId+'/')
  assert.match((await get(withoutDose,vet)).text,/Registrar primeira aplicação/)
  assert.equal((await get(withoutDose+'/previa.pdf',vet)).status,409)
  assert.match((await get(portal,tutorSession)).text,/Nenhuma carteira assinada disponível/)
  assert.equal((await act(path+'/assinar',pfx,vet,path)).status,400)
  assert.equal((await submit(a+'/equipe/crmv',{member:clinician,enabled:'1',crmv:'SP-12345',certificate_cpf:'111.111.111-11'},aSession,a+'/equipe')).status,400)
  assert.equal((await submit(a+'/equipe/crmv',{member:clinician,enabled:'1',crmv:'SP-12345',certificate_cpf:'529.982.247-25'},aSession,a+'/equipe')).status,303)
  assert.doesNotMatch((await get(a+'/equipe',aSession)).text,/529[.\s]*982/)
  const signingPage=await get(path,vet)
  assert.equal(signingPage.status,200)
  assert.match(signingPage.text,/data-vaccine-certificate/)
  const label=await sharp({create:{width:160,height:95,channels:3,background:'#375780'}}).jpeg().toBuffer()
  const portrait=await sharp({create:{width:240,height:310,channels:3,background:'#aa6579'}}).jpeg().toBuffer()
  const patient=a+'/pacientes/'+carePet
  const patientEdit=a+'/pacientes?editar='+carePet
  const values={name:'Avelã',species:'Canina'}
  assert.match((await get(patientEdit,staffSession)).text,/Foto do pet/)
  assert.equal((await submit(patient,{...values,pet_photo:portrait.toString('base64')},staffSession,patientEdit)).status,303)
  assert.equal((await submit(patient,values,staffSession,patientEdit)).status,303)
  assert.equal((await get(patient+'/foto',tutorSession)).response.headers.get('content-type'),'image/jpeg')
  assert.equal((await get(patient+'/foto')).status,303)
  assert.equal((await get(b+'/pacientes/'+carePet+'/foto',bSession)).status,404)
  const dose={name:'V10 fictícia',manufacturer:'Clínica fictícia',batch:'V3',applied_on:'2025-12-13',expires_on:'2028-12-13',due_on:'2027-12-13',label_photo:label.toString('base64')}
  assert.equal((await act(path+'/vacina',{...dose,label_photo:Buffer.from('dados que não são foto').toString('base64')},vet,path)).status,400)
  assert.equal((await act(path+'/vacina',dose,vet,path)).response.headers.get('location'),path+'?vacina-registrada')
  const v10=await one(db,"SELECT id FROM preventive_doses WHERE company_id=? AND pet_id=? AND batch='V3'",company,carePet)
  const wallet=await get(path,vet)
  assert.match(wallet.text,/class="vax-dose vax-coral"/)
  assert.match(wallet.text,/Orlevet · Etiqueta digital/)
  assert.match(wallet.text,/data-sticker-save/)
  assert.match(wallet.text,/alt="Foto de Avelã"/)
  assert.match(wallet.text,/13 de dezembro de 2027/)
  assert.match(wallet.text,/Foto do rótulo da vacina V10 fictícia/)
  assert.match(wallet.text,/Validade da vacina/)
  const clinicalPhoto=path+'/rotulo/'+v10.id
  const portalPhoto=portal+'/rotulo/'+v10.id
  assert.equal((await get(clinicalPhoto,vet)).response.headers.get('content-type'),'image/jpeg')
  assert.equal((await get(clinicalPhoto,staffSession)).status,403)
  assert.equal((await get(portalPhoto)).status,303)
  assert.equal((await get(portalPhoto,tutorSession)).response.headers.get('cache-control'),'no-store')
  assert.equal((await get(a+'/meus-animais/'+petId+'/carteira/rotulo/'+v10.id,tutorSession)).status,404)
  const older=await one(db,'SELECT id FROM preventive_doses WHERE company_id=? AND pet_id=? AND label_image IS NULL ORDER BY id LIMIT 1',company,carePet)
  const olderPhoto=path+'/rotulo/'+older.id
  assert.equal((await get(olderPhoto,vet)).status,404)
  assert.equal((await act(olderPhoto,{label_photo:dose.label_photo},vet,path)).status,303)
  assert.equal((await get(olderPhoto,vet)).status,200)
  const proof=(await one(db,'SELECT certificate_cpf_proof FROM veterinarians WHERE company_id=? AND user_id=?',company,clinician)).certificate_cpf_proof
  await assert.rejects(inspectA1(Buffer.from(signatureFixture.base64,'base64'),password,proof,Date.now()),/cadeia do certificado/i)
  assert.equal((await act(path+'/assinar',{...pfx,certificate_password:'Senha incorreta'},vet,path)).status,400)
  const signed=await act(path+'/assinar',pfx,vet,path)
  assert.equal(signed.status,303,signed.text.match(/<h1>([^<]*)<\/h1>/)?.[1])
  const issue=await one(db,'SELECT id,entry_count,certificate_holder,pdf FROM signed_vaccination_cards WHERE company_id=? AND pet_id=?',company,carePet)
  assert.equal(issue.entry_count,3)
  assert.equal(issue.certificate_holder,'Joana Veterinária Teste')
  verifyPdf(Buffer.from(issue.pdf),signatureFixture.root)
  const pdfWithPhotos=await PDFDocument.load(issue.pdf)
  assert.equal(pdfWithPhotos.context.enumerateIndirectObjects().filter(([,object])=>object.dict?.get(PDFName.of('Subtype'))?.toString()==='/Image').length,3)
  const signaturePortal=(await get(portal,tutorSession)).text
  assert.match(signaturePortal,/Baixar PDF assinado/)
  assert.match(signaturePortal,/Última carteira assinada digitalmente/)
  assert.match(signaturePortal,/Foto do rótulo da vacina V10 fictícia/)
  assert.match(signaturePortal,/alt="Foto de Avelã"/)
  const pdf=portal+'/'+issue.id+'/pdf'
  assert.equal((await get(pdf,tutorSession)).response.headers.get('content-type'),'application/pdf')
  assert.equal((await get(pdf)).status,303)
  assert.equal((await get(a+'/meus-animais/'+petId+'/carteira/'+issue.id+'/pdf',tutorSession)).status,404)
  assert.equal((await get(path+'/'+issue.id+'/pdf',staffSession)).status,403)
  assert.equal((await act(path+'/'+issue.id+'/retirar',{reason:'Conferência do lote'},vet,path)).status,303)
  assert.equal((await get(pdf,tutorSession)).status,404)
  assert.equal((await get(path+'/'+issue.id+'/pdf',vet)).status,200)
  assert.equal((await submit(patient,{...values,remover_foto:'1'},staffSession,patientEdit)).status,303)
  assert.equal((await get(patient+'/foto',tutorSession)).status,404)
})

test('staff can save the initial patient anamnesis atomically and update it without exposing it outside the company',async ()=>{
  const company=(await one(db,"SELECT id FROM companies WHERE slug='alpha'")).id
  const list=a+'/pacientes'
  const registration=list+'/novo'
  const initial=await get(registration,staffSession)
  assert.equal(initial.status,200)
  assert.match(initial.text,/Salvar paciente e anamnese/)
  assert.match(initial.text,/name="pet_photo"/)
  assert.match(initial.text,/name="anam_coceira" value="nao"/)
  assert.match(initial.text,/name="anam_coceira" value="desconhecido"/)
  assert.match(initial.text,/name="anam_coceira" value="nao_aplicavel"/)
  assert.match(initial.text,/href="\/empresa\/alpha\/pacientes">[^\n]*Cancelar/)
  const photo=await sharp({create:{width:100,height:80,channels:3,background:'#6a412f'}}).jpeg().toBuffer()
  const initialPet={name:'Pingo da anamnese',species:'Canina',client:clientId,anamnese_no_cadastro:'1',pet_photo:photo.toString('base64')}
  const operation=nextOp()
  assert.equal((await act(list,initialPet,staffSession,registration,operation)).status,400)
  const malformed=await act(list,{...initialPet,anam_coceira:'qualquer',anam_queixa:'Relato preservado após validação'},staffSession,registration,operation)
  assert.equal(malformed.status,400)
  assert.match(malformed.text,/Relato preservado após validação/)
  assert.equal(await one(db,'SELECT id FROM pets WHERE company_id=? AND name=?',company,initialPet.name),undefined)
  const answers={...initialPet,anam_queixa:'Pele sensível informada pelo tutor',anam_coceira:'sim',anam_vomito:'nao',
    anam_vacinas:'desconhecido',anam_gestacao:'nao_aplicavel',anam_nota_historico:'Detalhe operacional privado'}
  const saved=await act(list,answers,staffSession,registration,operation)
  assert.equal(saved.status,303)
  await act(list,answers,staffSession,registration,operation)
  const pets=await all(db,'SELECT id FROM pets WHERE company_id=? AND name=?',company,initialPet.name)
  assert.equal(pets.length,1)
  const pet=pets[0].id
  assert.equal((await get(list+'/'+pet+'/foto',staffSession)).status,200)
  const path=list+'/'+pet+'/anamnese'
  assert.equal(saved.response.headers.get('location'),path+'?salvo')
  const original=await one(db,'SELECT id,answers FROM patient_anamneses WHERE company_id=? AND pet_id=?',company,pet)
  assert.deepEqual(JSON.parse(original.answers).answers,{vomito:'nao',coceira:'sim',vacinas:'desconhecido',gestacao:'nao_aplicavel'})
  const page=await get(path,staffSession)
  assert.match(page.text,/Pele sensível informada pelo tutor/)
  assert.match(page.text,/Não se aplica/)
  assert.equal((await get(path,tutorSession)).status,403)
  assert.equal((await get(b+'/pacientes/'+pet+'/anamnese',bSession)).status,404)
  assert.doesNotMatch((await get(a+'/meus-animais/'+pet,tutorSession)).text,/Detalhe operacional privado/)
  const edit=path+'?editar'
  assert.match((await get(edit,staffSession)).text,/name="anam_coceira" value="sim" checked/)
  const veterinarian=cookieOf(await post('/login',{email:'vet@example.test',password:pass}))
  const clinical=(await get(a+'/veterinaria/paciente/'+pet+'?aba=anamnese',veterinarian)).text
  assert.match(clinical,/Detalhe operacional privado/)
  assert.equal((await act(path,{revision:original.id,anam_coceira:'nao',anam_queixa:'Relato atualizado'},staffSession,edit)).status,303)
  assert.equal((await act(path,{revision:original.id,anam_coceira:'sim'},staffSession,edit)).status,409)
  assert.match((await get(path,staffSession)).text,/Relato atualizado/)
  assert.match((await get(path+'?versao='+original.id,staffSession)).text,/Pele sensível informada pelo tutor/)
})

test('clinical documents sign printable receipts and terms and bind a password-confirmed decision to the exact PDF',async ()=>{
  const certPassword='Senha fictícia do e-CPF'
  const cpf='52998224725'
  signatureFixture=makeSigningFixture(cpf,certPassword)
  const company=(await one(db,"SELECT id FROM companies WHERE slug='alpha'")).id
  const clinician=(await one(db,"SELECT id FROM users WHERE email='vet@example.test'")).id
  const vet=cookieOf(await post('/login',{email:'vet@example.test',password:pass}))
  const tutorEmail='responsavel-documento@example.test'
  const tutorId=await insertId(db,'INSERT INTO users(name,email,password) VALUES (?,?,?)','Juliana Responsável',tutorEmail,await hashPassword(pass))
  const tutorClient=await insertId(db,'INSERT INTO clients(company_id,name,email,phone,created_at) VALUES (?,?,?,?,?)',
    company,'Juliana Responsável',tutorEmail,'',Date.now())
  await run(db,"INSERT INTO members VALUES (?,?,'tutor')",company,tutorId)
  await run(db,'INSERT INTO client_accounts VALUES (?,?,?)',company,tutorClient,tutorId)
  const tutor=cookieOf(await post('/login',{email:tutorEmail,password:pass}))
  const pet=await insertId(db,'INSERT INTO pets(company_id,client_id,name,species,breed,birth_date) VALUES (?,?,?,?,?,?)',
    company,tutorClient,'Mel do prontuário','Canina','Shih tzu','2021-07-03')
  const path=a+'/veterinaria/paciente/'+pet+'/documentos'
  const portal=a+'/meus-animais/'+pet+'/documentos'
  const central=a+'/veterinaria/documentos'
  const fixture={certificate:signatureFixture.base64,certificate_password:certPassword}
  assert.equal((await submit(a+'/equipe/crmv',{member:clinician,enabled:'1',crmv:'SP-12345',certificate_cpf:cpf},aSession,a+'/equipe')).status,303)
  assert.match((await get(path,vet)).text,/Mel do prontuário/)
  assert.match((await get(path,vet)).text,/Autorização de cirurgia/)
  assert.match((await get(central+'?q=Juliana',vet)).text,/Mel do prontuário/)
  assert.equal((await get(path,staffSession)).status,403)
  assert.equal((await get(path,bSession)).status,404)
  assert.equal((await get(portal,tutorSession)).status,404)
  assert.match((await get(portal,tutor)).text,/Nenhum documento/)

  const fields={kind:'receita',medicine:'Medicação fictícia',concentration:'Apresentação prescrita',
    dose:'Dose de teste',route:'Via registrada',frequency:'Frequência prescrita',duration:'Duração prescrita',
    quantity:'Quantidade registrada',address:'Rua de Teste, 12',instructions:'Orientação fictícia que não constitui prescrição'}
  const form=path+'/novo?tipo=receita'
  const invalid=await act(path+'/novo',{...fields,dose:''},vet,form)
  assert.equal(invalid.status,400)
  assert.match(invalid.text,/Medicação fictícia/)
  const created=await act(path+'/novo',fields,vet,form)
  assert.equal(created.status,303,created.text)
  const recipe=created.response.headers.get('location').split('?')[0]
  const recipeId=Number(recipe.split('/').at(-1))
  const saved=await one(db,'SELECT revision,status,payload FROM clinical_documents WHERE company_id=? AND id=?',company,recipeId)
  assert.equal(saved.status,'draft')
  assert.equal(JSON.parse(saved.payload).items.length,1)
  assert.equal((await get(portal+'/'+recipeId,tutor)).status,404)
  assert.equal((await get(recipe+'/pdf',vet)).status,404)
  const preview=await fetch(origin+recipe+'/previa.pdf',{headers:{cookie:vet}})
  const draftBytes=Buffer.from(await preview.arrayBuffer())
  assert.equal(preview.status,200)
  assert.match((await PDFDocument.load(draftBytes)).getTitle(),/prévia sem assinatura/)
  assert.doesNotMatch(draftBytes.toString('latin1'),/\/ByteRange/)
  assert.equal((await submit(recipe+'/assinar',{...fixture,certificate_password:'Errada',revision:saved.revision},vet,recipe)).status,400)
  const issued=await submit(recipe+'/assinar',{...fixture,revision:saved.revision},vet,recipe)
  assert.equal(issued.status,303,issued.text.match(/<h1>([^<]*)<\/h1>/)?.[1])
  const printed=await fetch(origin+recipe+'/pdf',{headers:{cookie:vet}})
  assert.equal(printed.status,200)
  assert.match(printed.headers.get('content-disposition'),/^inline/)
  verifyPdf(Buffer.from(await printed.arrayBuffer()),signatureFixture.root)
  assert.equal((await submit(recipe,fields,vet,recipe)).status,409)
  await assert.rejects(run(db,"UPDATE clinical_documents SET payload='{}' WHERE company_id=? AND id=?",company,recipeId),/imutáveis/)
  assert.match((await get(portal+'/'+recipeId,tutor)).text,/Assinado por Joana Veterinária Teste/)
  assert.equal((await get(portal+'/'+recipeId+'/pdf',tutor)).status,200)

  const statement='Termo fictício conferido com a responsável'
  const terms={statement,purpose:'Procedimento fictício',risks:'Riscos discutidos em consulta',
    alternatives:'Alternativas discutidas na consulta',follow_up:'Retorno para acompanhamento'}
  async function issueTerm(kind) {
    const create=await act(path+'/novo',{kind,...terms},vet,path+'/novo?tipo='+kind)
    assert.equal(create.status,303,create.text)
    const url=create.response.headers.get('location').split('?')[0]
    const id=Number(url.split('/').at(-1))
    const revision=(await one(db,'SELECT revision FROM clinical_documents WHERE company_id=? AND id=?',company,id)).revision
    assert.equal((await submit(url+'/assinar',{...fixture,revision},vet,url)).status,303)
    const signed=await one(db,'SELECT pdf_sha256,revision FROM clinical_documents WHERE company_id=? AND id=?',company,id)
    return {url,id,revision:signed.revision,checksum:signed.pdf_sha256}
  }
  const surgery=await issueTerm('cirurgia')
  const refusal=await issueTerm('recusa')
  const surgeryPortal=portal+'/'+surgery.id
  const refusalPortal=portal+'/'+refusal.id
  assert.match((await get(central+'?estado=pendentes',vet)).text,/Aguardando resposta/)
  assert.match((await get(surgeryPortal,tutor)).text,/Autorizo o que está descrito/)
  assert.match((await get(refusalPortal,tutor)).text,/Confirmo a recusa descrita/)
  assert.equal((await submit(surgeryPortal+'/responder',{password:'errada',decision:'accepted',checksum:surgery.checksum},tutor,surgeryPortal)).status,400)
  assert.equal((await submit(surgeryPortal+'/responder',{password:pass,decision:'accepted',checksum:'errado'},tutor,surgeryPortal)).status,409)
  assert.equal((await submit(surgeryPortal+'/responder',{password:pass,decision:'declined',checksum:surgery.checksum,note:'Solicito nova conversa'},
    tutor,surgeryPortal)).status,303)
  assert.equal((await submit(surgeryPortal+'/responder',{password:pass,decision:'accepted',checksum:surgery.checksum},tutor,surgeryPortal)).status,409)
  assert.match((await get(surgery.url,vet)).text,/Tutor não autorizou/)
  assert.equal((await submit(refusalPortal+'/responder',{password:pass,decision:'accepted',checksum:refusal.checksum},tutor,refusalPortal)).status,303)
  assert.match((await get(refusal.url,vet)).text,/Recusa confirmada pelo tutor/)
  const evidence=await one(db,'SELECT * FROM clinical_document_decisions WHERE company_id=? AND document_id=?',company,surgery.id)
  assert.equal(evidence.user_id,tutorId)
  assert.equal(evidence.pdf_sha256,surgery.checksum)
  const receipt=await fetch(origin+surgeryPortal+'/comprovante.pdf',{headers:{cookie:tutor}})
  assert.equal(receipt.status,200)
  assert.equal((await PDFDocument.load(await receipt.arrayBuffer())).getTitle(),'Comprovante de decisão do responsável')
  assert.equal((await submit(surgery.url+'/cancelar',{reason:'Emissão substituída',revision:surgery.revision},vet,surgery.url)).status,303)
  assert.equal((await get(surgeryPortal+'/pdf',tutor)).status,404)
  assert.equal((await get(surgeryPortal+'/comprovante.pdf',tutor)).status,200)
  assert.equal((await get(surgery.url+'/pdf',vet)).status,200)
  assert.equal((await submit(a+'/pacientes/'+pet+'/transferir',{client:clientId,reason:'Alteração do responsável'},aSession,a+'/pacientes')).status,303)
  assert.equal((await get(portal,tutor)).status,404)
})

test('public registration scopes modules and expires after seven days until the ArgusPay confirms the exact Pix',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const landing=await get('/')
  assert.match(landing.text,/href="\/cadastro\?plano=clinica"/)
  const selection=await get('/cadastro?plano=clinica')
  assert.match(selection.text,/value="clinica" required checked/)
  const values={company:'Clínica de Teste',name:'Responsável',email:'trial@example.test',plan:'clinica',password:pass,confirmation:pass}
  assert.equal((await post('/cadastro',values,'','https://example.invalid')).status,403)
  const clock=Date.now()
  const registered=await post('/cadastro',values)
  assert.equal(registered.status,303,registered.text)
  const tenant=registered.response.headers.get('location')
  let cookie=cookieOf(registered)
  const row=await one(db,'SELECT s.* FROM platform_subscriptions s JOIN users u ON u.id=s.registered_by WHERE u.email=?',values.email)
  assert.ok(row.trial_ends_at>=clock+7*86400000&&row.trial_ends_at<=Date.now()+7*86400000)
  assert.equal((await one(db,'SELECT COUNT(*) AS count FROM pets WHERE company_id=?',row.company_id)).count,0)
  assert.equal((await post('/cadastro',values)).status,409)
  assert.match((await get(tenant,cookie)).text,/Teste gratuito até/)
  assert.equal((await get(tenant+'/pdv',cookie)).status,403)
  assert.equal((await get(tenant+'/estoque',cookie)).status,403)
  assert.equal((await get(tenant+'/pdv/caixa',cookie)).status,403)
  assert.equal((await get(tenant+'/cuidados?area=grooming',cookie)).status,403)
  assert.equal((await get(tenant+'/cuidados?area=boarding',cookie)).status,403)
  assert.equal((await get(tenant+'/fiscal',cookie)).status,403)
  assert.equal((await get(tenant+'/financeiro/contas',cookie)).status,200)
  const clinicalValues=JSON.parse((await get(tenant+'/operacao/ao-vivo',cookie)).text).values
  for (const unavailable of ['low','orders','unbilled','grooming','pickups']) {
    assert.equal(Object.hasOwn(clinicalValues,unavailable),false)
  }
  assert.match((await get(tenant+'/assinatura',cookie)).text,/aguardando configuração/)
  assert.equal((await get('/admin/assinaturas',cookie)).status,403)

  const shop=await post('/cadastro',{...values,plan:'petshop',company:'Loja de teste',email:'trial-shop@example.test'})
  const shopRoot=shop.response.headers.get('location')
  const shopSession=cookieOf(shop)
  assert.equal((await get(shopRoot+'/veterinaria',shopSession)).status,403)
  assert.match((await get(shopRoot+'/cuidados?area=grooming',shopSession)).text,/Banho e tosa/)
  assert.equal((await get(shopRoot+'/estoque',shopSession)).status,200)
  assert.equal((await get(tenant+'/assinatura',shopSession)).status,404)

  const staffId=await insertId(db,"INSERT INTO users(name,email,password) VALUES ('Equipe','trial-staff@example.test',?)",await hashPassword(pass))
  await run(db,"INSERT INTO members VALUES (?,?,'staff')",row.company_id,staffId)
  let staff=cookieOf(await post('/login',{email:'trial-staff@example.test',password:pass}))
  assert.equal((await get(tenant,staff)).status,200)
  t.mock.timers.tick(7*86400000+1000)
  cookie=cookieOf(await post('/login',{email:values.email,password:pass}))
  staff=cookieOf(await post('/login',{email:'trial-staff@example.test',password:pass}))
  const superSession=cookieOf(await post('/login',{email:'admin@example.test',password:pass}))
  const legacySession=cookieOf(await post('/login',{email:ownerA,password:pass}))
  assert.equal((await get(tenant+'/pacientes',cookie)).response.headers.get('location'),tenant+'/assinatura')
  assert.equal((await get(tenant+'/operacao/ao-vivo',staff)).status,403)
  assert.equal((await get(tenant+'/assinatura',staff)).status,403)
  assert.equal((await get(a,legacySession)).status,200)

  const config='/admin/assinaturas'
  const endpoint='https://arguspay.com.br'
  const key='test-argus-key'
  const secret='test-argus-secret'
  assert.equal((await submit(config+'/gateway',{endpoint,api_key:key,api_secret:secret},superSession,config)).status,303)
  const saved=await one(db,'SELECT credentials FROM platform_gateway_credentials ORDER BY id DESC LIMIT 1')
  assert.doesNotMatch(saved.credentials,/test-argus/)
  const paymentSettings=(await get(config,superSession)).text
  assert.doesNotMatch(paymentSettings,/argus/i)
  assert.match(paymentSettings,/value="principal" selected/)
  const adminId=(await one(db,"SELECT id FROM users WHERE email='admin@example.test'")).id
  await run(db,'INSERT INTO audit(user_id,action,target,created_at) VALUES (?,?,?,?)',adminId,'Credenciais ArgusPay atualizadas',endpoint,Date.now())
  const audit=(await get('/auditoria',superSession)).text
  assert.doesNotMatch(audit,/argus/i)
  assert.match(audit,/Credenciais Pix atualizadas<\/td><td>Principal/)
  const form=tenant+'/assinatura'
  const request={payer_name:'Responsável de Teste',payer_document:'529.982.247-25',amount:'1'}
  assert.equal((await post(form+'/pix',request,cookie)).status,403)
  temporaryArgusFailure=true
  assert.equal((await submit(form+'/pix',request,cookie,form)).status,303)
  assert.equal((await one(db,'SELECT status FROM platform_pix WHERE company_id=?',row.company_id)).status,'creating')
  t.mock.timers.tick(15000)
  temporaryArgusFailure=false
  const retried=await Promise.all([
    submit(form+'/pix',{},cookie,form),submit(form+'/pix',{},cookie,form)
  ])
  assert.ok(retried.every(result=>result.status===303))
  assert.equal(pixRequests.length,2)
  assert.equal(pixRequests[0].headers['Idempotency-Key'],pixRequests[1].headers['Idempotency-Key'])
  assert.equal(pixRequests[1].headers['X-Argus-Key'],key)
  assert.equal(pixRequests[1].headers['X-Argus-Secret'],secret)
  assert.deepEqual(pixRequests[1].body,pixRequests[0].body)
  assert.equal(pixRequests[1].body.amount_cents,7990)
  const pendingPayment=(await get(form,cookie)).text
  assert.match(pendingPayment,/000201PIX-ORLEVET-TESTE/)
  assert.match(pendingPayment,/data-pix-status>Aguardando pagamento/)
  assert.doesNotMatch(pendingPayment,/argus/i)
  assert.equal((await one(db,'SELECT payer FROM platform_pix WHERE company_id=?',row.company_id)).payer,null)
  // Rotate credentials after issuance. The open charge remains linked to its original merchant.
  assert.equal((await submit(config+'/gateway',{endpoint:'principal',api_key:'rotated-test-key',api_secret:'rotated-test-secret'},superSession,config)).status,303)
  assert.equal((await submit(config+'/plano',{plan:'clinica',price:'85,90'},superSession,config)).status,303)
  assert.equal((await submit(config+'/plano',{plan:'clinica',price:'101,00'},superSession,config)).status,400)
  assert.match((await get('/divulgacao')).text,/85,90/)
  t.mock.timers.tick(15000)
  assert.match((await submit(form+'/verificar',{},cookie,form)).response.headers.get('location'),/estado=aguarde/)
  assert.equal((await get(tenant,cookie)).status,303)
  paymentStatus='paid'
  wrongPaymentAmount=true
  t.mock.timers.tick(15000)
  assert.match((await submit(form+'/verificar',{},cookie,form)).response.headers.get('location'),/estado=consulta/)
  assert.equal((await get(tenant,cookie)).status,303)
  wrongPaymentAmount=false
  t.mock.timers.tick(15000)
  assert.match((await submit(form+'/verificar',{},cookie,form)).response.headers.get('location'),/estado=pago/)
  assert.equal(pixRequests.at(-1).headers['X-Argus-Key'],key)
  assert.equal(pixRequests.at(-1).method,'GET')
  assert.equal(pixRequests.at(-1).url,endpoint+'/api/v2/pix/charges/mwc_checkout_1')
  const paidUntil=(await one(db,'SELECT paid_until FROM platform_subscriptions WHERE company_id=?',row.company_id)).paid_until
  assert.ok(paidUntil>Date.now()+27*86400000)
  assert.equal((await get(tenant,cookie)).status,200)
  assert.equal((await get(tenant,staff)).status,200)
  await submit(form+'/verificar',{},cookie,form)
  assert.equal((await one(db,'SELECT paid_until FROM platform_subscriptions WHERE company_id=?',row.company_id)).paid_until,paidUntil)
  const paid=await one(db,"SELECT COUNT(*) AS count FROM audit WHERE company_id=? AND action='Pix confirmado e acesso prorrogado'",row.company_id)
  assert.equal(paid.count,1)
})

test('plan payments switch entitlements only for the matching verified Pix and preserve the remaining term', async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()+8*86400000})
  flexiblePix=true
  const values={company:'Clínica que muda de plano',name:'Responsável',email:'troca@example.test',
    plan:'clinica',password:pass,confirmation:pass}
  const registered=await post('/cadastro',values)
  assert.equal(registered.status,303)
  const root=registered.response.headers.get('location')
  const owner=cookieOf(registered)
  const company=await one(db,'SELECT id FROM companies WHERE slug=?',root.split('/').at(-1))
  const ownerId=(await one(db,'SELECT id FROM users WHERE email=?',values.email)).id
  const plan=()=>one(db,'SELECT plan_code,trial_ends_at,paid_until FROM platform_subscriptions WHERE company_id=?',company.id)
  const drawer=root+'/assinatura'
  const payer={payer_name:'Responsável Teste',payer_document:'529.982.247-25'}
  const pixTarget=code=>drawer+'?plano='+code
  const formOperation=async(path,cookie)=>(await get(path,cookie)).text.match(/name="operation" value="([\w-]{43})"/)?.[1]
  const quote=async(path,cookie)=>(await get(path,cookie)).text.match(/name="quoted_cents" value="(\d+)"/)?.[1]
  const charge=async(companyId,code)=>one(db,'SELECT * FROM platform_pix WHERE company_id=? AND plan_code=? ORDER BY id DESC LIMIT 1',companyId,code)
  assert.equal((await submit(root+'/equipe/crmv',{member:ownerId,enabled:'1',crmv:'SP-12345'},owner,root+'/equipe')).status,303)
  assert.equal((await get(root+'/veterinaria',owner)).status,200)
  assert.equal((await get(root+'/estoque',owner)).status,403)
  assert.match((await get(drawer,owner)).text,/Fazer upgrade/)
  assert.match((await get(drawer,owner)).text,/Trocar plano/)
  const trialEnd=(await plan()).trial_ends_at
  const upgrading={...payer,plan:'completo',operation:await formOperation(pixTarget('completo'),owner),quoted_cents:'9990'}
  assert.ok(upgrading.operation)
  assert.equal((await submit(drawer+'/pix',{...upgrading,plan:'inventado'},owner,drawer)).status,400)
  assert.equal((await submit(drawer+'/pix',{...upgrading,quoted_cents:'100'},owner,drawer)).status,409)
  assert.equal(multipleCharges.size,0)
  const issued=await submit(drawer+'/pix',upgrading,owner,pixTarget('completo'))
  assert.equal(issued.status,303)
  assert.equal(multipleCharges.size,1)
  assert.equal((await plan()).plan_code,'clinica')
  const upgrade=await charge(company.id,'completo')
  assert.equal(upgrade.amount_cents,9990)
  assert.match((await get(drawer,owner)).text,/000201TEST-PLAN-PIX/)
  assert.equal((await submit(drawer+'/pix',{...payer,plan:'petshop'},owner,drawer)).status,409)
  assert.equal((await get(root+'/estoque',owner)).status,403)

  const provider=multipleCharges.get(upgrade.provider_id)
  provider.status='paid'
  provider.amount_cents=100
  t.mock.timers.tick(15000)
  assert.match((await submit(drawer+'/verificar',{invoice:upgrade.id},owner,drawer)).response.headers.get('location'),/estado=consulta/)
  assert.equal((await plan()).plan_code,'clinica')
  provider.amount_cents=9990
  t.mock.timers.tick(15000)
  await reconcilePlanPayments({db,argusGateway:mockArgus,billingKey:billingKey()})
  const upgraded=await plan()
  assert.equal(upgraded.plan_code,'completo')
  assert.ok(upgraded.paid_until>trialEnd+27*86400000)
  assert.equal((await get(root+'/estoque',owner)).status,200)
  assert.match((await get(drawer,owner)).text,/Fazer downgrade/)
  assert.match((await submit(drawer+'/pix',upgrading,owner,drawer)).response.headers.get('location'),/estado=pago/)
  assert.equal(multipleCharges.size,1)
  assert.equal((await plan()).paid_until,upgraded.paid_until)

  const downgradedQuote=await quote(pixTarget('petshop'),owner)
  assert.equal(downgradedQuote,'5990')
  const downgrading={...payer,plan:'petshop',operation:await formOperation(pixTarget('petshop'),owner),quoted_cents:downgradedQuote}
  assert.equal((await submit(drawer+'/pix',downgrading,owner,drawer)).status,303)
  const downgrade=await charge(company.id,'petshop')
  assert.equal((await plan()).plan_code,'completo')
  assert.equal(downgrade.amount_cents,5990)
  const checksBefore=pixRequests.length
  assert.match((await submit(drawer+'/verificar',{invoice:upgrade.id},owner,drawer)).response.headers.get('location'),/estado=pago/)
  assert.equal(pixRequests.length,checksBefore)
  multipleCharges.get(downgrade.provider_id).status='paid'
  t.mock.timers.tick(15000)
  const settled=await submit(drawer+'/verificar',{invoice:downgrade.id},owner,drawer)
  assert.match(settled.response.headers.get('location'),/estado=pago/)
  const downgraded=await plan()
  assert.equal(downgraded.plan_code,'petshop')
  assert.ok(downgraded.paid_until>upgraded.paid_until+27*86400000)
  assert.equal((await get(root+'/veterinaria',owner)).status,403)
  assert.equal((await get(root+'/estoque',owner)).status,200)
  assert.equal((await one(db,'SELECT crmv FROM veterinarians WHERE company_id=? AND user_id=?',company.id,ownerId)).crmv,'SP-12345')
  assert.match((await get(drawer,owner)).text,/Histórico de pagamentos/)
  assert.equal((await charge(company.id,'petshop')).access_until,downgraded.paid_until)

  const legacy=cookieOf(await post('/login',{email:ownerA,password:pass}))
  const legacyDrawer=a+'/assinatura'
  assert.match((await get(legacyDrawer,legacy)).text,/Cadastro administrativo/)
  const enroll={...payer,plan:'clinica',operation:await formOperation(legacyDrawer+'?plano=clinica',legacy)}
  assert.equal((await submit(legacyDrawer+'/pix',enroll,legacy,legacyDrawer)).status,303)
  const legacyId=(await one(db,"SELECT id FROM companies WHERE slug='alpha'")).id
  const enrollment=await charge(legacyId,'clinica')
  assert.equal((await get(a+'/estoque',legacy)).status,200)
  assert.match((await get(legacyDrawer,legacy)).text,/Cadastro administrativo/)
  t.mock.timers.tick(15000)
  multipleCharges.get(enrollment.provider_id).status='expired'
  assert.match((await submit(legacyDrawer+'/verificar',{invoice:enrollment.id},legacy,legacyDrawer)).response.headers.get('location'),/estado=expired/)
  assert.equal((await get(a+'/estoque',legacy)).status,200)
  const reenroll={...payer,plan:'clinica',operation:await formOperation(legacyDrawer+'?plano=clinica',legacy)}
  assert.equal((await submit(legacyDrawer+'/pix',reenroll,legacy,legacyDrawer)).status,303)
  const enrollmentRetry=await charge(legacyId,'clinica')
  multipleCharges.get(enrollmentRetry.provider_id).status='paid'
  t.mock.timers.tick(15000)
  assert.match((await submit(legacyDrawer+'/verificar',{invoice:enrollmentRetry.id},legacy,legacyDrawer)).response.headers.get('location'),/estado=pago/)
  assert.equal((await get(a+'/estoque',legacy)).status,403)
  assert.match((await get(legacyDrawer,legacy)).text,/Assinatura ativa/)
  assert.match((await get(legacyDrawer,legacy)).text,/Expirado/)
  flexiblePix=false
})

test('cancelled Pix releases a new choice and late settlement cannot override the paid plan', async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()+10*86400000})
  flexiblePix=true
  t.after(()=>{flexiblePix=false})
  const values={company:'Trocas Pix e módulos',name:'Responsável pelos planos',email:'trocapix@example.test',
    plan:'completo',password:pass,confirmation:pass}
  const registered=await post('/cadastro',values)
  const owner=cookieOf(registered)
  const root=registered.response.headers.get('location')
  const company=await one(db,'SELECT id FROM companies WHERE slug=?',root.split('/').at(-1))
  const ownerId=(await one(db,'SELECT id FROM users WHERE email=?',values.email)).id
  const plan=()=>one(db,'SELECT plan_code,paid_until FROM platform_subscriptions WHERE company_id=?',company.id)
  const billing=root+'/assinatura'
  const payer={payer_name:'Responsável Teste',payer_document:'529.982.247-25'}
  const charge=id=>one(db,'SELECT * FROM platform_pix WHERE company_id=? AND id=?',company.id,id)
  const expectedRoutes=['/estoque','/pdv','/financeiro/contas','/cuidados?area=grooming','/cuidados?area=boarding']
  assert.equal((await submit(root+'/equipe/crmv',{member:ownerId,enabled:'1',crmv:'SP-12345'},owner,root+'/equipe')).status,303)
  for (const route of [...expectedRoutes,'/veterinaria','/cuidados?area=lab','/cuidados?area=hospital']) {
    assert.equal((await get(root+route,owner)).status,200,route)
  }
  const client=await insertId(db,"INSERT INTO clients(company_id,name,email,phone,created_at) VALUES (?,'Tutor','','',?)",company.id,Date.now())
  const pet=await insertId(db,"INSERT INTO pets(company_id,client_id,name,species,breed) VALUES (?,?,'Filó','Canina','')",company.id,client)
  const visit=await insertId(db,`INSERT INTO appointments(company_id,pet_id,service,professional,starts_at,status,billing_ready)
    VALUES (?,?,'Consulta','Profissional','2030-04-10T10:00','Concluído',1)`,company.id,pet)
  const request=await insertId(db,`INSERT INTO booking_requests(company_id,client_id,pet_id,service,preferred_at,created_at)
    VALUES (?,?,?,'Consulta','2030-04-10T11:00',?)`,company.id,client,pet,Date.now())
  assert.equal((await submit(root+'/pdv/caixa/abrir',{opening_cash:'0'},owner,root+'/pdv/caixa')).status,303)
  const started=await submit(root+'/pdv/atendimento/'+visit,{},owner,root+'/pdv/caixa')
  assert.equal(started.status,303)
  const cart=started.response.headers.get('location')

  async function checkout(code) {
    const form=billing+'?plano='+code
    const operation=(await get(form,owner)).text.match(/name="operation" value="([\w-]{43})"/)[1]
    const fields={...payer,plan:code,operation}
    const issued=await submit(billing+'/pix',fields,owner,form)
    assert.match(issued.response.headers.get('location'),/estado=emitido/)
    const invoice=await one(db,'SELECT * FROM platform_pix WHERE company_id=? AND request_key=?',company.id,operation)
    return {id:invoice.id,fields,provider:multipleCharges.get(invoice.provider_id)}
  }

  const original=await checkout('clinica')
  assert.equal((await plan()).plan_code,'completo')
  assert.match((await get(billing,owner)).text,/Cancelar Pix e trocar de plano/)
  assert.equal((await post(billing+'/cancelar-pix',{invoice:original.id},owner)).status,403)
  assert.match((await submit(billing+'/cancelar-pix',{invoice:999999},owner,billing)).response.headers.get('location'),/estado=cancelamento_indisponivel/)
  const cancelled=await submit(billing+'/cancelar-pix',{invoice:original.id},owner,billing)
  assert.match(cancelled.response.headers.get('location'),/estado=cancelado#compare-plans/)
  const cancelledInvoice=await charge(original.id)
  assert.ok(cancelledInvoice.cancelled_at)
  assert.equal(cancelledInvoice.pix_code,null)
  assert.match((await get(billing,owner)).text,/Cancelado na Orlevet/)
  assert.doesNotMatch((await get(billing,owner)).text,/data-pix-dialog/)
  assert.match((await submit(billing+'/pix',original.fields,owner,billing)).response.headers.get('location'),/estado=cancelado/)
  const replacement=await checkout('petshop')
  assert.notEqual(original.id,replacement.id)
  assert.equal((await charge(replacement.id)).amount_cents,5990)
  assert.equal((await plan()).plan_code,'completo')
  replacement.provider.status='paid'
  t.mock.timers.tick(15000)
  assert.match((await submit(billing+'/verificar',{invoice:replacement.id},owner,billing)).response.headers.get('location'),/estado=pago/)
  const downgraded=await plan()
  assert.equal(downgraded.plan_code,'petshop')
  assert.ok(downgraded.paid_until)
  original.provider.status='paid'
  t.mock.timers.tick(5*60000)
  await reconcilePlanPayments({db,argusGateway:mockArgus,billingKey:billingKey()})
  assert.deepEqual(await plan(),downgraded)
  assert.equal((await charge(original.id)).status,'paid')
  assert.equal((await charge(original.id)).access_until,null)
  const history=(await get(billing,owner)).text
  assert.match(history,/Pago após cancelamento/)
  assert.match(history,/Confirmado/)
  assert.match((await submit(billing+'/verificar',{invoice:original.id},owner,billing)).response.headers.get('location'),/estado=pago_cancelado/)

  for (const route of expectedRoutes) assert.equal((await get(root+route,owner)).status,200,route)
  for (const route of ['/veterinaria','/veterinaria/documentos','/cuidados?area=lab','/cuidados?area=hospital','/prontuario/'+pet]) {
    assert.equal((await get(root+route,owner)).status,403,route)
  }
  assert.match((await get(root+'/solicitacoes',owner)).text,/Serviço fora do plano atual/)
  assert.equal((await act(root+'/solicitacoes/'+request+'/confirmar',{starts_at:'2030-04-10T11:00',professional:'Profissional'},
    owner,root+'/solicitacoes')).status,403)
  assert.equal((await submit(root+'/pdv/atendimento/'+visit,{},owner,root+'/pdv/caixa')).status,403)
  assert.match((await get(cart,owner)).text,/atendimento vinculado a esta venda está fora do plano atual/)
  assert.equal((await submit(cart,{action:'close',payment:'Dinheiro'},owner,cart)).status,403)
  assert.equal((await submit(cart,{action:'cancel'},owner,cart)).status,303)
  assert.equal((await one(db,'SELECT status FROM booking_requests WHERE company_id=? AND id=?',company.id,request)).status,'pending')
  assert.equal((await one(db,'SELECT crmv FROM veterinarians WHERE company_id=? AND user_id=?',company.id,ownerId)).crmv,'SP-12345')

  const upgrade=await checkout('completo')
  upgrade.provider.status='paid'
  assert.match((await submit(billing+'/cancelar-pix',{invoice:upgrade.id},owner,billing)).response.headers.get('location'),/estado=pago/)
  assert.equal((await charge(upgrade.id)).cancelled_at,null)
  assert.equal((await plan()).plan_code,'completo')
  assert.ok((await plan()).paid_until>downgraded.paid_until)
  assert.equal((await get(root+'/veterinaria',owner)).status,200)
})
