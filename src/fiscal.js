import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { createSecureContext } from 'node:tls'
import { all, audit, insertId, one, run, transaction } from './db.js'
import { button, chip, csrf, dataTable, e, empty, field, flash, icon, link } from './view.js'
import { FiscalProviderError } from './fiscal-provider.js'
import { money } from './sales.js'
import { fiscalItemData, fiscalReady, productProfile, saveProductProfile } from './product-fiscal.js'
import { editProductPage } from './commerce.js'
import { fiscalHero, fiscalLayout, fiscalPanel } from './fiscal-layout.js'
import { DistributionError, inspectCompanyCertificate } from './sefaz-distribution.js'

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
export async function loadSettings(ctx) {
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
  const profile=settings?.profile||{}
  const info=settings?.credentials||{}
  const grid=(content,extra='')=>`<div class="fiscal-form-grid ${extra}">${content}</div>`
  const emitter=fiscalPanel('Dados do emitente','Use os dados da inscrição estadual cadastrada na SEFAZ.',
    grid(issuerFields.map(([key,label,max])=>field(label,key,{max,required:requiredIssuerFields.has(key),value:profile[key]})).join('')+
      field('UF','uf',{required:true,value:profile.uf,choices:UFs.map(uf=>[uf,uf])})+
      field('Regime tributário','regime_tributario',{required:true,value:profile.regime_tributario,choices:[
        ['1','Simples Nacional'],['2','Simples Nacional com excesso de sublimite'],['3','Regime Normal'],['4','Microempreendedor Individual (MEI)']
      ]})+field('Natureza da operação','natureza',{max:60,required:true,value:profile.natureza}),'cols-3'))
  const certificate=fiscalPanel('Certificado e credenciais','O certificado A1 identifica a empresa na SEFAZ. A emissão usa a conta Focus NFe.',
    grid(`<section class="fiscal-secret" id="certificado"><header><h3>Certificado A1</h3>${badge(info.pfx)}</header>
      <label class="field"><span>Arquivo PFX ou P12</span><input type="file" accept=".pfx,.p12" data-fiscal-certificate></label>
      <input type="hidden" name="pfx" data-fiscal-certificate-data>
      ${protectedField('Senha do certificado A1','pfx_password',128)}
      ${profile.certificate_valid_until?`<p class="fiscal-hint">Validade ${e(new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeZone:'America/Sao_Paulo'}).format(profile.certificate_valid_until))}</p>`:''}
      <p class="fiscal-hint">Envie o arquivo e a senha para cadastrar ou substituir o certificado.</p></section>
      <section class="fiscal-secret"><header><h3>Conta Focus NFe</h3>${badge(info.admin_token&&profile.provider_id)}</header>
      ${field('ID da empresa na Focus NFe','provider_id',{value:profile.provider_id,max:10,inputmode:'numeric'})}
      ${protectedField('Token de gestão da empresa','admin_token')}
      <p class="fiscal-hint">Obrigatórios para sincronizar e emitir. A entrada por NF-e consulta a SEFAZ com o certificado A1.</p></section>`))
  const numbering=fiscalPanel('Séries, numeração e CSC','Defina as sequências de NF-e e NFC-e por ambiente. O CSC é exigido para NFC-e.',
    `<div class="fiscal-grid">${environments.map(env=>`<section class="fiscal-numbering"><header><h3>${names[env]}</h3>
      ${chip(env==='producao'?'Valor fiscal':'Ambiente de testes',env==='producao'?'green':'violet')}</header>
      ${grid(field('Identificador do CSC','id_csc_'+env,{max:6,value:profile['id_csc_'+env],inputmode:'numeric'})+
        protectedField('Código CSC','csc_'+env,80))}
      ${info['csc_'+env]?'<p class="fiscal-hint">CSC gravado. Deixe o campo em branco para mantê-lo.</p>':''}
      ${models.map(model=>grid(
        field('Série '+names[model],'serie_'+model+'_'+env,{required:true,value:profile['serie_'+model+'_'+env]||'1',max:3,inputmode:'numeric'})+
        field('Número inicial '+names[model],'numero_'+model+'_'+env,{required:true,value:profile['numero_'+model+'_'+env]||'1',max:9,inputmode:'numeric'})
      )).join('')}</section>`).join('')}</div>`)
  return formOf(ctx,root+'/configurar',emitter+certificate+numbering+
    `<div class="fiscal-actions">${button('Salvar configuração','check')}</div>`,'data-fiscal-form')
}

