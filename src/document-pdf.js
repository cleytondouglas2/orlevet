import { PDFDocument, PageSizes, StandardFonts, rgb } from 'pdf-lib'
import { displayDate, displayTime } from './care.js'
import { decisionLabel, documentTemplates, prescriptionFields, termFields } from './document-templates.js'
import { inspectA1, signPreparedPdf } from './vaccine-signature.js'

const ink=rgb(.15,.12,.21)
const muted=rgb(.34,.31,.41)
const accent=rgb(.32,.23,.55)
const rule=rgb(.87,.83,.91)
const width=507
const left=44
const bottom=67

async function documentLayout({title,company,pet,reference,now,preview=false}) {
  const pdf=await PDFDocument.create()
  const regular=await pdf.embedFont(StandardFonts.Helvetica)
  const strong=await pdf.embedFont(StandardFonts.HelveticaBold)
  const {name,phone,address,logo}=company
  const emblem=logo?await pdf.embedPng(Uint8Array.from(logo)):null
  pdf.setTitle(preview?title+' — prévia sem assinatura':title)
  pdf.setAuthor(name)
  pdf.setCreationDate(new Date(now))
  let page,y
  function wrap(text,font,size,max=width) {
    const cleaned=Array.from(String(text??'').replace(/\r\n?/g,'\n').replace(/\t/g,' '),char=>{
      if (char==='\n') return char
      try { font.encodeText(char); return char } catch { return '?' }
    }).join('')
    return cleaned.split('\n').flatMap(paragraph=>{
      let line=''
      const lines=[]
      for (const word of paragraph.trim().split(/\s+/)) {
        const next=line?line+' '+word:word
        if (font.widthOfTextAtSize(next,size)<=max) {
          line=next
          continue
        }
        if (line) lines.push(line)
        line=''
        for (const char of word) {
          if (font.widthOfTextAtSize(line+char,size)>max) {
            lines.push(line)
            line=''
          }
          line+=char
        }
      }
      lines.push(line)
      return lines
    })
  }
  function draw(text,{x=left,at=y,size=10,font=regular,color=ink}={}) {
    page.drawText(text,{x,y:at,size,font,color})
  }
  function pageStart() {
    page=pdf.addPage(PageSizes.A4)
    page.drawRectangle({x:left,y:797,width:34,height:4,color:accent})
    if (emblem) {
      const dimensions=emblem.scaleToFit(45,45)
      page.drawImage(emblem,{...dimensions,x:left+width-dimensions.width,y:749})
    }
    y=777
    for (const line of wrap(name,strong,11,width-65)) {
      draw(line,{font:strong,size:11,color:accent})
      y-=15
    }
    y-=8
    for (const line of wrap(title,strong,22,width-65)) {
      draw(line,{font:strong,size:22})
      y-=26
    }
    for (const line of wrap('Paciente: '+pet.name,regular,10,width-65)) {
      draw(line,{color:muted})
      y-=14
    }
    if (preview) {
      draw('PRÉVIA SEM ASSINATURA',{font:strong,size:9,color:accent})
      y-=18
    }
    page.drawLine({start:{x:left,y:y-3},end:{x:left+width,y:y-3},thickness:1,color:rule})
    y-=23
    page.drawLine({start:{x:left,y:54},end:{x:left+width,y:54},thickness:1,color:rule})
    draw('Orlevet · Documento '+reference+' · '+displayTime(now)+' · Página '+pdf.getPageCount(),{at:39,size:8,color:muted})
  }
  function fit(height) {
    if (y-height<bottom) pageStart()
  }
  function paragraph(text,{size=10,font=regular,color=ink}={}) {
    const leading=size+5
    for (const line of wrap(text,font,size)) {
      fit(leading)
      draw(line,{size,font,color})
      y-=leading
    }
    y-=5
  }
  function heading(text) {
    fit(42)
    paragraph(text,{size:12,font:strong,color:accent})
  }
  function linesForPaper() {
    fit(99)
    paragraph('Decisão em via presencial. A preencher pelo responsável.',{font:strong})
    paragraph('Decisão: ___________________________________   Data: ____ / ____ / ______')
    paragraph('Nome e assinatura do responsável: _____________________________________')
  }
  function identities({tutorAddress,author,crmv}) {
    if (address) paragraph('Endereço do estabelecimento: '+address)
    if (phone) paragraph('Contato do estabelecimento: '+phone)
    paragraph('Paciente: '+[pet.name,pet.species,pet.breed,pet.birth_date&&'Nascimento '+displayDate(pet.birth_date)].filter(Boolean).join(' · '))
    paragraph('Responsável: '+pet.tutor)
    if (tutorAddress) paragraph('Endereço do responsável: '+tutorAddress)
    if (author) paragraph('Médico-veterinário: '+author+' · CRMV '+crmv)
  }
  pageStart()
  return {pdf,heading,paragraph,identities,linesForPaper}
}

export async function clinicalPdf({pet,company,document,author,crmv,holder,now}) {
  const {kind,payload}=document
  const title=documentTemplates[kind].name
  const page=await documentLayout({title,pet,company,reference:document.id,now,preview:!holder})
  page.identities({tutorAddress:payload.address,author:holder||author,crmv})
  if (kind==='receita') {
    page.heading('Medicamentos prescritos')
    for (const [index,item] of payload.items.entries()) {
      page.heading(String(index+1).padStart(2,'0')+'  '+item.medicine)
      for (const [key,label] of prescriptionFields.slice(1)) page.paragraph(label+': '+item[key])
    }
    if (payload.instructions) {
      page.heading('Orientações complementares')
      page.paragraph(payload.instructions)
    }
  } else {
    page.heading('Informação ao responsável')
    page.paragraph(payload.statement)
    for (const [key,label] of termFields) {
      page.heading(label)
      page.paragraph(payload[key])
    }
    page.linesForPaper()
  }
  if (holder) {
    page.heading('Assinatura digital do médico-veterinário')
    page.paragraph(holder+' · CRMV '+crmv+' · '+displayTime(now))
    page.paragraph('O instrumento digital original contém a assinatura. Valide a assinatura no serviço VALIDAR do ITI.')
  }
  return page.pdf
}

export async function decisionReceipt({pet,company,document,decision}) {
  const now=decision.decided_at
  const title='Comprovante de decisão do responsável'
  const page=await documentLayout({title,pet,company,reference:document.id,now})
  page.identities({})
  page.heading(documentTemplates[document.kind].name)
  page.paragraph(decisionLabel(document.kind,decision.decision))
  page.paragraph('Responsável autenticado: '+decision.name)
  page.paragraph('Data e hora do registro: '+displayTime(now))
  if (decision.note) {
    page.heading('Observação registrada pelo responsável')
    page.paragraph(decision.note)
  }
  page.heading('Vínculo ao documento original')
  page.paragraph('Documento '+document.id+' · SHA-256 do PDF assinado: '+decision.pdf_sha256)
  page.paragraph('Decisão registrada no portal autenticado da Orlevet com confirmação de senha. A assinatura digital do médico-veterinário consta no PDF original.')
  return Buffer.from(await page.pdf.save({useObjectStreams:false}))
}

export async function standardDocumentSigner(input) {
  const holder=await inspectA1(input.buffer,input.password,input.cpfProof,input.now)
  const pdf=await clinicalPdf({...input,holder})
  return {holder,pdf:await signPreparedPdf(pdf,{...input,holder,reason:documentTemplates[input.document.kind].name})}
}
