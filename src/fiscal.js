import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { createSecureContext } from 'node:tls'
import { all, audit, insertId, one, run, transaction } from './db.js'
import { button, card, chip, csrf, dataTable, e, empty, field, flash, headline, link, shell } from './view.js'
import { FiscalProviderError } from './fiscal-provider.js'
import { money } from './sales.js'

const environments=['homologacao','producao']
const models=['nfce','nfe']
const names={nfe:'NF-e',nfce:'NFC-e',homologacao:'Homologação',producao:'Produção'}
const UFs='AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')
const issuerFields=[
  ['cnpj','CNPJ',18],['nome','Razão social',90],['nome_fantasia','Nome fantasia',90],
  ['inscricao_estadual','Inscrição estadual',15],['inscricao_municipal','Inscrição municipal',20],
  ['logradouro','Logradouro',60],['numero','Número',10],['bairro','Bairro',60],
  ['municipio','Município',60],['cep','CEP',9]
]
const productFields=[
  ['codigo_ncm','NCM',8],['cfop','CFOP de venda interna',4],['codigo_cest','CEST (quando aplicável)',7],
  ['unidade_comercial','Unidade comercial',6],['icms_origem','Origem do ICMS',1],
  ['icms_situacao_tributaria','CST ou CSOSN do ICMS',3],
  ['pis_situacao_tributaria','CST do PIS',2],['cofins_situacao_tributaria','CST da COFINS',2]
]
const taxAmountFields=new Set([
  'icms_base_calculo','icms_aliquota','icms_valor','icms_modalidade_base_calculo','icms_reducao_base_calculo',
  'icms_margem_valor_adicionado_st','icms_modalidade_base_calculo_st','icms_reducao_base_calculo_st',
  'icms_base_calculo_st','icms_aliquota_st','icms_valor_st','icms_aliquota_credito_simples','icms_valor_credito_simples',
  'pis_base_calculo','pis_aliquota_porcentual','pis_valor','cofins_base_calculo','cofins_aliquota_porcentual',
  'cofins_valor','valor_total_tributos'
])
const statuses={
  transmitindo:'Em transmissão',processando_autorizacao:'Em processamento',autorizado:'Autorizada',
  erro_autorizacao:'Rejeitada pela SEFAZ',cancelado:'Cancelada',rejeitado:'Rejeitada pela API',indeterminado:'Aguardando consulta'
}
const retryable = status => ['erro_autorizacao','rejeitado'].includes(status)
const statusLabel=row=>chip(statuses[row.status]||'Aguardando consulta',row.status==='autorizado'?'green':
  ['erro_autorizacao','rejeitado','cancelado'].includes(row.status)?'rose':'amber')
const rootFor=ctx=>ctx.base+'/empresa/'+ctx.company.slug+'/fiscal'