function documentTable(ctx,root,docs) {
  return docs.length?dataTable(['Venda','Documento','Ambiente','Série/número','Situação','Ações'],docs.map(d=>[
    link('#'+d.cart_id,root+'/venda/'+d.cart_id,'chevron'),names[d.model],names[d.environment],d.series+'/'+d.number,
    statusLabel(d)+(d.authority_code?`<small>Código ${e(d.authority_code)}</small>`:'')+
      (d.authority_message?`<small>${e(d.authority_message)}</small>`:''),
    `<div class="stack">${actionOf(ctx,root+'/consultar/'+d.id,'Consultar SEFAZ')}
    ${d.access_key?`<small class="fiscal-key">${e(d.access_key)}</small>`:''}
    <div class="fiscal-actions">${d.xml_path?link('XML',root+'/arquivo/'+d.id+'/xml','arrow'):''}
    ${d.danfe_path?link('DANFE',root+'/arquivo/'+d.id+'/danfe','arrow'):''}</div></div>`
  ])):empty('clock','Nenhum documento encontrado','Os documentos aparecem aqui após a transmissão. Confira também os filtros selecionados.')
}

const expiredCertificate=settings=>Boolean(settings?.profile.certificate_valid_until&&settings.profile.certificate_valid_until<Date.now())
const canEmit=(settings,model,env)=>Boolean(settings?.synced_at&&!expiredCertificate(settings)&&settings.credentials['token_'+env]&&
  (model==='nfe'||settings.credentials['csc_'+env]&&settings.profile['id_csc_'+env]))

