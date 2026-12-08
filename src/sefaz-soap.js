import { readFileSync } from 'node:fs'
import { request } from 'node:https'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { sefazClientCa, ufCodes } from './sefaz-distribution.js'

export const nfeNamespace='http://www.portalfiscal.inf.br/nfe'
const soapNs='http://www.w3.org/2003/05/soap-envelope'
const catalog=JSON.parse(readFileSync(new URL('./catalog/sefaz/services.json',import.meta.url),'utf8'))
const maxReply=1024*1024
const decoder=new TextDecoder('utf-8',{fatal:true})
export const tpAmb=environment=>({homologacao:'2',producao:'1'})[environment]
export const modelCode=model=>({nfe:'55',nfce:'65'})[model]
export const svcType=uf=>catalog['55'].states[uf]?.contingency
export function authorityFor(uf,model,environment,emissionType='1') {
  const amb=tpAmb(environment)
  const config=catalog[modelCode(model)]
  const state=config?.states[uf]
  if (!state||!amb) return null
  const delegate={'6':'SVCAN','7':'SVCRS'}[emissionType]
  if (delegate&&(model!=='nfe'||svcType(uf)!==emissionType)) return null
  const name=delegate||state.authority
  const endpoints=config.authorities[name][amb]
  return {...endpoints,...state[amb],name}
}