function fiscalKey() {
  const configured=process.env.FISCAL_ENCRYPTION_KEY || ''
  const key=Buffer.from(configured,'base64url')
  if (!/^[\w-]{43}$/.test(configured) || key.length!==32) {
    throw new Error('Configuração interna de criptografia fiscal indisponível.')
  }
  return key
}
function seal(companyId, value) {
  const nonce=randomBytes(12)
  const cipher=createCipheriv('aes-256-gcm',fiscalKey(),nonce)
  cipher.setAAD(Buffer.from('orlevet/fiscal/v1/'+companyId))
  const bytes=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()])
  return [nonce,cipher.getAuthTag(),bytes].map(part=>part.toString('base64url')).join('.')
}
function unseal(companyId, value) {
  const [nonce,tag,bytes]=value.split('.').map(part=>Buffer.from(part,'base64url'))
  const decipher=createDecipheriv('aes-256-gcm',fiscalKey(),nonce)
  decipher.setAAD(Buffer.from('orlevet/fiscal/v1/'+companyId))
  decipher.setAuthTag(tag)
  return JSON.parse(Buffer.concat([decipher.update(bytes),decipher.final()]).toString('utf8'))
}
const digits=text=>text.replace(/\D/g,'')
const documentValue=text=>text.toUpperCase().replace(/[.\s\/-]/g,'')
const validCnpj=id=>/^[0-9]{14}$/.test(id)&&!/^([0-9])\1+$/.test(id)&&[12,13].every(length=>{
  const weights=length===12?[5,4,3,2,9,8,7,6,5,4,3,2]:[6,5,4,3,2,9,8,7,6,5,4,3,2]
  const remainder=weights.reduce((sum,weight,index)=>sum+Number(id[index])*weight,0)%11
  return Number(id[length])===(remainder<2?0:11-remainder)
})
const validCpf=id=>/^\d{11}$/.test(id)&&!/^([0-9])\1+$/.test(id)&&[9,10].every(length=>{
  const sum=[...id.slice(0,length)].reduce((result,number,index)=>result+Number(number)*(length+1-index),0)
  return Number(id[length])===(sum*10)%11%10
})
const normalizePath=(path,environment)=>{
  if (typeof path!=='string'||path.length>1000) return null
  const base=environment==='producao'?'https://api.focusnfe.com.br':'https://homologacao.focusnfe.com.br'
  try {
    const url=new URL(path,base)
    return url.origin===base ? url.pathname+url.search : null
  } catch { return null }
}
async function loadSettings(ctx) {
  const row=await one(ctx.db,'SELECT * FROM fiscal_settings WHERE company_id=?',ctx.company.id)
  if (!row) return null
  return {...row,profile:JSON.parse(row.profile),credentials:unseal(ctx.company.id,row.secrets)}
}
const protectedField=(label,name,max=250)=>field(label,name,{type:'password',max,autocomplete:'new-password'})
const formOf=(ctx,path,body,extra='')=>`<form class="stack" method="post" action="${e(path)}" ${extra}>${csrf(ctx)}${body}</form>`
const actionOf=(ctx,path,label)=>formOf(ctx,path,button(label,'check'))
const secretNames=['admin_token','pfx_password','csc_homologacao','csc_producao']
const badge=(stored)=>stored?chip('Gravado','green'):chip('Pendente','amber')
const requiredIssuerFields=new Set(['cnpj','nome','inscricao_estadual','logradouro','numero','bairro','municipio','cep'])

function setupForm(ctx,root,settings) {
  const p=settings?.profile||{}
  const info=settings?.credentials||{}
  return formOf(ctx,root+'/configurar',
    `<fieldset class="stack"><legend>Emitente</legend>${issuerFields.map(([key,label,max])=>field(label,key,{
      max,required:requiredIssuerFields.has(key),value:p[key]
    })).join('')}
    ${field('UF','uf',{required:true,value:p.uf,choices:UFs.map(uf=>[uf,uf])})}
    ${field('Regime tributário','regime_tributario',{required:true,value:p.regime_tributario,choices:[
      ['1','Simples Nacional'],['2','Simples Nacional com excesso de sublimite'],['3','Regime normal']
    ]})}
    ${field('Natureza da operação','natureza',{max:60,required:true,value:p.natureza})}</fieldset>
    <fieldset class="stack"><legend>Credenciais da Focus NFe</legend>
    ${field('ID da empresa na Focus NFe','provider_id',{required:true,value:p.provider_id,max:10})}
    ${protectedField('Token de gestão da empresa','admin_token')} ${badge(info.admin_token)}
    <label class="field"><span>Certificado digital A1 (.pfx ou .p12)</span>
      <input type="file" accept=".pfx,.p12" data-fiscal-certificate></label>
    <input type="hidden" name="pfx" data-fiscal-certificate-data>
    ${protectedField('Senha do certificado A1','pfx_password',128)} ${badge(info.pfx)}
    <p>Preencha os segredos somente para cadastrar ou substituir. Use o botão de sincronização após salvar.</p>
    </fieldset>
    ${environments.map(env=>`<fieldset class="stack"><legend>${names[env]}</legend>
      ${field('Identificador do CSC','id_csc_'+env,{max:6,value:p['id_csc_'+env]})}
      ${protectedField('Código CSC','csc_'+env,80)} ${badge(info['csc_'+env])}
      ${models.map(model=>`<div class="inline">
        ${field('Série '+names[model],'serie_'+model+'_'+env,{required:true,value:p['serie_'+model+'_'+env]||'1',max:3})}
        ${field('Próximo número inicial','numero_'+model+'_'+env,{required:true,value:p['numero_'+model+'_'+env]||'1',max:9})}
        </div>`).join('')}
      </fieldset>`).join('')}${button('Salvar configuração','check')}`,'data-fiscal-form')
}
function documentTable(ctx,root,docs) {
  return docs.length?dataTable(['Venda','Documento','Ambiente','Série/número','Situação','Ações'],docs.map(d=>[
    '#'+d.cart_id,names[d.model],names[d.environment],d.series+'/'+d.number,
    statusLabel(d)+(d.authority_code?`<small>Código ${e(d.authority_code)}</small>`:'')+(d.authority_message?`<small>${e(d.authority_message)}</small>`:''),
    `<div class="stack">${actionOf(ctx,root+'/consultar/'+d.id,'Consultar SEFAZ')}
    ${d.access_key?`<small>${e(d.access_key)}</small>`:''}
    <div class="inline">${d.xml_path?link('XML',root+'/arquivo/'+d.id+'/xml','arrow'):''}
    ${d.danfe_path?link('DANFE',root+'/arquivo/'+d.id+'/danfe','arrow'):''}</div></div>`
  ])):empty('clock','Nenhum documento transmitido','Documentos das vendas aparecem aqui após o envio.')
}

