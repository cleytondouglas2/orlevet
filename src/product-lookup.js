import { all } from './db.js'
import { cestSnapshot, findCest } from './cest.js'
import { foldCatalogText } from './catalog-text.js'
import { findNcm } from './ncm.js'

const accents=Object.entries({à:'a',á:'a',â:'a',ã:'a',ä:'a',è:'e',é:'e',ê:'e',ë:'e',ì:'i',í:'i',î:'i',ó:'o',ô:'o',õ:'o',ú:'u',ü:'u',ç:'c'})
const normalizedName=accents.reduce((sql,[from,to])=>`replace(replace(${sql},'${from}','${to}'),'${from.toUpperCase()}','${to}')`,'LOWER(p.name)')
const pattern=term=>'%'+term.replace(/[!%_]/g,match=>'!'+match)+'%'
const words=text=>foldCatalogText(text).match(/[a-z0-9]+/g)||[]
const stop=new Set(['para','pelo','pela','pelos','pelas','com','sem','mais','tipo','linha','sobre','produto'])
const classified = code => ({code,cest:findCest(code),cestSnapshot})
const species=/\b(?:caes|cao|cachorro[s]?|gato[s]?|felino[s]?|canino[s]?)\b/
const petFoodCategories=new Set(['en:dog-food','en:cat-food','en:dry-dog-food','en:wet-dog-food','en:dry-cat-food','en:wet-cat-food'])

function productClassification(title,categories=[]) {
  const name=words(title).join(' ')
  const terms=words(title).filter(word=>word.length>=4 && !stop.has(word) && !/^\d/.test(word))
  const food=/\b(?:racao|racoes|alimento[s]?|petisco[s]?)\b/.test(name)
  const accessory=/\b(?:pote[s]?|comedouro[s]?|porta|balde[s]?|brinquedo[s]?|suplemento[s]?)\b/.test(name)
  const retail=!accessory && (categories.some(tag=>petFoodCategories.has(tag)) || (food&&species.test(name)))
  const sources=retail?['23091000']:food&&!accessory?['2309']:terms.length?[terms.join(' '),...terms.slice(0,3)]:[]
  const suggestions=new Map()
  for (const source of sources) {
    const candidates=findNcm(source).results
    if (candidates.length>14 && !/^\d/.test(source)) continue
    for (const item of candidates) {
      if (!suggestions.has(item.code)) suggestions.set(item.code,{...item,...classified(item.code)})
      if (suggestions.size>=5) return [...suggestions.values()]
    }
  }
  return [...suggestions.values()]
}

async function companyMatches(ctx,kind,term) {
  const query=`SELECT p.id,p.name,p.sku,p.gtin,f.profile FROM products p
    LEFT JOIN fiscal_products f ON f.company_id=p.company_id AND f.product_id=p.id
    WHERE p.company_id=? AND p.item_type='goods'`
  if (kind==='barcode') return all(ctx.db,query+` AND ((p.gtin IS NOT NULL AND ltrim(p.gtin,'0')=?) OR p.sku=?)
    ORDER BY CASE WHEN p.gtin IS NOT NULL THEN 0 ELSE 1 END,p.id LIMIT 1`,ctx.company.id,term.replace(/^0+/,''),term)
  const tokens=words(term).slice(0,7)
  if (!tokens.length) return []
  return all(ctx.db,query+` AND ${tokens.map(()=>`${normalizedName} LIKE ? ESCAPE '!'`).join(' AND ')}
    ORDER BY CASE WHEN ${normalizedName}=? THEN 0 ELSE 1 END,p.name LIMIT 8`,
    ctx.company.id,...tokens.map(pattern),foldCatalogText(term))
}

export async function lookupProduct(ctx,kind,term,external,lookupPublic) {
  if (kind==='ncm') return classified(term)
  const records=await companyMatches(ctx,kind,term)
  const matches=records.map(({profile,...row})=>({...row,fiscal:profile?JSON.parse(profile):{}}))
  const foundExact=matches.some(row=>kind==='barcode' || foldCatalogText(row.name)===foldCatalogText(term))
  const publicResult=external&&!foundExact?await lookupPublic(term,kind):{state:'skipped',items:[]}
  const publicItems=publicResult.items.map(({categories,...item})=>({
    ...item,classifications:productClassification(item.name,categories)
  }))
  return {matches,publicItems,publicState:publicResult.state,
    classifications:kind==='name'?productClassification(term):[]}
}
