import { isValidGtin, plainCatalogText } from './catalog-text.js'

const pet={host:'world.openpetfoodfacts.org',name:'Open Pet Food Facts'}
const food={host:'world.openfoodfacts.org',name:'Open Food Facts'}
const fields='code,product_name_pt,product_name,brands,quantity,categories_tags'
const headers={'User-Agent':'Orlevet/1.0 (+https://orlevet-fniu.onrender.com)'}

function publicItem(item,code,source) {
  const name=plainCatalogText(item?.product_name_pt||item?.product_name).slice(0,120)
  if (!name || !isValidGtin(code)) return null
  return {name,gtin:code,brand:plainCatalogText(item.brands).slice(0,80),
    quantity:plainCatalogText(item.quantity).slice(0,45),
    categories:Array.isArray(item.categories_tags)?item.categories_tags.filter(value=>typeof value==='string').slice(0,60):[],
    source:source.name,url:'https://'+source.host+'/product/'+code}
}

async function barcode(code) {
  const signal=AbortSignal.timeout(5500)
  let unavailable=false
  for (const source of [pet,food]) {
    const url=new URL('https://'+source.host+'/api/v2/product/'+code)
    url.searchParams.set('fields',fields)
    try {
      const response=await fetch(url,{signal,redirect:'error',headers})
      if (response.status===404) continue
      if (!response.ok) throw new Error('Catálogo público indisponível')
      const data=await response.json()
      if (data.status!==1 || String(data.product?.code||data.code).replace(/^0+/,'')!==code.replace(/^0+/,'')) continue
      const item=publicItem(data.product,code,source)
      if (item) return {state:'found',items:[item]}
    } catch { unavailable=true }
  }
  return {state:unavailable?'unavailable':'not_found',items:[]}
}

async function byName(name) {
  const url=new URL('https://'+pet.host+'/cgi/search.pl')
  url.search=new URLSearchParams({search_terms:name,search_simple:'1',action:'process',json:'1',page_size:'5',fields})
  try {
    const response=await fetch(url,{signal:AbortSignal.timeout(4700),redirect:'error',headers})
    if (!response.ok) throw new Error('Catálogo público indisponível')
    const data=await response.json()
    const items=(data.products||[]).slice(0,5).map(item=>publicItem(item,String(item.code),pet)).filter(Boolean)
    return {state:items.length?'found':'not_found',items}
  } catch {
    return {state:'unavailable',items:[]}
  }
}

const requests={barcode:{load:barcode,limit:25},name:{load:byName,limit:8}}
for (const source of Object.values(requests)) Object.assign(source,{cache:new Map(),windowStart:0,count:0})

export function lookupPublicProduct(term,kind) {
  const source=requests[kind]
  const now=Date.now()
  const key=kind==='barcode' && /^0\d{13}$/.test(term)?term.slice(1):term
  const existing=source.cache.get(key)
  if (existing?.expires>now) return existing.result
  if (now-source.windowStart>=60000) {
    source.windowStart=now
    source.count=0
  }
  if (source.count>=source.limit) return {state:'unavailable',items:[]}
  source.count++
  if (source.cache.size>=250) source.cache.delete(source.cache.keys().next().value)
  const entry={expires:now+60000}
  entry.result=source.load(key).then(result=>{
    entry.expires=Date.now()+({found:86400000,not_found:1800000,unavailable:60000})[result.state]
    return result
  })
  source.cache.set(key,entry)
  return entry.result
}
