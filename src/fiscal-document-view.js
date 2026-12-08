import { DOMParser } from '@xmldom/xmldom'
import qrcode from 'qrcode'
import { authorityFor, modelCode, nfeNamespace, tpAmb } from './sefaz-soap.js'
import { chip, e, icon, link } from './view.js'
import { fiscalHero, fiscalLayout } from './fiscal-layout.js'

const currency=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'})
const quantity=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:4})
const amount=value=>currency.format(Number(value))
const payments={'01':'Dinheiro','03':'Cartão de crédito','04':'Cartão de débito','17':'Pix','20':'Pix estático'}
const tags=(parent,name)=>Array.from(parent?.childNodes||[]).filter(child=>
  child.nodeType===1&&child.namespaceURI===nfeNamespace&&child.localName===name)
function tag(parent,name) {
  const nodes=tags(parent,name)
  if (nodes.length>1) throw new Error('Elemento fiscal duplicado.')
  return nodes[0]
}
const text=(node,name)=>tag(node,name)?.textContent.trim()||''
function date(value) {
  const parts=/^(\d{4})-(\d\d)-(\d\d)T(\d\d:\d\d(?::\d\d)?)/.exec(value)
  return parts?`${parts[3]}/${parts[2]}/${parts[1]} às ${parts[4]}`:'—'
}
function fiscalAddress(xml) {
  const street=[text(xml,'xLgr'),text(xml,'nro')].filter(Boolean).join(', ')
  const city=[text(xml,'xMun'),text(xml,'UF')].filter(Boolean).join(' / ')
  return [street,text(xml,'xBairro'),city,text(xml,'CEP')].filter(Boolean).join(' · ')
}

export function readFiscalDocument(xml,{model,environment,issuer,key,authorized},errors) {
  try {
    if (typeof xml!=='string'||Buffer.byteLength(xml)>1024*1024||/<!DOCTYPE\b|<!ENTITY\b/i.test(xml)) throw new Error()
    const doc=new DOMParser({onError:()=>{throw new Error()}}).parseFromString(xml,'application/xml').documentElement
    if (doc.namespaceURI!==nfeNamespace||doc.localName!==(authorized?'nfeProc':'NFe')) throw new Error()
    const nfe=authorized?tag(doc,'NFe'):doc
    const info=tag(nfe,'infNFe')
    const ide=tag(info,'ide')
    const emit=tag(info,'emit')
    const buyer=tag(info,'dest')
    const totals=tag(tag(info,'total'),'ICMSTot')
    const pay=tag(info,'pag')
    const authorization=authorized?tag(tag(doc,'protNFe'),'infProt'):null
    const actualKey=info?.getAttribute('Id').slice(3)
    if (info?.getAttribute('versao')!=='4.00'||text(ide,'mod')!==modelCode(model)||text(ide,'tpAmb')!==tpAmb(environment)||
      text(emit,'CNPJ')!==issuer||actualKey!==key||!/^\d{44}$/.test(actualKey||'')||
      authorized&&(text(authorization,'chNFe')!==key||text(authorization,'tpAmb')!==tpAmb(environment)||
        !['100','150'].includes(text(authorization,'cStat'))||!text(authorization,'nProt'))) throw new Error()
    const details=tags(info,'det')
    if (!details.length) throw new Error()
    return {
      model,environment,
      issuer:{name:text(emit,'xNome'),document:issuer,ie:text(emit,'IE'),address:fiscalAddress(tag(emit,'enderEmit')),uf:text(tag(emit,'enderEmit'),'UF')},
      buyer:{name:text(buyer,'xNome'),document:text(buyer,'CNPJ')||text(buyer,'CPF'),ie:text(buyer,'IE'),address:fiscalAddress(tag(buyer,'enderDest'))},
      nature:text(ide,'natOp'), number:text(ide,'nNF'),series:text(ide,'serie'),emission:text(ide,'dhEmi'),software:text(ide,'verProc'),
      gross:text(totals,'vProd'),discount:text(totals,'vDesc'),total:text(totals,'vNF'),change:text(pay,'vTroco'),count:details.length,
      estimatedTaxes:text(totals,'vTotTrib'),
      items:details.map(item=>{
        const product=tag(item,'prod'), taxes=tag(item,'imposto')
        const icms=Array.from(tag(taxes,'ICMS')?.childNodes||[]).find(el=>el.nodeType===1&&el.namespaceURI===nfeNamespace)
        const qty=text(product,'qCom'), unitPrice=text(product,'vUnCom'), total=text(product,'vProd'), discount=text(product,'vDesc')
        if (![qty,unitPrice,total].every(value=>/^\d+(\.\d+)?$/.test(value))||
          discount&&!/^\d+(\.\d+)?$/.test(discount)) throw new Error()
        return {code:text(product,'cProd'),name:text(product,'xProd'),qty,unit:text(product,'uCom'),unitPrice,total,discount,
          ncm:text(product,'NCM'),cfop:text(product,'CFOP'),icms:text(icms,'CST')||text(icms,'CSOSN')}
      }),
      payments:tags(pay,'detPag').map(item=>({code:text(item,'tPag'),amount:text(item,'vPag')})),
      key:actualKey,qr:text(tag(nfe,'infNFeSupl'),'qrCode'),
      ...(authorization?{protocol:text(authorization,'nProt'),authorizedAt:text(authorization,'dhRecbto')}: {})
    }
  } catch { errors.conflict('Não foi possível conferir os dados do XML deste documento.') }
}

