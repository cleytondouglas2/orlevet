import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { PDFDocument } from 'pdf-lib'
import { newSession } from '../src/auth.js'
import { insertId, one, openDatabase, run } from '../src/db.js'
import { createApp } from '../src/server.js'

test('the designated account can see and download inert fiscal examples without a company',async ()=>{
  const db=openDatabase(':memory:')
  const id=await insertId(db,'INSERT INTO users(name,email) VALUES (?,?)','Apresentador','lab@example.test')
  const outsider=await insertId(db,'INSERT INTO users(name,email,superadmin) VALUES (?,?,1)','Outro usuário','admin@example.test')
  const allowed='orlevet_session='+await newSession(db,id)
  const denied='orlevet_session='+await newSession(db,outsider)
  const server=createApp({db,origin:'https://orlevet.example',allowLoopback:true,
    sefaz:{authorize(){ assert.fail('O laboratório não chama a SEFAZ') }}}).listen(0,'localhost')
  await once(server,'listening')
  const origin='http://localhost:'+server.address().port
  const get=(path,cookie='')=>fetch(origin+path,{headers:{cookie},redirect:'manual'})
  const root='/laboratorio-fiscal'
  try {
    const anonymous=await get(root)
    assert.equal(anonymous.status,303)
    assert.equal(anonymous.headers.get('location'),'/login?continuar=%2Flaboratorio-fiscal')
    assert.equal((await get(root,allowed)).status,403)
    await run(db,'INSERT INTO fiscal_lab_access (user_id) VALUES (?)',id)
    assert.match(await (await get('/espacos',allowed)).text(),/Abrir laboratório/)
    assert.doesNotMatch(await (await get('/espacos',denied)).text(),/Abrir laboratório/)
    assert.equal((await get(root+'?modelo=nfce',denied)).status,403)
    assert.equal((await get(root+'/nfe/pdf',denied)).status,403)
    assert.equal((await get(root+'/nfce/xml',denied)).status,403)
    for (const [model,code] of [['nfe',55],['nfce',65]]) {
      const page=await get(root+'?modelo='+model,allowed)
      assert.equal(page.status,200)
      const ui=await page.text()
      assert.match(ui,/Pet Shop Exemplo/)
      assert.match(ui,/Sem valor fiscal/)
      assert.doesNotMatch(ui,/Protocolo de autorização|Consultar na SEFAZ/)
      if (model==='nfce') {
        const sections=['DANFE NFC-e · Documento Auxiliar','Descrição do produto','Petiscos naturais 300 g','Qtd. total de itens',
          'Forma de pagamento','Dinheiro','R$ 100,00','Troco','R$ 11,00','Tributos aproximados R$ 3,72',
          'DEMONSTRAÇÃO — SEM VALOR FISCAL','Série 999','Chave de acesso','Consumidor não identificado',
          'QR Code ilustrativo','Sem protocolo de autorização']
        let previous=-1
        for (const section of sections) {
          const position=ui.indexOf(section,previous+1)
          assert.ok(position>previous,section+' fora da ordem do cupom')
          previous=position
        }
      }
      const xml=await get(root+'/'+model+'/xml',allowed)
      assert.equal(xml.status,200)
      assert.match(xml.headers.get('content-disposition'),/^attachment/)
      const content=await xml.text()
      assert.match(content,/SEM VALOR FISCAL/)
      assert.match(content,new RegExp('<mod>'+code+'</mod>'))
      assert.doesNotMatch(content,/<(protNFe|Signature)\b|https?:\/\/[^<]*fazenda/)
      assert.match(content,/<CNPJ>0{14}<\/CNPJ>/)
      assert.match(content,/Id="NFe0{44}"/)
      if (model==='nfce') {
        assert.match(content,/<vPag>100\.00<\/vPag><\/detPag><vTroco>11\.00<\/vTroco>/)
        assert.doesNotMatch(content,/<dest>/)
      }
      const pdf=await get(root+'/'+model+'/pdf',allowed)
      assert.equal(pdf.status,200)
      assert.match(pdf.headers.get('content-disposition'),/^inline/)
      const file=await PDFDocument.load(await pdf.arrayBuffer())
      assert.ok(file.getPageCount()>0)
      assert.match(file.getTitle(),/de demonstração da Orlevet/)
      if (model==='nfce') {
        assert.equal(file.getPageCount(),1)
        assert.ok(Math.abs(file.getPage(0).getWidth()-80*72/25.4)<0.01)
        assert.match(file.getSubject(),/SEM VALOR FISCAL/)
      }
      assert.match((await get(root+'/'+model+'/pdf?baixar=1',allowed)).headers.get('content-disposition'),/^attachment/)
    }
    assert.equal((await one(db,'SELECT count(*) AS n FROM fiscal_documents')).n,0)
    assert.equal((await one(db,'SELECT count(*) AS n FROM fiscal_settings')).n,0)
    await run(db,'DELETE FROM fiscal_lab_access WHERE user_id=?',id)
    assert.equal((await get(root,allowed)).status,403)
  } finally {
    await new Promise(resolve=>server.close(resolve))
    db.close()
  }
})
