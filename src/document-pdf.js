import { readFileSync } from 'node:fs'
import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, PageSizes, rgb } from 'pdf-lib'
import { displayDate, displayTime } from './care.js'
import { decisionLabel, documentTemplates, prescriptionFields, termFields } from './document-templates.js'
import { inspectA1, signPreparedPdf } from './vaccine-signature.js'

const regularFont=readFileSync(new URL('./fonts/OpenSans-Regular.ttf',import.meta.url))
const strongFont=readFileSync(new URL('./fonts/OpenSans-Semibold.ttf',import.meta.url))
const ink=rgb(.11,.15,.23)
const muted=rgb(.29,.34,.42)
const rule=rgb(.82,.85,.89)
const panel=rgb(.97,.98,.99)
const white=rgb(1,1,1)
const themes={
  purple:{accent:rgb(.31,.23,.60),tint:rgb(.95,.93,.99)},
  pink:{accent:rgb(.56,.21,.35),tint:rgb(.99,.93,.95)},
  teal:{accent:rgb(.10,.41,.37),tint:rgb(.91,.97,.96)}
}
const [pageWidth,pageHeight]=PageSizes.A4
const margin=37
const width=pageWidth-2*margin
const contentBottom=64
const leading=15

async function documentLayout({kind,title,company,pet,reference,now,stamp}) {
  const pdf=await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const [regular,strong]=await Promise.all([pdf.embedFont(regularFont,{subset:true}),pdf.embedFont(strongFont,{subset:true})])
  const availableCharacters=new Set(regular.getCharacterSet())
  const {accent,tint}=themes[documentTemplates[kind].tone]
  const emblem=company.logo?await pdf.embedPng(company.logo):null
  const preview=stamp==='Prévia sem assinatura'
  pdf.setTitle(preview?title+' — prévia sem assinatura':title)
  pdf.setAuthor(company.name)
  pdf.setCreationDate(new Date(now))
  const measured=new Map()
  let page,y

  function wrap(value,font,size,max) {
    const normalized=String(value??'').normalize('NFC').replace(/\r\n?/g,'\n').replace(/\t/g,' ')
    const key=(font===strong?'bold:':'regular:')+size+':'
    const measure=word=>{
      const id=key+word
      if (!measured.has(id)) measured.set(id,font.widthOfTextAtSize(word,size))
      return measured.get(id)
    }
    const gap=measure(' ')
    return normalized.split('\n').flatMap(paragraph=>{
      const lines=[]
      let text='',length=0
      for (const original of paragraph.trim().split(/ +/)) {
        const word=Array.from(original,char=>{
          return availableCharacters.has(char.codePointAt(0))?char:'?'
        }).join('')
        const wordWidth=measure(word)
        if (text&&length+gap+wordWidth>max) {
          lines.push(text)
          text=''
          length=0
        }
        if (wordWidth>max) {
          for (const char of word) {
            const charWidth=measure(char)
            if (text&&length+charWidth>max) {
              lines.push(text)
              text=''
              length=0
            }
            text+=char
            length+=charWidth
          }
        } else {
          if (text) { text+=' ';length+=gap }
          text+=word
          length+=wordWidth
        }
      }
      return [...lines,text]
    })
  }

  function text(value,{x=margin,at=y,size=11,font=regular,color=ink}={}) {
    if (value) page.drawText(value,{x,y:at,size,font,color})
  }

  function line(x1,x2,at,color=rule) {
    page.drawLine({start:{x:x1,y:at},end:{x:x2,y:at},color,thickness:.75})
  }

  function box(x,top,w,height,background,borderColor=rule) {
    page.drawRectangle({x,y:top-height,width:w,height,color:background,borderColor,borderWidth:.75})
  }

  function pageStart() {
    page=pdf.addPage(PageSizes.A4)
    const first=pdf.getPageCount()===1
    const top=pageHeight-margin
    if (first) {
      const x=margin+19
      const headWidth=width-(emblem?115:38)
      const name=wrap(company.name,strong,10,headWidth)
      const heading=wrap(title,strong,24,headWidth)
      const height=62+name.length*13+heading.length*27
      box(margin,top,width,height,tint,tint)
      page.drawRectangle({x:margin,y:top-4,width,height:4,color:accent})
      y=top-23
      for (const row of name) {
        text(row,{x,at:y,size:10,font:strong,color:accent})
        y-=13
      }
      y-=10
      for (const row of heading) {
        text(row,{x,at:y,size:24,font:strong})
        y-=27
      }
      const tag=stamp.toLocaleUpperCase('pt-BR')
      const tagWidth=strong.widthOfTextAtSize(tag,8.5)+18
      box(x,y+2,tagWidth,20,white,tint)
      text(tag,{x:x+9,at:y-11,size:8.5,font:strong,color:accent})
      if (emblem) {
        const plate=margin+width-81
        box(plate,top-24,61,61,white,tint)
        const dimensions=emblem.scaleToFit(48,48)
        page.drawImage(emblem,{...dimensions,x:plate+(61-dimensions.width)/2,y:top-85+(61-dimensions.height)/2})
      }
      y=top-height-15
      return
    }
    y=top-4
    for (const row of wrap(title,strong,11,width)) {
      text(row,{at:y,size:11,font:strong,color:accent})
      y-=14
    }
    for (const row of wrap(pet.name+' · '+stamp,regular,9,width)) {
      text(row,{at:y,size:9,color:muted})
      y-=12
    }
    line(margin,margin+width,y+1)
    y-=13
  }

  function ensure(height) {
    if (y-height<contentBottom) pageStart()
  }

  function grid(fields,{columns=2,background=panel}={}) {
    const gap=14,pad=14
    const cell=(width-2*pad-(columns-1)*gap)/columns
    for (let i=0;i<fields.length;i+=columns) {
      const row=fields.slice(i,i+columns).map(([label,value])=>({
        label:wrap(label,strong,8.5,cell),value:wrap(value,regular,11,cell)
      }))
      const height=23+Math.max(...row.map(entry=>entry.label.length*11+entry.value.length*leading))
      ensure(height)
      box(margin,y,width,height,background)
      row.forEach((entry,index)=>{
        const x=margin+pad+index*(cell+gap)
        let at=y-16
        for (const label of entry.label) {
          text(label,{x,at,size:8.5,font:strong,color:accent})
          at-=11
        }
        for (const value of entry.value) {
          text(value,{x,at,size:11})
          at-=leading
        }
      })
      y-=height+7
    }
  }

  function section(label,value,{background=white,keepWithNext=0}={}) {
    const body=wrap(value,regular,11,width-28)
    let cursor=0
    do {
      const heading=wrap(cursor?label+' · continuação':label,strong,12,width-28)
      const headHeight=heading.length*15+21
      ensure(headHeight+leading*(cursor?1:Math.min(body.length,3))+(cursor?0:keepWithNext))
      const count=Math.min(body.length-cursor,Math.floor((y-contentBottom-headHeight)/leading))
      const blockHeight=headHeight+count*leading
      box(margin,y,width,blockHeight,background)
      page.drawRectangle({x:margin,y:y-blockHeight,width:3,height:blockHeight,color:accent})
      let at=y-17
      for (const row of heading) {
        text(row,{x:margin+14,at,size:12,font:strong,color:accent})
        at-=15
      }
      at-=3
      for (const row of body.slice(cursor,cursor+count)) {
        text(row,{x:margin+14,at})
        at-=leading
      }
      cursor+=count
      y-=blockHeight+8
    } while (cursor<body.length)
  }

  function signOnPaper() {
    const height=105
    ensure(height)
    box(margin,y,width,height,tint,tint)
    text('Decisão presencial do responsável',{x:margin+14,at:y-19,size:12,font:strong,color:accent})
    const label=kind==='recusa'?'Confirmação da recusa':'Decisão sobre o procedimento'
    text(label,{x:margin+14,at:y-37,size:9,color:muted})
    text('Data',{x:margin+width-141,at:y-37,size:9,color:muted})
    line(margin+14,margin+width-162,y-59)
    line(margin+width-141,margin+width-14,y-59)
    line(margin+14,margin+width-14,y-82)
    text('Nome e assinatura do responsável',{x:margin+14,at:y-96,size:9,color:muted})
    y-=height+8
  }

  function identities({tutorAddress,author,crmv}) {
    const petInfo=[pet.name,[pet.species,pet.breed].filter(Boolean).join(' · '),pet.birth_date&&'Nascimento '+displayDate(pet.birth_date)]
    const fields=[
      ['Paciente',petInfo.filter(Boolean).join('\n')],
      ['Responsável',[pet.tutor,tutorAddress].filter(Boolean).join('\n')]
    ]
    if (author) fields.push(['Médico-veterinário',author+'\nCRMV '+crmv])
    const contact=[company.address,company.phone].filter(Boolean).join('\n')
    grid(fields,{columns:author?3:2})
    if (contact) grid([['Contato da clínica',contact]],{columns:1})
    y-=5
  }

  function finish() {
    const total=pdf.getPageCount()
    for (const [index,printed] of pdf.getPages().entries()) {
      page=printed
      line(margin,margin+width,51)
      text('Orlevet · Documento '+reference+' · '+displayTime(now),{at:37,size:8,color:muted})
      const counter=(index+1)+' / '+total
      text(counter,{x:margin+width-strong.widthOfTextAtSize(counter,8),at:37,size:8,font:strong,color:accent})
    }
    return pdf
  }

  pageStart()
  return {finish,grid,section,identities,signOnPaper,tint}
}