function productRows(note,compact) {
  if (compact) return `<ul class="fiscal-coupon-items">${note.items.map(item=>`<li>
    <div><strong>${e(item.name)}</strong><span>${e(item.code)} · ${e(quantity.format(Number(item.qty)))} ${e(item.unit)} × ${e(amount(item.unitPrice))}</span>
    ${Number(item.discount)>0?`<span>Desconto de ${e(amount(item.discount))}</span>`:''}</div><b>${e(amount(Number(item.total)-Number(item.discount)))}</b>
    </li>`).join('')}</ul>`
  return `<div class="table-scroll"><table class="fiscal-xml-items"><thead><tr>
    ${['Produto','NCM','CFOP','CST / CSOSN','Quantidade','Unitário','Desconto','Total'].map(label=>`<th scope="col">${label}</th>`).join('')}
    </tr></thead><tbody>${note.items.map(item=>`<tr><td><strong>${e(item.name)}</strong><small>${e(item.code)}</small></td>
    <td>${e(item.ncm)}</td><td>${e(item.cfop)}</td><td>${e(item.icms||'—')}</td>
    <td>${e(quantity.format(Number(item.qty)))} ${e(item.unit)}</td>
    <td>${e(amount(item.unitPrice))}</td><td>${e(amount(item.discount))}</td>
    <td>${e(amount(Number(item.total)-Number(item.discount)))}</td></tr>`).join('')}</tbody></table></div>`
}
async function publicQuery(note) {
  if (!note.qr||note.qr.length>600) return ''
  const official=authorityFor(note.issuer.uf,'nfce',note.environment)
  if (!official?.qr) return ''
  try {
    const url=new URL(note.qr)
    const expected=new URL(official.qr)
    if (url.origin!==expected.origin||url.pathname!==expected.pathname||url.username||url.password||
      !url.searchParams.get('p')?.startsWith(note.key+'|')) return ''
    const image=await qrcode.toDataURL(note.qr,{width:236,margin:3})
    return `<a class="fiscal-coupon-qr" href="${e(url.href)}" target="_blank" rel="noopener noreferrer">
      <img alt="QR Code de consulta da NFC-e na SEFAZ" src="${e(image)}" width="178" height="178">
      <span>Consultar na SEFAZ ${icon('diagonal')}</span></a>`
  } catch { return '' }
}
function buyerBlock(buyer) {
  if (!buyer.document) return '<p class="fiscal-hint">Consumidor sem identificação.</p>'
  return `<div><strong>${e(buyer.name||'Consumidor identificado')}</strong><p class="fiscal-hint">
    ${e(buyer.document)}${buyer.ie?' · IE '+e(buyer.ie):''}${buyer.address?' · '+e(buyer.address):''}</p></div>`
}
export async function fiscalDocumentMarkup(note,{preview=false,presentation=false,cancelled=false,offline=false,rejected=false,logoUrl}={}) {
  const compact=note.model==='nfce'
  const model=compact?'NFC-e':'NF-e'
  const test=note.environment==='homologacao'
  const badge=presentation?chip('Demonstração · Sem valor fiscal','amber'):preview?chip('Prévia sem valor fiscal','amber'):cancelled?chip('Cancelada','rose'):offline?chip(rejected?'Contingência rejeitada':'Contingência · Pendente','amber'):test?chip('Homologação · Sem valor fiscal','amber'):chip('Autorizada','green')
  const qr=presentation&&compact?`<div class="fiscal-coupon-qr">
    <img src="${e(await qrcode.toDataURL(note.qr,{width:200,margin:3}))}" width="148" height="148" alt="QR Code ilustrativo de demonstração">
    <span>QR Code ilustrativo</span></div>`:!preview&&!cancelled&&compact?await publicQuery(note):''
  const paymentsMarkup=note.payments.map(payment=>`<div><dt>${e(payments[payment.code]||'Pagamento '+payment.code)}</dt><dd>${e(amount(payment.amount))}</dd></div>`).join('')
  return `<article class="fiscal-paper${compact?' fiscal-paper-coupon':''}" id="previa-fiscal">
    <header class="fiscal-paper-head"><div class="fiscal-paper-issuer">
      ${logoUrl?`<img src="${e(logoUrl)}" width="54" height="54" alt="">`:''}
      <div><p class="fiscal-paper-kind">${model} · Modelo ${modelCode(note.model)}</p><h2>${e(note.issuer.name)}</h2>
      <p>CNPJ ${e(note.issuer.document)} · <strong>IE ${e(note.issuer.ie)}</strong></p>
      ${note.issuer.address?`<p>${e(note.issuer.address)}</p>`:''}</div>
      </div>${badge}</header>
    ${presentation?`<p class="fiscal-document-notice">${icon('file')} Documento fictício preparado para apresentação.</p>`:''}
    ${preview?`<p class="fiscal-document-notice">${icon('file')} Prévia para conferência. Nenhuma nota foi transmitida e a numeração só é reservada ao enviar.</p>`:''}
    ${offline?`<p class="fiscal-document-notice">${icon('clock')} ${rejected?'A SEFAZ rejeitou a nota em contingência. Confira o retorno no histórico fiscal.':'NFC-e emitida em contingência e pendente de autorização.'}${test?' Homologação, sem valor fiscal.':''}</p>`:''}
    <div class="fiscal-paper-pair">
      <section><h3>Documento</h3><p>${preview?'Série prevista '+e(note.series):'Número '+e(note.number)+' · Série '+e(note.series)}</p>
      <p class="fiscal-hint">${preview?'Ambiente selecionado':date(note.emission)} · ${presentation?'Demonstração':test?'Homologação':'Produção'}</p>
      ${compact?'':`<p class="fiscal-hint">${e(note.nature)}</p>`}</section>
      <section><h3>${compact?'Consumidor':'Destinatário'}</h3>${buyerBlock(note.buyer)}</section>
    </div>
    <section class="fiscal-paper-products"><div class="fiscal-paper-heading"><h3>Mercadorias</h3><span>${note.count} ${note.count===1?'item':'itens'}</span></div>
    ${productRows(note,compact)}</section>
    <div class="fiscal-paper-pair fiscal-paper-totals">
      <section><h3>Pagamento</h3><dl>${paymentsMarkup}${Number(note.change)>0?`<div><dt>Troco</dt><dd>${e(amount(note.change))}</dd></div>`:''}</dl></section>
      <section><h3>Totais da nota</h3><dl><div><dt>Mercadorias</dt><dd>${e(amount(note.gross))}</dd></div>
      ${Number(note.discount)>0?`<div><dt>Descontos</dt><dd>${e(amount(note.discount))}</dd></div>`:''}
      <div class="fiscal-paper-final"><dt>Valor total</dt><dd>${e(amount(note.total))}</dd></div></dl></section>
    </div>
    ${presentation?(qr?`<footer class="fiscal-paper-verify">${qr}</footer>`:''):preview?'':`<footer class="fiscal-paper-verify">${qr}
      <div>${note.protocol?`<h3>${cancelled?'Autorização original':'Protocolo de autorização'}</h3>
      <p>${e(note.protocol)} · ${e(date(note.authorizedAt))}</p>`:''}<p class="fiscal-hint">Chave de acesso</p>
      <p class="fiscal-paper-key">${e(note.key.match(/.{1,4}/g).join(' '))}</p></div></footer>`}
    </article>`
}

