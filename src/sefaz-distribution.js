import { readFileSync } from 'node:fs'
import { request } from 'node:https'
import { getCACertificates } from 'node:tls'
import { gunzipSync } from 'node:zlib'
import forge from 'node-forge'
import { SaxesParser } from 'saxes'
import { isValidGtin } from './catalog-text.js'

export const maxInvoiceBytes=700*1024
const portal='http://www.portalfiscal.inf.br/nfe'
const service=portal+'/wsdl/NFeDistribuicaoDFe'
const soap='http://www.w3.org/2003/05/soap-envelope'
const endpoint='https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx'
export const ufCodes={RO:'11',AC:'12',AM:'13',RR:'14',PA:'15',AP:'16',TO:'17',MA:'21',PI:'22',CE:'23',RN:'24',PB:'25',PE:'26',AL:'27',SE:'28',BA:'29',
  MG:'31',ES:'32',RJ:'33',SP:'35',PR:'41',SC:'42',RS:'43',MS:'50',MT:'51',GO:'52',DF:'53'}
const utf8=new TextDecoder('utf-8',{fatal:true})
const roots=readFileSync(new URL('./trust/icp-brasil-root.pem',import.meta.url),'utf8')
export const sefazClientCa=[...getCACertificates('default'),roots]

export class DistributionError extends Error {
  constructor(message,code) {
    super(message)
    this.code=code
  }
}
const malformed=()=>new DistributionError('O XML da NF-e está incompleto ou tem um formato inválido.')
const unavailable=()=>new DistributionError('O Ambiente Nacional da SEFAZ não respondeu à consulta com o certificado da empresa. Tente novamente mais tarde.')

function readXml(xml,maxBytes) {
  if (Buffer.byteLength(xml)>maxBytes) throw malformed()
  const parser=new SaxesParser({xmlns:true})
  const stack=[]
  let root, nodes=0
  parser.on('doctype',()=>{throw malformed()})
  parser.on('error',()=>{throw malformed()})
  parser.on('opentag',tag=>{
    if (++nodes>90000||stack.length>40) throw malformed()
    const node={name:tag.local,ns:tag.uri,attrs:tag.attributes,text:'',children:[]}
    if (stack.length) stack.at(-1).children.push(node)
    else root=node
    stack.push(node)
  })
  parser.on('closetag',()=>stack.pop())
  const text=value=>{if (stack.length) stack.at(-1).text+=value}
  parser.on('text',text)
  parser.on('cdata',text)
  parser.write(xml).close()
  if (!root) throw malformed()
  return root
}
const named=(node,name,ns=portal)=>(node?.children||[]).filter(child=>child.name===name&&child.ns===ns)
function single(node,name,ns) {
  const list=named(node,name,ns)
  if (list.length!==1) throw malformed()
  return list[0]
}
function read(node,name,max) {
  const child=single(node,name)
  const value=child.text.trim()
  if (child.children.length||!value||value.length>max) throw malformed()
  return value
}
const attr=(node,key)=>node.attrs[key]?.value
export function validInvoiceKey(key) {
  if (!/^\d{44}$/.test(key)||!Object.values(ufCodes).includes(key.slice(0,2))||
    !/^(0[1-9]|1[0-2])$/.test(key.slice(4,6))||key.slice(20,22)!=='55') return false
  const sum=[...key.slice(0,43)].reverse().reduce((total,digit,i)=>total+Number(digit)*(2+i%8),0)
  const check=11-sum%11
  return Number(key[43])===(check>=10?0:check)
}

