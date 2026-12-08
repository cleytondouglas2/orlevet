import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { all, audit, insertId, one, run, transaction } from './db.js'
import { attempt, digest, hashPassword, hour, token } from './auth.js'
import { maxPixCents, plans, subscriptionColumns, trialDays } from './plans.js'
import { pixServer } from './argus-pay.js'
import { validCpf } from './vaccine-signature.js'

const retryDelay=15000
const cancelledRetryDelay=5*60000
const activePix="status IN ('creating','pending') AND cancelled_at IS NULL"
const pendingPix=(db,id)=>one(db,'SELECT * FROM platform_pix WHERE company_id=? AND '+activePix,id)
const latestGateway=db=>one(db,'SELECT id,endpoint,created_at FROM platform_gateway_credentials ORDER BY id DESC LIMIT 1')

export async function registerCompany(ctx,errors) {
  const {db,user,form,req}=ctx
  const {value,select,emailValue,bad,conflict,limited}=errors
  const code=select(form,'plan',Object.keys(plans))
  const name=value(form,'company',90,true)
  const owner=value(form,'name',90,!user)
  const email=user?user.email:emailValue(form)
  const password=form.get('password')||''
  if (!user&&(password.length<12||password.length>128||password!==form.get('confirmation'))) {
    bad('Use de 12 a 128 caracteres e confirme a mesma senha.')
  }
  if (!await attempt(db,'trial:'+digest(email),5,hour)||
      !await attempt(db,'trial-network:'+digest(req.socket.remoteAddress||''),120,hour)) limited()
  const hashed=user?null:await hashPassword(password)
  const stem=name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9\s-]/g,'').trim()
    .replace(/[\s-]+/g,'-').slice(0,36).replace(/-$/,'')||'empresa'
  const slug=stem+'-'+randomBytes(5).toString('hex')
  return transaction(db,async()=>{
    if (!user&&await one(db,'SELECT id FROM users WHERE email=?',email)) {
      conflict('Use o login para cadastrar uma empresa com uma conta existente.')
    }
    if (user&&await one(db,'SELECT 1 FROM platform_subscriptions WHERE registered_by=?',user.id)) {
      conflict('Sua conta já tem uma empresa cadastrada pelo teste.')
    }
    const now=Date.now()
    const ownerId=user?.id||await insertId(db,'INSERT INTO users(name,email,password) VALUES (?,?,?)',owner,email,hashed)
    const id=await insertId(db,'INSERT INTO companies(name,slug,kind,created_at) VALUES (?,?,?,?)',name,slug,plans[code].kind,now)
    await run(db,'INSERT INTO members VALUES (?,?,?)',id,ownerId,'owner')
    await run(db,'INSERT INTO platform_subscriptions(company_id,registered_by,plan_code,trial_ends_at) VALUES (?,?,?,?)',
      id,ownerId,code,now+trialDays*24*hour)
    await audit(db,id,ownerId,'Teste iniciado',code)
    return {ownerId,slug}
  })
}

export function billingKey(source=process.env.PLATFORM_BILLING_KEY, fallback=process.env.FISCAL_ENCRYPTION_KEY) {
  const value=source||fallback||''
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) return null
  const key=Buffer.from(value,'base64url')
  return createHmac('sha256',key).update('orlevet/subscriptions/pix/v1').digest()
}

function encrypt(key,context,payload) {
  const iv=randomBytes(12)
  const cipher=createCipheriv('aes-256-gcm',key,iv)
  cipher.setAAD(Buffer.from(context))
  const encrypted=Buffer.concat([cipher.update(JSON.stringify(payload),'utf8'),cipher.final()])
  return Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('base64url')
}

function decrypt(key,context,value) {
  const buffer=Buffer.from(value,'base64url')
  const verifier=createDecipheriv('aes-256-gcm',key,buffer.subarray(0,12))
  verifier.setAAD(Buffer.from(context))
  verifier.setAuthTag(buffer.subarray(12,28))
  return JSON.parse(Buffer.concat([verifier.update(buffer.subarray(28)),verifier.final()]))
}

