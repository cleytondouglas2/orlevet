import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { createSecureContext } from 'node:tls'
import { all, audit, insertId, one, run, transaction } from './db.js'
import { button, chip, csrf, dataTable, e, empty, field, flash, icon, link } from './view.js'
import { money } from './sales.js'
import { productProfile, saveProductProfile } from './product-fiscal.js'
import { editProductPage } from './commerce.js'
import { fiscalHero, fiscalLayout, fiscalPanel } from './fiscal-layout.js'
import { DistributionError, inspectCompanyCertificate, ufCodes } from './sefaz-distribution.js'
import { authorityFor } from './sefaz-soap.js'
import { fiscalDateTime, prepareInvoice } from './sefaz-invoice.js'
import { authorityOptions, certificateFor, consultDirect, transmitSigned } from './fiscal-authorization.js'
import { fiscalDocumentMarkup, fiscalDocumentPage, readFiscalDocument } from './fiscal-document-view.js'
import { attempt, digest } from './auth.js'
import { fiscalItemIssue, invoiceItem } from './fiscal-items.js'
import { firstEmissionMode, requireSefazAvailable, serviceAvailability } from './fiscal-service.js'
import { queueFiscalRejection } from './operation-rules.js'

const environments=['homologacao','producao']
const models=['nfce','nfe']
const names={nfe:'NF-e',nfce:'NFC-e',homologacao:'Homologação',producao:'Produção'}
const UFs='AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ')
const issuerFields=[
  ['cnpj','CNPJ',18],['nome','Razão social',90],['nome_fantasia','Nome fantasia',90],
  ['inscricao_estadual','Inscrição Estadual do emitente (obrigatória para emitir)',24],['inscricao_municipal','Inscrição municipal',20],
  ['logradouro','Logradouro',60],['numero','Número',10],['bairro','Bairro',60],
  ['municipio','Município',60],['cep','CEP',9]
]
const statuses={
  transmitindo:'Em transmissão',processando_autorizacao:'Em processamento',autorizado:'Autorizada',
  erro_autorizacao:'Rejeitada pela SEFAZ',cancelado:'Cancelada',rejeitado:'Rejeitada pelo emissor anterior',indeterminado:'Aguardando consulta',
  denegado:'Denegada',contingencia:'Contingência · Aguardando autorização',nao_localizada:'Não localizada pela SEFAZ'
}
const retryable = status => status==='erro_autorizacao'
const statusLabel=row=>chip(statuses[row.status]||'Aguardando consulta',row.status==='autorizado'?'green':
  ['erro_autorizacao','rejeitado','cancelado','denegado'].includes(row.status)?'rose':'amber')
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
const stateRegistration=input=>/^[\d.\-/\s]+$/.test(input||'')?digits(input):''
const validRegistration=input=>/^\d{2,14}$/.test(input)&&!/^0+$/.test(input)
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
const secretNames=['pfx_password','csc_homologacao','csc_producao','csrt_homologacao','csrt_producao']
const badge=(stored)=>stored?chip('Gravado','green'):chip('Pendente','amber')
const requiredIssuerFields=new Set(['cnpj','nome','logradouro','numero','bairro','municipio','cep'])

function setupForm(ctx,root,settings) {
  const profile=settings?.profile||{}
  const info=settings?.credentials||{}
  const grid=(content,extra='')=>`<div class="fiscal-form-grid ${extra}">${content}</div>`
  const emitter=fiscalPanel('Dados do emitente','Use a Inscrição Estadual vinculada ao CNPJ do estabelecimento. Ela vai no campo IE do emitente na NF-e e na NFC-e.',
    grid(issuerFields.map(([key,label,max])=>field(label,key,{max,required:requiredIssuerFields.has(key),value:profile[key],inputmode:key==='inscricao_estadual'?'numeric':undefined})).join('')+
      field('UF','uf',{required:true,value:profile.uf,choices:UFs.map(uf=>[uf,uf])})+
      field('Código IBGE do município','codigo_municipio',{max:7,value:profile.codigo_municipio,inputmode:'numeric'})+
      field('Regime tributário','regime_tributario',{required:true,value:profile.regime_tributario,choices:[
        ['1','Simples Nacional'],['2','Simples Nacional com excesso de sublimite'],['3','Regime Normal'],['4','Microempreendedor Individual (MEI)']
      ]})+field('Natureza da operação','natureza',{max:60,required:true,value:profile.natureza}),'cols-3'))
  const certificate=fiscalPanel('Certificado digital','Use o e-CNPJ A1 do emitente para assinar e transmitir o XML diretamente à SEFAZ.',
    `<section class="fiscal-secret" id="certificado"><header><h3>Certificado A1</h3>${badge(info.pfx)}</header>
      <div class="fiscal-form-grid">
      <label class="field"><span>Arquivo PFX ou P12</span><input type="file" accept=".pfx,.p12" data-fiscal-certificate></label>
      <input type="hidden" name="pfx" data-fiscal-certificate-data>
      ${protectedField('Senha do certificado A1','pfx_password',128)}</div>
      ${profile.certificate_valid_until?`<p class="fiscal-hint">Validade ${e(new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeZone:'America/Sao_Paulo'}).format(profile.certificate_valid_until))}</p>`:''}
      <p class="fiscal-hint">Envie o arquivo e a senha para cadastrar ou substituir o certificado.</p></section>`)
  const numbering=fiscalPanel('Séries, numeração e CSC','Defina as sequências de NF-e e NFC-e por ambiente. No QR Code 2.0, informe o par de credenciais CSC da SEFAZ.',
    `<div class="fiscal-grid">${environments.map(env=>`<section class="fiscal-numbering"><header><h3>${names[env]}</h3>
      ${chip(env==='producao'?'Valor fiscal':'Ambiente de testes',env==='producao'?'green':'violet')}</header>
      ${field('QR Code da NFC-e','qr_version_'+env,{required:true,value:profile['qr_version_'+env]||'3',
        choices:[['3','Versão 3.0 · emissão on-line'],['2','Versão 2.0 · com CSC']]})}
      ${grid(field('Identificador do CSC','id_csc_'+env,{max:6,value:profile['id_csc_'+env],inputmode:'numeric'})+
        protectedField('Código CSC','csc_'+env,80))}
      ${info['csc_'+env]?'<p class="fiscal-hint">CSC gravado. Deixe o campo em branco para mantê-lo.</p>':''}
      ${models.map(model=>grid(
        field('Série '+names[model],'serie_'+model+'_'+env,{required:true,value:profile['serie_'+model+'_'+env]||'1',max:3,inputmode:'numeric'})+
        field('Número inicial '+names[model],'numero_'+model+'_'+env,{required:true,value:profile['numero_'+model+'_'+env]||'1',max:9,inputmode:'numeric'})
      )).join('')}</section>`).join('')}</div>`)
  const technical=`<details class="fiscal-panel"><summary>Responsável técnico e CSRT, quando exigidos pela UF</summary>
    ${grid(field('CNPJ do responsável técnico','tech_cnpj',{max:18,value:profile.tech_cnpj})+
      field('Nome de contato','tech_contact',{max:60,value:profile.tech_contact})+
      field('E-mail técnico','tech_email',{max:60,type:'email',value:profile.tech_email})+
      field('Telefone com DDD','tech_phone',{max:20,value:profile.tech_phone,inputmode:'tel'}))}
    ${environments.map(env=>grid(field('ID do CSRT em '+names[env],'id_csrt_'+env,{max:2,value:profile['id_csrt_'+env],inputmode:'numeric'})+
      protectedField('CSRT em '+names[env],'csrt_'+env,80))).join('')}</details>`
  return formOf(ctx,root+'/configurar',emitter+certificate+numbering+technical+
    `<div class="fiscal-actions">${button('Salvar configuração','check')}</div>`,'data-fiscal-form')
}