function transmissionStatus(ctx,root,settings) {
  return fiscalPanel('Prontidão para emissão','Os estados abaixo refletem a configuração local e a sincronização com a Focus NFe. A SEFAZ confirma a autorização a cada envio.',
    `<div class="fiscal-readiness">${environments.map(env=>`<article><header><h3>${names[env]}</h3>
      ${chip(env==='producao'?'Valor fiscal':'Teste',env==='producao'?'green':'violet')}</header>
      ${models.map(model=>{
        const ready=canEmit(settings,model,env)
        return `<div class="fiscal-model-row"><strong>${names[model]}</strong>${ready?chip('Configurada','green'):chip('Pendente','amber')}
          <p>${ready?'Série '+settings.profile['serie_'+model+'_'+env]+' · Numeração inicial '+settings.profile['numero_'+model+'_'+env]:
            expiredCertificate(settings)?'Substitua o certificado A1 vencido.':
            !settings?.synced_at?'Salve e sincronize certificado e conta de emissão.':
            !settings.credentials['token_'+env]?'Token de emissão indisponível neste ambiente.':'Informe código e identificador do CSC.'}</p></div>`
      }).join('')}</article>`).join('')}</div><div class="fiscal-actions">${link('Configurar emissão',root+'?aba=configurar','settings')}</div>`)
}
async function saleFiscalPage(ctx,root,id,errors,message) {
  const {db,company}=ctx
  const sale=await one(db,'SELECT * FROM sales_carts WHERE company_id=? AND id=? AND closed_at IS NOT NULL',company.id,id)
  if (!sale) errors.missing()
  const [lines,settings,docs]=await Promise.all([
    all(db,`SELECT p.name,p.item_type,f.profile FROM sales s JOIN products p ON p.company_id=s.company_id AND p.id=s.product_id
      LEFT JOIN fiscal_products f ON f.company_id=p.company_id AND f.product_id=p.id WHERE s.company_id=? AND s.cart_id=? ORDER BY s.id`,company.id,id),
    loadSettings(ctx),
    all(db,'SELECT * FROM fiscal_documents WHERE company_id=? AND cart_id=? ORDER BY id DESC',company.id,id)
  ])
  const includesService=lines.some(row=>row.item_type==='service')
  const incomplete=lines.filter(row=>!fiscalReady(JSON.parse(row.profile||'{}'),settings?.profile.regime_tributario))
  const ready=environments.some(env=>models.some(model=>canEmit(settings,model,env)))
  const requiredNfe=(label,key,options)=>field(label,key,options).replace(/<(input|select) /,'<$1 data-required-in-nfe ')
  const buyerAddress=`<fieldset data-buyer-address><legend>Endereço e inscrição estadual para NF-e</legend><div class="fiscal-form-grid">
    ${requiredNfe('Logradouro','buyer_street',{max:60})}${requiredNfe('Número','buyer_number',{max:10})}
    ${requiredNfe('Bairro','buyer_district',{max:60})}${requiredNfe('Município','buyer_city',{max:60})}
    ${requiredNfe('UF','buyer_state',{value:settings?.profile.uf,choices:UFs.map(uf=>[uf,uf])})}
    ${requiredNfe('CEP','buyer_zip',{max:9,inputmode:'numeric'})}
    ${requiredNfe('Indicador de inscrição estadual','buyer_ie_type',{value:'9',choices:[
      ['9','Não contribuinte'],['1','Contribuinte do ICMS'],['2','Contribuinte isento']
    ]})}${field('Inscrição estadual','buyer_ie',{max:15})}</div></fieldset>`
  const form=formOf(ctx,root+'/venda/'+id,
    `<div class="fiscal-form-grid">
    ${field('Documento','model',{required:true,choices:[['nfce','NFC-e · Consumidor'],['nfe','NF-e · Mercadorias']]})}
    ${field('Ambiente','environment',{required:true,value:'homologacao',choices:environments.map(x=>[x,names[x]])})}</div>
    <p class="fiscal-hint">A emissão atual cobre vendas presenciais de mercadorias dentro do estado do emitente.</p>
    <fieldset><legend>Destinatário</legend><p class="fiscal-hint">A identificação é opcional na NFC-e. Na NF-e, informe também o endereço e a inscrição estadual quando aplicável.</p>
    <div class="fiscal-form-grid">${requiredNfe('CPF ou CNPJ','buyer_id',{max:18})}${requiredNfe('Nome do destinatário','buyer_name',{max:60})}</div></fieldset>
    ${buyerAddress}
    <div data-production-consent class="fiscal-confirm"><label class="check-field">
      <input type="checkbox" name="confirm_production" value="1"> Confirmo a transmissão em produção, com valor fiscal após autorização.</label></div>
    <p class="fiscal-hint" data-issue-requirements role="status"></p>
    <button class="button primary" data-submit-invoice>${icon('arrow')}Transmitir documento</button>`,
    'data-fiscal-issue '+models.flatMap(model=>environments.map(env=>`data-${model}${env}="${canEmit(settings,model,env)}"`)).join(' '))
  const unavailable=!ready?link('Configurar e sincronizar emitente',root+'?aba=configurar','settings'):
    incomplete.length?`<p>Complete a ficha fiscal de ${e(incomplete.map(p=>p.name).join(', '))} para emitir.</p>
      ${link('Revisar cadastro fiscal',root+'?aba=produtos','box')}`:form
  const body=includesService?'<p>Esta venda contém serviços. Use o emissor de NFS-e aplicável à empresa. A NF-e e a NFC-e deste módulo usam vendas compostas apenas por mercadorias.</p>':unavailable
  return fiscalLayout(ctx,'Fiscal',fiscalHero('Fiscal · Venda','Documento fiscal da venda #'+id,
    money(sale.amount)+' · Venda presencial interna',link('Central fiscal',root,'file')+link('Ver vendas',root.replace(/\/fiscal$/,'/vendas'),'cart'))+
    message+fiscalPanel('Emitir NF-e ou NFC-e','Selecione o modelo e revise os dados antes de transmitir.',body)+
    fiscalPanel('Documentos da venda','A autorização e eventuais rejeições aparecem após o retorno da SEFAZ.',documentTable(ctx,root,docs)))
}

