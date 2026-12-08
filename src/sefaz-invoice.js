import { createHash, randomInt, sign as signBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { SignedXml } from 'xml-crypto'
import { validateXML } from 'xmllint-wasm'
import { ufCodes } from './sefaz-distribution.js'
import { authorityFor, authorizationXml, element, elements, modelCode, nfeNamespace, node, tpAmb } from './sefaz-soap.js'
import { hasReformTax, invoiceTaxTotals, itemTaxes } from './sefaz-taxes.js'

const namespaces={
  canonical:'http://www.w3.org/TR/2001/REC-xml-c14n-20010315',
  ds:'http://www.w3.org/2000/09/xmldsig#'
}
const header='<?xml version="1.0" encoding="UTF-8"?>'
const accessCheck=base=>{
  const sum=[...base].reverse().reduce((acc,n,index)=>acc+Number(n)*(index%8+2),0)
  const digit=11-sum%11
  return digit>9?'0':String(digit)
}
const currency=value=>Number(value).toFixed(2)
const pad=(value,width)=>String(value).padStart(width,'0')
const xsdFile=fileName=>({fileName,contents:readFileSync(new URL('./catalog/sefaz/'+fileName,import.meta.url),'utf8')})
const schemas={submission:xsdFile('enviNFe_v4.00.xsd'),authorized:xsdFile('procNFe_v4.00.xsd')}
const preload=['leiauteNFe_v4.00','tiposBasico_v4.00','DFeTiposBasicos_v1.00','xmldsig-core-schema_v1.01'].map(name=>xsdFile(name+'.xsd'))
const timeZones={AC:'America/Rio_Branco',AM:'America/Manaus',RR:'America/Boa_Vista',RO:'America/Porto_Velho',
  MT:'America/Cuiaba',MS:'America/Campo_Grande'}
export function fiscalDateTime(uf,now=new Date()) {
  const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:timeZones[uf]||'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'longOffset'})
  const f=Object.fromEntries(formatter.formatToParts(now).map(({type,value})=>[type,value]))
  return `${f.year}-${f.month}-${f.day}T${f.hour}:${f.minute}:${f.second}${f.timeZoneName.slice(3)}`
}

export async function validateFiscalXml(text,kind='submission') {
  return validateXML({xml:[{fileName:'documento.xml',contents:text}],schema:[schemas[kind]],preload,maxMemoryPages:512})
}

function address(name,{street,streetNumber,district,cityCode,city,uf,postal}) {
  return node(name,elements({
    xLgr:street,nro:streetNumber,xBairro:district,cMun:cityCode,xMun:city,UF:uf,CEP:postal,cPais:'1058',xPais:'BRASIL'
  }))
}
function emit(invoice) {
  return node('emit',elements({CNPJ:invoice.cnpj_emitente,xNome:invoice.nome_emitente,xFant:invoice.nome_fantasia_emitente})+
    address('enderEmit',{street:invoice.logradouro_emitente,streetNumber:invoice.numero_emitente,district:invoice.bairro_emitente,cityCode:invoice.codigo_municipio_emitente,
      city:invoice.municipio_emitente,uf:invoice.uf_emitente,postal:invoice.cep_emitente})+
    elements({IE:invoice.inscricao_estadual_emitente,CRT:invoice.regime_tributario_emitente}))
}
function dest(invoice,nfe) {
  if (!invoice.cpf_destinatario&&!invoice.cnpj_destinatario) return ''
  return node('dest',elements({CNPJ:invoice.cnpj_destinatario,CPF:invoice.cpf_destinatario,xNome:invoice.nome_destinatario})+
    (nfe?address('enderDest',{street:invoice.logradouro_destinatario,streetNumber:invoice.numero_destinatario,district:invoice.bairro_destinatario,
      cityCode:invoice.codigo_municipio_destinatario,city:invoice.municipio_destinatario,uf:invoice.uf_destinatario,postal:invoice.cep_destinatario}):'')+
    elements({indIEDest:invoice.indicador_inscricao_estadual_destinatario||'9',IE:invoice.inscricao_estadual_destinatario}))
}
function itemXml(item,forceName,bad) {
  const product=node('prod',elements({
    cProd:item.codigo_produto,cEAN:item.codigo_barras_comercial||'SEM GTIN',
    xProd:forceName?'NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL':item.descricao,NCM:item.codigo_ncm
  })+(item.codigo_cest?elements({CEST:item.codigo_cest}):'')+elements({
    cBenef:item.codigo_beneficio_fiscal,EXTIPI:item.codigo_ex_tipi,CFOP:item.cfop,uCom:item.unidade_comercial,
    qCom:item.quantidade_comercial,vUnCom:currency(item.valor_unitario_comercial),vProd:currency(item.valor_bruto),
    cEANTrib:item.codigo_barras_tributavel||'SEM GTIN',uTrib:item.unidade_tributavel,qTrib:item.quantidade_tributavel,
    vUnTrib:Number(item.valor_unitario_tributavel).toFixed(10),vDesc:item.valor_desconto?currency(item.valor_desconto):undefined,
    indTot:item.inclui_no_total,nFCI:item.numero_fci
  }))
  return `<det nItem="${item.numero_item}">${product}${itemTaxes(item,bad)}${element('infAdProd',item.informacoes_adicionais_item)}
    ${hasReformTax(item)?element('vItem',currency(item.valor_bruto-item.valor_desconto)):''}</det>`.replace(/>\s+</g,'><')
}
function paymentXml(invoice) {
  const [payment]=invoice.formas_pagamento
  const amount=currency(payment.valor_pagamento+invoice.troco)
  const items=elements({tPag:payment.forma_pagamento,vPag:amount})
  const card=payment.tipo_integracao?node('card',elements({tpIntegra:payment.tipo_integracao})):''
  return node('pag',node('detPag',items+card)+element('vTroco',invoice.troco?currency(invoice.troco):undefined))
}
function responsible(profile,credentials,environment,key) {
  if (!profile.tech_cnpj) return ''
  const csrt=credentials['csrt_'+environment]
  return node('infRespTec',elements({
    CNPJ:profile.tech_cnpj,xContato:profile.tech_contact,email:profile.tech_email,fone:profile.tech_phone,
    idCSRT:csrt?pad(profile['id_csrt_'+environment],2):undefined,
    hashCSRT:csrt?createHash('sha1').update(csrt+key).digest('base64'):undefined
  }))
}
export function nfceSupplement(authority,key,env,profile,credentials,offline) {
  const version=profile['qr_version_'+env]||'3'
  let params=`${key}|${version}|${tpAmb(env)}`
  if (offline) params+='|'+offline.issuedAt.slice(8,10)+'|'+currency(offline.total)
  if (version==='2') {
    if (offline) params+='|'+Buffer.from(offline.digest,'ascii').toString('hex').toUpperCase()
    params+='|'+Number(profile['id_csc_'+env])
    params+='|'+createHash('sha1').update(params+credentials['csc_'+env]).digest('hex').toUpperCase()
  } else if (offline) {
    params+='|'+(offline.cpf?'2':'')+'|'+(offline.cpf||'')
    params+='|'+signBytes('RSA-SHA1',Buffer.from(params),offline.signingKey).toString('base64')
  }
  const join=authority.qr.includes('?')?'&':'?'
  return node('infNFeSupl',elements({qrCode:authority.qr+join+'p='+params,urlChave:authority.publicConsult}))
}
function assembleInvoice(invoice,profile,credentials,model,environment,bad,mode,presentation=false) {
  if (invoice.items.length>990) bad('A nota suporta até 990 itens.')
  if (model==='nfce'&&invoice.cnpj_destinatario) bad('Para venda a destinatário identificado por CNPJ, use NF-e modelo 55.')
  const fiscalDate=mode.issuedAt||invoice.data_emissao
  const emissionType=mode.type
  const uf=profile.uf
  const nfe=model==='nfe'
  const code=modelCode(model)
  let key='0'.repeat(44)
  let random=presentation?'00000000':mode.key?.slice(35,43)
  if (!presentation) {
    const cap=candidate=>candidate!==Number(invoice.numero)&&!/^([0-9])\1{7}$/.test(String(candidate))
    if (!random) {
      do { random=String(randomInt(10000000,100000000)) } while (!cap(Number(random)))
    }
    const base=[ufCodes[uf],fiscalDate.slice(2,4)+fiscalDate.slice(5,7),profile.cnpj,code,pad(invoice.serie,3),pad(invoice.numero,9),emissionType,random].join('')
    key=base+accessCheck(base)
  }
  if (mode.key&&mode.key!==key) bad('A correção alteraria a chave da nota em contingência. Confira os dados originais do emitente.')
  const head=node('ide',elements({
    cUF:ufCodes[uf],cNF:random,natOp:invoice.natureza_operacao,mod:code,serie:invoice.serie,nNF:invoice.numero,dhEmi:fiscalDate,
    tpNF:'1',idDest:'1',cMunFG:invoice.codigo_municipio_emitente,tpImp:nfe?'1':'4',tpEmis:emissionType,cDV:key[43],tpAmb:tpAmb(environment),
    finNFe:'1',indFinal:'1',indPres:'1',procEmi:'0',verProc:'Orlevet 1.0',
    dhCont:emissionType==='1'?undefined:mode.at,xJust:emissionType==='1'?undefined:mode.reason
  }))
  const inner=head+emit(invoice)+dest(invoice,nfe)+invoice.items.map((item,index)=>
    itemXml(item,!presentation&&!nfe&&environment==='homologacao'&&index===0,bad)).join('')+
    invoiceTaxTotals(invoice.items,invoice,bad)+node('transp',elements({modFrete:'9'}))+paymentXml(invoice)+
    (presentation?node('infAdic',element('infCpl','DEMONSTRACAO ORLEVET - SEM VALOR FISCAL - DADOS FICTICIOS')):'')+
    responsible(profile,credentials,environment,key)
  return {key,definition:`<infNFe Id="NFe${key}" versao="4.00">${inner}</infNFe>`,fiscalDate}
}

export const demoQrText='ORLEVET | DEMONSTRACAO | SEM VALOR FISCAL'

export function presentationInvoice(invoice,model,bad) {
  const {key,definition}=assembleInvoice(invoice,{uf:invoice.uf_emitente,cnpj:invoice.cnpj_emitente},{},
    model,'homologacao',bad,{type:'1'},true)
  const supplement=model==='nfce'?node('infNFeSupl',element('qrCode',demoQrText)):''
  return {key,xml:`${header}<!-- DEMONSTRACAO ORLEVET, SEM VALOR FISCAL. XML FICTICIO SEM PROTOCOLO. -->
    <NFe xmlns="${nfeNamespace}">${definition}${supplement}</NFe>`}
}

export async function prepareInvoice(invoice,profile,credentials,cert,model,environment,bad,mode={type:'1'}) {
  const {key,definition,fiscalDate}=assembleInvoice(invoice,profile,credentials,model,environment,bad,mode)
  const emissionType=mode.type
  const nfe=model==='nfe'
  const sign=new SignedXml({privateKey:cert.signingKey,publicCert:cert.certificate,idAttributes:['Id'],
    canonicalizationAlgorithm:namespaces.canonical,signatureAlgorithm:namespaces.ds+'rsa-sha1'})
  sign.addReference({xpath:"/*[local-name()='NFe']/*[local-name()='infNFe']",digestAlgorithm:namespaces.ds+'sha1',
    transforms:[namespaces.ds+'enveloped-signature',namespaces.canonical]})
  const authority=authorityFor(profile.uf,model,environment,emissionType)
  sign.computeSignature(`<NFe xmlns="${nfeNamespace}">${definition}</NFe>`,{
    location:{reference:"/*[local-name()='NFe']",action:'append'}
  })
  let signed=sign.getSignedXml()
  const digest=sign.getSignatureXml().match(/<DigestValue>([A-Za-z0-9+/=]+)<\/DigestValue>/)?.[1]
  if (!digest) bad('Não foi possível confirmar o resumo criptográfico da nota assinada.')
  if (!nfe) {
    const offline=emissionType==='9'?{issuedAt:fiscalDate,total:invoice.valor_total,cpf:invoice.cpf_destinatario,digest,signingKey:cert.signingKey}:null
    const supplement=nfceSupplement(authority,key,environment,profile,credentials,offline)
    signed=signed.replace('</infNFe>','</infNFe>'+supplement)
  }
  const lot=String(randomInt(10000000000000,100000000000000))
  const check=await validateFiscalXml(authorizationXml(signed,lot))
  if (!check.valid) {
    // Extract the schema field without echoing customer values or the signed XML.
    const field=check.errors[0]?.message.match(/Element '(?:\{[^}]+\})?([A-Za-z0-9_]+)'/)?.[1]
    bad('O XML da nota não passou na validação da SEFAZ'+(field?' no campo '+field:'')+'. Revise os dados fiscais informados.')
  }
  return {key,digest,signed,lot,issuedAt:fiscalDate}
}
export const authorizedInvoiceXml=(signed,protocolXml)=>
  `${header}<nfeProc xmlns="${nfeNamespace}" versao="4.00">${signed}${protocolXml}</nfeProc>`