export function gatewayConfiguration(ctx) {
  return latestGateway(ctx.db)
}

export function companyPayment(ctx) {
  return pendingPix(ctx.db,ctx.company.id)
}

export function paymentHistory(ctx,before=null) {
  return all(ctx.db,`SELECT id,plan_code,amount_cents,status,created_at,paid_at,access_until,cancelled_at FROM platform_pix
    WHERE company_id=? AND (status IN ('paid','expired','failed') OR cancelled_at IS NOT NULL)${before?' AND id<?':''}
    ORDER BY id DESC LIMIT 11`,ctx.company.id,...(before?[before]:[]))
}

export async function saveGateway(ctx,{value,bad}) {
  if (!ctx.billingKey) bad('A chave de criptografia da plataforma precisa estar configurada no servidor.')
  const server=pixServer(value(ctx.form,'endpoint',250,true))
  if (!server) bad('Selecione um servidor Pix disponível.')
  const {endpoint}=server
  const key=value(ctx.form,'api_key',240,true)
  const secret=value(ctx.form,'api_secret',240,true)
  if (![key,secret].every(part=>/^[!-~]{8,240}$/.test(part))) bad('Confira a chave e o secret do serviço de pagamento.')
  await transaction(ctx.db,async()=>{
    await run(ctx.db,'INSERT INTO platform_gateway_credentials(endpoint,credentials,created_at) VALUES (?,?,?)',
      endpoint,encrypt(ctx.billingKey,'gateway:'+endpoint,{key,secret}),Date.now())
    await audit(ctx.db,null,ctx.user.id,'Credenciais Pix atualizadas',server.id)
  })
}

export async function savePrice(ctx,{select,value,bad}) {
  const code=select(ctx.form,'plan',Object.keys(plans))
  const amount=value(ctx.form,'price',7,true)
  if (!/^\d{1,3}(?:[,.]\d{1,2})?$/.test(amount)) bad('Informe um valor mensal válido.')
  const [whole,decimal='']=amount.replace(',','.').split('.')
  const cents=Number(whole)*100+Number(decimal.padEnd(2,'0'))
  if (cents<100||cents>maxPixCents) bad('Informe um valor de R$ 1,00 a R$ 100,00 por Pix.')
  await transaction(ctx.db,async()=>{
    await run(ctx.db,'UPDATE platform_plans SET price_cents=? WHERE code=?',cents,code)
    await audit(ctx.db,null,ctx.user.id,'Preço mensal atualizado',code)
  })
}

function validBillingDocument(document) {
  if (document.length===11) return validCpf(document)
  if (!/^\d{14}$/.test(document)||/^(\d)\1+$/.test(document)) return false
  return [12,13].every(length=>{
    const sum=[...document.slice(0,length)].reduce((total,digit,index)=>total+Number(digit)*(2+(length-1-index)%8),0)
    return Number(document[length])===(sum%11<2?0:11-sum%11)
  })
}

async function gatewayFor(ctx,id) {
  const row=await one(ctx.db,'SELECT endpoint,credentials FROM platform_gateway_credentials WHERE id=?',id)
  return {...decrypt(ctx.billingKey,'gateway:'+row.endpoint,row.credentials),endpoint:row.endpoint}
}

function validCharge(response,invoice) {
  return response&&/^mwc_[a-zA-Z0-9_-]{3,120}$/.test(response.id||'')&&response.amount_cents===invoice.amount_cents&&
    (!invoice.provider_id||invoice.provider_id===response.id)&&
    ['creating','pending','paid','expired','failed','unknown','cancelled'].includes(response.status)
}

function chargeDetails(response) {
  const pix=typeof response.pix_copy_paste==='string'&&/^[\x20-\x7E]{10,3000}$/.test(response.pix_copy_paste)?response.pix_copy_paste:null
  const png=typeof response.qr_code_base64==='string'&&
    /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]{12,200000}$/.test(response.qr_code_base64)?response.qr_code_base64:null
  const expiry=typeof response.expires_at==='string'?Date.parse(response.expires_at):NaN
  return {pix,png,expires:Number.isFinite(expiry)?expiry:null}
}

