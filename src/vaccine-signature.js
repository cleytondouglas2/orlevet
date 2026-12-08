import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { PDFDocument, StandardFonts, PageSizes, rgb } from 'pdf-lib'
import forge from 'node-forge'
import signpdf from '@signpdf/signpdf'
import { P12Signer } from '@signpdf/signer-p12'
import { pdflibAddPlaceholder } from '@signpdf/placeholder-pdf-lib'
import { verifyPassword } from './auth.js'
import { displayDate, displayTime } from './care.js'
import { vaccineColor, vaccineDate } from './vaccine-presentation.js'

const roots=readFileSync(new URL('./trust/icp-brasil-root.pem',import.meta.url),'utf8')
  .match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g).map(pem=>forge.pki.certificateFromPem(pem))
const { asn1, pki }=forge
const type=asn1.Type
const country='2.16.76.1.3.1'
const policyA1='2.16.76.1.2.1'
const normalizeCpf=cpf=>cpf.replace(/[.-]/g,'')
export function validCpf(input) {
  const cpf=normalizeCpf(input)
  if (!/^\d{11}$/.test(cpf)||/^(\d)\1+$/.test(cpf)) return false
  const digits=Array.from(cpf,Number)
  const sum=n=>digits.slice(0,n).reduce((acc,value,index)=>acc+value*(n+1-index),0)
  return digits[9]===((sum(9)*10)%11)%10&&digits[10]===((sum(10)*10)%11)%10
}

function extensionChildren(cert,oid) {
  const ext=cert.getExtension({id:oid})
  return ext?asn1.fromDer(ext.value).value:[]
}

// ICP-Brasil otherName for an individual places the CPF after the eight birth-date digits.
function individualCpf(cert) {
  for (const name of extensionChildren(cert,'2.5.29.17')) {
    if (name.tagClass!==asn1.Class.CONTEXT_SPECIFIC||name.type!==0||!Array.isArray(name.value)) continue
    const [oid,encoded]=name.value
    if (oid?.type!==type.OID||asn1.derToOid(oid.value)!==country) continue
    const [value]=encoded?.value||[]
    if (!value||typeof value.value!=='string') continue
    const text=Buffer.from(value.value,'binary').toString('utf8')
    const cpf=text.slice(8,19)
    if (/^\d{19}/.test(text)&&validCpf(cpf)) return cpf
  }
  return null
}

function isA1(cert) {
  return extensionChildren(cert,'2.5.29.32').some(parts=>{
    const id=parts.value?.[0]
    if (id?.type!==type.OID) return false
    const oid=asn1.derToOid(id.value)
    return oid===policyA1||oid.startsWith(policyA1+'.')
  })
}

function chainFrom(leaf,candidates,trusted,now) {
  const trustStore=pki.createCaStore(trusted)
  function explore(chain,remaining) {
    if (chain.length>8) return false
    const tail=chain.at(-1)
    if (tail.validity.notBefore>now||tail.validity.notAfter<now) return false
    try {
      if (pki.verifyCertificateChain(trustStore,chain,{validityCheckDate:now})) return true
    } catch { /* The PFX may still contain the required intermediate. */ }
    return remaining.some((cert,index)=>{
      try {
        return tail.isIssuer(cert)&&cert.verify(tail)&&explore([...chain,cert],remaining.filter((_,i)=>i!==index))
      } catch {
        return false
      }
    })
  }
  return explore([leaf],candidates)
}

export async function inspectA1(buffer,password,cpfProof,now,trust=roots) {
  if (!cpfProof) throw new Error('Vincule o CPF do titular em Equipe e acessos antes de assinar.')
  let certificates, keys, leaf, cpf, holder, eligible
  try {
    const container=forge.pkcs12.pkcs12FromAsn1(asn1.fromDer(buffer.toString('binary')),true,password)
    certificates=container.getBags({bagType:pki.oids.certBag})[pki.oids.certBag].map(bag=>bag.cert)
    keys=container.getBags({bagType:pki.oids.pkcs8ShroudedKeyBag})[pki.oids.pkcs8ShroudedKeyBag]||[]
    if (keys.length!==1||certificates.length<1||certificates.length>10||!keys[0].key?.n) throw new Error('Invalid PFX contents')
    const matches=certificates.filter(c=>c.publicKey?.n&&keys[0].key.n.compareTo(c.publicKey.n)===0&&keys[0].key.e.compareTo(c.publicKey.e)===0)
    if (matches.length!==1) throw new Error('Unmatched key')
    leaf=matches[0]
    cpf=individualCpf(leaf)
    holder=leaf.subject.getField('CN')?.value?.replace(/\s*:\s*\d{11}\s*$/,'').trim()
    eligible=Boolean(holder&&cpf&&isA1(leaf)&&leaf.getExtension('keyUsage')?.digitalSignature)
  } catch {
    throw new Error('Não foi possível abrir o certificado. Confira o arquivo PFX/P12 e a senha.')
  }
  if (!eligible) throw new Error('Use um certificado pessoal A1 e-CPF habilitado para assinatura digital.')
  if (!await verifyPassword(cpf,cpfProof)) throw new Error('O CPF do certificado deve ser o mesmo vinculado ao acesso veterinário.')
  if (!chainFrom(leaf,certificates.filter(cert=>cert!==leaf),trust,new Date(now))) {
    throw new Error('A cadeia do certificado não pôde ser verificada. Confira a validade e exporte o PFX com os certificados intermediários.')
  }
  return holder
}

