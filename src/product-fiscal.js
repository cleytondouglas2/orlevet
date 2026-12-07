import { one, run } from './db.js'
import { e, field } from './view.js'
import { isValidGtin } from './catalog-text.js'
import { cfopOptions, contributionCst, cstOptions, csosnOptions, fiscalGroups, ipiCst, origins, taxFields } from './product-tax-fields.js'

const codes=options=>new Set(options.map(([code])=>code))
const cstCodes=codes(cstOptions), csosnCodes=codes(csosnOptions), contributionCodes=codes(contributionCst)
const ipiCodes=codes(ipiCst)
const benefit=/^(?:[A-Z][A-Z0-9]{7,9}|SEM CBENEF)$/
const units=/^.{1,6}$/
const identification=[
  ['codigo_ncm','NCM',10,/^\d{8}$/],['codigo_cest','CEST',9,/^\d{7}$/],
  ['unidade_comercial','Unidade comercial',6,units],['unidade_tributavel','Unidade tributável',6,units],
  ['codigo_barras_tributavel','GTIN da unidade tributável',14,isValidGtin],
  ['codigo_ex_tipi','EX TIPI',3,/^\d{2,3}$/],['codigo_beneficio_fiscal','Benefício fiscal (cBenef)',10,benefit],
  ['icms_codigo_beneficio_fiscal_reducao_base_calculo','Benefício fiscal para redução de base (cBenefRBC)',10,benefit],
  ['numero_fci','Ficha de Conteúdo de Importação (FCI)',36,/^[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/],
  ['informacoes_adicionais_item','Informações adicionais do item',500,null]
]
const operationFields=[
  ['cfop','CFOP padrão de venda interna',4,/^5\d{3}$/],
  ['cfop_nfce','CFOP interno específico para NFC-e',4,/^5\d{3}$/],
  ['cfop_entrada','CFOP de entrada',4,/^[123]\d{3}$/],
  ['cfop_interestadual','CFOP de saída interestadual',4,/^6\d{3}$/],
  ['cfop_exterior','CFOP de saída para o exterior',4,/^7\d{3}$/]
]
const statuses=[
  ['icms_origem','Origem do ICMS',1,/^[0-8]$/,origins],
  ['icms_cst','CST do ICMS — Regime Normal',2,cstCodes,cstOptions],
  ['icms_csosn','CSOSN do ICMS — Simples Nacional',3,csosnCodes,csosnOptions],
  ['pis_situacao_tributaria','CST do PIS',2,contributionCodes,contributionCst],
  ['cofins_situacao_tributaria','CST da COFINS',2,contributionCodes,contributionCst],
  ['ipi_situacao_tributaria','CST de saída do IPI',2,ipiCodes,ipiCst],
  ['ipi_codigo_enquadramento_legal','Enquadramento legal do IPI (cEnq)',3,/^\d{3}$/],
  ['ibs_cbs_situacao_tributaria','CST de IBS/CBS',3,/^\d{3}$/],
  ['ibs_cbs_classificacao_tributaria','Classificação IBS/CBS (cClassTrib)',6,/^\d{6}$/],
  ['is_situacao_tributaria','CST do Imposto Seletivo',3,/^\d{3}$/],
  ['is_classificacao_tributaria','Classificação do Imposto Seletivo',6,/^\d{6}$/]
]
const matches=(rule,value)=>typeof rule==='function'?rule(value):rule instanceof Set?rule.has(value):rule===null||rule.test(value)
const providerStrings=[...identification.filter(([key])=>!['unidade_tributavel','codigo_barras_tributavel'].includes(key)),
  ...statuses.filter(([key])=>!['icms_cst','icms_csosn'].includes(key))]
const valueTypes={
  money:{places:2,max:999999999.99},quantity:{places:4,max:999999999.9999},
  rate:{places:4,max:999.9999},percent:{places:4,max:100},unitRate:{places:4,max:99999999.9999}
}
const taxByName=new Map(taxFields.map(definition=>[definition[0],definition]))
const regimeNames={1:'Simples Nacional',2:'Simples Nacional com excesso de sublimite',3:'Regime Normal',4:'MEI'}

export async function productFiscalRegime(ctx) {
  if (ctx.company.role!=='owner'||ctx.demo) return undefined
  const settings=await one(ctx.db,'SELECT profile FROM fiscal_settings WHERE company_id=?',ctx.company.id)
  return settings?Number(JSON.parse(settings.profile).regime_tributario):undefined
}

export function fiscalCodes(profile) {
  const legacy=String(profile.icms_situacao_tributaria||'')
  return {
    cst:profile.icms_cst||(/^\d{2}$/.test(legacy)?legacy:''),
    csosn:profile.icms_csosn||(/^\d{3}$/.test(legacy)?legacy:'')
  }
}

export function fiscalReady(profile,regime) {
  const {cst,csosn}=fiscalCodes(profile)
  const simplified=[1,4].includes(Number(regime))
  const icms=regime?(simplified?csosnCodes.has(csosn):cstCodes.has(cst)):csosnCodes.has(csosn)||cstCodes.has(cst)
  return Boolean(icms && /^\d{8}$/.test(profile.codigo_ncm||'') && /^5\d{3}$/.test(profile.cfop||'') &&
    (!profile.codigo_cest||/^\d{7}$/.test(profile.codigo_cest)) && units.test(profile.unidade_comercial||'') &&
    (Number(regime)===4||/^[0-8]$/.test(profile.icms_origem||'')) &&
    contributionCodes.has(profile.pis_situacao_tributaria) && contributionCodes.has(profile.cofins_situacao_tributaria))
}

function parseTaxValue(definition,raw,bad) {
  const [,label,type,options]=definition
  if (type==='select') {
    if (!options.some(([key])=>key===raw)) bad('Revise '+label+'.')
    return Number(raw)
  }
  const {places,max}=valueTypes[type]
  const normalized=raw.replace(',','.')
  if (!new RegExp('^\\d{1,12}(?:\\.\\d{1,'+places+'})?$').test(normalized) || Number(normalized)>max) {
    bad('Informe um valor válido para '+label+'.')
  }
  return Number(normalized)
}

export function productProfile(form,{value,bad}) {
  const profile={}
  for (const [key,label,max,rule] of [...identification,...operationFields,...statuses]) {
    let raw=value(form,key,max)
    if (key==='codigo_ncm'||key==='codigo_cest') raw=raw.replaceAll('.','')
    else if (key!=='informacoes_adicionais_item') raw=raw.toUpperCase()
    if (!raw) continue
    if (!matches(rule,raw)) bad('Revise o campo '+label+'.')
    profile[key]=raw
  }
  const legacy=value(form,'icms_situacao_tributaria',3)
  if (legacy) {
    if (!cstCodes.has(legacy)&&!csosnCodes.has(legacy)) bad('Revise o CST ou CSOSN do ICMS.')
    profile.icms_situacao_tributaria=legacy
  }
  const factor=value(form,'fator_tributavel',15)
  if (factor) {
    profile.fator_tributavel=parseTaxValue(['fator_tributavel','Fator de conversão','quantity'],factor,bad)
    if (profile.fator_tributavel<=0) bad('O fator de conversão precisa ser positivo.')
  }
  if (profile.unidade_tributavel && profile.unidade_comercial &&
    profile.unidade_tributavel!==profile.unidade_comercial && !factor) bad('Informe o fator de conversão para unidades diferentes.')
  for (const [cst,category,label] of [
    ['ibs_cbs_situacao_tributaria','ibs_cbs_classificacao_tributaria','IBS/CBS'],
    ['is_situacao_tributaria','is_classificacao_tributaria','Imposto Seletivo']
  ]) {
    if (profile[cst]&&profile[category]&&!profile[category].startsWith(profile[cst])) {
      bad('Os três primeiros dígitos da classificação de '+label+' devem corresponder ao CST.')
    }
  }
  let extras={}
  const legacyExtras=value(form,'extras',2600)
  if (legacyExtras) {
    try { extras=JSON.parse(legacyExtras) } catch { bad('Informe tributos adicionais válidos.') }
    if (!extras || typeof extras!=='object' || Array.isArray(extras) ||
        Object.entries(extras).some(([key,item])=>!taxByName.has(key)||typeof item!=='number'||!Number.isFinite(item)||item<0||item>999999999)) {
      bad('Use somente campos numéricos de tributos compatíveis.')
    }
  }
  for (const definition of taxFields) {
    const [key]=definition
    if (!form.has(key)) continue
    const raw=value(form,key,18)
    if (raw) extras[key]=parseTaxValue(definition,raw,bad)
    else delete extras[key]
  }
  if (Object.keys(extras).length) {
    profile.extras=extras
    const basis=value(form,'base_valores_fiscais',8)
    if (basis && !['item','unit'].includes(basis)) bad('Selecione como os valores fiscais foram informados.')
    if (basis==='unit') profile.base_valores_fiscais=basis
  }
  return profile
}

export function fiscalItemData(profile,regime,model,product,bad) {
  const config=Object.fromEntries(providerStrings.filter(([key])=>profile[key]).map(([key])=>[key,profile[key]]))
  const {cst,csosn}=fiscalCodes(profile)
  config.icms_situacao_tributaria=[1,4].includes(Number(regime))?csosn:cst
  config.cfop=model==='nfce'&&profile.cfop_nfce?profile.cfop_nfce:profile.cfop
  const factor=profile.fator_tributavel||1
  if (profile.unidade_tributavel && profile.unidade_tributavel!==profile.unidade_comercial && !profile.fator_tributavel) {
    bad('Revise a conversão de unidade tributável de '+product.label+'.')
  }
  config.unidade_tributavel=profile.unidade_tributavel||profile.unidade_comercial
  config.quantidade_tributavel=Number((product.quantity*factor).toFixed(4))
  config.valor_unitario_tributavel=Number((product.unit_price/100/factor).toFixed(10))
  if (config.quantidade_tributavel>=1e11 || config.valor_unitario_tributavel>=1e11) bad('A conversão tributável de '+product.label+' excede o limite da nota.')
  if (product.gtin) config.codigo_barras_comercial=product.gtin
  if (profile.codigo_barras_tributavel) config.codigo_barras_tributavel=profile.codigo_barras_tributavel
  else if (product.gtin && factor===1 && config.unidade_tributavel===profile.unidade_comercial) config.codigo_barras_tributavel=product.gtin
  for (const [key,,type] of taxFields) {
    const amount=profile.extras?.[key]
    if (amount===undefined) continue
    const unit=profile.base_valores_fiscais==='unit' && (type==='money'||type==='quantity')
    const digits=type==='money'?2:4
    config[key]=unit?Math.round(amount*10**digits)*product.quantity/10**digits:amount
    if (unit&&(config[key]>=1e11 || !Number.isFinite(config[key]))) bad('O valor fiscal de '+product.label+' excede o limite da nota.')
  }
  const keys=Object.keys(config)
  if (model==='nfce') {
    if (config.ipi_valor>0||(config.ipi_base_calculo>0&&config.ipi_aliquota>0)||
      (config.ipi_quantidade_total>0&&config.ipi_valor_por_unidade_tributavel>0)) bad('Emita NF-e para '+product.label+' quando houver IPI destacado.')
    for (const key of keys.filter(name=>name.startsWith('ipi_'))) delete config[key]
  } else if (keys.some(name=>name.startsWith('ipi_')) && !(config.ipi_situacao_tributaria&&config.ipi_codigo_enquadramento_legal)) {
    bad('Complete CST e enquadramento legal do IPI de '+product.label+'.')
  }
  if (keys.some(name=>/^(ibs_|cbs_)/.test(name)) && !(config.ibs_cbs_situacao_tributaria&&config.ibs_cbs_classificacao_tributaria)) {
    bad('Complete CST e classificação de IBS/CBS de '+product.label+'.')
  }
  if (keys.some(name=>name.startsWith('is_')) && !(config.is_situacao_tributaria&&config.is_classificacao_tributaria)) {
    bad('Complete CST e classificação do Imposto Seletivo de '+product.label+'.')
  }
  if (config.ibs_uf_valor!==undefined&&config.ibs_mun_valor!==undefined) {
    const total=Math.round(config.ibs_uf_valor*100)+Math.round(config.ibs_mun_valor*100)
    if (config.ibs_valor_total!==undefined&&Math.round(config.ibs_valor_total*100)!==total) bad('Confira a soma do IBS estadual e municipal de '+product.label+'.')
    config.ibs_valor_total=total/100
  }
  return config
}

export function saveProductProfile(db,companyId,id,profile) {
  if (!Object.keys(profile).length) return run(db,'DELETE FROM fiscal_products WHERE company_id=? AND product_id=?',companyId,id)
  return run(db,`INSERT INTO fiscal_products VALUES (?,?,?) ON CONFLICT(company_id,product_id) DO UPDATE SET profile=excluded.profile`,
    companyId,id,JSON.stringify(profile))
}

function profileField(profile,[key,label,max,rule,choices]) {
  const current=profile[key]
  const options=current&&choices&&!choices.some(([value])=>value===current)?[...choices,[current,current+' — cadastrado']]:choices
  return field(label,key,{max,value:current,choices:options,multiline:key==='informacoes_adicionais_item',
    list:key.startsWith('cfop')?'cfop-mercadorias':undefined,
    inputmode:(!options&&rule instanceof RegExp&&String(rule).includes('\\d')&&!String(rule).includes('[A-Z'))||key==='codigo_barras_tributavel'?'numeric':undefined})
}

export function productFiscalFields(profile,lookupUrl,classificationUrl,regime) {
  const {cst,csosn}=fiscalCodes(profile)
  const values={...profile,icms_cst:cst,icms_csosn:csosn}
  const fields=definitions=>definitions.map(definition=>profileField(values,definition)).join('')
  const grid=content=>`<div class="form-grid">${content}</div>`
  return `<fieldset class="stack product-fiscal"><legend>Informações fiscais</legend>
    <p>Separe a classificação da mercadoria e os tributos da operação de venda.</p>
    <div class="fiscal-lookup" data-ncm-url="${e(lookupUrl)}" hidden>
      <label class="field"><span>Consultar tabela oficial do Siscomex</span><input type="search" data-ncm-query maxlength="100" autocomplete="off" placeholder="Ex.: 23091000 ou alimentos para cães"></label>
      <button type="button" class="button secondary" data-ncm-search>Consultar NCM</button>
      <p class="catalog-status" data-ncm-status role="status"></p><div class="ncm-results" data-ncm-results></div>
    </div>
    <section class="tax-section"><h3>Classificação e unidades</h3>${grid(fields(identification.slice(0,3)))}
      <div class="cest-lookup" data-cest-url="${e(classificationUrl)}" hidden><strong>Possíveis CEST para o NCM</strong>
        <p data-cest-status role="status"></p><div class="ncm-results" data-cest-results></div></div>
      <details class="tax-details"><summary>Unidade tributável, GTIN tributável, EX TIPI, benefícios e FCI</summary>
        ${grid(fields(identification.slice(3,-1))+field('Unidades tributáveis por unidade comercial','fator_tributavel',{
          value:profile.fator_tributavel,max:15,inputmode:'decimal',placeholder:'Ex.: 12 para uma caixa de 12 unidades'
        }))}${fields(identification.slice(-1))}</details></section>
    <section class="tax-section"><h3>CFOP da operação</h3>${grid(fields(operationFields.slice(0,2)))}
      <details class="tax-details"><summary>CFOP de entrada, interestadual e exterior</summary>
        <p>Esses códigos ficam como referência. O caixa emite notas de venda interna.</p>${grid(fields(operationFields.slice(2)))}</details>
      <datalist id="cfop-mercadorias">${cfopOptions.map(([value,label])=>`<option value="${value}">${e(label)}</option>`).join('')}</datalist>
    </section>
    <section class="tax-section"><h3>Situação tributária</h3>
      <p>${regimeNames[regime]?`Emitente ${e(regimeNames[regime])} · a emissão usa ${[1,4].includes(regime)?'CSOSN':'CST'} do ICMS.`:
        'A emissão usa CST para Regime Normal ou excesso de sublimite e CSOSN para Simples Nacional ou MEI.'}</p>
      ${grid(fields(statuses.slice(0,5)))}
      <details class="tax-details"><summary>CST do IPI, IBS/CBS e Imposto Seletivo</summary>${grid(fields(statuses.slice(5)))}</details>
    </section>
    <section class="tax-section"><h3>Bases, alíquotas e valores</h3>
      ${field('Como os valores e quantidades tributárias foram informados','base_valores_fiscais',{
        value:profile.base_valores_fiscais||'item',choices:[['item','Totais por item da nota'],['unit','Por unidade comercial']]
      })}
      <p>Na opção por unidade, bases, valores e quantidades informados são multiplicados pela quantidade vendida. Digite os valores sem separador de milhar.</p>
      ${fiscalGroups.map(([title,definitions])=>`<details class="tax-details"><summary>${e(title)}</summary>
        ${grid(definitions.map(([key,label,type,choices])=>field(label,key,{
          max:18,value:profile.extras?.[key],choices,inputmode:type==='select'?undefined:'decimal'
        })).join(''))}</details>`).join('')}
    </section>
    <p class="fiscal-source"><a href="https://portalunico.siscomex.gov.br/classif/" target="_blank" rel="noreferrer">Classif / Siscomex</a>
     · <a href="https://www.confaz.fazenda.gov.br/legislacao/convenios/2018/CV142_18" target="_blank" rel="noreferrer">CEST do CONFAZ</a></p>
    </fieldset>`
}

export function barcodeValue(form,{value,bad}) {
  const code=value(form,'gtin',14)
  if (!code) return null
  if (!isValidGtin(code)) bad('Informe um GTIN de 8, 12, 13 ou 14 dígitos com dígito verificador válido.')
  return code
}
