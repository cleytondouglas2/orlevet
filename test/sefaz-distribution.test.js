import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { inspectCompanyCertificate, invoiceFromXml, sefazDistribution, validInvoiceKey } from '../src/sefaz-distribution.js'

const ns='http://www.portalfiscal.inf.br/nfe'
const service=ns+'/wsdl/NFeDistribuicaoDFe'
const cnpj='11444777000161'
const stem='3526121234567800019555001000000123141234567'
const remainder=11-[...stem].reverse().reduce((sum,n,i)=>sum+Number(n)*(i%8+2),0)%11
const key=stem+(remainder>=10?0:remainder)
const soap=(status,docs='')=>`<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body>
  <nfeDistDFeInteresseResponse xmlns="${service}"><nfeDistDFeInteresseResult>
  <retDistDFeInt xmlns="${ns}" versao="1.01"><tpAmb>1</tpAmb><cStat>${status}</cStat>${docs}</retDistDFeInt>
  </nfeDistDFeInteresseResult></nfeDistDFeInteresseResponse></s:Body></s:Envelope>`
const zip=(schema,xml)=>`<docZip schema="${schema}" NSU="000000000000005">${gzipSync(xml).toString('base64')}</docZip>`

test('the access key checksum is checked and the authority request only queries the intended company and key',async()=>{
  assert.equal(validInvoiceKey(key),true)
  assert.equal(validInvoiceKey(key.slice(0,-1)+((Number(key.at(-1))+1)%10)),false)
  const original='<nfeProc>teste</nfeProc>'
  const cert={pfx:Buffer.from('no segredo enviado no XML'),passphrase:'senha de teste'}
  const client=sefazDistribution(async(payload,credentials)=>{
    assert.equal(credentials,cert)
    assert.match(payload,new RegExp('<CNPJ>'+cnpj+'</CNPJ>'))
    assert.match(payload,new RegExp('<consChNFe><chNFe>'+key+'</chNFe></consChNFe>'))
    assert.match(payload,/<tpAmb>1<\/tpAmb><cUFAutor>35<\/cUFAutor>/)
    assert.doesNotMatch(payload,/senha de teste|<distNSU>/)
    return soap('138','<loteDistDFeInt>'+zip('procNFe_v4.00.xsd',original)+'</loteDistDFeInt>')
  })
  assert.equal(await client.lookup({cnpj,uf:'SP',key,cert}),original)
  assert.throws(()=>invoiceFromXml('<!DOCTYPE nfeProc><nfeProc/>',cnpj,key),/formato inválido/)
})

test('distribution blocks consumption limits, summary-only results and cancellation events',async()=>{
  const cancelled=`<procEventoNFe xmlns="${ns}"><retEvento><infEvento><chNFe>${key}</chNFe><tpEvento>110111</tpEvento>
    <cStat>135</cStat></infEvento></retEvento></procEventoNFe>`
  const client=response=>sefazDistribution(async()=>response).lookup({cnpj,uf:'SP',key})
  await assert.rejects(client(soap('656')),error=>error.code==='656')
  await assert.rejects(client(soap('138','<loteDistDFeInt>'+zip('resNFe_v1.01.xsd','<resNFe/>')+'</loteDistDFeInt>')),/apenas um resumo/)
  await assert.rejects(client(soap('138','<loteDistDFeInt>'+zip('procNFe_v4.00.xsd','<nfeProc/>')+
    zip('procEventoNFe_v1.00.xsd',cancelled)+'</loteDistDFeInt>')),/cancelamento/)
})

test('an A1 PFX must have a matching private key, a valid date and the exact e-CNPJ otherName',()=>{
  const temp=mkdtempSync(join(tmpdir(),'orlevet-ecnpj-'))
  const pfxPassword='fixture-only'
  try {
    const cert=join(temp,'fixture.pem'), privateKey=join(temp,'fixture.key'), pfx=join(temp,'fixture.p12')
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=Certificado de teste',
      '-addext','subjectAltName=otherName:2.16.76.1.3.3;UTF8:'+cnpj,'-keyout',privateKey,'-out',cert],{stdio:'ignore'})
    execFileSync('openssl',['pkcs12','-export','-inkey',privateKey,'-in',cert,'-out',pfx,'-passout','pass:'+pfxPassword],{stdio:'ignore'})
    const credentials={pfx:readFileSync(pfx).toString('base64'),pfx_password:pfxPassword}
    assert.ok(inspectCompanyCertificate(credentials,cnpj).validUntil>Date.now())
    assert.throws(()=>inspectCompanyCertificate(credentials,'11444777009999'),/mesmo CNPJ completo/)
    assert.throws(()=>inspectCompanyCertificate(credentials,cnpj,Date.now()+2*86400000),/fora do período/)
    assert.throws(()=>inspectCompanyCertificate({...credentials,pfx_password:'errada'},cnpj),/Confira o PFX/)
  } finally { rmSync(temp,{recursive:true,force:true}) }
})