const ink=rgb(.19,.14,.22)
const muted=rgb(.36,.28,.38)
const deep=rgb(.23,.15,.25)
const pale=rgb(.97,.91,.94)
const border=rgb(.88,.82,.87)
const white=rgb(1,1,1)
const labelColors={coral:[rgb(.64,.25,.22),rgb(1,.94,.90)],teal:[rgb(.10,.40,.36),rgb(.91,.96,.93)],
  violet:[rgb(.40,.25,.57),rgb(.95,.92,.99)],gold:[rgb(.52,.35,.13),rgb(.99,.94,.84)]}

async function vaccinationDocument({pet,company,vaccines,holder,crmv,now}) {
  const pdf=await PDFDocument.create()
  const regular=await pdf.embedFont(StandardFonts.Helvetica)
  const bold=await pdf.embedFont(StandardFonts.HelveticaBold)
  const portrait=pet.photo?await pdf.embedJpg(Uint8Array.from(pet.photo)):null
  const issue=randomBytes(8).toString('hex').toUpperCase()
  pdf.setTitle(holder?'Carteira de vacinação digital':'Carteira de vacinação digital — prévia sem assinatura')
  pdf.setAuthor(holder||company.name)
  pdf.setCreationDate(new Date(now))
  let page,top
  function wrap(text,font,size,max) {
    const cleaned=Array.from(String(text??'').replace(/\s+/g,' '),char=>{
      try { font.encodeText(char); return char } catch { return '?' }
    }).join('')
    const parts=[]
    let chunk=''
    for (const char of cleaned) {
      if (font.widthOfTextAtSize(chunk+char,size)>max) {
        parts.push(chunk)
        chunk=''
      }
      chunk+=char
    }
    if (chunk) parts.push(chunk)
    return parts
  }
  function lines(parts,{x,y,size,font=regular,color=ink,leading=14}) {
    for (const text of parts) {
      page.drawText(text,{x,y,size,font,color})
      y-=leading
    }
    return y
  }
  function text(value,{x=43,y,size=10,font=regular,color=ink,max=502,leading=14}) {
    return lines(wrap(value,font,size,max),{x,y,size,font,color,leading})
  }
  function pageStart() {
    page=pdf.addPage(PageSizes.A4)
    const name=wrap(pet.name,bold,28,335)
    const species=wrap([pet.species,pet.breed].filter(Boolean).join(' · '),regular,11,335)
    const clinic=wrap(company.name,bold,11,335)
    const headerHeight=Math.max(158,98+name.length*30+species.length*14+clinic.length*14)
    const headerBottom=842-headerHeight
    page.drawRectangle({x:0,y:headerBottom,width:page.getWidth(),height:headerHeight,color:deep})
    if (portrait) {
      const {width,height}=portrait.scaleToFit(110,110)
      const photoBottom=headerBottom+(headerHeight-120)/2
      page.drawRectangle({x:429,y:photoBottom,width:120,height:120,color:pale})
      page.drawImage(portrait,{x:434+(110-width)/2,y:photoBottom+5+(110-height)/2,width,height})
    }
    let y=lines(clinic,{x:43,y:806,size:11,font:bold,color:pale})
    y=text('Carteira de vacinação digital',{y:y-7,size:16,font:bold,color:pale,max:335,leading:22})
    y=lines(name,{x:43,y:y-7,size:28,font:bold,color:white,leading:30})
    y=lines(species,{x:43,y:y+4,size:11,color:pale})
    if (pet.birth_date) text('Nascimento '+displayDate(pet.birth_date),{y,size:10,color:pale,max:335})
    y=headerBottom-22
    y=text('Responsável autorizado: '+pet.tutor,{y})
    y=text(holder?'Assinado digitalmente por '+holder+' · CRMV '+crmv:'PRÉVIA SEM ASSINATURA · Conferência das aplicações',
      {y:y-4,font:bold,color:deep})
    top=y-8
    page.drawLine({start:{x:43,y:56},end:{x:552,y:56},thickness:1,color:border})
    text(holder?'Documento '+issue+' · '+displayTime(now)+' · Página '+pdf.getPageCount():
      'Prévia sem assinatura · '+displayTime(now)+' · Página '+pdf.getPageCount(),{y:40,size:9,font:bold})
    text(holder?'Verifique a assinatura digital em um leitor de PDF ou no serviço VALIDAR do ITI.':
      'A via assinada é disponibilizada pelo veterinário no portal do tutor.',{y:26,size:8.5,color:muted})
  }
  pageStart()
  for (const d of vaccines) {
    const title=wrap(d.name,bold,16,307)
    const maker=wrap(d.manufacturer,regular,10,307)
    const batch=wrap(d.batch,bold,10,143)
    const stickerHeight=Math.max(80,39+title.length*19+maker.length*13,62+batch.length*12)
    const labelImage=d.label_image?await pdf.embedJpg(Uint8Array.from(d.label_image)):null
    const height=stickerHeight+(labelImage?109:87)
    if (top-height<70) pageStart()
    const bottom=top-height
    const [accent,stickerPaper]=labelColors[vaccineColor(d.name)]
    const stickerBottom=top-stickerHeight-10
    page.drawRectangle({x:43,y:bottom,width:509,height,borderColor:border,borderWidth:1,color:white})
    page.drawRectangle({x:55,y:stickerBottom,width:485,height:stickerHeight,color:stickerPaper})
    page.drawRectangle({x:55,y:top-14,width:485,height:4,color:accent})
    page.drawRectangle({x:55,y:stickerBottom,width:485,height:3,color:accent})
    page.drawLine({start:{x:376,y:stickerBottom+9},end:{x:376,y:top-21},color:accent,thickness:.6,dashArray:[3,3]})
    text('ORLEVET · ETIQUETA DIGITAL',{x:65,y:top-30,size:8,font:bold,color:accent})
    const nameEnd=lines(title,{x:65,y:top-51,size:16,font:bold,leading:19})
    lines(maker,{x:65,y:nameEnd-1,size:10,color:muted,leading:13})
    text('LOTE',{x:387,y:top-30,size:8,font:bold,color:accent})
    const batchEnd=lines(batch,{x:387,y:top-43,size:10,font:bold,leading:12})
    text('VALIDADE DA VACINA',{x:387,y:batchEnd-3,size:8,font:bold,color:accent})
    text(displayDate(d.expires_on),{x:387,y:batchEnd-17,size:10,font:bold})
    text('Aplicada em '+displayDate(d.applied_on),{x:65,y:stickerBottom-17,size:10,font:bold})
    text('CRMV da aplicação: '+d.crmv,{x:65,y:stickerBottom-33,size:10})
    if (labelImage) {
      const {width,height}=labelImage.scaleToFit(110,48)
      page.drawImage(labelImage,{x:422+(110-width)/2,y:bottom+43+(48-height)/2,width,height})
    }
    page.drawRectangle({x:55,y:bottom+10,width:485,height:26,color:pale})
    const label=d.due_on&&d.latest===0?'Data de reforço registrada':'Próximo reforço'
    text(label+' · '+vaccineDate(d.due_on),{x:65,y:bottom+19,size:10,font:bold,max:462})
    top=bottom-11
  }
  return pdf
}

export async function previewVaccinationPdf(input) {
  const pdf=await vaccinationDocument(input)
  return Buffer.from(await pdf.save({useObjectStreams:false}))
}

export async function signPreparedPdf(pdf,{holder,now,buffer,password,reason}) {
  pdflibAddPlaceholder({
    pdfDoc:pdf,pdfPage:pdf.getPages()[0],reason,
    contactInfo:'Orlevet',name:holder,location:'Brasil',signatureLength:24000,signingTime:new Date(now)
  })
  const unsigned=Buffer.from(await pdf.save({useObjectStreams:false}))
  return new signpdf.SignPdf().sign(unsigned,new P12Signer(buffer,{passphrase:password,asn1StrictParsing:true}),new Date(now))
}

export async function signVaccinationPdf(input) {
  return signPreparedPdf(await vaccinationDocument(input),{...input,reason:'Emissão da carteira de vacinação digital'})
}