function terminal(status) {
  if (status==='expired') return 'expired'
  if (status==='failed'||status==='cancelled') return 'failed'
  return null
}

export async function createPayment(ctx,{value,bad,conflict}) {
  if (!ctx.billingKey) return 'configuracao'
  const {db,company,user,form}=ctx
  const requested=form.get('plan')
  const operation=form.get('operation')
  if (requested&&!Object.hasOwn(plans,requested)) bad('Selecione um plano disponível.')
  if (operation&&!/^[A-Za-z0-9_-]{43}$/.test(operation)) bad('Reabra a assinatura para gerar o Pix.')
  const task=await transaction(db,async()=>{
    const now=Date.now()
    const previous=operation&&await one(db,'SELECT * FROM platform_pix WHERE request_key=? AND company_id=?',operation,company.id)
    const existing=previous||await pendingPix(db,company.id)
    if (existing) {
      if (existing.cancelled_at) return {result:existing.status==='paid'?'pago_cancelado':'cancelado'}
      if (requested&&existing.plan_code!==requested) {
        conflict('Há um Pix aberto para outro plano. Cancele essa cobrança para escolher outro plano.')
      }
      if (existing.status==='paid') return {result:'pago'}
      if (['expired','failed'].includes(existing.status)) return {result:existing.status}
      if (existing.provider_id||(operation&&!previous)||now-existing.last_attempt_at<retryDelay) return {result:'aguarde'}
      await run(db,'UPDATE platform_pix SET last_attempt_at=? WHERE id=?',now,existing.id)
      return existing
    }
    const gateway=await latestGateway(db)
    if (!gateway) return {result:'configuracao'}
    const subscription=await one(db,`SELECT ${subscriptionColumns} FROM platform_subscriptions s WHERE s.company_id=?`,company.id)
    const code=requested||subscription?.subscription_plan
    if (!code) bad('Escolha um plano antes de gerar o primeiro Pix.')
    const plan=await one(db,'SELECT code,price_cents FROM platform_plans WHERE code=?',code)
    if (form.has('quoted_cents')&&form.get('quoted_cents')!==String(plan.price_cents)) {
      conflict('O preço foi atualizado. Confira o novo valor antes de gerar o Pix.')
    }
    const payerName=value(form,'payer_name',100,true)
    const document=value(form,'payer_document',21,true).replace(/[.\s/\-]/g,'')
    if (payerName.length<3||!validBillingDocument(document)) bad('Informe o nome do pagador e um CPF ou CNPJ válido.')
    if (!subscription) {
      await run(db,'INSERT INTO platform_subscriptions(company_id,plan_code,trial_ends_at) VALUES (?,?,0)',company.id,code)
    }
    if (operation&&await one(db,'SELECT 1 FROM platform_pix WHERE request_key=?',operation)) bad('Reabra a assinatura para gerar o Pix.')
    const requestKey=operation||token()
    const payer=encrypt(ctx.billingKey,'payer:'+requestKey,{payer_name:payerName,payer_document:document})
    const id=await insertId(db,`INSERT INTO platform_pix(company_id,created_by,plan_code,amount_cents,credential_id,request_key,payer,
      status,created_at,last_attempt_at) VALUES (?,?,?,?,?,?,?,'creating',?,?)`,
      company.id,user.id,plan.code,plan.price_cents,gateway.id,requestKey,payer,now,now)
    await audit(db,company.id,user.id,'Cobrança Pix solicitada',id)
    return one(db,'SELECT * FROM platform_pix WHERE id=?',id)
  })
  if (task.result) return task.result
  const result=await callGateway(async()=>ctx.argusGateway.create(await gatewayFor(ctx,task.credential_id),{
    amount_cents:task.amount_cents,description:'Orlevet · '+plans[task.plan_code].name,
    ...decrypt(ctx.billingKey,'payer:'+task.request_key,task.payer)
  },task.request_key))
  if (!validCharge(result,task)) {
    // A retry after an ambiguous submission must retain the key and credentials, even if a later call is rejected.
    const fresh=task.last_attempt_at===task.created_at
    if (fresh&&result?.rejected) {
      await run(db,"UPDATE platform_pix SET status='failed',payer=NULL WHERE id=? AND status='creating' AND last_attempt_at=?",
        task.id,task.last_attempt_at)
      return 'recusado'
    }
    return 'consulta'
  }
  const {pix,png,expires}=chargeDetails(result)
  return transaction(db,async()=>{
    const current=await one(db,'SELECT cancelled_at FROM platform_pix WHERE id=?',task.id)
    await run(db,`UPDATE platform_pix SET provider_id=?,payer=NULL,status=?,pix_code=?,qr_png=?,expires_at=?
      WHERE id=? AND status='creating'`,result.id,terminal(result.status)||'pending',current.cancelled_at?null:pix,
      current.cancelled_at?null:png,expires,task.id)
    return current.cancelled_at?'cancelado':terminal(result.status)||'emitido'
  })
}

