import sharp from 'sharp'

const maxBytes=400*1024
const imageError='Envie uma foto nítida em JPG, PNG ou WebP pelo seletor de fotos.'

export async function readPhoto(form,{bad},key,required=false) {
  const encoded=form.get(key)||''
  if (!encoded) {
    if (required) bad('Selecione a foto antes de salvar.')
    return null
  }
  if (encoded.length>4*Math.ceil(maxBytes/3)||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) bad(imageError)
  const bytes=Buffer.from(encoded,'base64')
  if (bytes.length>maxBytes||bytes.toString('base64')!==encoded||bytes[0]!==0xff||bytes[1]!==0xd8||bytes[2]!==0xff) bad(imageError)
  try {
    const photo=await sharp(bytes,{limitInputPixels:2_000_000,failOn:'error'})
      .autoOrient().resize({width:1180,height:1180,fit:'inside',withoutEnlargement:true})
      .jpeg({quality:82}).toBuffer()
    if (photo.length>maxBytes) throw new Error('Photo too large')
    return photo
  } catch {
    bad(imageError)
  }
}

export const readVaccineLabel=(form,errors,required)=>readPhoto(form,errors,'label_photo',required)