export async function fiscalPage(ctx, path, id, errors) {
  const root=rootFor(ctx)
  const {db,company}=ctx
  const message=flash(ctx.url.searchParams.has('salvo')?'Operação registrada.':'')
  if (path==='produto') {
    const product=await one(db,`SELECT p.*,f.profile FROM products p LEFT JOIN fiscal_products f ON f.company_id=p.company_id AND f.product_id=p.id
      WHERE p.company_id=? AND p.id=?`,company.id,id)
    if (!product) errors.missing()
    const profile=JSON.parse(product.profile||'{}')
    return shell(ctx,'Fiscal',headline('Cadastro fiscal do produto',product.name,link('Voltar ao fiscal',root,'chevron'))+message+
      card('Dados tributários',formOf(ctx,root+'/produto/'+id,productFields.map(([key,label,max])=>field(label,key,{
        max,required:key!=='codigo_cest',value:profile[key]
      })).join('')+field('Parâmetros adicionais de ICMS, PIS e COFINS (JSON)','extras',{multiline:true,max:2600,
        value:profile.extras?JSON.stringify(profile.extras,null,2):'',
        placeholder:'Campos da Focus NFe, por exemplo icms_aliquota e icms_base_calculo'})+button('Salvar dados fiscais','check'))))
  }
  if (path==='venda') {
    const sale=await one(db,'SELECT * FROM sales_carts WHERE company_id=? AND id=? AND closed_at IS NOT NULL',company.id,id)
    if (!sale) errors.missing()
    const settings=await loadSettings(ctx)
    const docs=await all(db,'SELECT * FROM fiscal_documents WHERE company_id=? AND cart_id=? ORDER BY id DESC',company.id,id)
    const form=settings?.synced_at?formOf(ctx,root+'/venda/'+id,
      field('Documento','model',{required:true,choices:models.map(x=>[x,names[x]])})+
      field('Ambiente','environment',{required:true,value:'homologacao',choices:environments.map(x=>[x,names[x]])})+
      `<fieldset class="stack"><legend>Destinatário</legend><p>Identificação opcional na NFC-e. Preencha identificação e endereço para NF-e.</p>
      ${field('CPF ou CNPJ','buyer_id',{max:18})}${field('Nome do destinatário','buyer_name',{max:60})}
      ${field('Indicador de inscrição estadual','buyer_ie_type',{value:'9',choices:[
        ['9','Não contribuinte'],['1','Contribuinte do ICMS'],['2','Contribuinte isento']
      ]})}${field('Inscrição estadual','buyer_ie',{max:15})}
      ${field('Logradouro','buyer_street',{max:60})}${field('Número','buyer_number',{max:10})}
      ${field('Bairro','buyer_district',{max:60})}${field('Município','buyer_city',{max:60})}
      ${field('UF','buyer_state',{value:settings.profile.uf,choices:UFs.map(uf=>[uf,uf])})}${field('CEP','buyer_zip',{max:9})}</fieldset>
      <label class="check-field"><input type="checkbox" name="confirm_production" value="1"> Confirmo o envio à SEFAZ se tiver selecionado Produção.</label>
      ${button('Transmitir documento','arrow')}`):link('Configurar e sincronizar emitente',root,'settings')
    return shell(ctx,'Fiscal',headline('Documento fiscal da venda #'+id,money(sale.amount)+' · Venda presencial interna')+message+
      card('Emitir NF-e ou NFC-e',form)+card('Documentos da venda',documentTable(ctx,root,docs)))
  }
  const settings=await loadSettings(ctx)
  const products=await all(db,`SELECT p.id,p.name,p.sku,f.product_id AS configured FROM products p
    LEFT JOIN fiscal_products f ON f.company_id=p.company_id AND f.product_id=p.id WHERE p.company_id=? ORDER BY p.name`,company.id)
  const docs=await all(db,'SELECT * FROM fiscal_documents WHERE company_id=? ORDER BY id DESC LIMIT 30',company.id)
  return shell(ctx,'Fiscal',headline('NF-e e NFC-e','Configure o emitente e os tributos antes de transmitir notas das vendas.')+message+
    `<div class="form-grid"><div>${card('Documentos transmitidos',documentTable(ctx,root,docs))}
    ${card('Cadastro fiscal dos produtos',products.length?dataTable(['Produto','Código','Situação',''],products.map(p=>[
      e(p.name),e(p.sku),p.configured?chip('Configurado','green'):chip('Pendente','amber'),link('Configurar',root+'/produto/'+p.id,'settings')
    ])):empty('box','Nenhum produto','Cadastre produtos no estoque e informe a classificação fiscal.'))}</div>
    <div>${card('Focus NFe',`<p>${settings?.synced_at?'Configuração sincronizada com a Focus NFe.':'Aguardando sincronização do emitente.'}</p>
    ${settings?actionOf(ctx,root+'/sincronizar','Sincronizar certificado e CSC'):''}`)}
    ${card('Configuração fiscal da empresa',setupForm(ctx,root,settings))}</div></div>`)
}