const listFields=`id,cart_id,model,environment,series,number,status,authority_code,authority_message,access_key,
  sefaz_key,xml_path,danfe_path,emission_type,contingency_at,last_sent_at,recipient_form,CASE WHEN authorized_xml IS NOT NULL THEN 1 ELSE 0 END AS authorized`

function documentTable(ctx,root,docs) {
  return docs.length?dataTable(['Venda','Documento','Ambiente','Série/número','Situação','Ações'],docs.map(d=>{
    const offline=d.emission_type==='9'
    const view=d.authorized||offline&&d.sefaz_key
    const send=d.status==='contingencia'||d.status==='nao_localizada'
    const retry=d.status==='erro_autorizacao'&&d.sefaz_key
    return [
      link('#'+d.cart_id,root+'/venda/'+d.cart_id,'chevron'),
      names[d.model]+(d.emission_type!=='1'?'<small>'+e(offline?'Contingência off-line':d.emission_type==='6'?'Contingência SVC-AN':'Contingência SVC-RS')+'</small>':''),
      names[d.environment],d.series+'/'+d.number,statusLabel(d)+(d.authority_code?`<small>Código ${e(d.authority_code)}</small>`:'')+
        (d.authority_message?`<small>${e(d.authority_message)}</small>`:''),`<div class="stack">
        ${d.status!=='contingencia'?actionOf(ctx,root+'/consultar/'+d.id,'Consultar SEFAZ'):''}
        ${d.access_key||d.sefaz_key?`<small class="fiscal-key">${e(d.access_key||d.sefaz_key)}</small>`:''}
        ${send?formOf(ctx,root+'/reenviar/'+d.id,
          `<label class="check-field"><input type="checkbox" name="confirm_retry" value="1" required> Enviar o mesmo XML para ${names[d.environment].toLowerCase()}</label>`+
          button(d.status==='contingencia'&&!d.last_sent_at?'Enviar para autorização':'Reenviar XML','arrow')):''}
        ${retry?(d.recipient_form?formOf(ctx,root+'/reconstruir/'+d.id,`<label class="check-field">
          <input type="checkbox" name="confirm_retry" value="1" required> Conferi os dados fiscais corrigidos dos produtos</label>`+
          button('Refazer XML com o cadastro atual','settings')):link('Corrigir e refazer XML',root+'/venda/'+d.cart_id,'settings')):''}
        <div class="fiscal-actions">${view?link('Ver '+names[d.model],root+'/visualizar/'+d.id,'file'):''}
        ${view||d.xml_path?link(view&&!d.authorized?'XML assinado':'Baixar XML',root+'/arquivo/'+d.id+'/xml','arrow'):''}
        ${view||d.status!=='cancelado'&&d.danfe_path?link(offline&&!d.authorized?'DANFE de contingência':'Abrir DANFE',
          root+'/arquivo/'+d.id+'/danfe?visualizar=1','diagonal'):''}</div></div>`
    ]
  })):empty('clock','Nenhum documento encontrado','Confira os filtros escolhidos.')
}

const expiredCertificate=settings=>Boolean(settings?.profile.certificate_valid_until&&settings.profile.certificate_valid_until<Date.now())
const cityMatches=(code,uf)=>/^\d{7}$/.test(code||'')&&code.startsWith(ufCodes[uf])
function issueMissing(settings,model,env) {
  if (!settings?.credentials.pfx) return 'Cadastre o e-CNPJ A1 da empresa.'
  if (expiredCertificate(settings)) return 'Substitua o certificado A1 vencido.'
  if (!validRegistration(settings.profile.inscricao_estadual)) return 'Informe a Inscrição Estadual do emitente.'
  if (!cityMatches(settings.profile.codigo_municipio,settings.profile.uf)) return 'Informe o código IBGE do município do emitente.'
  if (!authorityFor(settings.profile.uf,model,env)) return 'O autorizador da UF ainda não está disponível.'
  if (model==='nfce'&&settings.profile['qr_version_'+env]==='2'&&
    !(settings.credentials['csc_'+env]&&settings.profile['id_csc_'+env])) return 'Informe código e identificador do CSC para o QR Code 2.0.'
  return ''
}
const canEmit=(settings,model,env)=>!issueMissing(settings,model,env)

function transmissionStatus(ctx,root,settings) {
  return fiscalPanel('Prontidão para emissão','A Orlevet assina o XML com o e-CNPJ A1 e transmite diretamente ao autorizador da UF. O credenciamento é feito pela SEFAZ.',
    `<div class="fiscal-readiness">${environments.map(env=>`<article><header><h3>${names[env]}</h3>
      ${chip(env==='producao'?'Valor fiscal':'Teste',env==='producao'?'green':'violet')}</header>
      ${models.map(model=>{
        const reason=issueMissing(settings,model,env)
        return `<div class="fiscal-model-row"><strong>${names[model]}</strong>${reason?chip('Pendente','amber'):chip('Dados prontos','green')}
          <p>${e(reason||'Série '+settings.profile['serie_'+model+'_'+env]+' · Numeração inicial '+settings.profile['numero_'+model+'_'+env]+' · Autorizador '+authorityFor(settings.profile.uf,model,env).name)}</p></div>`
      }).join('')}</article>`).join('')}</div><div class="fiscal-actions">${link('Configurar emissão',root+'?aba=configurar','settings')}</div>`)
}

