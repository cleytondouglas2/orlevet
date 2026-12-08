import { readFileSync } from 'node:fs'
import { crc32 } from 'node:zlib'
import fontkit from '@pdf-lib/fontkit'
import { PDFDocument, rgb } from 'pdf-lib'

export function csvFile(headers,rows) {
  const encode=value=>{
    let text=String(value??'')
    if (typeof value==='string'&&/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/u.test(text)) text="'"+text
    if (typeof value==='number') text=text.replace('.',',')
    return '"'+text.replace(/"/g,'""')+'"'
  }
  return '\uFEFF'+[headers,...rows].map(row=>row.map(encode).join(';')).join('\r\n')+'\r\n'
}

const xmlText=value=>String(value??'').replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,'')
  .replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c])
const spreadsheet='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const relations='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const packageRelations='http://schemas.openxmlformats.org/package/2006/relationships'
const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

function zipFiles(files) {
  const blocks=[]
  const directory=[]
  let offset=0
  for (const [filename,content] of Object.entries(files)) {
    const name=Buffer.from(filename)
    const data=Buffer.from(declaration+content)
    const checksum=crc32(data)
    const local=Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50,0)
    local.writeUInt16LE(20,4)
    local.writeUInt16LE(33,12)
    local.writeUInt32LE(checksum,14)
    local.writeUInt32LE(data.length,18)
    local.writeUInt32LE(data.length,22)
    local.writeUInt16LE(name.length,26)
    blocks.push(local,name,data)

    const central=Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50,0)
    central.writeUInt16LE(20,4)
    central.writeUInt16LE(20,6)
    central.writeUInt16LE(33,14)
    central.writeUInt32LE(checksum,16)
    central.writeUInt32LE(data.length,20)
    central.writeUInt32LE(data.length,24)
    central.writeUInt16LE(name.length,28)
    central.writeUInt32LE(offset,42)
    directory.push(central,name)
    offset+=local.length+name.length+data.length
  }
  const end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50,0)
  end.writeUInt16LE(directory.length/2,8)
  end.writeUInt16LE(directory.length/2,10)
  end.writeUInt32LE(directory.reduce((size,block)=>size+block.length,0),12)
  end.writeUInt32LE(offset,16)
  return Buffer.concat([...blocks,...directory,end])
}

export function excelFile(headers,rows) {
  const sheet=[headers,...rows].map((line,row)=>`<row r="${row+1}">${line.map((cell,col)=>{
    const ref=String.fromCharCode(65+col)+(row+1)
    return typeof cell==='number'&&Number.isFinite(cell)?`<c r="${ref}"><v>${cell}</v></c>`:
      `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlText(cell)}</t></is></c>`
  }).join('')}</row>`).join('')
  return zipFiles({
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/report.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels':`<Relationships xmlns="${packageRelations}"><Relationship Id="rId1" Type="${relations}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml':`<workbook xmlns="${spreadsheet}" xmlns:r="${relations}"><sheets><sheet name="Relatório" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':`<Relationships xmlns="${packageRelations}"><Relationship Id="rId1" Type="${relations}/worksheet" Target="worksheets/report.xml"/></Relationships>`,
    'xl/worksheets/report.xml':`<worksheet xmlns="${spreadsheet}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="${headers.length}" width="25" customWidth="1"/></cols><sheetData>${sheet}</sheetData><autoFilter ref="A1:${String.fromCharCode(64+headers.length)}${rows.length+1}"/></worksheet>`
  })
}

const fontFiles=['Regular','Semibold'].map(weight=>readFileSync(new URL(`./fonts/OpenSans-${weight}.ttf`,import.meta.url)))
function pdfColor(color) {
  const hex=/^#[a-f0-9]{6}$/i.test(color)?color:'#4b3687'
  return rgb(...[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255*0.62))
}
export async function reportPdf({company,title,caption,headers,rows,labels,logo}) {
  const doc=await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const [regular,bold]=await Promise.all(fontFiles.map(bytes=>doc.embedFont(bytes,{subset:true})))
  const brand=pdfColor(company.color)
  const ink=rgb(0.13,0.1,0.19)
  const pageWidth=842
  const pageHeight=595
  let brandLogo
  if (logo?.length) brandLogo=await doc.embedPng(logo)
  doc.setTitle(title+' · '+company.name)
  const characters=new Set(regular.getCharacterSet())
  const safe=value=>Array.from(String(value??'').replace(/\s+/g,' '),c=>characters.has(c.codePointAt(0))?c:'?').join('')
  const fit=(value,font,size,width)=>{
    const text=safe(value)
    if (font.widthOfTextAtSize(text,size)<=width) return text
    let result=''
    for (const letter of text) {
      if (font.widthOfTextAtSize(result+letter+'…',size)>width) break
      result+=letter
    }
    return result+'…'
  }
  const width=(pageWidth-72)/headers.length
  const pageRows=20
  for (let offset=0;offset<Math.max(rows.length,1);offset+=pageRows) {
    const page=doc.addPage([pageWidth,pageHeight])
    const draw=(text,x,y,size=9,font=regular,color=ink,max=pageWidth-x-36)=>
      page.drawText(fit(text,font,size,max),{x,y,size,font,color})
    page.drawRectangle({x:0,y:pageHeight-9,width:pageWidth,height:9,color:brand})
    draw(company.name,36,550,12,bold,brand,pageWidth-160)
    draw(title,36,518,22,bold,ink,pageWidth-160)
    draw(caption,36,495,10)
    draw(labels.join('  ·  '),36,475,9,bold,brand)
    if (brandLogo) {
      const logoSize=brandLogo.scaleToFit(65,55)
      page.drawImage(brandLogo,{x:pageWidth-36-logoSize.width,y:520,...logoSize})
    }
    page.drawRectangle({x:36,y:436,width:pageWidth-72,height:25,color:brand})
    headers.forEach((header,i)=>draw(header,44+i*width,445,9,bold,rgb(1,1,1),width-14))
    if (!rows.length) draw('Nenhum registro para os filtros selecionados.',44,418,11)
    rows.slice(offset,offset+pageRows).forEach((row,index)=>{
      const y=414-18*index
      if (index%2===0) page.drawRectangle({x:36,y:y-5,width:pageWidth-72,height:18,color:rgb(0.96,0.95,0.98)})
      row.forEach((cell,i)=>draw(cell,44+i*width,y,8.6,regular,ink,width-14))
    })
    page.drawLine({start:{x:36,y:43},end:{x:pageWidth-36,y:43},color:brand,opacity:0.25})
    draw('Orlevet  ·  Relatório interno',36,25)
    draw(`Página ${Math.floor(offset/pageRows)+1} de ${Math.max(1,Math.ceil(rows.length/pageRows))}`,700,25)
  }
  return Buffer.from(await doc.save())
}