function productProfile(form,{value,bad}) {
  const profile=Object.fromEntries(productFields.map(([name,label,max])=>[name,value(form,name,max,name!=='codigo_cest')]))
  if (!/^\d{8}$/.test(profile.codigo_ncm) || !/^5\d{3}$/.test(profile.cfop) ||
      (profile.codigo_cest && !/^\d{7}$/.test(profile.codigo_cest)) ||
      !/^[0-8]$/.test(profile.icms_origem) || !/^\d{2,3}$/.test(profile.icms_situacao_tributaria) ||
      !/^\d{2}$/.test(profile.pis_situacao_tributaria) || !/^\d{2}$/.test(profile.cofins_situacao_tributaria))
    bad('Revise NCM, CFOP interno, CEST, origem e as situações tributárias.')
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
function invoicePayload(form,sale,items,profile,model,environment,series,number,{value,select,bad}) {
  const cpfCnpj=documentValue(value(form,'buyer_id',18,model==='nfe'))
  if (cpfCnpj && !validCpf(cpfCnpj) && !validCnpj(cpfCnpj)) bad('Informe um CPF ou CNPJ válido para o destinatário.')
  const nfe=model==='nfe'
  const buyerName=value(form,'buyer_name',60,nfe)
  const buyer=cpfCnpj?{
    nome_destinatario:environment==='homologacao'?'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL':buyerName,
    [cpfCnpj.length===11?'cpf_destinatario':'cnpj_destinatario']:cpfCnpj
  }:{}
  if (nfe) {
    const uf=select(form,'buyer_state',UFs)
    const cep=digits(value(form,'buyer_zip',9,true))
    const ie=select(form,'buyer_ie_type',['1','2','9'])
    if (uf!==profile.uf || !/^\d{8}$/.test(cep)) bad('Este fluxo de NF-e exige endereço na UF do emitente e CEP válido.')
    Object.assign(buyer,{
      logradouro_destinatario:value(form,'buyer_street',60,true),numero_destinatario:value(form,'buyer_number',10,true),
      bairro_destinatario:value(form,'buyer_district',60,true),municipio_destinatario:value(form,'buyer_city',60,true),
      uf_destinatario:uf,cep_destinatario:cep,pais_destinatario:'Brasil',indicador_inscricao_estadual_destinatario:Number(ie),
      ...(ie==='1'?{inscricao_estadual_destinatario:value(form,'buyer_ie',15,true)}:{})
    })
  }
  if (!['01','03','04','17','20'].includes(sale.payment_code)) bad('A venda não tem um meio de pagamento fiscal registrado.')
  if (items.some(i=>JSON.parse(i.tax).extras?.icms_valor_st>0))
    bad('Este fluxo não emite venda com ICMS-ST destacado que acrescente valor ao total da nota.')
  const gross=items.reduce((s,i)=>s+i.quantity*i.unit_price,0)
  const discount=items.reduce((s,i)=>s+i.discount,0)
  if (gross-discount!==sale.amount) bad('Os valores fiscais não coincidem com o total da venda.')
  return {
    cnpj_emitente:profile.cnpj,nome_emitente:profile.nome,inscricao_estadual_emitente:profile.inscricao_estadual,
    regime_tributario_emitente:profile.regime_tributario,logradouro_emitente:profile.logradouro,numero_emitente:profile.numero,
    bairro_emitente:profile.bairro,municipio_emitente:profile.municipio,uf_emitente:profile.uf,cep_emitente:profile.cep,
    natureza_operacao:profile.natureza,data_emissao:new Date().toISOString(),tipo_documento:1,finalidade_emissao:1,
    presenca_comprador:1,modalidade_frete:9,local_destino:1,consumidor_final:1,
    serie:String(series),numero:String(number),valor_produtos:gross/100,valor_desconto:discount/100,valor_total:sale.amount/100,
    ...buyer,
    formas_pagamento:[{forma_pagamento:sale.payment_code,valor_pagamento:sale.amount/100,
      ...(['03','04'].includes(sale.payment_code)?{tipo_integracao:'2'}:{})}],
    items:items.map((i,index)=>{
      const {extras,...tax}=JSON.parse(i.tax)
      return {...tax,...extras,numero_item:String(index+1),codigo_produto:i.sku,descricao:i.label,inclui_no_total:1,
        unidade_tributavel:tax.unidade_comercial,quantidade_comercial:i.quantity,quantidade_tributavel:i.quantity,
        valor_unitario_comercial:i.unit_price/100,valor_unitario_tributavel:i.unit_price/100,
        valor_bruto:i.quantity*i.unit_price/100,valor_desconto:i.discount/100}
    })
  }
}

async function updateDocument(ctx,row,data) {
  if (data.ref!==row.reference || documentValue(String(data.cnpj_emitente||''))!==row.issuer ||
      !['processando_autorizacao','autorizado','erro_autorizacao','cancelado'].includes(data.status)) return false
  const authorized=['autorizado','cancelado'].includes(data.status)
  const key=String(data.chave_nfe||'').replace(/^NFe/i,'')
  if (authorized && (!/^\d{44}$/.test(key)||Number(data.numero)!==row.number||Number(data.serie)!==row.series)) return false
  await transaction(ctx.db,async()=>{
    const current=await one(ctx.db,'SELECT status FROM fiscal_documents WHERE company_id=? AND id=?',ctx.company.id,row.id)
    if (!current || current.status==='cancelado' || current.status==='autorizado'&&!authorized) return
    await run(ctx.db,`UPDATE fiscal_documents SET status=?,authority_code=?,authority_message=?,access_key=?,xml_path=?,danfe_path=?,updated_at=?
      WHERE company_id=? AND id=?`,data.status,/^\d{1,6}$/.test(String(data.status_sefaz||''))?String(data.status_sefaz):null,
      typeof data.mensagem_sefaz==='string'?data.mensagem_sefaz.slice(0,240):null,
      authorized?key:null,normalizePath(data.caminho_xml_nota_fiscal,row.environment),normalizePath(data.caminho_danfe,row.environment),
      Date.now(),ctx.company.id,row.id)
    await audit(ctx.db,ctx.company.id,ctx.user.id,'Situação fiscal: '+statuses[data.status],row.id)
  })
  return true
}

export async function fiscalAction(ctx,path,id,errors) {
  const {company,db,user,form,fiscalProvider}=ctx
  const {bad,conflict,missing,numeric,select,value}=errors
  const root=rootFor(ctx)
  if (path==='produto') {
    const profile=productProfile(form,errors)
    await transaction(db,async()=>{
      if (!await one(db,'SELECT 1 FROM products WHERE company_id=? AND id=?',company.id,id)) missing()
      await run(db,`INSERT INTO fiscal_products VALUES (?,?,?) ON CONFLICT(company_id,product_id) DO UPDATE SET profile=excluded.profile`,
        company.id,id,JSON.stringify(profile))
      await audit(db,company.id,user.id,'Tributação de produto configurada',id)
    })
    return root+'/produto/'+id+'?salvo'
  }
  if (path==='configurar') {
    const profile=Object.fromEntries(issuerFields.map(([key,label,max])=>[key,value(form,key,max,requiredIssuerFields.has(key))]))
    profile.cnpj=documentValue(profile.cnpj)
    profile.cep=digits(profile.cep)
    if (!validCnpj(profile.cnpj)||!/^\d{8}$/.test(profile.cep)||!/^\d{2,14}$/.test(profile.inscricao_estadual)) bad('Revise CNPJ, inscrição estadual e CEP.')
    profile.uf=select(form,'uf',UFs)
    profile.regime_tributario=Number(select(form,'regime_tributario',['1','2','3']))
    profile.natureza=value(form,'natureza',60,true)
    profile.provider_id=numeric(form.get('provider_id'))
    for (const env of environments) {
      const cscId=value(form,'id_csc_'+env,6)
      if (cscId && !/^\d{1,6}$/.test(cscId)) bad('Informe um identificador numérico para o CSC.')
      profile['id_csc_'+env]=cscId
      for (const model of models) {
        const series=numeric(form.get('serie_'+model+'_'+env))
        const number=numeric(form.get('numero_'+model+'_'+env))
        if (series>999 || number>999999999) bad('Revise série e numeração fiscal.')
        profile['serie_'+model+'_'+env]=series
        profile['numero_'+model+'_'+env]=number
      }
    }
    await transaction(db,async()=>{
      const prior=await loadSettings(ctx)
      if (prior && (prior.profile.cnpj!==profile.cnpj || prior.profile.provider_id!==profile.provider_id) &&
          await one(db,'SELECT 1 FROM fiscal_documents WHERE company_id=? LIMIT 1',company.id))
        conflict('O emitente vinculado a documentos fiscais existentes não pode ser alterado.')
      const credentials={...prior?.credentials}
      const pfx=value(form,'pfx',350000)
      const newPassword=form.get('pfx_password') || ''
      if (newPassword.length>128) bad('A senha do certificado ultrapassa o limite do formulário.')
      if (pfx && !newPassword) bad('Informe a senha do certificado que está sendo enviado.')
      for (const key of secretNames) {
        const raw=key==='pfx_password'?newPassword:value(form,key,250)
        if (raw) credentials[key]=raw
      }
      if (pfx) {
        const bytes=Buffer.from(pfx,'base64')
        if (bytes.length>250000 || pfx!==bytes.toString('base64')) bad('Envie um certificado A1 válido de até 250 KB.')
        credentials.pfx=pfx
      }
      if (pfx || newPassword) {
        try { createSecureContext({pfx:Buffer.from(credentials.pfx||'','base64'),passphrase:credentials.pfx_password}) }
        catch { bad('O certificado A1 ou a senha são inválidos.') }
      }
      delete credentials.token_homologacao
      delete credentials.token_producao
      await run(db,`INSERT INTO fiscal_settings(company_id,profile,secrets,updated_at) VALUES (?,?,?,?)
        ON CONFLICT(company_id) DO UPDATE SET profile=excluded.profile,secrets=excluded.secrets,updated_at=excluded.updated_at,synced_at=NULL`,
        company.id,JSON.stringify(profile),seal(company.id,credentials),Date.now())
      await audit(db,company.id,user.id,'Configuração fiscal salva',company.id)
    })
    return root+'?salvo'
  }
  const settings=await loadSettings(ctx)
  if (path==='sincronizar') {
    if (!settings?.credentials.admin_token || !settings.credentials.pfx) bad('Cadastre o token de gestão e o certificado A1 para sincronizar.')
    const {profile,credentials}=settings
    const payload=Object.fromEntries(issuerFields.map(([key])=>[key,profile[key]]))
    Object.assign(payload,{uf:profile.uf,regime_tributario:profile.regime_tributario,habilita_nfe:true,habilita_nfce:true,
      certificado_especifico:true,arquivo_certificado_base64:credentials.pfx,senha_certificado:credentials.pfx_password})
    for (const env of environments) {
      if (Boolean(credentials['csc_'+env])!==Boolean(profile['id_csc_'+env])) bad('Informe código e identificador do CSC juntos em cada ambiente.')
      if (credentials['csc_'+env]) {
        payload['csc_nfce_'+env]=credentials['csc_'+env]
        payload['id_token_nfce_'+env]=Number(profile['id_csc_'+env])
      }
    }
    let updated
    try {
      const account=await fiscalProvider.company(credentials.admin_token,profile.provider_id)
      if (documentValue(String(account.cnpj||''))!==profile.cnpj) conflict('O CNPJ configurado não corresponde à empresa na Focus NFe.')
      updated=await fiscalProvider.sync(credentials.admin_token,profile.provider_id,payload)
    } catch(error) {
      if (!(error instanceof FiscalProviderError) && error.status) throw error
      conflict('A Focus NFe não confirmou a sincronização. Confira as credenciais e os dados do emitente.')
    }
    const tokens={token_producao:updated.token_producao,token_homologacao:updated.token_homologacao}
    if (!tokens.token_producao && !tokens.token_homologacao) conflict('A Focus NFe não retornou tokens de emissão para esta empresa.')
    await transaction(db,async()=>{
      const saved=await run(db,'UPDATE fiscal_settings SET secrets=?,synced_at=? WHERE company_id=? AND updated_at=?',
        seal(company.id,{...credentials,...tokens}),Date.now(),company.id,settings.updated_at)
      if (!saved.changes) conflict('A configuração mudou durante a sincronização. Sincronize a versão atual.')
      await audit(db,company.id,user.id,'Certificado e configurações fiscais sincronizados',company.id)
    })
    return root+'?salvo'
  }
  if (!settings?.synced_at) conflict('Sincronize a configuração fiscal antes de continuar.')
  if (path==='consultar') {
    const row=await one(db,'SELECT * FROM fiscal_documents WHERE company_id=? AND id=?',company.id,id)
    if (!row) missing()
    const token=settings.credentials['token_'+row.environment]
    if (!token) conflict('Token de emissão indisponível para este ambiente.')
    let result
    try { result=await fiscalProvider.consult(row.environment,token,row.model,row.reference) }
    catch { conflict('A Focus NFe ainda não confirmou esta referência. Consulte novamente antes de nova emissão.') }
    if (!await updateDocument(ctx,row,result)) conflict('A resposta não confirma o documento solicitado.')
    return root+'?salvo'
  }
  const model=select(form,'model',models)
  const environment=select(form,'environment',environments)
  if (environment==='producao' && form.get('confirm_production')!=='1') bad('Confirme o envio em produção antes de transmitir.')
  const token=settings.credentials['token_'+environment]
  if (!token || model==='nfce'&&!settings.credentials['csc_'+environment]) conflict('Configure o token de emissão e, para NFC-e, o CSC deste ambiente.')
  const pending=await transaction(db,async()=>{
    const latest=await one(db,'SELECT updated_at,synced_at FROM fiscal_settings WHERE company_id=?',company.id)
    if (latest?.updated_at!==settings.updated_at||latest?.synced_at!==settings.synced_at) conflict('A configuração fiscal mudou. Reabra a venda.')
    const sale=await one(db,'SELECT * FROM sales_carts WHERE company_id=? AND id=? AND closed_at IS NOT NULL',company.id,id)
    if (!sale) missing()
    const existing=await one(db,'SELECT * FROM fiscal_documents WHERE company_id=? AND cart_id=? AND environment=?',company.id,id,environment)
    if (existing && (!retryable(existing.status) || existing.model!==model || existing.issuer!==settings.profile.cnpj))
      conflict('A venda já tem documento neste ambiente. Consulte a referência existente antes de tentar emitir novamente.')
    const items=await all(db,`SELECT s.quantity,s.unit_price,s.discount,p.label,p.sku,f.profile AS tax
      FROM sales s JOIN sales_cart_items p ON p.company_id=s.company_id AND p.cart_id=s.cart_id AND p.product_id=s.product_id AND p.removed_at IS NULL
      LEFT JOIN fiscal_products f ON f.company_id=s.company_id AND f.product_id=s.product_id
      WHERE s.company_id=? AND s.cart_id=? ORDER BY s.id`,company.id,id)
    if (!items.length || items.some(i=>!i.tax)) conflict('Cadastre os dados fiscais de todos os produtos da venda.')
    const {profile}=settings
    const series=existing?.series ?? profile['serie_'+model+'_'+environment]
    const seq=await one(db,`SELECT COALESCE(MAX(number),0) AS last FROM fiscal_documents WHERE issuer=? AND environment=? AND model=? AND series=?`,
      profile.cnpj,environment,model,series)
    const number=existing?.number ?? Math.max(seq.last+1,profile['numero_'+model+'_'+environment])
    if (number>999999999) conflict('A numeração da série chegou ao limite.')
    const payload=invoicePayload(form,sale,items,profile,model,environment,series,number,errors)
    const reference=existing?.reference ?? 'orlevet-'+randomBytes(16).toString('hex')
    const now=Date.now()
    if (existing) {
      await run(db,'UPDATE fiscal_documents SET status=?,authority_code=NULL,authority_message=NULL,updated_at=? WHERE company_id=? AND id=?',
        'transmitindo',now,company.id,existing.id)
      await audit(db,company.id,user.id,'Nova tentativa com a mesma referência fiscal',existing.id)
      return {id:existing.id,reference,issuer:profile.cnpj,model,environment,number,series,payload}
    }
    const rowId=await insertId(db,`INSERT INTO fiscal_documents(company_id,cart_id,model,environment,issuer,series,number,reference,status,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`,company.id,id,model,environment,profile.cnpj,series,number,reference,'transmitindo',now,now)
    await audit(db,company.id,user.id,'Transmissão fiscal solicitada',rowId)
    return {id:rowId,reference,issuer:profile.cnpj,model,environment,number,series,payload}
  })
  try {
    const response=await fiscalProvider.emit(environment,token,model,pending.reference,pending.payload)
    if (!await updateDocument(ctx,pending,response)) throw new FiscalProviderError(502)
  } catch(error) {
    if (error instanceof FiscalProviderError && error.result && await updateDocument(ctx,pending,error.result))
      return root+'/venda/'+id+'?salvo'
    const status=error instanceof FiscalProviderError&&[400,401,403,422].includes(error.statusCode)?'rejeitado':'indeterminado'
    await run(db,'UPDATE fiscal_documents SET status=?,updated_at=? WHERE company_id=? AND id=? AND status=?',status,Date.now(),company.id,pending.id,'transmitindo')
  }
  return root+'/venda/'+id+'?salvo'
}

export async function fiscalDownload(ctx,id,kind,errors) {
  const row=await one(ctx.db,'SELECT * FROM fiscal_documents WHERE company_id=? AND id=?',ctx.company.id,id)
  const path=row&&(kind==='xml'?row.xml_path:row.danfe_path)
  if (!path || !row.access_key) errors.missing()
  const settings=await loadSettings(ctx)
  const token=settings?.credentials['token_'+row.environment]
  if (!token) errors.conflict('Token indisponível para baixar o documento.')
  const blob=await ctx.fiscalProvider.download(row.environment,token,path).catch(()=>errors.conflict('Arquivo fiscal temporariamente indisponível.'))
  return {blob,name:names[row.model]+'-'+row.series+'-'+row.number+(kind==='xml'?'.xml':'.pdf'),
    type:kind==='xml'?'application/xml':'application/pdf'}
}
