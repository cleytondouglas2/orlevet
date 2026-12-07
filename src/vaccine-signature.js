import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { PDFDocument, StandardFonts, PageSizes, rgb } from 'pdf-lib'
import forge from 'node-forge'
import signpdf from '@signpdf/signpdf'
import { P12Signer } from '@signpdf/signer-p12'
import { pdflibAddPlaceholder } from '@signpdf/placeholder-pdf-lib'
import { verifyPassword } from './auth.js'
import { displayDate, displayTime } from './care.js'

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

const ink=rgb(.14,.10,.24)
const paper=rgb(.96,.94,.99)
const deep=rgb(.21,.13,.34)

async function vaccinationDocument({pet,company,vaccines,holder,crmv,now}) {
  const pdf=await PDFDocument.create()
  const regular=await pdf.embedFont(StandardFonts.Helvetica)
  const bold=await pdf.embedFont(StandardFonts.HelveticaBold)
  const issue=randomBytes(8).toString('hex').toUpperCase()
  pdf.setTitle(holder?'Carteira de vacinação digital':'Carteira de vacinação digital — prévia sem assinatura')
  pdf.setAuthor(holder||company.name)
  pdf.setCreationDate(new Date(now))
  let page,y
  function line(text,{size=10,font=regular,color=ink,x=45,max=505,leading=14}={}) {
    const cleaned=Array.from(String(text??'').replace(/\s+/g,' '),char=>{
      try { font.encodeText(char); return char } catch { return '?' }
    }).join('')
    let chunk=''
    for (const char of cleaned) {
      if (font.widthOfTextAtSize(chunk+char,size)>max) {
        page.drawText(chunk,{x,y,size,font,color})
        chunk=''
        y-=leading
      }
      chunk+=char
    }
    if (chunk) page.drawText(chunk,{x,y,size,font,color})
    y-=leading
  }
  function pageStart() {
    page=pdf.addPage(PageSizes.A4)
    page.drawRectangle({x:0,y:715,width:page.getWidth(),height:127,color:deep})
    y=795
    line('Carteira de vacinação digital',{size:25,font:bold,color:rgb(1,1,1),leading:35})
    line(company.name,{size:13,font:bold,color:rgb(1,1,1),leading:23})
    line(holder?'Documento '+issue+'  |  Emitido em '+displayTime(now):'PRÉVIA SEM ASSINATURA  |  Gerada em '+displayTime(now),{size:10,font:bold,color:rgb(1,1,1)})
    y=687
    line(pet.name+' · '+pet.species+(pet.breed?' · '+pet.breed:''),{size:17,font:bold,leading:24})
    if (pet.birth_date) line('Nascimento: '+displayDate(pet.birth_date))
    line('Responsável autorizado: '+pet.tutor)
    line(holder?'Assinante: '+holder+' · CRMV '+crmv:'Prévia clínica para conferência',{font:bold})
    y-=16
  }
  pageStart()
  for (const d of vaccines) {
    if (y<170) pageStart()
    page.drawRectangle({x:38,y:y-9,width:519,height:24,color:paper})
    line(d.name,{size:13,font:bold,leading:24})
    line('Aplicada em '+displayDate(d.applied_on)+'  |  Reforço informado: '+displayDate(d.due_on))
    line('Fabricante: '+d.manufacturer+'  |  Lote: '+d.batch+'  |  Validade: '+displayDate(d.expires_on))
    line('CRMV registrado na aplicação: '+d.crmv)
    y-=13
  }
  if (y<90) pageStart()
  line(holder?'Verifique a assinatura digital em um leitor de PDF ou no serviço VALIDAR do ITI.':
    'A via assinada é disponibilizada pelo veterinário no portal do tutor.',{font:bold,size:9})
  return pdf
}

export async function previewVaccinationPdf(input) {
  const pdf=await vaccinationDocument(input)
  return Buffer.from(await pdf.save({useObjectStreams:false}))
}

export async function signVaccinationPdf(input) {
  const {holder,now,buffer,password}=input
  const pdf=await vaccinationDocument(input)
  pdflibAddPlaceholder({
    pdfDoc:pdf,pdfPage:pdf.getPages()[0],reason:'Emissão da carteira de vacinação digital',
    contactInfo:'Orlevet',name:holder,location:'Brasil',signatureLength:24000,signingTime:new Date(now)
  })
  const unsigned=Buffer.from(await pdf.save({useObjectStreams:false}))
  return new signpdf.SignPdf().sign(unsigned,new P12Signer(buffer,{passphrase:password,asn1StrictParsing:true}),new Date(now))
}
