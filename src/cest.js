import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const source=new URL('./catalog/cest-confaz.json.gz',import.meta.url)
const {entries,snapshot}=JSON.parse(gunzipSync(readFileSync(source)).toString())
const byPrefix=new Map()
for (const [code,prefixes,description] of entries) {
  for (const prefix of prefixes) {
    if (!byPrefix.has(prefix)) byPrefix.set(prefix,[])
    byPrefix.get(prefix).push({code,description,prefix})
  }
}

export function findCest(ncm) {
  if (!/^\d{8}$/.test(ncm)) return []
  const matches=[ncm,ncm.slice(0,6),ncm.slice(0,4)].flatMap(code=>byPrefix.get(code)||[])
  return matches.filter((candidate,index)=>matches.findIndex(row=>row.code===candidate.code&&row.description===candidate.description)===index)
}

export const cestSnapshot=snapshot