const services={
  authorize:['NFeAutorizacao4','nfeAutorizacaoLote','retEnviNFe'],
  receipt:['NFeRetAutorizacao4','nfeRetAutorizacaoLote','retConsReciNFe'],
  consult:['NFeConsultaProtocolo4','nfeConsultaNF','retConsSitNFe'],
  status:['NFeStatusServico4','nfeStatusServicoNF','retConsStatServ']
}
export class SefazError extends Error {
  constructor(message,{unavailable=false}={}) { super(message); this.unavailable=unavailable }
}
const noReply=()=>new SefazError('A SEFAZ não devolveu uma resposta válida para esta operação.')
export const xml=(value)=>String(value??'').replace(/[<>&"'\r\n\t]/g,char=>
  ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;','\r':' ','\n':' ','\t':' '})[char])
export const element=(name,value)=>value===undefined||value===null||value===''?'':`<${name}>${xml(value)}</${name}>`
export const node=(name,content)=>`<${name}>${content}</${name}>`
export const elements=(values)=>Object.entries(values).map(([name,value])=>element(name,value)).join('')

function exchange(endpoint,action,payload,cert,operation) {
  return new Promise((resolve,reject)=>{
    const req=request(endpoint,{method:'POST',agent:false,pfx:cert.pfx,passphrase:cert.passphrase,ca:sefazClientCa,
      minVersion:'TLSv1.2',signal:AbortSignal.timeout(operation==='status'?6500:16000),headers:{
        'Content-Type':'application/soap+xml; charset=utf-8; action="'+action+'"',
        'Content-Length':Buffer.byteLength(payload)
      }},async response=>{
      try {
        if (response.statusCode!==200) {
          response.destroy()
          throw new SefazError('A SEFAZ respondeu com HTTP '+response.statusCode+'.',
            {unavailable:[502,503,504].includes(response.statusCode)})
        }
        const chunks=[]
        let length=0
        for await (const chunk of response) {
          length+=chunk.length
          if (length>maxReply) throw noReply()
          chunks.push(chunk)
        }
        resolve(decoder.decode(Buffer.concat(chunks,length)))
      } catch (error) { reject(error) }
    })
    req.on('error',reject)
    req.end(payload)
  })
}
function parse(xmlText) {
  if (typeof xmlText!=='string'||Buffer.byteLength(xmlText)>maxReply||/<!DOCTYPE\b|<!ENTITY\b/i.test(xmlText)) throw noReply()
  return new DOMParser({onError:()=>{throw noReply()}}).parseFromString(xmlText,'application/xml').documentElement
}
const children=(parent,name,space=nfeNamespace)=>Array.from(parent?.childNodes||[]).filter(entry=>entry.nodeType===1&&entry.localName===name&&entry.namespaceURI===space)
function child(parent,name,space) {
  const matches=children(parent,name,space)
  if (matches.length>1) throw noReply()
  return matches[0]
}
const text=(parent,name)=>child(parent,name)?.textContent.trim()
function serializeProtocol(protocol) {
  return new XMLSerializer().serializeToString(protocol)
}
function responseData(response,ns,method,rootName) {
  const envelope=parse(response)
  if (envelope.localName!=='Envelope'||envelope.namespaceURI!==soapNs) throw noReply()
  const body=child(envelope,'Body',soapNs)
  const wrapper=child(body,method+'Response',ns)
  const container=child(wrapper||body,method+'Result',ns)||child(wrapper||body,'nfeResultMsg',ns)
  const data=child(container||wrapper||body,rootName)
  if (data) return data
  if (container?.textContent.trim().startsWith('<')) {
    const inner=parse(container.textContent.trim())
    if (inner.localName===rootName&&inner.namespaceURI===nfeNamespace) return inner
  }
  throw noReply()
}
function readResult(response,operation,requestEnvironment,requestedKey) {
  const [service,method,rootName]=services[operation]
  const ns=nfeNamespace+'/wsdl/'+service
  const data=responseData(response,ns,method,rootName)
  if (!data||data.getAttribute('versao')!=='4.00'||text(data,'tpAmb')!==tpAmb(requestEnvironment)) throw noReply()
  const code=text(data,'cStat')
  if (!/^\d{3}$/.test(code||'')) throw noReply()
  const result={code,message:(text(data,'xMotivo')||'').slice(0,240),key:text(data,'chNFe'),
    receipt:text(child(data,'infRec'),'nRec')||text(data,'nRec')}
  if (operation==='consult'&&result.key!==requestedKey) throw noReply()
  const protocols=children(data,'protNFe')
  if (protocols.length>1) throw noReply()
  if (protocols.length) {
    const protocol=protocols[0]
    const detail=child(protocol,'infProt')
    const key=text(detail,'chNFe'), status=text(detail,'cStat')
    if (protocol.getAttribute('versao')!=='4.00'||!/^\d{3}$/.test(status||'')||
      text(detail,'tpAmb')!==tpAmb(requestEnvironment)||key!==requestedKey) throw noReply()
    result.protocol={code:status,key,number:text(detail,'nProt'),digest:text(detail,'digVal'),
      receivedAt:text(detail,'dhRecbto'),message:(text(detail,'xMotivo')||'').slice(0,240),xml:serializeProtocol(protocol)}
  }
  return result
}
function registryResult(response,ns,method,uf,cnpj) {
  const data=responseData(response,ns,method,'retConsCad')
  const info=child(data,'infCons')
  const code=text(info,'cStat')
  if (data.getAttribute('versao')!=='2.00'||text(info,'UF')!==uf||text(info,'CNPJ')!==cnpj||
    !/^\d{3}$/.test(code||'')) throw noReply()
  const records=['111','112'].includes(code)?children(info,'infCad').flatMap(entry=>{
    const ie=text(entry,'IE'), state=text(entry,'cSit')
    if (text(entry,'CNPJ')!==cnpj||text(entry,'UF')!==uf||!/^\d{2,14}$/.test(ie||'')||!['0','1'].includes(state)) return []
    return [{ie,active:state==='1',nfe:text(entry,'indCredNFe')}]
  }):[]
  return {code,records,message:(text(info,'xMotivo')||'').slice(0,240)}
}
export const authorizationXml=(signed,id)=>`<enviNFe xmlns="${nfeNamespace}" versao="4.00"><idLote>${id}</idLote><indSinc>1</indSinc>${signed}</enviNFe>`
export function sefazIssuer(transport=exchange) {
  async function send(operation,options,payload) {
    const {uf,model,environment,cert,key,emissionType}=options
    const authority=authorityFor(uf,model,environment,emissionType)
    if (!authority) throw noReply()
    const [service,method]=services[operation]
    const ns=nfeNamespace+'/wsdl/'+service
    const envelope=`<?xml version="1.0" encoding="UTF-8"?><soap:Envelope xmlns:soap="${soapNs}"><soap:Body><nfeDadosMsg xmlns="${ns}">${payload}</nfeDadosMsg></soap:Body></soap:Envelope>`
    try { return readResult(await transport(authority[operation],ns+'/'+method,envelope,cert,operation),operation,environment,key) }
    catch (error) {
      if (error instanceof SefazError) throw error
      if (error.name==='AbortError'||error.name==='TimeoutError'||['ECONNREFUSED','ETIMEDOUT','EAI_AGAIN','EHOSTUNREACH'].includes(error.code))
        throw new SefazError('Sem conexão com o autorizador estadual.',{unavailable:true})
      throw noReply()
    }
  }
  return {
    authorize:options=>send('authorize',options,authorizationXml(options.signed,options.lot)),
    consult:options=>send('consult',options,`<consSitNFe xmlns="${nfeNamespace}" versao="4.00">${elements({
      tpAmb:tpAmb(options.environment),xServ:'CONSULTAR',chNFe:options.key
    })}</consSitNFe>`),
    receipt:options=>send('receipt',options,`<consReciNFe xmlns="${nfeNamespace}" versao="4.00">${elements({
      tpAmb:tpAmb(options.environment),nRec:options.receipt
    })}</consReciNFe>`),
    async registry({uf,cnpj,cert}) {
      const config=authorityFor(uf,'nfe','producao')?.registry
      if (!config||!/^\d{14}$/.test(cnpj)) throw noReply()
      const {method,endpoint}=config
      const ns=nfeNamespace+'/wsdl/CadConsultaCadastro4'
      const input=`<ConsCad xmlns="${nfeNamespace}" versao="2.00">${node('infCons',elements({xServ:'CONS-CAD',UF:uf,CNPJ:cnpj}))}</ConsCad>`
      const header=`<soap:Header><nfeCabecMsg xmlns="${ns}">${elements({cUF:ufCodes[uf],versaoDados:'2.00'})}</nfeCabecMsg></soap:Header>`
      const body=uf==='MT'?node('nfeDadosMsg',input):input
      const payload=`<?xml version="1.0" encoding="UTF-8"?><soap:Envelope xmlns:soap="${soapNs}">${header}<soap:Body><nfeDadosMsg xmlns="${ns}">${body}</nfeDadosMsg></soap:Body></soap:Envelope>`
      return registryResult(await transport(endpoint,ns+'/'+method,payload,cert),ns,method,uf,cnpj)
    },
    status:options=>send('status',options,`<consStatServ xmlns="${nfeNamespace}" versao="4.00">${elements({
      tpAmb:tpAmb(options.environment),cUF:ufCodes[options.uf],xServ:'STATUS'
    })}</consStatServ>`)
  }
}