async function callGateway(request) {
  try { return await request() }
  catch { return null }
}

function nextMonth(timestamp) {
  // Preserve the billing time in Brasília, clipping dates such as January 31 to the next month's last day.
  const offset=3*hour
  const date=new Date(timestamp-offset)
  const day=date.getUTCDate()
  date.setUTCDate(1)
  date.setUTCMonth(date.getUTCMonth()+1)
  const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate()
  date.setUTCDate(Math.min(day,last))
  return +date+offset
}

function paymentOutcome(invoice) {
  if (invoice.cancelled_at) return invoice.status==='paid'?'pago_cancelado':'cancelado'
  return invoice.status==='paid'?'pago':invoice.status
}

function gatewayStatus(ctx,invoice) {
  return callGateway(async()=>ctx.argusGateway.status(await gatewayFor(ctx,invoice.credential_id),invoice.provider_id))
}

async function recordPaid(ctx,invoice) {
  const {db,company,user}=ctx
  const now=Date.now()
  if (invoice.cancelled_at) {
    await run(db,"UPDATE platform_pix SET status='paid',paid_at=? WHERE id=?",now,invoice.id)
    await audit(db,company.id,user.id,'Pagamento recebido após cancelamento do Pix',invoice.id)
    return 'pago_cancelado'
  }
  const subscription=await one(db,`SELECT ${subscriptionColumns} FROM platform_subscriptions s WHERE s.company_id=?`,company.id)
  const paidUntil=nextMonth(Math.max(now,subscription.trial_ends_at,subscription.paid_until||0))
  await run(db,"UPDATE platform_pix SET status='paid',paid_at=?,access_until=?,pix_code=NULL,qr_png=NULL WHERE id=?",now,paidUntil,invoice.id)
  await run(db,'UPDATE platform_subscriptions SET plan_code=?,paid_until=? WHERE company_id=?',invoice.plan_code,paidUntil,company.id)
  await audit(db,company.id,user.id,'Pix confirmado e acesso prorrogado',invoice.id)
  if (subscription.subscription_plan!==invoice.plan_code) {
    await audit(db,company.id,user.id,'Plano confirmado via Pix',invoice.plan_code)
  }
  return 'pago'
}

export async function cancelPayment(ctx,id) {
  const {db,company,user}=ctx
  const invoice=await one(db,'SELECT * FROM platform_pix WHERE company_id=? AND id=?',company.id,id)
  if (!invoice) return 'cancelamento_indisponivel'
  if (invoice.cancelled_at||!['creating','pending'].includes(invoice.status)) return paymentOutcome(invoice)
  const result=invoice.provider_id&&ctx.billingKey?await gatewayStatus(ctx,invoice):null
  if (invoice.provider_id&&!validCharge(result,invoice)) return 'cancelamento_indisponivel'
  return transaction(db,async()=>{
    const current=await one(db,'SELECT * FROM platform_pix WHERE company_id=? AND id=?',company.id,id)
    if (current.cancelled_at||!['creating','pending'].includes(current.status)) return paymentOutcome(current)
    if (current.provider_id!==invoice.provider_id) return 'cancelamento_indisponivel'
    if (result?.status==='paid') return recordPaid(ctx,current)
    const now=Date.now()
    const status=terminal(result?.status)||current.status
    await run(db,`UPDATE platform_pix SET cancelled_at=?,status=?,pix_code=NULL,qr_png=NULL,payer=NULL WHERE id=?`,now,status,id)
    await audit(db,company.id,user.id,'Pix cancelado na Orlevet',id)
    return 'cancelado'
  })
}