export async function clinicalPdf({pet,company,document,author,crmv,holder,now}) {
  const {kind,payload}=document
  const title=documentTemplates[kind].name
  const page=await documentLayout({kind,title,pet,company,reference:document.id,now,
    stamp:holder?'Assinado digitalmente':'Prévia sem assinatura'})
  page.identities({tutorAddress:payload.address,author:holder||author,crmv})
  if (kind==='receita') {
    for (const [index,item] of payload.items.entries()) {
      page.section('Medicamento '+(index+1),item.medicine,{background:page.tint,keepWithNext:68})
      page.grid(prescriptionFields.slice(1).map(([key,label])=>[label,item[key]]),{columns:3})
    }
    if (payload.instructions) page.section('Orientações complementares',payload.instructions)
  } else {
    page.section('Informação ao responsável',payload.statement,{background:page.tint})
    for (const [key,label] of termFields) page.section(label,payload[key])
    page.signOnPaper()
  }
  if (holder) {
    page.section('Assinatura digital do médico-veterinário',
      holder+' · CRMV '+crmv+' · '+displayTime(now)+'\nValide a assinatura no arquivo PDF original pelo serviço VALIDAR do ITI.',{background:page.tint})
  }
  return page.finish()
}

export async function decisionReceipt({pet,company,document,decision}) {
  const now=decision.decided_at
  const page=await documentLayout({kind:document.kind,title:'Comprovante de decisão do responsável',
    pet,company,reference:document.id,now,stamp:'Decisão registrada no portal'})
  page.identities({})
  page.section(documentTemplates[document.kind].name,decisionLabel(document.kind,decision.decision),{background:page.tint})
  page.grid([['Responsável autenticado',decision.name],['Data e hora do registro',displayTime(now)]])
  if (decision.note) page.section('Observação registrada pelo responsável',decision.note)
  page.section('Vínculo ao documento original',
    'Documento '+document.id+' · SHA-256 do PDF assinado\n'+decision.pdf_sha256+
    '\nDecisão registrada com confirmação da senha do portal. A assinatura digital do médico-veterinário consta no PDF original.')
  return Buffer.from(await page.finish().save({useObjectStreams:false}))
}

export async function standardDocumentSigner(input) {
  const holder=await inspectA1(input.buffer,input.password,input.cpfProof,input.now)
  const pdf=await clinicalPdf({...input,holder})
  return {holder,pdf:await signPreparedPdf(pdf,{...input,holder,reason:documentTemplates[input.document.kind].name})}
}
