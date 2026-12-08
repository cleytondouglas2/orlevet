import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib'
import { readFiscalDocument, fiscalDocumentMarkup } from './fiscal-document-view.js'
import { labCouponMarkup, labCouponPdf } from './fiscal-lab-coupon.js'
import { fiscalHero, fiscalLayout, fiscalPanel } from './fiscal-layout.js'
import { presentationInvoice } from './sefaz-invoice.js'
import { chip, e, icon, link } from './view.js'

const root='/laboratorio-fiscal'
const issuer='0'.repeat(14)
const errorsInExample={conflict:message=>{throw new Error(message)}}
const examples={
  nfe:{name:'NF-e',model:'55',pdf:'DANFE A4',symbol:'file',number:'101',
    products:[['EX-101','Ração premium 10 kg',2,14500],['EX-102','Petiscos naturais 300 g',3,2500]]},
  nfce:{name:'NFC-e',model:'65',pdf:'DANFE NFC-e em formato de cupom',symbol:'barcode',number:'102',
    products:[['EX-102','Petiscos naturais 300 g',2,2500],['EX-103','Ração para gatos 1 kg',1,3900]]}
}

function example(model) {
  if (!Object.hasOwn(examples,model)) return null
  const {products,number}=examples[model]
  const coupon=model==='nfce'
  const totalCents=products.reduce((sum,[,,quantity,price])=>sum+quantity*price,0)
  const total=totalCents/100
  const items=products.map(([code,label,quantity,price],index)=>({
    numero_item:index+1,codigo_produto:code,descricao:label,codigo_ncm:'23091000',cfop:'5102',unidade_comercial:'UN',unidade_tributavel:'UN',
    quantidade_comercial:quantity,quantidade_tributavel:quantity,valor_unitario_comercial:price/100,valor_unitario_tributavel:price/100,
    valor_bruto:quantity*price/100,valor_desconto:0,inclui_no_total:1,icms_origem:'0',icms_situacao_tributaria:'102',
    pis_situacao_tributaria:'07',cofins_situacao_tributaria:'07',
    ...(coupon?{valor_total_tributos:Math.round(quantity*price*.0418)/100}:{})
  }))
  const payload={
    cnpj_emitente:issuer,nome_emitente:coupon?'Pet Shop Exemplo':'Pet Shop Exemplo · Demonstração',inscricao_estadual_emitente:'000000000000',regime_tributario_emitente:1,
    logradouro_emitente:'Avenida dos Exemplos',numero_emitente:'100',bairro_emitente:'Bairro Exemplo',municipio_emitente:'São Paulo',
    codigo_municipio_emitente:'3550308',uf_emitente:'SP',cep_emitente:'00000000',
    cpf_destinatario:coupon?undefined:'00000000000',nome_destinatario:'Cliente Exemplo',logradouro_destinatario:'Rua de Demonstração',numero_destinatario:'50',
    bairro_destinatario:'Bairro Exemplo',municipio_destinatario:'São Paulo',codigo_municipio_destinatario:'3550308',uf_destinatario:'SP',
    cep_destinatario:'00000000',indicador_inscricao_estadual_destinatario:9,
    natureza_operacao:'Venda demonstrativa',data_emissao:'2026-01-15T10:30:00-03:00',serie:'999',numero:number,
    valor_produtos:total,valor_desconto:0,valor_total:total,troco:coupon?(10000-totalCents)/100:0,
    formas_pagamento:[{forma_pagamento:coupon?'01':'17',valor_pagamento:total}],items
  }
  return presentationInvoice(payload,model,errorsInExample.conflict)
}

const labNote=(model,{xml,key},errors)=>readFiscalDocument(xml,{model,environment:'homologacao',issuer,key,authorized:false},errors)

export async function fiscalLabPage(ctx,model,errors) {
  if (model!==null&&!Object.hasOwn(examples,model)) errors.missing()
  const choices=Object.entries(examples).map(([value,sample])=>{
    const href=root+'?modelo='+value+'#documento'
    const active=model===value
    return `<article class="fiscal-panel fiscal-lab-model${active?' fiscal-lab-model-active':''}">
      <header><span class="fiscal-lab-model-icon">${icon(sample.symbol)}</span>
      <div><h2>${e(sample.name)}</h2><p>Modelo ${sample.model} · ${e(sample.pdf)}</p></div></header>
      ${link('Gerar '+sample.name+' de teste',href,'arrow',active?'primary':'secondary')}</article>`
  }).join('')
  let content=''
  if (model) {
    const sample=examples[model]
    const note=labNote(model,example(model),errors)
    const path=root+'/'+model
    const openLabel=model==='nfce'?'Abrir DANFE NFC-e':'Abrir '+sample.pdf
    content=`<div id="documento" class="fiscal-lab-result">${fiscalPanel('Documento de apresentação',
      'Os arquivos têm dados fictícios e a indicação “Sem valor fiscal”.',
      `<div class="fiscal-actions">${link(openLabel,path+'/pdf','diagonal','primary')}
      ${link('Baixar PDF',path+'/pdf?baixar=1','file')}${link('Baixar XML',path+'/xml','file')}</div>`)}
      ${model==='nfce'?await labCouponMarkup(note):await fiscalDocumentMarkup(note,{presentation:true})}
    </div>`
  }
  return fiscalLayout(ctx,'Laboratório fiscal',
    fiscalHero('Apresentações da Orlevet','Laboratório fiscal','Gere uma NF-e ou NFC-e fictícia para apresentar a emissão e a impressão de documentos na Orlevet.',chip('Sem valor fiscal','amber'))+
    `<div class="fiscal-grid fiscal-lab-models" aria-label="Escolher modelo fiscal">${choices}</div>`+content)
}

export async function fiscalLabFile(model,kind) {
  const sample=example(model)
  const {xml}=sample
  const base='Orlevet-Demonstracao-'+examples[model].name
  if (kind==='xml') return {blob:xml,name:base+'.xml',type:'application/xml'}
  if (model==='nfce') {
    return {blob:await labCouponPdf(labNote(model,sample,errorsInExample)),name:base+'.pdf',type:'application/pdf'}
  }
  const {DANFe}=await import('node-sped-pdf')
  const generated=await DANFe({xml,creditos:false})
  const pdf=await PDFDocument.load(generated)
  const font=await pdf.embedFont(StandardFonts.HelveticaBold)
  const stamp='DEMONSTRAÇÃO · SEM VALOR FISCAL'
  pdf.setTitle(examples[model].name+' de demonstração da Orlevet')
  for (const page of pdf.getPages()) {
    const {width,height}=page.getSize()
    const size=Math.min(25,(width-30)/font.widthOfTextAtSize(stamp,1))
    const stampWidth=font.widthOfTextAtSize(stamp,size)
    page.drawText(stamp,{x:(width-stampWidth)/2+12,y:height*.48,font,size,rotate:degrees(19),
      color:rgb(.24,.12,.53),opacity:.31})
    const labelSize=Math.min(9,(width-18)/font.widthOfTextAtSize(stamp,1))
    const labelWidth=font.widthOfTextAtSize(stamp,labelSize)
    page.drawRectangle({x:(width-labelWidth)/2-5,y:8,width:labelWidth+10,height:labelSize+6,color:rgb(.94,.91,.99)})
    page.drawText(stamp,{x:(width-labelWidth)/2,y:11,font,size:labelSize,color:rgb(.24,.12,.53)})
  }
  return {blob:await pdf.save(),name:base+'.pdf',type:'application/pdf'}
}
