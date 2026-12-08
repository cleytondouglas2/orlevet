import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { foldCatalogText, plainCatalogText } from './catalog-text.js'

const source='https://portalunico.siscomex.gov.br/classif/api/publico/nomenclatura/download/json?perfil=PUBLICO'
const day=86400000

const iso=date=>date.split('/').reverse().join('-')
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date())

function parseCatalog(data) {
  const rows=data.Nomenclaturas.flatMap(({Codigo,Descricao,Data_Inicio,Data_Fim})=>{
    if (!/^\d{4}\.\d{2}\.\d{2}$/.test(Codigo)) return []
    const description=plainCatalogText(Descricao).replace(/^[-\s]+/,'')
    return [{code:Codigo.replaceAll('.',''),description,index:foldCatalogText(description),start:iso(Data_Inicio),end:iso(Data_Fim)}]
  })
  if (!rows.length) throw new Error('Tabela NCM vazia')
  const byCode=new Map()
  for (const row of rows) {
    if (!byCode.has(row.code)) byCode.set(row.code,[])
    byCode.get(row.code).push(row)
  }
  return {rows,byCode,version:data.Data_Ultima_Atualizacao_NCM}
}

const snapshot=gunzipSync(readFileSync(new URL('./catalog/ncm-siscomex.json.gz',import.meta.url))).toString()
let cached=parseCatalog(JSON.parse(snapshot)), refreshing=false
const snapshotDate=cached.version.match(/\d{2}\/\d{2}\/\d{4}/)?.[0]
let nextRefresh=snapshotDate?Date.parse(iso(snapshotDate)+'T00:00:00-03:00')+day:0

async function download() {
  const response=await fetch(source,{signal:AbortSignal.timeout(7000),redirect:'error'})
  if (!response.ok) throw new Error('NCM indisponível')
  return parseCatalog(JSON.parse(await response.text()))
}

function refreshCatalog() {
  if (!refreshing && Date.now()>=nextRefresh) {
    refreshing=true
    download().then(data=>{
      cached=data
      nextRefresh=Date.now()+day
    }).catch(()=>{
      nextRefresh=Date.now()+15*60000
    }).finally(()=>{ refreshing=false })
  }
}
export function isCurrentNcm(code,date=today()) {
  refreshCatalog()
  return (cached.byCode.get(code)||[]).some(row=>row.start<=date&&row.end>=date)
}

export function findNcm(query) {
  refreshCatalog()
  const clean=foldCatalogText(query.trim())
  const numeric=/^[0-9.\s]+$/.test(clean)
  const terms=clean.split(/\s+/)
  const date=today()
  const prefix=clean.replace(/\D/g,'')
  const results=cached.rows.filter(row=>row.start<=date && row.end>=date &&
    (numeric?row.code.startsWith(prefix):terms.every(term=>row.index.includes(term))))
    .slice(0,20).map(({code,description})=>({code,description}))
  return {results,version:cached.version}
}