function registryPanel(ctx,root,settings,result) {
  const profile=settings?.profile
  const ie=profile?.inscricao_estadual
  const available=Boolean(profile&&authorityFor(profile.uf,'nfe','producao')?.registry)
  const lookup=available&&settings.credentials.pfx?
    actionOf(ctx,root+'/consultar-ie','Consultar IE pelo CNPJ'):
    `<p class="fiscal-hint">${!profile?'Cadastre os dados do emitente para consultar a inscrição.':
      !available?'A consulta integrada não está disponível para esta UF.':'Cadastre o e-CNPJ A1 do emitente.'}</p>`
  const report=result&&result.records.length?dataTable(['Inscrição retornada','Situação na SEFAZ','Credenciamento NF-e',''],result.records.map(entry=>[
    e(entry.ie)+(entry.ie===ie?' · IE informada no cadastro':''),
    entry.active?chip('Habilitada','green'):chip('Não habilitada','rose'),
    ['1','2','3'].includes(entry.nfe)?'Credenciado':entry.nfe==='0'?'Não credenciado':'Não informado',
    entry.active&&entry.ie!==ie?`<button type="button" class="button secondary" data-use-registration="${e(entry.ie)}">Usar esta IE</button>`:''
  ])):''
  const match=result?.records.find(record=>record.ie===ie)
  const outcome=result?(match?(match.active?'A IE informada corresponde a uma inscrição habilitada.':'A IE informada consta como não habilitada.'):
    result.records.length?(ie?'A IE informada não coincide com as inscrições retornadas para este estabelecimento.':
      'Selecione a inscrição do seu estabelecimento e salve a configuração antes de emitir.'):
      'O serviço não confirmou a IE para este estabelecimento.'):''
  return fiscalPanel('Inscrição Estadual do emitente','A nota usa a IE vinculada ao CNPJ e à UF do estabelecimento.',
    (profile?`<dl class="fiscal-facts"><div><dt>Inscrição enviada no XML</dt><dd>${e(ie||'Pendente')}</dd></div>
    <div><dt>CNPJ do estabelecimento</dt><dd>${e(profile.cnpj)}</dd></div><div><dt>UF do emitente</dt><dd>${e(profile.uf)}</dd></div></dl>`:'')+
    (result?`<div class="fiscal-${match?.active?'note':'error'}" role="status"><p>${e(outcome)} ${e(result.code+' · '+result.message)}</p></div>`:'')+
    report+lookup+`<p class="fiscal-hint">A consulta cadastral informa a situação da IE e o credenciamento para NF-e.
    A autorização da NFC-e é feita pelo serviço próprio do modelo.</p>`)
}
async function saleFiscalPage(ctx,root,id,errors,message,{preview='',submitted}={}) {
  const {db,company}=ctx
  const sale=await one(db,'SELECT * FROM sales_carts WHERE company_id=? AND id=? AND closed_at IS NOT NULL',company.id,id)
  if (!sale) errors.missing()
  const [lines,settings,docs]=await Promise.all([
    all(db,`SELECT p.name,p.item_type,p.price,p.sku,p.gtin,s.quantity,s.unit_price,s.discount,f.profile FROM sales s JOIN products p ON p.company_id=s.company_id AND p.id=s.product_id
      LEFT JOIN fiscal_products f ON f.company_id=p.company_id AND f.product_id=p.id WHERE s.company_id=? AND s.cart_id=? ORDER BY s.id`,company.id,id),
    loadSettings(ctx),
    all(db,`SELECT ${listFields} FROM fiscal_documents WHERE company_id=? AND cart_id=? ORDER BY id DESC`,company.id,id)
  ])
  const includesService=lines.some(row=>row.item_type==='service')
  const incomplete=lines.filter(row=>fiscalItemIssue(row,settings?.profile.regime_tributario))
  const ready=environments.some(env=>models.some(model=>canEmit(settings,model,env)))
  const invoiceField=(label,key,options={})=>field(label,key,{...options,value:submitted?.get(key)??options.value})
  const requiredNfe=(label,key,options)=>invoiceField(label,key,options).replace(/<(input|select) /,'<$1 data-required-in-nfe ')
  const buyerAddress=`<fieldset data-buyer-address><legend>Endereço e inscrição estadual para NF-e</legend><div class="fiscal-form-grid">
    ${requiredNfe('Logradouro','buyer_street',{max:60})}${requiredNfe('Número','buyer_number',{max:10})}
    ${requiredNfe('Bairro','buyer_district',{max:60})}${requiredNfe('Município','buyer_city',{max:60})}
    ${requiredNfe('Código IBGE do município','buyer_city_code',{max:7,inputmode:'numeric'})}
    ${requiredNfe('UF','buyer_state',{value:settings?.profile.uf,choices:UFs.map(uf=>[uf,uf])})}
    ${requiredNfe('CEP','buyer_zip',{max:9,inputmode:'numeric'})}
    ${requiredNfe('Indicador de inscrição estadual','buyer_ie_type',{value:'9',choices:[
      ['9','Não contribuinte'],['1','Contribuinte do ICMS'],['2','Contribuinte isento']
    ]})}${invoiceField('Inscrição Estadual do destinatário','buyer_ie',{max:24})}</div></fieldset>`
  const form=formOf(ctx,root+'/venda/'+id,
    `<div class="fiscal-form-grid">
    ${invoiceField('Documento','model',{required:true,choices:[['nfce','NFC-e · Consumidor'],['nfe','NF-e · Mercadorias']]})}
    ${invoiceField('Ambiente','environment',{required:true,value:'homologacao',choices:environments.map(x=>[x,names[x]])})}</div>
    <div class="fiscal-note">${icon('shield')}<p><strong>IE do emitente ${e(settings?.profile.inscricao_estadual)}</strong> · ${e(settings?.profile.uf)}.
    A emissão cobre vendas presenciais de mercadorias dentro do estado.</p></div>
    <fieldset><legend>Destinatário</legend><p class="fiscal-hint">Na NFC-e, a identificação do consumidor é opcional. Para destinatário com CNPJ, use NF-e e informe o endereço e a IE quando aplicável.</p>
    <div class="fiscal-form-grid">${requiredNfe('CPF ou CNPJ','buyer_id',{max:18})}${requiredNfe('Nome do destinatário','buyer_name',{max:60})}</div></fieldset>
    ${buyerAddress}
    <div data-production-consent class="fiscal-confirm"><label class="check-field">
      <input type="checkbox" name="confirm_production" value="1"> Confirmo a transmissão em produção, com valor fiscal após autorização.</label></div>
    <p class="fiscal-hint">Antes do envio, o sistema consulta o autorizador. Em uma indisponibilidade, a NFC-e poderá ser emitida em contingência e ficar na fila fiscal.</p>
    <p class="fiscal-hint" data-issue-requirements role="status"></p>
    <div class="fiscal-actions">
      <button type="submit" class="button secondary" data-submit-preview formaction="${root}/previa/${id}#previa-fiscal">${icon('file')}Montar prévia pelo XML</button>
      <button type="submit" class="button primary" data-submit-invoice>${icon('arrow')}Transmitir documento</button></div>`,
    'data-fiscal-issue '+models.flatMap(model=>environments.map(env=>`data-${model}${env}="${canEmit(settings,model,env)}"`)).join(' '))
  const unavailable=!ready?link('Configurar emitente na SEFAZ',root+'?aba=configurar','settings'):
    incomplete.length?`<p>Complete a ficha fiscal de ${e(incomplete.map(p=>p.name).join(', '))} para emitir.</p>
      ${link('Revisar cadastro fiscal',root+'?aba=produtos','box')}`:form
  const body=includesService?'<p>Esta venda contém serviços. Use o emissor de NFS-e aplicável à empresa. A NF-e e a NFC-e deste módulo usam vendas compostas apenas por mercadorias.</p>':unavailable
  return fiscalLayout(ctx,'Fiscal',fiscalHero('Fiscal · Venda','Documento fiscal da venda #'+id,
    money(sale.amount)+' · Venda presencial interna',link('Central fiscal',root,'file')+link('Ver vendas',root.replace(/\/fiscal$/,'/vendas'),'cart'))+
    message+fiscalPanel('Montar NF-e ou NFC-e','Selecione o modelo e revise os dados antes de transmitir.',body)+preview+
    fiscalPanel('Documentos da venda','A autorização e eventuais rejeições aparecem após o retorno da SEFAZ.',documentTable(ctx,root,docs)))
}

