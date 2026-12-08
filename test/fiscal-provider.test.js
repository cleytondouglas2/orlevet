import assert from 'node:assert/strict'
import { test } from 'node:test'
import { focusProvider } from '../src/fiscal-provider.js'
import { authorityFor, nfeNamespace, sefazIssuer } from '../src/sefaz-soap.js'
import { fiscalDateTime, nfceSupplement } from '../src/sefaz-invoice.js'

test('historical provider only consults/serves old files and keeps credentials on the original server', async () => {
  const requests=[]
  const provider=focusProvider(async (url,options)=>{
    requests.push([url.href,options])
    return new Response(JSON.stringify({status:'processando_autorizacao'}),{status:200})
  })
  await provider.consult('producao','token-prd','nfe','ref')
  await provider.download('homologacao','token-hml','/arquivo')
  await assert.rejects(()=>provider.download('homologacao','token-hml','//unexpected.example/xml'))
  assert.equal(requests.length,2)
  assert.equal(requests[0][0],'https://api.focusnfe.com.br/v2/nfe/ref')
  assert.equal(requests[0][1].redirect,'error')
  assert.equal(requests[0][1].headers.Authorization,'Basic '+Buffer.from('token-prd:').toString('base64'))
  assert.equal(requests[1][0],'https://homologacao.focusnfe.com.br/arquivo')
})

test('direct endpoints are separated by state, model and environment',()=>{
  const sp=authorityFor('SP','nfce','producao')
  assert.equal(sp.authorize,'https://nfce.fazenda.sp.gov.br/ws/NFeAutorizacao4.asmx')
  assert.equal(authorityFor('SP','nfe','producao').authorize,'https://nfe.fazenda.sp.gov.br/ws/nfeautorizacao4.asmx')
  assert.equal(authorityFor('SC','nfe','producao').name,'SVRS')
  assert.equal(authorityFor('MA','nfe','homologacao').name,'SVAN')
  assert.equal(authorityFor('SP','nfe','unknown'),null)
  assert.equal(authorityFor('XX','nfe','producao'),null)
  assert.equal(fiscalDateTime('AC',new Date('2026-12-08T03:09:00Z')),'2026-12-07T22:09:00-05:00')
  assert.equal(fiscalDateTime('SP',new Date('2026-12-08T03:09:00Z')),'2026-12-08T00:09:00-03:00')
})

test('NFC-e online QR codes support version 3 and the version 2 CSC hash without exposing the CSC',()=>{
  const key='35261211444777000161650010000000011412345670'
  const config=authorityFor('SP','nfce','producao')
  const v3=nfceSupplement(config,key,'producao',{}, {})
  assert.match(v3,new RegExp(key+'\\|3\\|1</qrCode>'))
  const v2=nfceSupplement(config,key,'producao',{qr_version_producao:'2',id_csc_producao:'000001'},{csc_producao:'token-secreto-fake'})
  assert.match(v2,new RegExp(key+'\\|2\\|1\\|1\\|[A-F0-9]{40}</qrCode>'))
  assert.doesNotMatch(v2,/token-secreto-fake/)
})

test('direct consult ignores a response for a different environment or access key',async()=>{
  const key='35261211444777000161550010000000011412345670'
  const consult=(returnedKey,amb)=>sefazIssuer(async(url,action,payload)=>{
    assert.equal(url,'https://homologacao.nfe.fazenda.sp.gov.br/ws/nfeconsultaprotocolo4.asmx')
    assert.match(payload,new RegExp(key))
    return `<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body>
    <nfeConsultaNFResponse xmlns="${action.slice(0,action.lastIndexOf('/'))}"><nfeConsultaNFResult>
    <retConsSitNFe xmlns="${nfeNamespace}" versao="4.00"><tpAmb>${amb}</tpAmb><cStat>217</cStat>
      <chNFe>${returnedKey}</chNFe></retConsSitNFe></nfeConsultaNFResult></nfeConsultaNFResponse></s:Body></s:Envelope>`
  }).consult({model:'nfe',uf:'SP',environment:'homologacao',key,cert:{}})
  assert.equal((await consult(key,'2')).code,'217')
  await assert.rejects(consult(key,'1'))
  await assert.rejects(consult('3'.repeat(44),'2'))
})