export async function fiscalPage(ctx,path,id,errors) {
  const root=rootFor(ctx)
  const stock=root.replace(/\/fiscal$/,'/estoque')
  const {db,company,url}=ctx
  const message=flash(url.searchParams.has('salvo')?'Operação registrada.':'')
  if (path==='produto') return editProductPage(ctx,id,errors,true)
  if (path==='venda') return saleFiscalPage(ctx,root,id,errors,message)
  const tabs={inicio:['Visão geral','grid'],documentos:['Notas emitidas','file'],produtos:['Produtos','box'],configurar:['Configuração','settings']}
  const requested=url.searchParams.get('aba')
  const active=Object.hasOwn(tabs,requested)?requested:requested==='certificado'?'configurar':'inicio'
  const settings=await loadSettings(ctx)
  const tabUrl=key=>root+(key==='inicio'?'':'?aba='+key)
  const nav=`<nav class="fiscal-tabs" aria-label="Central fiscal">${Object.entries(tabs).map(([key,[label,symbol]])=>
    `<a href="${tabUrl(key)}"${active===key?' aria-current="page"':''}>${icon(symbol)}${e(label)}</a>`).join('')}</nav>`
  let content
  const syncEnabled=settings?.credentials.admin_token&&settings.credentials.pfx&&settings.profile.provider_id
  const syncState=settings?.synced_at?`Configuração sincronizada em ${new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(settings.synced_at)}.`:
    'Sincronize o emitente após salvar a configuração usada na emissão.'
  if (active==='configurar') {
    content=fiscalPanel('Sincronização da emissão',syncState,
      syncEnabled?actionOf(ctx,root+'/sincronizar','Sincronizar certificado e CSC'):
      '<p>Cadastre o certificado A1, o ID da empresa na Focus NFe e o token de gestão para liberar a sincronização.</p>')+setupForm(ctx,root,settings)
  } else if (active==='produtos') {
    const products=await all(db,`SELECT p.id,p.name,p.sku,f.profile FROM products p
      LEFT JOIN fiscal_products f ON f.company_id=p.company_id AND f.product_id=p.id WHERE p.company_id=? AND p.item_type='goods' ORDER BY p.name`,company.id)
    content=fiscalPanel('Cadastro fiscal dos produtos','Confira o preenchimento da ficha para o regime tributário do emitente.',
      products.length?dataTable(['Produto','SKU','Situação',''],products.map(p=>[
        e(p.name),e(p.sku),fiscalReady(JSON.parse(p.profile||'{}'),settings?.profile.regime_tributario)?chip('Completo','green'):chip('Pendente','amber'),
        link('Editar produto',stock+'/produto/'+p.id,'settings')
      ])):empty('box','Nenhum produto','Cadastre mercadorias no estoque e informe a classificação fiscal.'))
  } else if (active==='documentos') {
    const env=url.searchParams.get('ambiente')
    const model=url.searchParams.get('modelo')
    const params=[company.id]
    const conditions=[]
    if (environments.includes(env)) { conditions.push('environment=?');params.push(env) }
    if (models.includes(model)) { conditions.push('model=?');params.push(model) }
    const docs=await all(db,`SELECT * FROM fiscal_documents WHERE company_id=?${conditions.map(clause=>' AND '+clause).join('')}
      ORDER BY id DESC LIMIT 50`,...params)
    const filter=`<form class="fiscal-filter" method="get" action="${root}"><input type="hidden" name="aba" value="documentos">
      ${field('Modelo','modelo',{value:model,choices:models.map(key=>[key,names[key]])})}
      ${field('Ambiente','ambiente',{value:env,choices:environments.map(key=>[key,names[key]])})}
      ${button('Filtrar','search')}${link('Limpar',tabUrl('documentos'),'x')}</form>`
    content=fiscalPanel('Histórico de transmissão','Até 50 documentos recentes para os filtros escolhidos.',filter+documentTable(ctx,root,docs))
  } else {
    const docs=await all(db,'SELECT * FROM fiscal_documents WHERE company_id=? ORDER BY id DESC LIMIT 5',company.id)
    content=transmissionStatus(ctx,root,settings)+fiscalPanel('Documentos recentes','Comece a emissão pela página de uma venda finalizada.',
      documentTable(ctx,root,docs)+`<div class="fiscal-actions">${link('Ver todas as notas',tabUrl('documentos'),'file')}</div>`)
  }
  return fiscalLayout(ctx,'Fiscal',fiscalHero('Central fiscal','NF-e e NFC-e','Acompanhe a autorização das notas, configure o emitente e confira a tributação dos produtos.',
    link('Entradas por NF-e',stock+'/notas','box','primary')+link('Abrir vendas',root.replace(/\/fiscal$/,'/vendas'),'cart'))+nav+message+content)
}