export async function fiscalDocumentPage(ctx,root,row,note,revisions=[]) {
  const model=row.model==='nfce'?'NFC-e':'NF-e'
  const path=root+'/arquivo/'+row.id
  const offline=row.emission_type==='9'&&!row.authorized_xml
  const actions=link('Voltar à venda',root+'/venda/'+row.cart_id,'chevron')+
    link(offline?'XML assinado':'Baixar XML',path+'/xml','file')+
    link(offline?'DANFE de contingência':'Abrir DANFE '+model,path+'/danfe?visualizar=1','diagonal','primary')
  return fiscalLayout(ctx,model+' '+note.number,
    fiscalHero('Central fiscal',model+' nº '+note.number,offline?'Documento assinado aguardando autorização.':
      'Visualização montada a partir do XML autorizado da nota.',actions, 'file')+
    (revisions.length?`<details class="fiscal-panel"><summary>Histórico de rejeições corrigidas</summary><ul>${revisions.map(r=>
      `<li>${e(r.authority_code||'')} ${e(r.authority_message||'')}</li>`).join('')}</ul></details>`:'')+
    await fiscalDocumentMarkup(note,{offline,rejected:row.status==='erro_autorizacao',cancelled:row.status==='cancelado',
      logoUrl:ctx.company.logo?root.replace(/\/fiscal$/,'/logo'):null}))
}