export function invoiceFromXml(xml,destination,expectedKey) {
  const root=readXml(xml,maxInvoiceBytes)
  if (root.name!=='nfeProc'||root.ns!==portal||attr(root,'versao')!=='4.00')
    throw new DistributionError('Selecione o XML autorizado da NF-e (modelo 55), com o protocolo SEFAZ.')
  const info=single(single(root,'NFe'),'infNFe')
  const header=single(info,'ide'), issuer=single(info,'emit')
  const recipient=named(info,'dest')
  if (recipient.length!==1||named(recipient[0],'CNPJ').length!==1||read(recipient[0],'CNPJ',14)!==destination)
    throw new DistributionError('O CNPJ destinatário da NF-e deve ser o mesmo da empresa e do seu certificado digital.')
  const protocol=single(single(root,'protNFe'),'infProt')
  const key=read(protocol,'chNFe',44), issuerId=read(issuer,'CNPJ',14)
  const series=read(header,'serie',3), number=read(header,'nNF',9)
  const issuedAt=read(header,'dhEmi',35)
  if (!validInvoiceKey(key)||expectedKey&&key!==expectedKey||attr(info,'Id')!=='NFe'+key||
    read(header,'mod',2)!=='55'||key.slice(6,20)!==issuerId||key.slice(0,2)!==read(header,'cUF',2)||
    key.slice(22,25)!==series.padStart(3,'0')||key.slice(25,34)!==number.padStart(9,'0')||
    !/^\d{4}-\d\d-\d\dT/.test(issuedAt)||!Number.isFinite(Date.parse(issuedAt))) throw malformed()
  if (read(header,'tpAmb',1)!=='1'||read(protocol,'tpAmb',1)!=='1')
    throw new DistributionError('O estoque recebe somente NF-e autorizada em produção.')
  if (!['100','150'].includes(read(protocol,'cStat',3)))
    throw new DistributionError('O protocolo não indica uma NF-e autorizada.')
  const authorization=read(protocol,'nProt',17)
  const digest=read(protocol,'digVal',88)
  const amount=read(single(single(info,'total'),'ICMSTot'),'vNF',17)
  if (!/^\d{1,13}\.\d{2}$/.test(amount)||!/^\d{15,17}$/.test(authorization)) throw malformed()
  const rows=named(info,'det')
  if (!rows.length||rows.length>990) throw malformed()
  const seen=new Set()
  const items=rows.map(row=>{
    const index=attr(row,'nItem'), product=single(row,'prod')
    if (!/^[1-9]\d{0,2}$/.test(index||'')||Number(index)>990||seen.has(index)) throw malformed()
    seen.add(index)
    const gtin=read(product,'cEAN',14), quantity=read(product,'qCom',16)
    if (!/^\d{1,11}(\.\d{1,4})?$/.test(quantity)||Number(quantity)<=0) throw malformed()
    const amount=named(product,'vProd').length?read(product,'vProd',17):null
    if (amount&&!/^\d{1,13}\.\d{2}$/.test(amount)) throw malformed()
    const lots=named(product,'rastro').map(lot=>{
      const batch=read(lot,'nLote',20), units=read(lot,'qLote',16), expires=read(lot,'dVal',10)
      if (!/^\d{1,11}(\.\d{1,4})?$/.test(units)||Number(units)<=0||
        !/^\d{4}-\d{2}-\d{2}$/.test(expires)||new Date(expires+'T00:00Z').toJSON()?.slice(0,10)!==expires) throw malformed()
      return {batch,units,expires}
    })
    return {index:Number(index),cfop:read(product,'CFOP',4),sku:read(product,'cProd',60),name:read(product,'xProd',120),gtin:isValidGtin(gtin)?gtin:null,
      ncm:read(product,'NCM',8),quantity,unit:read(product,'uCom',6),...(amount?{amount}:{}),...(lots.length?{lots}:{})}
  })
  return {key,issuerId,destination,series:Number(series),number:Number(number),issuedAt,authorization,digest,amount,
    issuer:read(issuer,'xNome',60),operation:read(header,'natOp',60),items}
}

export function decodeInvoice(bytes) {
  try { return utf8.decode(bytes) }
  catch { throw new DistributionError('Envie o XML da NF-e codificado em UTF-8.') }
}

export function inspectCompanyCertificate(credentials,cnpj,now=Date.now(),forSigning=false) {
  if (!credentials?.pfx||typeof credentials.pfx_password!=='string')
    throw new DistributionError('Cadastre um certificado digital A1 e a senha em Central fiscal → Certificado.')
  const pfx=Buffer.from(credentials.pfx,'base64')
  let holder,leaf,signingKey
  try {
    const {asn1,pki}=forge
    const bundle=forge.pkcs12.pkcs12FromAsn1(asn1.fromDer(forge.util.createBuffer(pfx)),true,credentials.pfx_password)
    const certs=bundle.getBags({bagType:pki.oids.certBag})[pki.oids.certBag]||[]
    const keys=[pki.oids.pkcs8ShroudedKeyBag,pki.oids.keyBag].flatMap(oid=>bundle.getBags({bagType:oid})[oid]||[])
    const key=keys.length===1?keys[0].key:null
    leaf=key?.n&&certs.find(({cert})=>cert.publicKey.n?.compareTo(key.n)===0&&cert.publicKey.e?.compareTo(key.e)===0)?.cert
    if (!leaf) throw new Error()
    if (forSigning) signingKey=pki.privateKeyToPem(key)
    const san=leaf.getExtension({id:'2.5.29.17'})
    const names=san?asn1.fromDer(san.value).value:[]
    const company=names.find(name=>{
      const id=name.value?.[0]
      return name.tagClass===asn1.Class.CONTEXT_SPECIFIC&&name.type===0&&id?.type===asn1.Type.OID&&
        asn1.derToOid(id.value)==='2.16.76.1.3.3'
    })
    const raw=company?.value[1]?.value?.[0]?.value
    holder=typeof raw==='string'?Buffer.from(raw,'binary').toString('ascii'):null
  } catch {
    throw new DistributionError('Não foi possível abrir o certificado A1. Confira o PFX/P12 e a senha.')
  }
  if (!/^\d{14}$/.test(cnpj)||holder!==cnpj)
    throw new DistributionError('Use o e-CNPJ A1 com o mesmo CNPJ completo cadastrado na Central fiscal.')
  if (now<+leaf.validity.notBefore||now>+leaf.validity.notAfter)
    throw new DistributionError('O certificado digital da empresa está fora do período de validade.')
  return {pfx,passphrase:credentials.pfx_password,validUntil:+leaf.validity.notAfter,
    ...(forSigning?{signingKey,certificate:forge.pki.certificateToPem(leaf)}:{})}
}