export async function fiscalPage(ctx,path,id,errors,{serviceCheck,registryCheck}={}) {
  const root=rootFor(ctx)
  const stock=root.replace(/\/fiscal$/,'/estoque')
  const {db,company,url}=ctx
  const message=flash(url.searchParams.has('salvo')?'Operação registrada.':'')
  if (path==='produto') return editProductPage(ctx,id,errors,true)
  if (path==='venda') return saleFiscalPage(ctx,root,id,errors,message)
  const tabs={inicio:['Visão geral','grid'],documentos:['Notas emitidas','file'],produtos:['Produtos','box'],configurar:['Configuração','settings']}
  const requested=url.searchParams.get('aba')
  const active=serviceCheck||registryCheck?'configurar':Object.hasOwn(tabs,requested)?requested:requested==='certificado'?'configurar':'inicio'
  const settings=await loadSettings(ctx)
  const tabUrl=key=>root+(key==='inicio'?'':'?aba='+key)
  const nav=`<nav class="fiscal-tabs" aria-label="Central fiscal">${Object.entries(tabs).map(([key,[label,symbol]])=>
    `<a href="${tabUrl(key)}"${active===key?' aria-current="page"':''}>${icon(symbol)}${e(label)}</a>`).join('')}</nav>`
  let content
  if (active==='configurar') {
    const serviceMessage=serviceCheck?`<p class="fiscal-${serviceCheck.code==='107'?'note':'error'}" role="status">
      ${e(names[serviceCheck.model]+' · '+names[serviceCheck.environment]+' · '+serviceCheck.code+' '+serviceCheck.message)}</p>`:''
    const test=settings?.credentials.pfx?formOf(ctx,root+'/verificar-servico',`<div class="fiscal-form-grid">
      ${field('Modelo','model',{required:true,value:serviceCheck?.model||'nfe',choices:models.map(key=>[key,names[key]])})}
      ${field('Ambiente','environment',{required:true,value:serviceCheck?.environment||'homologacao',choices:environments.map(key=>[key,names[key]])})}</div>
      ${button('Consultar disponibilidade da SEFAZ','activity')}`):'<p>Cadastre o certificado A1 para testar a conexão com o autorizador.</p>'
    content=registryPanel(ctx,root,settings,registryCheck)+
      fiscalPanel('Conexão com a SEFAZ','Consulte o serviço com o certificado. Este teste verifica a conexão e não emite nota.',
      serviceMessage+test)+setupForm(ctx,root,settings)

  } else if (active==='produtos') {
    const products=await all(db,`SELECT p.id,p.name,p.sku,p.price,p.gtin,f.profile FROM products p
      LEFT JOIN fiscal_products f ON f.company_id=p.company_id AND f.product_id=p.id WHERE p.company_id=? AND p.item_type='goods' ORDER BY p.name`,company.id)
    content=fiscalPanel('Cadastro fiscal dos produtos','Confira o preenchimento da ficha para o regime tributário do emitente.',
      products.length?dataTable(['Produto','SKU','Situação',''],products.map(p=>[
        e(p.name),e(p.sku),!fiscalItemIssue(p,settings?.profile.regime_tributario)?chip('Completo','green'):chip('Pendente','amber'),
        link('Editar produto',stock+'/produto/'+p.id,'settings')
      ])):empty('box','Nenhum produto','Cadastre mercadorias no estoque e informe a classificação fiscal.'))
  } else if (active==='documentos') {
    const env=url.searchParams.get('ambiente')
    const model=url.searchParams.get('modelo')
    const state=url.searchParams.get('situacao')
    const filters={emitidas:['transmitindo','processando_autorizacao','indeterminado','nao_localizada'],
      autorizadas:['autorizado'],canceladas:['cancelado'],contingencia:['contingencia'],
      rejeitadas:['erro_autorizacao','rejeitado','denegado']}
    const params=[company.id]
    const conditions=[]
    if (environments.includes(env)) { conditions.push('environment=?');params.push(env) }
    if (models.includes(model)) { conditions.push('model=?');params.push(model) }
    if (Object.hasOwn(filters,state)) {
      const choices=filters[state]
      const restriction='status IN ('+choices.map(()=>'?').join(',')+')'
      conditions.push(state==='contingencia'?"(emission_type<>'1' AND status NOT IN ('autorizado','cancelado','denegado'))":restriction)
      if (state!=='contingencia') params.push(...choices)
    }
    const docs=await all(db,`SELECT ${listFields} FROM fiscal_documents WHERE company_id=?${conditions.map(clause=>' AND '+clause).join('')}
      ORDER BY id DESC LIMIT 50`,...params)
    const filter=`<form class="fiscal-filter" method="get" action="${root}"><input type="hidden" name="aba" value="documentos">
      ${field('Modelo','modelo',{value:model,choices:models.map(key=>[key,names[key]])})}
      ${field('Ambiente','ambiente',{value:env,choices:environments.map(key=>[key,names[key]])})}
      ${field('Situação','situacao',{value:state,choices:[['emitidas','Em transmissão ou consulta'],['autorizadas','Autorizadas'],
        ['canceladas','Canceladas'],['contingencia','Contingência pendente'],['rejeitadas','Rejeitadas ou denegadas']]})}
      ${button('Filtrar','search')}${link('Limpar',tabUrl('documentos'),'x')}</form>`
    const shortcuts=`<div class="fiscal-actions">${link('Somente NFC-e',tabUrl('documentos')+'&modelo=nfce','file')}
      ${link('Fila de contingência',tabUrl('documentos')+'&situacao=contingencia','clock')}</div>`
    content=fiscalPanel('Histórico de transmissão','Consulte os documentos e trate as pendências de autorização.',shortcuts+filter+documentTable(ctx,root,docs))
  } else {
    const docs=await all(db,`SELECT ${listFields} FROM fiscal_documents WHERE company_id=? ORDER BY id DESC LIMIT 5`,company.id)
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
    const cityCode=value(form,'buyer_city_code',7,true)
    const ie=select(form,'buyer_ie_type',['1','2','9'])
    if (uf!==profile.uf || !/^\d{8}$/.test(cep) || !cityMatches(cityCode,uf))
      bad('Informe município com código IBGE e CEP válidos na UF do emitente.')
    const buyerIE=ie==='1'?stateRegistration(value(form,'buyer_ie',24,true)):''
    if (ie==='1'&&!validRegistration(buyerIE)) bad('Informe a Inscrição Estadual válida do destinatário contribuinte.')
    Object.assign(buyer,{
      logradouro_destinatario:value(form,'buyer_street',60,true),numero_destinatario:value(form,'buyer_number',10,true),
      bairro_destinatario:value(form,'buyer_district',60,true),municipio_destinatario:value(form,'buyer_city',60,true),
      uf_destinatario:uf,codigo_municipio_destinatario:cityCode,cep_destinatario:cep,pais_destinatario:'Brasil',indicador_inscricao_estadual_destinatario:Number(ie),
      ...(ie==='1'?{inscricao_estadual_destinatario:buyerIE}:{})
    })
  }
  if (!['01','03','04','17','20'].includes(sale.payment_code)) bad('A venda não tem um meio de pagamento fiscal registrado.')
  const gross=items.reduce((s,i)=>s+i.quantity*i.unit_price,0)
  const discount=items.reduce((s,i)=>s+i.discount,0)
  if (gross-discount!==sale.amount) bad('Os valores fiscais não coincidem com o total da venda.')
  const fiscalItems=items.map((item,index)=>invoiceItem(item,index,profile.regime_tributario,model,bad))

  return {
    cnpj_emitente:profile.cnpj,nome_emitente:profile.nome,nome_fantasia_emitente:profile.nome_fantasia,inscricao_estadual_emitente:profile.inscricao_estadual,
    regime_tributario_emitente:profile.regime_tributario,logradouro_emitente:profile.logradouro,numero_emitente:profile.numero,
    bairro_emitente:profile.bairro,municipio_emitente:profile.municipio,codigo_municipio_emitente:profile.codigo_municipio,uf_emitente:profile.uf,cep_emitente:profile.cep,
    natureza_operacao:profile.natureza,data_emissao:fiscalDateTime(profile.uf),tipo_documento:1,finalidade_emissao:1,
    presenca_comprador:1,modalidade_frete:9,local_destino:1,consumidor_final:1,
    serie:String(series),numero:String(number),valor_produtos:gross/100,valor_desconto:discount/100,valor_total:sale.amount/100,
    ...buyer,troco:sale.payment_code==='01'&&Number.isSafeInteger(sale.cash_received)?Math.max(0,sale.cash_received-sale.amount)/100:0,
    formas_pagamento:[{forma_pagamento:sale.payment_code,valor_pagamento:sale.amount/100,
      ...(['03','04'].includes(sale.payment_code)?{tipo_integracao:'2'}:{})}],
    items:fiscalItems
  }
}

