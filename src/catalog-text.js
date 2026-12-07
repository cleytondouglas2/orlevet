const entities={nbsp:' ',amp:'&',quot:'"',apos:"'",lt:'<',gt:'>'}

export function plainCatalogText(text='') {
  if (typeof text!=='string') return ''
  return text.replace(/&(#(?:x[\da-f]+|\d+)|nbsp|amp|quot|apos|lt|gt);/gi,(entity,key)=>{
    if (key[0]!=='#') return entities[key.toLowerCase()]
    const hex=key[1].toLowerCase()==='x'
    const code=Number.parseInt(key.slice(hex?2:1),hex?16:10)
    return code>31 && code<=0x10ffff?String.fromCodePoint(code):' '
  }).replace(/<[^>]{1,128}>/g,'').replace(/\s+/g,' ').trim()
}

export const foldCatalogText=text=>text.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase()

export const isValidGtin=code=>/^(?:\d{8}|\d{12,14})$/.test(code) && !/^0+$/.test(code) &&
  [...code].reverse().reduce((sum,digit,i)=>sum+Number(digit)*(i%2?3:1),0)%10===0