function exchange(payload,cert) {
  return new Promise((resolve,reject)=>{
    const req=request(endpoint,{method:'POST',agent:false,pfx:cert.pfx,passphrase:cert.passphrase,ca:sefazClientCa,minVersion:'TLSv1.2',
      signal:AbortSignal.timeout(14000),headers:{'Content-Type':'application/soap+xml; charset=utf-8; action="'+service+'/nfeDistDFeInteresse"',
        'Content-Length':Buffer.byteLength(payload)}},async response=>{
      try {
        if (response.statusCode!==200) { response.destroy(); throw unavailable() }
        const chunks=[]
        let length=0
        for await (const chunk of response) {
          length+=chunk.length
          if (length>5*1024*1024) throw unavailable()
          chunks.push(chunk)
        }
        resolve(decodeInvoice(Buffer.concat(chunks,length)))
      } catch (error) { reject(error) }
    })
    req.on('error',reject)
    req.end(payload)
  })
}

function distributionDocs(xml,token) {
  let ret
  try {
    const env=readXml(xml,5*1024*1024)
    if (env.name!=='Envelope'||env.ns!==soap) throw malformed()
    const result=single(single(single(env,'Body',soap),'nfeDistDFeInteresseResponse',service),'nfeDistDFeInteresseResult',service)
    ret=single(result,'retDistDFeInt')
    if (read(ret,'tpAmb',1)!=='1') throw malformed()
  } catch { throw unavailable() }
  const status=read(ret,'cStat',3)
  if (status==='656') throw new DistributionError('A SEFAZ limitou as consultas para este CNPJ. Aguarde uma hora antes de consultar novamente.',status)
  if (status==='137') throw new DistributionError('A SEFAZ ainda não disponibilizou essa NF-e para o CNPJ da empresa. Confira a chave e a liberação do XML no portal da NF-e.',status)
  if (status!=='138') throw new DistributionError('A SEFAZ recusou a consulta de distribuição (código '+(/^\d{3}$/.test(status)?status:'desconhecido')+'). Confira o certificado e o CNPJ.',status)
  let invoice
  for (const node of named(single(ret,'loteDistDFeInt'),'docZip')) {
    const schema=attr(node,'schema')||''
    if (!/^(procNFe|procEventoNFe|resEvento)_v[\d.]+\.xsd$/.test(schema)) continue
    let xml
    try {
      xml=decodeInvoice(gunzipSync(Buffer.from(node.text,'base64'),{maxOutputLength:maxInvoiceBytes}))
    } catch { throw new DistributionError('A SEFAZ devolveu um documento compactado inválido ou acima de 700 KB.') }
    if (schema.startsWith('procNFe_')) {
      if (invoice) throw new DistributionError('A SEFAZ retornou mais de um XML para a mesma consulta.')
      invoice=xml
      continue
    }
    const event=readXml(xml,maxInvoiceBytes)
    const data=event.name==='procEventoNFe'?single(single(event,'retEvento'),'infEvento'):event
    if (read(data,'chNFe',44)===token&&['110111','110112'].includes(read(data,'tpEvento',6))&&
      (event.name==='resEvento'||['135','136','155'].includes(read(data,'cStat',3))))
      throw new DistributionError('A SEFAZ retornou um evento de cancelamento para esta NF-e.')
  }
  if (!invoice) throw new DistributionError('A SEFAZ retornou apenas um resumo ou eventos. Conclua a manifestação aplicável fora da Orlevet, se exigida, e consulte novamente.')
  return invoice
}

export function sefazDistribution(transport=exchange) {
  return {
    async lookup({cnpj,uf,key,cert}) {
      const code=ufCodes[uf]
      if (!/^\d{14}$/.test(cnpj)||!code||!validInvoiceKey(key)) throw malformed()
      const payload=`<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="${soap}"><soap:Body>
        <nfeDistDFeInteresse xmlns="${service}"><nfeDadosMsg><distDFeInt xmlns="${portal}" versao="1.01">
        <tpAmb>1</tpAmb><cUFAutor>${code}</cUFAutor><CNPJ>${cnpj}</CNPJ><consChNFe><chNFe>${key}</chNFe></consChNFe>
        </distDFeInt></nfeDadosMsg></nfeDistDFeInteresse></soap:Body></soap:Envelope>`
      let response
      try { response=await transport(payload,cert) }
      catch { throw unavailable() }
      return distributionDocs(response,key)
    }
  }
}