async function updateLegacyDocument(ctx,row,data) {
  if (data.ref!==row.reference || documentValue(String(data.cnpj_emitente||''))!==row.issuer ||
      !['processando_autorizacao','autorizado','erro_autorizacao','cancelado'].includes(data.status)) return false
  const authorized=['autorizado','cancelado'].includes(data.status)
  const key=String(data.chave_nfe||'').replace(/^NFe/i,'')
  if (authorized && (!/^\d{44}$/.test(key)||Number(data.numero)!==row.number||Number(data.serie)!==row.series)) return false
  await transaction(ctx.db,async()=>{
    const current=await one(ctx.db,'SELECT status FROM fiscal_documents WHERE company_id=? AND id=?',ctx.company.id,row.id)
    if (!current || current.status==='cancelado' || current.status==='autorizado'&&!authorized) return
    const code=/^\d{1,6}$/.test(String(data.status_sefaz||''))?String(data.status_sefaz):null
    const message=typeof data.mensagem_sefaz==='string'?data.mensagem_sefaz.slice(0,240):null
    const now=Date.now()
    await run(ctx.db,`UPDATE fiscal_documents SET status=?,authority_code=?,authority_message=?,access_key=?,xml_path=?,danfe_path=?,updated_at=?
      WHERE company_id=? AND id=?`,data.status,code,message,
      authorized?key:null,normalizePath(data.caminho_xml_nota_fiscal,row.environment),normalizePath(data.caminho_danfe,row.environment),
      now,ctx.company.id,row.id)
    await queueFiscalRejection(ctx,row,{status:data.status,code,message},now)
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
    const typedIE=profile.inscricao_estadual
    profile.inscricao_estadual=stateRegistration(typedIE)
    if (!validCnpj(profile.cnpj)||!/^\d{8}$/.test(profile.cep)||typedIE&&!validRegistration(profile.inscricao_estadual)) bad('Revise CNPJ, inscrição estadual e CEP.')
    profile.uf=select(form,'uf',UFs)
    profile.regime_tributario=Number(select(form,'regime_tributario',['1','2','3','4']))
    profile.natureza=value(form,'natureza',60,true)
    profile.codigo_municipio=value(form,'codigo_municipio',7)
    if (profile.codigo_municipio&&!cityMatches(profile.codigo_municipio,profile.uf)) bad('O código IBGE do município deve corresponder à UF do emitente.')
    profile.tech_cnpj=documentValue(value(form,'tech_cnpj',18))
    profile.tech_contact=value(form,'tech_contact',60)
    profile.tech_email=value(form,'tech_email',60)
    profile.tech_phone=digits(value(form,'tech_phone',20))
    if (Object.entries(profile).some(([key,entry])=>key.startsWith('tech_')&&entry) &&
      (!validCnpj(profile.tech_cnpj)||profile.tech_contact.length<2||!/^\S+@\S+\.\S+$/.test(profile.tech_email)||
        !/^\d{10,14}$/.test(profile.tech_phone))) bad('Complete CNPJ, nome, e-mail e telefone com DDD do responsável técnico.')
    for (const env of environments) {
      const cscId=value(form,'id_csc_'+env,6)
      if (cscId && !/^\d{1,6}$/.test(cscId)) bad('Informe um identificador numérico para o CSC.')
      profile['id_csc_'+env]=cscId
      profile['qr_version_'+env]=form.has('qr_version_'+env)?select(form,'qr_version_'+env,['2','3']):'3'
      const csrtId=value(form,'id_csrt_'+env,2)
      if (csrtId&&(!profile.tech_cnpj||!/^\d{1,2}$/.test(csrtId)||Number(csrtId)<1))
        bad('Informe os dados do responsável técnico e um identificador válido para o CSRT.')
      profile['id_csrt_'+env]=csrtId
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
      if (prior && prior.profile.cnpj!==profile.cnpj &&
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
      delete credentials.admin_token
      for (const env of environments) {
        if (profile['qr_version_'+env]==='2'&&!(credentials['csc_'+env]&&Number(profile['id_csc_'+env])>0))
          bad('Cadastre o CSC e o identificador da NFC-e em '+names[env]+' para usar o QR Code 2.0.')
        if (profile['id_csrt_'+env]&&!credentials['csrt_'+env]) bad('Informe o CSRT vinculado ao identificador de '+names[env]+'.')
        if (!profile['id_csrt_'+env]) delete credentials['csrt_'+env]
      }
      await run(db,`INSERT INTO fiscal_settings(company_id,profile,secrets,updated_at) VALUES (?,?,?,?)
        ON CONFLICT(company_id) DO UPDATE SET profile=excluded.profile,secrets=excluded.secrets,updated_at=excluded.updated_at,synced_at=NULL`,
        company.id,JSON.stringify(profile),seal(company.id,credentials),Date.now())
      await audit(db,company.id,user.id,'Configuração fiscal salva',company.id)
    })
    return root+'?aba=configurar&salvo#certificado'
  }
  const settings=await loadSettings(ctx)
  if (path==='consultar'||path==='reenviar') {
    const row=await one(db,'SELECT * FROM fiscal_documents WHERE company_id=? AND id=?',company.id,id)
    if (!row) missing()
    if (path==='consultar') {
      if (row.sefaz_key) await consultDirect(ctx,row,settings,errors)
      else {
        const token=settings?.credentials['token_'+row.environment]
        if (!token) conflict('Este documento foi emitido antes da integração direta. O token histórico de consulta não está disponível.')
        let result
        try { result=await fiscalProvider.consult(row.environment,token,row.model,row.reference) }
        catch { conflict('O emissor anterior ainda não confirmou esta referência.') }
        if (!await updateLegacyDocument(ctx,row,result)) conflict('A resposta não confirma o documento solicitado.')
      }
    } else {
      if (form.get('confirm_retry')!=='1') bad('Confirme o reenvio do mesmo XML.')
      if (!['contingencia','nao_localizada'].includes(row.status)) conflict('Consulte a situação atual antes de reenviar a nota.')
      const options=authorityOptions(row,settings,errors)
      await requireSefazAvailable(ctx,options,errors)
      const lastSent=Date.now()
      await transaction(db,async()=>{
        const moved=await run(db,`UPDATE fiscal_documents SET status='transmitindo',last_sent_at=?,updated_at=?,
          receipt=NULL,authority_code=NULL,authority_message=NULL
          WHERE company_id=? AND id=? AND status=? AND COALESCE(last_sent_at,0)=? AND digest=?`,
          lastSent,lastSent,company.id,id,row.status,row.last_sent_at??0,row.digest)
        if (!moved.changes) conflict('Consulte a situação atual antes de reenviar a nota.')
        await audit(db,company.id,user.id,'Reenvio do mesmo XML assinado à SEFAZ',id)
      })
      await transmitSigned(ctx,{...row,last_sent_at:lastSent},options)
    }
    return root+'?aba=documentos&salvo'
  }
  if (path==='reconstruir') {
    const row=await storedFiscalRow(ctx,id,errors)
    if (form.get('confirm_retry')!=='1') bad('Confirme que revisou a tributação dos produtos.')
    if (!row.recipient_form||!retryable(row.status)||!row.sefaz_key) conflict('Esta nota não pode ser reconstruída nesta situação.')
    const original=new URLSearchParams(JSON.parse(row.recipient_form))
    return issueFiscalSale({...ctx,form:original},row.cart_id,settings,row.model,row.environment,errors,row)
  }
  const model=select(form,'model',models)
  const environment=select(form,'environment',environments)
  if (environment==='producao' && form.get('confirm_production')!=='1') bad('Confirme o envio em produção antes de transmitir.')
  return issueFiscalSale(ctx,id,settings,model,environment,errors)
}

async function issueFiscalSale(ctx,id,settings,model,environment,errors,rebuild) {
  const {db,company,user}=ctx
  const root=rootFor(ctx)
  const {conflict}=errors
  const pendingReason=issueMissing(settings,model,environment)
  if (pendingReason) conflict(pendingReason)
  const cert=certificateFor(settings,errors,true)
  const options={uf:settings.profile.uf,model,environment,cert}
  const prior=await one(db,`SELECT id,status,model,sefaz_key,digest,emission_type,contingency_at,contingency_reason,fiscal_emitted_at,recipient_form
    FROM fiscal_documents WHERE company_id=? AND cart_id=? AND environment=?`,company.id,id,environment)
  if (prior&&(!retryable(prior.status)||!prior.sefaz_key||prior.model!==model)||
    rebuild&&(prior?.id!==rebuild.id||prior?.digest!==rebuild.digest))
    conflict('Esta venda já possui nota neste ambiente. Confira a situação no histórico fiscal.')
  if (prior?.emission_type!=='1'&&prior?.recipient_form) ctx={...ctx,form:new URLSearchParams(JSON.parse(prior.recipient_form))}
  const keepMode=prior&&prior.emission_type!=='1'
  const mode=keepMode?{type:prior.emission_type,at:prior.contingency_at,reason:prior.contingency_reason,
    issuedAt:prior.fiscal_emitted_at,key:prior.sefaz_key}:await firstEmissionMode(ctx,options,errors)
  const queued=mode.type==='9'||keepMode&&mode.type!=='1'
  const pending=await transaction(db,async()=>{
    const latest=await one(db,'SELECT updated_at FROM fiscal_settings WHERE company_id=?',company.id)
    if (latest?.updated_at!==settings.updated_at) conflict('A configuração fiscal mudou. Reabra a venda.')
    const {existing,profile,series,number,prepared}=await saleDraft(ctx,id,settings,model,environment,cert,errors,mode)
    if (existing?.id!==prior?.id||existing?.digest!==prior?.digest) conflict('A situação da nota mudou. Confira o histórico fiscal.')
    const reference=existing?.reference??'orlevet-'+randomBytes(16).toString('hex')
    const now=Date.now()
    const state=queued?'contingencia':'transmitindo'
    const recipient=JSON.stringify(Object.fromEntries([...ctx.form].filter(([field])=>field.startsWith('buyer_'))))
    const data=[prepared.key,profile.uf,prepared.signed,prepared.digest,prepared.lot,queued?null:now,mode.type,prepared.issuedAt,
      mode.at||null,mode.reason||null,recipient]
    let rowId
    if (existing) {
      rowId=existing.id
      await run(db,`INSERT INTO fiscal_xml_revisions(company_id,document_id,saved_at,sefaz_key,signed_xml,authority_code,authority_message)
        VALUES (?,?,?,?,?,?,?)`,company.id,rowId,now,existing.sefaz_key,existing.signed_xml,existing.authority_code,existing.authority_message)
      await run(db,`UPDATE fiscal_documents SET status=?,authority_code=NULL,authority_message=NULL,updated_at=?,receipt=NULL,
        sefaz_key=?,sefaz_uf=?,signed_xml=?,digest=?,lot=?,last_sent_at=?,emission_type=?,fiscal_emitted_at=?,contingency_at=?,
        contingency_reason=?,recipient_form=? WHERE company_id=? AND id=?`,state,now,...data,company.id,rowId)
    } else {
      rowId=await insertId(db,`INSERT INTO fiscal_documents(company_id,cart_id,model,environment,issuer,series,number,reference,
        status,created_at,updated_at,sefaz_key,sefaz_uf,signed_xml,digest,lot,last_sent_at,emission_type,fiscal_emitted_at,
        contingency_at,contingency_reason,recipient_form) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        company.id,id,model,environment,profile.cnpj,series,number,reference,state,now,now,...data)
    }
    await audit(db,company.id,user.id,queued?'XML assinado aguardando autorização em contingência':
      existing?'XML corrigido e enviado à SEFAZ':'Transmissão fiscal solicitada',rowId)
    return {id:rowId,sefaz_key:prepared.key,signed_xml:prepared.signed,digest:prepared.digest,lot:prepared.lot,
      last_sent_at:queued?null:now,emission_type:mode.type}
  })
  if (!queued) await transmitSigned(ctx,pending,{...options,key:pending.sefaz_key,emissionType:mode.type})
  return queued?root+'?aba=documentos&situacao=contingencia&salvo':root+'/venda/'+id+'?salvo'
}

async function saleDraft(ctx,id,settings,model,environment,cert,errors,mode) {
  const {db,company}=ctx
  const {missing,conflict,bad}=errors
  const sale=await one(db,'SELECT * FROM sales_carts WHERE company_id=? AND id=? AND closed_at IS NOT NULL',company.id,id)
  if (!sale) missing()
  const existing=await one(db,'SELECT * FROM fiscal_documents WHERE company_id=? AND cart_id=? AND environment=?',company.id,id,environment)
  if (existing && (!existing.sefaz_key||!retryable(existing.status)||existing.model!==model||existing.issuer!==settings.profile.cnpj||existing.sefaz_uf!==settings.profile.uf))
    conflict('A venda já tem documento neste ambiente. Consulte a referência existente antes de tentar emitir novamente.')
  const items=await all(db,`SELECT s.quantity,s.unit_price,s.discount,p.label,p.sku,f.profile AS tax,g.item_type,g.gtin
    FROM sales s JOIN sales_cart_items p ON p.company_id=s.company_id AND p.cart_id=s.cart_id AND p.product_id=s.product_id AND p.removed_at IS NULL
    JOIN products g ON g.company_id=s.company_id AND g.id=s.product_id
    LEFT JOIN fiscal_products f ON f.company_id=s.company_id AND f.product_id=s.product_id
    WHERE s.company_id=? AND s.cart_id=? ORDER BY s.id`,company.id,id)
  if (items.some(i=>i.item_type==='service')) conflict('Use o emissor de NFS-e aplicável para esta venda com serviços.')
  if (!items.length) conflict('A venda não tem itens para emissão.')
  const {profile}=settings
  const incomplete=items.map(item=>fiscalItemIssue(item,profile.regime_tributario,model)).find(Boolean)
  if (incomplete) conflict(incomplete)

  const series=existing?.series ?? profile['serie_'+model+'_'+environment]
  const seq=await one(db,`SELECT COALESCE(MAX(number),0) AS last FROM fiscal_documents WHERE issuer=? AND environment=? AND model=? AND series=?`,
    profile.cnpj,environment,model,series)
  const number=existing?.number ?? Math.max(seq.last+1,profile['numero_'+model+'_'+environment])
  if (number>999999999) conflict('A numeração da série chegou ao limite.')
  const payload=invoicePayload(ctx.form,sale,items,profile,model,environment,series,number,errors)
  const prepared=await prepareInvoice(payload,profile,settings.credentials,cert,model,environment,bad,mode)
  return {existing,profile,series,number,prepared}
}

export async function fiscalPreviewPage(ctx,id,errors) {
  const root=rootFor(ctx)
  try {
    const settings=await loadSettings(ctx)
    const model=errors.select(ctx.form,'model',models)
    const environment=errors.select(ctx.form,'environment',environments)
    const reason=issueMissing(settings,model,environment)
    if (reason) errors.conflict(reason)
    const cert=certificateFor(settings,errors,true)
    const {prepared,profile}=await saleDraft(ctx,id,settings,model,environment,cert,errors)
    const note=readFiscalDocument(prepared.signed,{model,environment,issuer:profile.cnpj,key:prepared.key,authorized:false},errors)
    const preview=await fiscalDocumentMarkup(note,{preview:true,logoUrl:ctx.company.logo?root.replace(/\/fiscal$/,'/logo'):null})
    return {status:200,body:await saleFiscalPage(ctx,root,id,errors,'',{preview,submitted:ctx.form})}
  } catch (error) {
    if (![400,409].includes(error.status)) throw error
    const notice=`<p class="fiscal-error" role="alert">${e(error.message)}</p>`
    return {status:error.status,body:await saleFiscalPage(ctx,root,id,errors,notice,{submitted:ctx.form})}
  }
}

async function storedFiscalRow(ctx,id,errors) {
  const row=await one(ctx.db,'SELECT * FROM fiscal_documents WHERE company_id=? AND id=?',ctx.company.id,id)
  if (!row) errors.missing()
  return row
}

export async function fiscalXmlView(ctx,id,errors) {
  const row=await storedFiscalRow(ctx,id,errors)
  const offline=row.emission_type==='9'&&!row.authorized_xml
  const xml=offline?row.signed_xml:row.authorized_xml
  const key=offline?row.sefaz_key:row.access_key
  if (!xml||!key) errors.missing()
  const note=readFiscalDocument(xml,{model:row.model,environment:row.environment,issuer:row.issuer,key,authorized:!offline},errors)
  const revisions=await all(ctx.db,`SELECT authority_code,authority_message FROM fiscal_xml_revisions
    WHERE company_id=? AND document_id=? ORDER BY id DESC LIMIT 10`,ctx.company.id,id)
  return fiscalDocumentPage(ctx,rootFor(ctx),row,note,revisions)
}

export async function checkFiscalService(ctx,errors) {
  const settings=await loadSettings(ctx)
  const model=errors.select(ctx.form,'model',models)
  const environment=errors.select(ctx.form,'environment',environments)
  const uf=settings?.profile.uf
  if (!authorityFor(uf,model,environment)) errors.conflict('Configure a UF do emitente antes de consultar o serviço.')
  const cert=certificateFor(settings,errors)
  const result=await serviceAvailability(ctx,{model,environment,uf,cert})
  return {model,environment,...result,code:result.code||'Sem confirmação'}
}

export async function pdvFiscalStatus(ctx) {
  if (ctx.demo) return {message:'Consulta fiscal disponível no ambiente da empresa.'}
  const settings=await loadSettings(ctx)
  if (!settings?.credentials.pfx) return {message:'Cadastre o e-CNPJ A1 na Central Fiscal para consultar a SEFAZ.'}
  if (!await attempt(ctx.db,'pdv-sefaz:'+ctx.company.id+':'+ctx.user.id,8,60000))
    return {message:'Limite de consultas atingido. Tente novamente em um minuto.'}
  let cert
  try { cert=inspectCompanyCertificate(settings.credentials,settings.profile.cnpj) }
  catch { return {message:'Confira a validade e a senha do certificado A1 na Central Fiscal.'} }
  const uf=settings.profile.uf
  const results=await Promise.all(models.map(async model=>({model,...await serviceAvailability(ctx,{model,environment:'producao',uf,cert})})))
  return {uf,results}
}

export async function checkFiscalRegistration(ctx,errors) {
  const settings=await loadSettings(ctx)
  const uf=settings?.profile.uf, cnpj=settings?.profile.cnpj
  if (!authorityFor(uf,'nfe','producao')?.registry) errors.conflict('A consulta integrada da IE não está disponível para a UF do emitente.')
  const cert=certificateFor(settings,errors)
  if (!await attempt(ctx.db,'sefaz-ie:'+digest(cnpj),6,60000))
    errors.conflict('Muitas consultas cadastrais para este CNPJ. Tente novamente em um minuto.')
  try { return await ctx.sefaz.registry({uf,cnpj,cert}) }
  catch { return {code:'Consulta indisponível',message:'A SEFAZ não retornou os dados cadastrais. Verifique a IE no cadastro estadual.',records:[]} }
}

export async function fiscalDownload(ctx,id,kind,errors) {
  const row=await storedFiscalRow(ctx,id,errors)
  const offline=row.emission_type==='9'&&!row.authorized_xml
  if ((!row.access_key&&!offline)||kind==='danfe'&&row.status==='cancelado'&&!row.authorized_xml) errors.missing()
  const name=names[row.model]+'-'+row.series+'-'+row.number+(kind==='xml'?'.xml':'.pdf')
  const type=kind==='xml'?'application/xml':'application/pdf'
  if (row.sefaz_key) {
    const xml=offline?row.signed_xml:row.authorized_xml
    if (!xml) errors.missing()
    if (kind==='xml') return {blob:xml,name,type}
    try {
      const { DANFCe, DANFe }=await import('node-sped-pdf')
      const render=row.model==='nfce'?DANFCe:DANFe
      const blob=await render({xml,creditos:false,cancelada:row.status==='cancelado',
        logo:ctx.company.logo?Uint8Array.from(ctx.company.logo):null})
      return {blob,name,type}
    } catch { errors.conflict('O DANFE não pôde ser gerado. O XML está disponível para download.') }
  }
  const path=kind==='xml'?row.xml_path:row.danfe_path
  if (!path) errors.missing()
  const settings=await loadSettings(ctx)
  const token=settings?.credentials['token_'+row.environment]
  if (!token) errors.conflict('O token histórico do emissor anterior não está disponível para baixar o arquivo.')
  const blob=await ctx.fiscalProvider.download(row.environment,token,path).catch(()=>errors.conflict('Arquivo fiscal temporariamente indisponível.'))
  return {blob,name,type}
}
