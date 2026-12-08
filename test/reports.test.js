import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PDFDocument } from 'pdf-lib'
import { createApp } from '../src/server.js'
import { newSession } from '../src/auth.js'
import { all, insertId, openDatabase, run } from '../src/db.js'
import { availableReports, readReport } from '../src/report-catalog.js'
import { dayKey } from '../src/pages.js'
import { seedDemo } from '../src/seed.js'

test('report queries accept real database schemas, active modules and filters',async()=>{
  const db=openDatabase(':memory:')
  try {
    await seedDemo(db)
    const [company]=await all(db,'SELECT * FROM companies')
    const owner={...company,role:'owner',crmv:'SP-12345'}
    const [user]=await all(db,"SELECT id FROM users WHERE email='marina@example.test'")
    const reports=availableReports(owner)
    assert.ok(reports.length>=25)
    const filters={from:'2000-01-01',to:'2100-01-01',query:''}
    for (const report of reports) {
      await assert.doesNotReject(readReport(db,owner,user,report,filters),report.id)
      await assert.doesNotReject(readReport(db,owner,user,report,{...filters,query:'a_%!'}),report.id+' search')
    }
    assert.ok(availableReports({...owner,subscription_plan:'clinica'}).every(item=>!['cash','retail','grooming','boarding'].includes(item.access)))
    assert.ok(availableReports({...owner,subscription_plan:'petshop'}).every(item=>item.access!=='clinical'))
    assert.deepEqual(availableReports({...owner,role:'staff',function_code:'grooming'}).map(r=>r.id),['banho-tosa'])
    assert.deepEqual(availableReports({...owner,role:'staff',function_code:'boarding'}).map(r=>r.id),['hotel-creche'])
    assert.deepEqual(availableReports({...owner,role:'tutor'}),[])
  } finally { db.close() }
})

test('report views and files obey permissions and keep filters, values and tenants distinct',async()=>{
  const db=openDatabase(':memory:')
  const server=createApp({db,origin:'http://localhost:3000',allowLoopback:true}).listen(0)
  try {
    await once(server,'listening')
    const dates=new URLSearchParams({de:dayKey(),ate:dayKey()})
    const now=Date.now()
    const companies={}
    for (const slug of ['primeira','segunda']) {
      const company=await insertId(db,'INSERT INTO companies(name,slug,kind,created_at) VALUES (?,?,?,?)',slug,slug,'Pet shop',now)
      const owner=await insertId(db,'INSERT INTO users(name,email) VALUES (?,?)',slug,slug+'@example.test')
      await run(db,"INSERT INTO members VALUES (?,?,'owner')",company,owner)
      const product=await insertId(db,'INSERT INTO products(company_id,name,sku,price,created_at) VALUES (?,?,?,?,?)',company,
        slug==='primeira'?'=PET Premiado':'EXCLUSIVO SEGUNDA',slug,1250,now)
      await run(db,'INSERT INTO sales(company_id,product_id,quantity,unit_price,payment,operation,created_at,discount) VALUES (?,?,2,1250,\'Pix\',\'amostra\',?,100)',
        company,product,now)
      companies[slug]={id:company,session:await newSession(db,owner)}
    }
    const reception=await insertId(db,"INSERT INTO users(name,email) VALUES ('Recepção','recepcao@example.test')")
    await run(db,"INSERT INTO members VALUES (?,?,'staff')",companies.primeira.id,reception)
    const staffSession=await newSession(db,reception)
    const tutor=await insertId(db,"INSERT INTO users(name,email) VALUES ('Tutor','tutor@example.test')")
    await run(db,"INSERT INTO members VALUES (?,?,'tutor')",companies.primeira.id,tutor)
    const tutorSession=await newSession(db,tutor)
    const route='http://localhost:'+server.address().port+'/empresa/primeira/relatorios'
    const get=(params='',session=companies.primeira.session)=>fetch(route+(params?'?'+params:''),
      {headers:{Cookie:'orlevet_session='+session}})
    const query='tipo=vendas&'+dates
    const html=await (await get(query)).text()
    assert.match(html,/Central de relatórios/)
    assert.match(html,/=PET Premiado/)
    assert.match(html,/R\$\s*24,00/)
    assert.doesNotMatch(html,/EXCLUSIVO SEGUNDA/)
    assert.match(html,/action="\/empresa\/primeira\/relatorios"/)
    assert.match(html,/href="\/empresa\/primeira\/relatorios\?[^"]*formato=xlsx"/)
    const csvResponse=await get(query+'&formato=csv')
    assert.match(csvResponse.headers.get('content-disposition'),/attachment; filename="orlevet-vendas/)
    assert.match(await csvResponse.text(),/"'=PET Premiado".*"24"/)
    const xlsx=Buffer.from(await (await get(query+'&coluna=value&formato=xlsx')).arrayBuffer())
    assert.equal(xlsx.readUInt32LE(),0x04034b50)
    assert.ok(xlsx.includes(Buffer.from('<v>24</v>')))
    assert.ok(!xlsx.includes(Buffer.from('PET Premiado')))
    const pdf=await PDFDocument.load(await (await get(query+'&formato=pdf')).arrayBuffer())
    assert.equal(pdf.getPageCount(),1)
    assert.equal(pdf.getTitle(),'Vendas por item · primeira')
    assert.match(await (await get(query+'&formato=imprimir')).text(),/Imprimir relatório/)
    assert.doesNotMatch(await (await get(query+'&q=sem_resultado')).text(),/=PET Premiado/)
    assert.match(await (await get(query+'&q=sem_resultado')).text(),/Nenhum registro encontrado/)
    assert.equal((await get('tipo=vendas&de=2026-02-31&ate=2026-03-01')).status,400)
    assert.equal((await get(query,companies.segunda.session)).status,404)
    assert.equal((await get(query+'&formato=csv',tutorSession)).status,403)
    assert.equal((await get('tipo=fluxo-caixa&formato=xlsx',staffSession)).status,404)
    assert.doesNotMatch(await (await get(query,staffSession)).text(),/=PET Premiado/)
  } finally { await new Promise(resolve=>server.close(resolve)); db.close() }
})

test('breed catalog keeps familiar options and coverage by species',()=>{
  const catalog=JSON.parse(readFileSync(new URL('../src/catalog/breeds.json',import.meta.url)))
  assert.ok(catalog.Canina.length>400)
  assert.ok(catalog.Canina.includes('Shih Tzu'))
  assert.ok(catalog.Felina.includes('Persa'))
  assert.ok(catalog.Equina.includes('Mangalarga Marchador'))
  assert.ok(catalog.Ave.includes('Calopsita'))
  assert.ok(Object.values(catalog).every(breeds=>breeds.includes('Sem raça definida (SRD)')))
})
