import { run } from './db.js'
import { e, field } from './view.js'
import { isValidGtin } from './catalog-text.js'

const productFields=[
  ['codigo_ncm','NCM',8],['codigo_cest','CEST (quando aplicável)',7],['unidade_comercial','Unidade comercial',6],
  ['cfop','CFOP de venda interna',4],['icms_origem','Origem do ICMS',1],
  ['icms_situacao_tributaria','CST ou CSOSN do ICMS',3],['pis_situacao_tributaria','CST do PIS',2],
  ['cofins_situacao_tributaria','CST da COFINS',2]
]
const taxAmountFields=new Set([
  'icms_base_calculo','icms_aliquota','icms_valor','icms_modalidade_base_calculo','icms_reducao_base_calculo',
  'icms_margem_valor_adicionado_st','icms_modalidade_base_calculo_st','icms_reducao_base_calculo_st',
  'icms_base_calculo_st','icms_aliquota_st','icms_valor_st','icms_aliquota_credito_simples','icms_valor_credito_simples',
  'pis_base_calculo','pis_aliquota_porcentual','pis_valor','cofins_base_calculo','cofins_aliquota_porcentual',
  'cofins_valor','valor_total_tributos'
])
const patterns={
  codigo_ncm:/^\d{8}$/,codigo_cest:/^\d{7}$/,unidade_comercial:/^.{1,6}$/,cfop:/^5\d{3}$/,
  icms_origem:/^[0-8]$/,icms_situacao_tributaria:/^\d{2,3}$/,pis_situacao_tributaria:/^\d{2}$/,
  cofins_situacao_tributaria:/^\d{2}$/
}
const origins=[
  '0 – Nacional','1 – Estrangeira, importação direta','2 – Estrangeira, adquirida no mercado interno',
  '3 – Nacional, conteúdo importado acima de 40% até 70%','4 – Nacional, processo produtivo básico',
  '5 – Nacional, conteúdo importado até 40%','6 – Importação direta, sem similar nacional',
  '7 – Estrangeira adquirida no mercado interno, sem similar nacional','8 – Nacional, conteúdo importado acima de 70%'
].map((label, id)=>[id,label])

export function fiscalReady(profile) {
  return productFields.every(([key])=>key==='codigo_cest' && !profile[key] || patterns[key].test(profile[key]||''))
}

export function productProfile(form,{value,bad}) {
  const profile={}
  for (const [key,label,max] of productFields) {
    const raw=value(form,key,max+(key==='codigo_ncm'||key==='codigo_cest'?2:0))
    const normalized=key==='codigo_ncm'||key==='codigo_cest'?raw.replaceAll('.',''):raw.toUpperCase()
    if (!normalized) continue
    if (!patterns[key].test(normalized)) bad('Revise o campo '+label+'.')
    profile[key]=normalized
  }
  const extras=value(form,'extras',2600)
  if (extras) {
    let parsed
    try { parsed=JSON.parse(extras) } catch { bad('Informe um JSON válido para os tributos adicionais.') }
    if (!parsed || typeof parsed!=='object' || Array.isArray(parsed) ||
        Object.entries(parsed).some(([key,item])=>!taxAmountFields.has(key)||typeof item!=='number'||!Number.isFinite(item)||item<0||item>999999999))
      bad('Use somente os campos numéricos de tributos compatíveis com o módulo.')
    profile.extras=parsed
  }
  return profile
}

export function saveProductProfile(db,companyId,id,profile) {
  if (!Object.keys(profile).length) return run(db,'DELETE FROM fiscal_products WHERE company_id=? AND product_id=?',companyId,id)
  return run(db,`INSERT INTO fiscal_products VALUES (?,?,?) ON CONFLICT(company_id,product_id) DO UPDATE SET profile=excluded.profile`,
    companyId,id,JSON.stringify(profile))
}

export function productFiscalFields(profile,lookupUrl,classificationUrl) {
  const fields=items=>items.map(([key,label,max])=>field(label,key,{
    max:key==='codigo_ncm'||key==='codigo_cest'?max+2:max,value:profile[key],
    ...(key==='icms_origem'?{choices:origins}:{})
  })).join('')
  return `<fieldset class="stack product-fiscal"><legend>Informações fiscais</legend>
    <p>Cadastre agora ou complete antes de emitir NF-e ou NFC-e. Revise os tributos de saída conforme o regime e a operação da empresa.</p>
    <div class="fiscal-lookup" data-ncm-url="${e(lookupUrl)}" hidden>
      <label class="field"><span>Consultar tabela oficial do Siscomex</span><input type="search" data-ncm-query maxlength="100" autocomplete="off" placeholder="Ex.: 23091000 ou alimentos para cães"></label>
      <button type="button" class="button secondary" data-ncm-search>Consultar NCM</button>
      <p class="catalog-status" data-ncm-status role="status"></p><div class="ncm-results" data-ncm-results></div>
    </div>
    <div class="form-grid">${fields(productFields.slice(0,3))}</div>
    <div class="cest-lookup" data-cest-url="${e(classificationUrl)}" hidden><strong>Possíveis CEST para o NCM</strong>
      <p data-cest-status role="status"></p><div class="ncm-results" data-cest-results></div></div>
    <div class="form-grid">${fields(productFields.slice(3))}</div>
    <details><summary>Tributos adicionais</summary>${field('Parâmetros adicionais de ICMS, PIS e COFINS (JSON)','extras',{
      multiline:true,max:2600,value:profile.extras?JSON.stringify(profile.extras,null,2):'',placeholder:'Ex.: {"icms_aliquota": 18}'
    })}</details>
    <p class="fiscal-source"><a href="https://portalunico.siscomex.gov.br/classif/" target="_blank" rel="noreferrer">Classif / Siscomex</a>
     · <a href="https://www.confaz.fazenda.gov.br/legislacao/convenios/2018/CV142_18" target="_blank" rel="noreferrer">Anexos de CEST do CONFAZ</a></p>
    </fieldset>`
}

export function barcodeValue(form,{value,bad}) {
  const code=value(form,'gtin',14)
  if (!code) return null
  if (!isValidGtin(code)) {
    bad('Informe um GTIN de 8, 12, 13 ou 14 dígitos com dígito verificador válido.')
  }
  return code
}
