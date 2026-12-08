import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import qrcode from 'qrcode'
import { e } from './view.js'

const decimal=new Intl.NumberFormat('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})
const quantity=new Intl.NumberFormat('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:4})
const price=value=>decimal.format(Number(value))
const reais=value=>'R$ '+price(value)
const documentTitle='DANFE NFC-e · Documento Auxiliar'
const documentSubtitle='da Nota Fiscal de Consumidor Eletrônica'
const creditNotice='Não permite aproveitamento de crédito de ICMS'
const demoNotice='DEMONSTRAÇÃO — SEM VALOR FISCAL'
const itemLabels=['Item','Código','Descrição do produto']
const valueLabels=['Qtd.','Unid.','V. unit. (R$)','V. item (R$)']
const paymentLabels=['Forma de pagamento','Valor pago']
const queryNotice='Consulta indisponível nesta demonstração'
const consumer='Consumidor não identificado'
const qrLabel='QR Code ilustrativo'
const protocol='Sem protocolo de autorização'
const qrOptions={width:288,margin:4}

function couponFields(note) {
  const cnpj=note.issuer.document.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5')
  const [day,time]=note.emission.split('T')
  const address=note.issuer.address.split(' · ')
  return {
    address:[address.slice(0,2).join(' · '),address.slice(2).join(' · ')],
    registration:`CNPJ ${cnpj} · IE ${note.issuer.ie}`,
    items:note.items.map((item,index)=>({
      description:[String(index+1).padStart(3,'0'),item.code,item.name],
      values:[quantity.format(Number(item.qty)),item.unit,price(item.unitPrice),price(item.total)]
    })),
    totals:[['Qtd. total de itens',String(note.count)],['Valor total',reais(note.total)]],
    payments:note.payments.map(payment=>[payment.code==='01'?'Dinheiro':'Pagamento '+payment.code,reais(payment.amount)]),
    change:['Troco',reais(note.change)],
    taxes:`Tributos aproximados ${reais(note.estimatedTaxes)} · Estimativa ilustrativa`,
    software:'Emitido pelo software '+note.software,
    id:`Número ${note.number.padStart(9,'0')} · Série ${note.series.padStart(3,'0')}`,
    emission:`Emissão ${day.split('-').reverse().join('/')} ${time.slice(0,8)} · Via do consumidor`,
    key:note.key.match(/.{4}/g).join(' ')
  }
}

export async function labCouponMarkup(note) {
  const c=couponFields(note)
  const row=(className,fields,element='span')=>`<div class="${className}">${fields.map(field=>`<${element}>${e(field)}</${element}>`).join('')}</div>`
  const pair=([label,value])=>`<div class="lab-coupon-pair"><dt>${e(label)}</dt><dd>${e(value)}</dd></div>`
  return `<article class="lab-coupon" aria-label="DANFE NFC-e de demonstração">
    <header class="lab-coupon-section lab-coupon-center">
      <h2>${e(note.issuer.name)}</h2>${c.address.map(line=>`<p>${e(line)}</p>`).join('')}<p>${e(c.registration)}</p>
    </header>
    <section class="lab-coupon-section lab-coupon-center">
      <h3>${documentTitle}<br>${documentSubtitle}</h3><p>${creditNotice}</p>
    </section>
    <section class="lab-coupon-section" aria-label="Itens da NFC-e">
      ${row('lab-coupon-item lab-coupon-labels',itemLabels,'b')}${row('lab-coupon-values lab-coupon-labels',valueLabels,'b')}
      <ol class="lab-coupon-items">${c.items.map(item=>`<li>${row('lab-coupon-item',item.description)}${row('lab-coupon-values',item.values)}</li>`).join('')}</ol>
    </section>
    <section class="lab-coupon-section" aria-label="Totais e pagamento">
      <dl class="lab-coupon-totals">${c.totals.map(pair).join('')}</dl>
      ${row('lab-coupon-pair lab-coupon-labels',paymentLabels,'b')}<dl>${c.payments.map(pair).join('')}${pair(c.change)}</dl>
    </section>
    <p class="lab-coupon-section lab-coupon-center">${e(c.taxes)}</p>
    <section class="lab-coupon-section lab-coupon-center">
      <p>${e(c.software)}</p><strong class="lab-coupon-notice">${demoNotice}</strong>
      <p>${e(c.id)}</p><p>${e(c.emission)}</p>
      <div class="lab-coupon-access"><h3>Chave de acesso</h3><p>${e(c.key)}</p><p>${queryNotice}</p></div>
    </section>
    <section class="lab-coupon-section lab-coupon-center"><h3>Consumidor</h3><p>${consumer}</p></section>
    <footer class="lab-coupon-section lab-coupon-center">
      <p>${qrLabel}</p><img src="${e(await qrcode.toDataURL(note.qr,qrOptions))}" alt="${qrLabel}" width="164" height="164">
      <p>${protocol}</p>
    </footer>
  </article>`
}

export async function labCouponPdf(note) {
  const c=couponFields(note)
  const pdf=await PDFDocument.create()
  pdf.setTitle('NFC-e de demonstração da Orlevet')
  pdf.setSubject(demoNotice)
  const regular=await pdf.embedFont(StandardFonts.Helvetica)
  const bold=await pdf.embedFont(StandardFonts.HelveticaBold)
  const qr=await pdf.embedPng(await qrcode.toBuffer(note.qr,qrOptions))
  const width=80*72/25.4
  const workingHeight=720
  const page=pdf.addPage([width,workingHeight])
  const left=12
  const right=width-left
  const center=width/2
  let y=workingHeight-17

  function write(text,x,{align='left',size=8,font=regular,color=rgb(.06,.06,.06)}={}) {
    const textWidth=font.widthOfTextAtSize(text,size)
    const offset=align==='center'?textWidth/2:align==='right'?textWidth:0
    page.drawText(text,{x:x-offset,y,font,size,color})
  }
  function line(text,style={}) {
    write(text,center,{align:'center',...style})
    y-=(style.size||8)+4
  }
  function rule() {
    page.drawLine({start:{x:left,y:y+2},end:{x:right,y:y+2},thickness:.7})
    y-=11
  }
  function columns(fields,layout,heading=false) {
    fields.forEach((field,index)=>{
      const [x,align]=layout[index]
      write(field,x,{align,size:heading?7.1:8,font:heading?bold:regular})
    })
    y-=11
  }
  const descriptionLayout=[[left,'left'],[left+32,'left'],[left+76,'left']]
  const valueLayout=[[left+29,'right'],[left+58,'right'],[left+126,'right'],[right,'right']]
  const pairLayout=[[left,'left'],[right,'right']]

  y-=8
  line(note.issuer.name,{size:21,font:bold,color:rgb(.03,.38,.30)})
  for (const addressLine of c.address) line(addressLine,{size:7.4})
  line(c.registration)
  rule()
  line(documentTitle,{font:bold})
  line(documentSubtitle)
  line(creditNotice,{size:7.5})
  rule()
  columns(itemLabels,descriptionLayout,true)
  columns(valueLabels,valueLayout,true)
  for (const item of c.items) {
    columns(item.description,descriptionLayout)
    columns(item.values,valueLayout)
    y-=3
  }
  rule()
  columns(c.totals[0],pairLayout)
  columns(c.totals[1],pairLayout,true)
  columns(paymentLabels,pairLayout,true)
  for (const payment of c.payments) columns(payment,pairLayout)
  columns(c.change,pairLayout)
  rule()
  line(c.taxes,{size:7.4})
  rule()
  line(c.software)
  line(demoNotice,{font:bold,size:8.4})
  line(c.id)
  line(c.emission,{size:7.5})
  y-=4
  line('Chave de acesso',{font:bold})
  line(c.key,{size:7})
  line(queryNotice,{size:7.4})
  rule()
  line('Consumidor',{font:bold})
  line(consumer)
  rule()
  line(qrLabel)
  const qrSize=109
  page.drawImage(qr,{x:center-qrSize/2,y:y-qrSize+5,width:qrSize,height:qrSize})
  y-=qrSize+7
  line(protocol)
  rule()
  page.translateContent(0,-y)
  page.setSize(width,workingHeight-y)
  return pdf.save()
}
