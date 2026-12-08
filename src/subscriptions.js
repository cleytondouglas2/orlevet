import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { all, audit, insertId, one, run, transaction } from './db.js'
import { attempt, digest, hashPassword, hour, token } from './auth.js'
import { maxPixCents, plans, trialDays } from './plans.js'
import { argusEndpoints } from './argus-pay.js'
import { validCpf } from './vaccine-signature.js'

const retryDelay=15000
const activePix="status IN ('creating','pending')"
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

export function paymentHistory(ctx) {
  return all(ctx.db,`SELECT amount_cents,paid_at FROM platform_pix WHERE company_id=? AND status='paid'
    ORDER BY paid_at DESC LIMIT 8`,ctx.company.id)
}

export async function saveGateway(ctx,{select,value,bad}) {
  if (!ctx.billingKey) bad('A chave de criptografia da plataforma precisa estar configurada no servidor.')
  const endpoint=select(ctx.form,'endpoint',argusEndpoints)
  const key=value(ctx.form,'api_key',240,true)
  const secret=value(ctx.form,'api_secret',240,true)
  if (![key,secret].every(part=>/^[!-~]{8,240}$/.test(part))) bad('Confira a chave e o secret fornecidos pela ArgusPay.')
  await transaction(ctx.db,async()=>{
    await run(ctx.db,'INSERT INTO platform_gateway_credentials(endpoint,credentials,created_at) VALUES (?,?,?)',
      endpoint,encrypt(ctx.billingKey,'gateway:'+endpoint,{key,secret}),Date.now())
    await audit(ctx.db,null,ctx.user.id,'Credenciais ArgusPay atualizadas',endpoint)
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

export async function createPayment(ctx,{value,bad}) {
  if (!ctx.billingKey) return 'configuracao'
  const {db,company,user}=ctx
  const task=await transaction(db,async()=>{
    const now=Date.now()
    const existing=await pendingPix(db,company.id)
    if (existing) {
      if (existing.provider_id||now-existing.last_attempt_at<retryDelay) return null
      await run(db,'UPDATE platform_pix SET last_attempt_at=? WHERE id=?',now,existing.id)
      return existing
    }
    const gateway=await latestGateway(db)
    if (!gateway) return null
    const payerName=value(ctx.form,'payer_name',100,true)
    const document=value(ctx.form,'payer_document',21,true).replace(/[.\s/\-]/g,'')
    if (payerName.length<3||!validBillingDocument(document)) bad('Informe o nome do pagador e um CPF ou CNPJ válido.')
    const plan=await one(db,`SELECT s.plan_code,p.price_cents FROM platform_subscriptions s
      JOIN platform_plans p ON p.code=s.plan_code WHERE s.company_id=?`,company.id)
    const requestKey=token()
    const payer=encrypt(ctx.billingKey,'payer:'+requestKey,{payer_name:payerName,payer_document:document})
    const id=await insertId(db,`INSERT INTO platform_pix(company_id,created_by,plan_code,amount_cents,credential_id,request_key,payer,
      status,created_at,last_attempt_at) VALUES (?,?,?,?,?,?,?,'creating',?,?)`,
      company.id,user.id,plan.plan_code,plan.price_cents,gateway.id,requestKey,payer,now,now)
    await audit(db,company.id,user.id,'Cobrança Pix solicitada',id)
    return one(db,'SELECT * FROM platform_pix WHERE id=?',id)
  })
  if (!task) return await latestGateway(db)?'aguarde':'configuracao'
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
  await run(db,`UPDATE platform_pix SET provider_id=?,payer=NULL,status=?,pix_code=?,qr_png=?,expires_at=?
    WHERE id=? AND status='creating'`,result.id,terminal(result.status)||'pending',pix,png,expires,task.id)
  return terminal(result.status)||'emitido'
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

export async function verifyPayment(ctx) {
  if (!ctx.billingKey) return 'configuracao'
  const {db,company,user}=ctx
  const task=await transaction(db,async()=>{
    const existing=await pendingPix(db,company.id)
    if (!existing?.provider_id) return null
    const now=Date.now()
    if (now-existing.last_attempt_at<retryDelay) return null
    await run(db,'UPDATE platform_pix SET last_attempt_at=? WHERE id=?',now,existing.id)
    return existing
  })
  if (!task) {
    const current=await one(db,'SELECT status FROM platform_pix WHERE company_id=? ORDER BY id DESC LIMIT 1',company.id)
    return current?.status==='paid'?'pago':'aguarde'
  }
  const result=await callGateway(async()=>ctx.argusGateway.status(await gatewayFor(ctx,task.credential_id),task.provider_id))
  if (!validCharge(result,task)) return 'consulta'
  return transaction(db,async()=>{
    const current=await one(db,'SELECT status FROM platform_pix WHERE company_id=? AND id=?',company.id,task.id)
    if (current.status==='paid') return 'pago'
    if (current.status!=='pending') return current.status
    if (result.status==='paid') {
      const now=Date.now()
      const subscription=await one(db,'SELECT trial_ends_at,paid_until FROM platform_subscriptions WHERE company_id=?',company.id)
      const paidUntil=nextMonth(Math.max(now,subscription.trial_ends_at,subscription.paid_until||0))
      await run(db,"UPDATE platform_pix SET status='paid',paid_at=?,pix_code=NULL,qr_png=NULL WHERE id=?",now,task.id)
      await run(db,'UPDATE platform_subscriptions SET paid_until=? WHERE company_id=?',paidUntil,company.id)
      await audit(db,company.id,user.id,'Pix confirmado e acesso prorrogado',task.id)
      return 'pago'
    }
    if (terminal(result.status)) {
      await run(db,'UPDATE platform_pix SET status=?,pix_code=NULL,qr_png=NULL WHERE id=?',terminal(result.status),task.id)
      return terminal(result.status)
    }
    const {pix,png,expires}=chargeDetails(result)
    await run(db,`UPDATE platform_pix SET pix_code=COALESCE(?,pix_code),qr_png=COALESCE(?,qr_png),
      expires_at=COALESCE(?,expires_at) WHERE id=?`,pix,png,expires,task.id)
    return (pix&&!task.pix_code)||(png&&!task.qr_png)?'codigo':'aguarde'
  })
}