function invoicePayload(form,sale,items,profile,model,environment,series,number,{value,select,bad}) {
  const cpfCnpj=documentValue(value(form,'buyer_id',18,model==='nfe'))
  if (cpfCnpj && !validCpf(cpfCnpj) && !validCnpj(cpfCnpj)) bad('Informe um CPF ou CNPJ válido para o destinatário.')
  const nfe=model==='nfe'
  const buyerName=value(form,'buyer_name',60,nfe)
  const buyer=cpfCnpj?{
    ...((buyerName||environment==='homologacao')?{nome_destinatario:environment==='homologacao'?'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL':buyerName}:{}),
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
  const gross=items.reduce((s,i)=>s+i.quantity*i.unit_price,0)
  const discount=items.reduce((s,i)=>s+i.discount,0)
  if (gross-discount!==sale.amount) bad('Os valores fiscais não coincidem com o total da venda.')
  const fiscalItems=items.map((item,index)=>{
    const tax=fiscalItemData(JSON.parse(item.tax),profile.regime_tributario,model,item,bad)
    const charge=(amount,base,rate)=>amount>0||(base>0&&rate>0)
    const changesTotal=charge(tax.icms_valor_st,tax.icms_base_calculo_st,tax.icms_aliquota_st)||
      charge(tax.fcp_valor_st,tax.fcp_base_calculo_st,tax.fcp_percentual_st)||
      charge(tax.ipi_valor,tax.ipi_base_calculo,tax.ipi_aliquota)||(tax.ipi_quantidade_total>0&&tax.ipi_valor_por_unidade_tributavel>0)||
      charge(tax.is_valor,tax.is_base_calculo,tax.is_aliquota)||
      (tax.icms_deducao_desoneracao===1&&tax.icms_valor_desonerado>0)||
      (tax.inclui_pis_st_no_total===1&&tax.pis_valor_st>0)||(tax.inclui_cofins_st_no_total===1&&tax.cofins_valor_st>0)
    if (changesTotal) bad('O destaque de tributos de '+item.label+' altera o total da nota. Revise a cobrança antes de emitir.')
    return {...tax,numero_item:String(index+1),codigo_produto:item.sku,descricao:item.label,inclui_no_total:1,
      quantidade_comercial:item.quantity,valor_unitario_comercial:item.unit_price/100,
      valor_bruto:item.quantity*item.unit_price/100,valor_desconto:item.discount/100}
  })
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
    items:fiscalItems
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
      if (!await one(db,"SELECT 1 FROM products WHERE company_id=? AND id=? AND item_type='goods'",company.id,id)) missing()
      await saveProductProfile(db,company.id,id,profile)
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
    profile.regime_tributario=Number(select(form,'regime_tributario',['1','2','3','4']))
    profile.natureza=value(form,'natureza',60,true)
    const providerId=value(form,'provider_id',10)
    profile.provider_id=providerId?numeric(providerId):null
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
      if (credentials.pfx) {
        try {
          profile.certificate_valid_until=inspectCompanyCertificate(credentials,profile.cnpj).validUntil
        } catch (error) {
          if (error instanceof DistributionError) bad(error.message)
          throw error
        }
      }
      delete credentials.token_homologacao
      delete credentials.token_producao
      await run(db,`INSERT INTO fiscal_settings(company_id,profile,secrets,updated_at) VALUES (?,?,?,?)
        ON CONFLICT(company_id) DO UPDATE SET profile=excluded.profile,secrets=excluded.secrets,updated_at=excluded.updated_at,synced_at=NULL`,
        company.id,JSON.stringify(profile),seal(company.id,credentials),Date.now())
      await audit(db,company.id,user.id,'Configuração fiscal salva',company.id)
    })
    return root+'?aba=configurar&salvo#certificado'
  }
  const settings=await loadSettings(ctx)
  if (path==='sincronizar') {
    if (!settings?.profile.provider_id || !settings.credentials.admin_token || !settings.credentials.pfx) bad('Cadastre o ID da empresa na Focus NFe, o token de gestão e o certificado A1 para sincronizar.')
    const {profile,credentials}=settings
    let certificate
    try { certificate=inspectCompanyCertificate(credentials,profile.cnpj) }
    catch (error) {
      if (error instanceof DistributionError) conflict(error.message)
      throw error
    }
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
    const nextNumbers={}
    try {
      const account=await fiscalProvider.company(credentials.admin_token,profile.provider_id)
      if (documentValue(String(account.cnpj||''))!==profile.cnpj) conflict('O CNPJ configurado não corresponde à empresa na Focus NFe.')
      for (const env of environments) {
        for (const model of models) {
          const suffix=model+'_'+env
          const series=profile['serie_'+suffix]
          const providerNext=Number(account['proximo_numero_'+suffix])
          const nextAtProvider=Number(account['serie_'+suffix])===series&&Number.isInteger(providerNext)&&providerNext>0?providerNext:1
          const documents=await one(db,`SELECT COALESCE(MAX(number),0) AS last FROM fiscal_documents
            WHERE issuer=? AND environment=? AND model=? AND series=?`,profile.cnpj,env,model,series)
          // Leave the number under the provider's control when it already has a higher sequence for this series.
          const next=Math.max(documents.last+1,nextAtProvider,profile['numero_'+suffix])
          if (next>999999999) conflict('A numeração da série de '+names[model]+' em '+names[env]+' chegou ao limite.')
          nextNumbers['numero_'+suffix]=next
          payload['serie_'+suffix]=String(series)
          if (Number(account['serie_'+suffix])!==series||next>nextAtProvider) payload['proximo_numero_'+suffix]=String(next)
        }
      }
      updated=await fiscalProvider.sync(credentials.admin_token,profile.provider_id,payload)
      if (updated.cnpj&&documentValue(String(updated.cnpj))!==profile.cnpj) conflict('A Focus NFe retornou outro CNPJ após a sincronização.')
    } catch(error) {
      if (!(error instanceof FiscalProviderError) && error.status) throw error
      conflict('A Focus NFe não confirmou a sincronização. Confira as credenciais e os dados do emitente.')
    }
    const tokens={token_producao:updated.token_producao,token_homologacao:updated.token_homologacao}
    if (!tokens.token_producao && !tokens.token_homologacao) conflict('A Focus NFe não retornou tokens de emissão para esta empresa.')
    await transaction(db,async()=>{
      const saved=await run(db,'UPDATE fiscal_settings SET secrets=?,synced_at=?,profile=? WHERE company_id=? AND updated_at=?',
        seal(company.id,{...credentials,...tokens}),Date.now(),
        JSON.stringify({...profile,...nextNumbers,certificate_valid_until:certificate.validUntil}),company.id,settings.updated_at)
      if (!saved.changes) conflict('A configuração mudou durante a sincronização. Sincronize a versão atual.')
      await audit(db,company.id,user.id,'Certificado e configurações fiscais sincronizados',company.id)
    })
    return root+'?aba=configurar&salvo'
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
    return root+'?aba=documentos&salvo'
  }
  const model=select(form,'model',models)
  const environment=select(form,'environment',environments)
  if (environment==='producao' && form.get('confirm_production')!=='1') bad('Confirme o envio em produção antes de transmitir.')
  if (expiredCertificate(settings)) conflict('O certificado A1 está vencido. Substitua e sincronize antes de emitir.')
  if (!settings.profile.certificate_valid_until) {
    try { inspectCompanyCertificate(settings.credentials,settings.profile.cnpj) }
    catch (error) {
      if (error instanceof DistributionError) conflict(error.message)
      throw error
    }
  }
  const token=settings.credentials['token_'+environment]
  if (!canEmit(settings,model,environment)) conflict('Configure o token de emissão e, para NFC-e, o CSC deste ambiente.')
  const pending=await transaction(db,async()=>{
    const latest=await one(db,'SELECT updated_at,synced_at FROM fiscal_settings WHERE company_id=?',company.id)
    if (latest?.updated_at!==settings.updated_at||latest?.synced_at!==settings.synced_at) conflict('A configuração fiscal mudou. Reabra a venda.')
    const sale=await one(db,'SELECT * FROM sales_carts WHERE company_id=? AND id=? AND closed_at IS NOT NULL',company.id,id)
    if (!sale) missing()
    const existing=await one(db,'SELECT * FROM fiscal_documents WHERE company_id=? AND cart_id=? AND environment=?',company.id,id,environment)
    if (existing && (!retryable(existing.status) || existing.model!==model || existing.issuer!==settings.profile.cnpj))
      conflict('A venda já tem documento neste ambiente. Consulte a referência existente antes de tentar emitir novamente.')
    const items=await all(db,`SELECT s.quantity,s.unit_price,s.discount,p.label,p.sku,f.profile AS tax,g.item_type,g.gtin
      FROM sales s JOIN sales_cart_items p ON p.company_id=s.company_id AND p.cart_id=s.cart_id AND p.product_id=s.product_id AND p.removed_at IS NULL
      JOIN products g ON g.company_id=s.company_id AND g.id=s.product_id
      LEFT JOIN fiscal_products f ON f.company_id=s.company_id AND f.product_id=s.product_id
      WHERE s.company_id=? AND s.cart_id=? ORDER BY s.id`,company.id,id)
    if (items.some(i=>i.item_type==='service')) conflict('Use o emissor de NFS-e aplicável para esta venda com serviços.')
    if (!items.length) conflict('A venda não tem itens para emissão.')
    const {profile}=settings
    const incomplete=items.find(i=>!i.tax || !fiscalReady(JSON.parse(i.tax),profile.regime_tributario))
    if (incomplete) conflict('Complete a ficha fiscal de '+incomplete.label+', incluindo o CST ou CSOSN indicado para o regime do emitente.')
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