export async function verifyPayment(ctx,id=null,{reconciling=false}={}) {
  if (!ctx.billingKey) return 'configuracao'
  const {db,company}=ctx
  const task=await transaction(db,async()=>{
    const existing=id?await one(db,'SELECT * FROM platform_pix WHERE company_id=? AND id=?',company.id,id):
      await one(db,'SELECT * FROM platform_pix WHERE company_id=? ORDER BY id DESC LIMIT 1',company.id)
    if (!existing) return {result:'aguarde'}
    if (!['creating','pending'].includes(existing.status)||existing.cancelled_at&&!reconciling) {
      return {result:paymentOutcome(existing)}
    }
    const now=Date.now()
    if (!existing.provider_id||now-existing.last_attempt_at<retryDelay) return {result:'aguarde'}
    await run(db,'UPDATE platform_pix SET last_attempt_at=? WHERE id=?',now,existing.id)
    return existing
  })
  if (task.result) return task.result
  const result=await gatewayStatus(ctx,task)
  if (!validCharge(result,task)) return 'consulta'
  return transaction(db,async()=>{
    const current=await one(db,'SELECT * FROM platform_pix WHERE company_id=? AND id=?',company.id,task.id)
    if (current.status!=='pending') return paymentOutcome(current)
    if (result.status==='paid') return recordPaid(ctx,current)
    const closed=terminal(result.status)
    if (closed) {
      await run(db,'UPDATE platform_pix SET status=?,pix_code=NULL,qr_png=NULL WHERE id=?',closed,task.id)
      return paymentOutcome({...current,status:closed})
    }
    if (current.cancelled_at) return 'cancelado'
    const {pix,png,expires}=chargeDetails(result)
    await run(db,`UPDATE platform_pix SET pix_code=COALESCE(?,pix_code),qr_png=COALESCE(?,qr_png),
      expires_at=COALESCE(?,expires_at) WHERE id=?`,pix,png,expires,task.id)
    return (pix&&!task.pix_code)||(png&&!task.qr_png)?'codigo':'aguarde'
  })
}

export async function reconcilePlanPayments(gatewayContext) {
  const {db,billingKey}=gatewayContext
  if (!billingKey) return
  const now=Date.now()
  const invoices=await all(db,`SELECT id,company_id,created_by FROM platform_pix
    WHERE status='pending' AND provider_id IS NOT NULL AND last_attempt_at<=?
    AND (cancelled_at IS NULL OR last_attempt_at<=?) ORDER BY last_attempt_at,id LIMIT 12`,now-retryDelay,now-cancelledRetryDelay)
  const outcomes=await Promise.allSettled(invoices.map(invoice=>verifyPayment({
    ...gatewayContext,company:{id:invoice.company_id},user:{id:invoice.created_by}
  },invoice.id,{reconciling:true})))
  if (outcomes.some(outcome=>outcome.status==='rejected')) console.error('pix_reconciliation_failed')
}

export function startPaymentReconciliation(context) {
  let current
  let stopped=false
  const reconcile=()=>{
    if (!stopped&&!current) {
      current=reconcilePlanPayments(context).catch(error=>console.error('pix_reconciliation_failed',error.code||error.name))
        .finally(()=>{current=null})
    }
  }
  const interval=setInterval(reconcile,60000).unref()
  reconcile()
  return ()=>{
    stopped=true
    clearInterval(interval)
    return current
  }
}
