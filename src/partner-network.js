import { all, audit, insertId, one, run } from './db.js'
import { requireClinicalIdentity } from './auth.js'
import { clinicalModule, retailModule, subscriptionActive, subscriptionColumns } from './plans.js'
import { tutorClient } from './partner-care.js'
import { epoch, localDay } from './partner-finance.js'

const listed=`SELECT c.id,c.name,c.address,p.specialties,p.public_capacity,${subscriptionColumns},
  (SELECT COUNT(*) FROM care_spaces x WHERE x.company_id=c.id AND x.kind='hospital' AND x.active=1
   AND NOT EXISTS (SELECT 1 FROM care_cases b WHERE b.company_id=x.company_id AND b.space_id=x.id AND b.finished_at IS NULL)) AS beds
  FROM companies c JOIN partner_preferences p ON p.company_id=c.id
  LEFT JOIN platform_subscriptions s ON s.company_id=c.id
  WHERE c.id<>? AND p.directory=1 AND EXISTS (SELECT 1 FROM veterinarians v WHERE v.company_id=c.id AND v.enabled=1)`

export async function referralData(ctx) {
  const id=ctx.company.id
  const [directory,referrals,docs,preferences]=await Promise.all([
    all(ctx.db,listed+' ORDER BY c.name LIMIT 100',id),
    all(ctx.db,`SELECT r.*,p.name AS pet,c.name AS source,t.name AS destination FROM partner_referrals r
      JOIN pets p ON p.company_id=r.company_id AND p.id=r.pet_id AND p.client_id=r.client_id
      JOIN companies c ON c.id=r.company_id JOIN companies t ON t.id=r.target_id
      WHERE r.company_id=? OR (r.target_id=? AND r.consent_at IS NOT NULL AND r.status IN ('requested','accepted','declined','completed'))
      ORDER BY r.id DESC LIMIT 100`,id,id),
    all(ctx.db,`SELECT d.id,d.pet_id,d.kind,p.name AS pet FROM clinical_documents d JOIN pets p ON p.company_id=d.company_id
      AND d.pet_id=p.id AND d.client_id=p.client_id WHERE d.company_id=? AND d.status='issued' ORDER BY d.id DESC LIMIT 200`,id),
    one(ctx.db,'SELECT * FROM partner_preferences WHERE company_id=?',id)
  ])
  return {directory:directory.filter(c=>subscriptionActive(c)&&clinicalModule(c)),referrals,docs,preferences}
}

export async function referralPdf(ctx,id,errors) {
  await requireClinicalIdentity(ctx,errors)
  const row=await one(ctx.db,`SELECT d.pdf FROM partner_referrals r JOIN pets p ON p.company_id=r.company_id AND p.id=r.pet_id AND p.client_id=r.client_id
    JOIN clinical_documents d ON d.company_id=r.company_id AND d.id=r.document_id AND d.pet_id=r.pet_id AND d.client_id=r.client_id
    WHERE r.target_id=? AND r.id=? AND r.consent_at IS NOT NULL AND r.status IN ('requested','accepted','completed') AND d.status='issued'`,
    ctx.company.id,id)
  if (!row?.pdf) errors.missing()
  await audit(ctx.db,ctx.company.id,ctx.user.id,'Anexo de encaminhamento consultado',id)
  return row.pdf
}

export async function preferencesAction(ctx,action,errors) {
  const {db,company,user,form}=ctx
  if (company.role!=='owner') errors.forbidden()
  await run(db,'INSERT INTO partner_preferences(company_id,updated_at) VALUES (?,?) ON CONFLICT DO NOTHING',company.id,Date.now())
  if (action==='comparar') {
    await run(db,'UPDATE partner_preferences SET benchmark=?,updated_at=? WHERE company_id=?',Number(form.get('join')==='1'),Date.now(),company.id)
  } else {
    if (!clinicalModule(company)) errors.forbidden()
    const enabled=Number(form.get('join')==='1')
    if (enabled&&!await one(db,'SELECT 1 FROM veterinarians WHERE company_id=? AND enabled=1 LIMIT 1',company.id)) {
      errors.conflict('Cadastre um veterinário ativo na equipe para publicar a empresa na rede.')
    }
    await run(db,'UPDATE partner_preferences SET directory=?,specialties=?,public_capacity=?,updated_at=? WHERE company_id=?',
      enabled,errors.value(form,'specialties',260,Boolean(enabled)),errors.value(form,'capacity',220),Date.now(),company.id)
  }
  await audit(db,company.id,user.id,'Portal parceiro · '+action,company.id)
}

export async function referralAction(ctx,action,errors) {
  const {db,company,user,form}=ctx
  const {numeric,value,missing,forbidden,conflict}=errors
  const now=Date.now(),id=company.id
  if (!clinicalModule(company)) forbidden()
  if (action==='encaminhar') {
    await requireClinicalIdentity(ctx,errors)
    const target=await one(db,listed+' AND c.id=?',id,numeric(form.get('target')))
    if (!target||!subscriptionActive(target)||!clinicalModule(target)) conflict('O destino não está habilitado na rede.')
    const pet=await one(db,`SELECT p.id,p.client_id FROM pets p JOIN client_accounts ca ON ca.company_id=p.company_id AND ca.client_id=p.client_id
      WHERE p.company_id=? AND p.id=?`,id,numeric(form.get('pet')))
    if (!pet) missing()
    const document=form.get('document')?numeric(form.get('document')):null
    if (document&&!await one(db,"SELECT id FROM clinical_documents WHERE company_id=? AND id=? AND pet_id=? AND client_id=? AND status='issued'",
      id,document,pet.id,pet.client_id)) missing()
    const saved=await insertId(db,`INSERT INTO partner_referrals(company_id,target_id,pet_id,client_id,author_id,document_id,specialty,reason,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`,id,target.id,pet.id,pet.client_id,user.id,document,value(form,'specialty',100,true),value(form,'reason',1000,true),now,now)
    await audit(db,id,user.id,'Encaminhamento aguardando autorização do tutor',saved)
    return
  }
  const key=numeric(form.get('id'))
  const request=await one(db,`SELECT r.* FROM partner_referrals r JOIN pets p ON p.company_id=r.company_id AND p.id=r.pet_id AND p.client_id=r.client_id
    WHERE r.id=? AND (r.company_id=? OR r.target_id=?)`,key,id,id)
  if (!request) missing()
  if (company.role==='tutor') {
    const client=await tutorClient(ctx,errors)
    if (id!==request.company_id||client!==request.client_id) missing()
    if (action==='autorizar-rede') {
      if (request.status!=='consent'||form.get('consent')!=='1') conflict('Confirme a autorização para compartilhar o encaminhamento e o anexo indicado.')
      const available=await one(db,listed+' AND c.id=?',id,request.target_id)
      if (!available||!subscriptionActive(available)||!clinicalModule(available)) conflict('O destino está indisponível.')
      await run(db,"UPDATE partner_referrals SET status='requested',consent_at=?,consent_by=?,updated_at=? WHERE id=? AND company_id=?",
        now,user.id,now,key,id)
    } else if (action==='revogar-rede') {
      if (request.status==='revoked') conflict('O compartilhamento já foi retirado.')
      await run(db,"UPDATE partner_referrals SET status='revoked',updated_at=? WHERE id=? AND company_id=?",now,key,id)
    } else forbidden()
  } else {
    await requireClinicalIdentity(ctx,errors)
    if (id!==request.target_id||!request.consent_at) missing()
    const allowed={ 'aceitar-rede':['requested','accepted'],'recusar-rede':['requested','declined'],'concluir-rede':['accepted','completed'] }
    const [before,after]=allowed[action]||[]
    if (request.status!==before) conflict('O encaminhamento já mudou de situação.')
    await run(db,'UPDATE partner_referrals SET status=?,reply=?,updated_at=? WHERE id=? AND target_id=?',
      after,value(form,'reply',850,true),now,key,id)
  }
  await audit(db,id,user.id,'Rede de parceiros · '+action,key)
}

export async function benchmarkData(ctx) {
  const id=ctx.company.id
  const preference=await one(ctx.db,'SELECT benchmark FROM partner_preferences WHERE company_id=?',id)
  if (!preference?.benchmark) return {joined:false}
  const since=localDay(-90)+'T00:00',until=localDay()+'T00:00'
  const rows=await all(ctx.db,`SELECT c.id,${subscriptionColumns},
    COUNT(CASE WHEN a.status IN ('Concluído','Faltou') THEN 1 END) AS volume,
    COUNT(CASE WHEN a.status='Faltou' THEN 1 END) AS missed,
    COUNT(CASE WHEN a.status IN ('Concluído','Faltou') AND a.service NOT IN ('Banho e tosa','Hospedagem') THEN 1 END) AS clinical_volume,
    COUNT(CASE WHEN a.status='Faltou' AND a.service NOT IN ('Banho e tosa','Hospedagem') THEN 1 END) AS clinical_missed,
    COUNT(CASE WHEN a.status IN ('Concluído','Faltou') AND a.service IN ('Banho e tosa','Hospedagem') THEN 1 END) AS retail_volume,
    COUNT(CASE WHEN a.status='Faltou' AND a.service IN ('Banho e tosa','Hospedagem') THEN 1 END) AS retail_missed
    FROM companies c JOIN partner_preferences p ON p.company_id=c.id AND p.benchmark=1
    LEFT JOIN platform_subscriptions s ON s.company_id=c.id
    LEFT JOIN appointments a ON a.company_id=c.id AND a.starts_at>=? AND a.starts_at<?
    WHERE c.kind=? GROUP BY c.id,s.plan_code,s.registered_by,s.trial_ends_at,s.paid_until`,since,until,ctx.company.kind)
  const volumeKey=!clinicalModule(ctx.company)?'retail_volume':!retailModule(ctx.company)?'clinical_volume':'volume'
  const missedKey=volumeKey.replace('volume','missed')
  const own=rows.find(r=>r.id===id)
  const volume=own?.[volumeKey]||0
  const band=n=>n<20?0:n<100?1:n<300?2:3
  const cohort=rows.filter(r=>r.id!==id&&subscriptionActive(r)&&clinicalModule(r)===clinicalModule(ctx.company)&&
    retailModule(r)===retailModule(ctx.company)&&band(volume)===band(r[volumeKey])&&r[volumeKey]>=20)
  if (volume<20||cohort.length<5) return {joined:true,volume,ready:false}
  const snapshots=await additionalMetrics(ctx,[own,...cohort],since,until)
  const median=(values,granularity)=>{
    const sorted=values.sort((a,b)=>a-b), n=sorted.length
    return Math.round((sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/(2*granularity))*granularity
  }
  return {joined:true,ready:true,volume,own:Math.round(100*own[missedKey]/volume),median:median(cohort.map(r=>100*r[missedKey]/r[volumeKey]),5),
    extras:snapshots.map(({name,format,values,granularity})=>({name,format,own:values.get(id),
      others:cohort.map(r=>values.get(r.id)).filter(n=>n!=null),granularity}))
      .filter(item=>item.own!=null&&item.others.length>=5)
      .map(item=>({name:item.name,own:item.format(item.own),median:item.format(median(item.others,item.granularity))}))}
}

async function additionalMetrics(ctx,companies,since,until) {
  const ids=companies.map(company=>company.id)
  const mark=ids.map(()=>'?').join(',')
  const clinical=clinicalModule(ctx.company),retail=retailModule(ctx.company)
  const services=clinical&&retail?'':` AND service ${clinical?'NOT IN':'IN'} ('Banho e tosa','Hospedagem')`
  const begin=epoch(since),end=epoch(until)
  const [customers,beds,inventory]=await Promise.all([
    all(ctx.db,`SELECT company_id,COUNT(*) AS clients,COUNT(CASE WHEN visits>=2 THEN 1 END) AS returned FROM (
      SELECT company_id,booked_client_id,COUNT(*) AS visits FROM appointments WHERE company_id IN (${mark}) AND status='Concluído'
      AND booked_client_id IS NOT NULL AND starts_at>=? AND starts_at<?${services} GROUP BY company_id,booked_client_id
      ) AS visits GROUP BY company_id`,...ids,since,until),
    clinical?all(ctx.db,`SELECT s.company_id,COUNT(DISTINCT s.id) AS beds,COUNT(b.id) AS stays,
      COALESCE(SUM(CASE WHEN b.id IS NULL THEN 0 ELSE
        (CASE WHEN b.finished_at IS NULL OR b.finished_at>? THEN ? ELSE b.finished_at END)-
        (CASE WHEN b.created_at<? THEN ? ELSE b.created_at END) END),0) AS occupied
      FROM care_spaces s LEFT JOIN care_cases b ON b.company_id=s.company_id AND b.space_id=s.id AND b.kind='hospital'
      AND b.created_at<? AND (b.finished_at IS NULL OR b.finished_at>?)
      WHERE s.company_id IN (${mark}) AND s.kind='hospital' AND s.active=1 GROUP BY s.company_id`,end,end,begin,begin,end,begin,...ids):[],
    retail?all(ctx.db,`WITH movement AS (
      SELECT company_id,product_id,SUM(delta) AS delta,SUM(CASE WHEN sale_id IS NOT NULL AND created_at<? AND delta<0 THEN -delta ELSE 0 END) AS sold
      FROM stock_movements WHERE company_id IN (${mark}) AND created_at>=? GROUP BY company_id,product_id
      ) SELECT p.company_id,COUNT(*) AS products,COALESCE(SUM(m.sold),0) AS sold,
      SUM(p.stock+CASE WHEN p.stock-COALESCE(m.delta,0)>0 THEN p.stock-COALESCE(m.delta,0) ELSE 0 END) AS stock_pair
      FROM products p LEFT JOIN movement m ON m.company_id=p.company_id AND m.product_id=p.id
      WHERE p.company_id IN (${mark}) AND p.item_type='goods' GROUP BY p.company_id`,end,...ids,begin,...ids):[]
  ])
  const rate=value=>Math.round(value)+'%'
  return [
    {name:'Tutores com dois ou mais atendimentos',format:rate,granularity:5,
      values:new Map(customers.filter(r=>r.clients>=20).map(r=>[r.company_id,r.returned*100/r.clients]))},
    {name:'Ocupação dos leitos cadastrados',format:rate,granularity:5,
      values:new Map(beds.filter(r=>r.stays>=10).map(r=>[r.company_id,Math.min(100,100*r.occupied/(r.beds*(end-begin)))]))},
    {name:'Giro de mercadorias em unidades',format:value=>value.toFixed(1).replace('.',',')+'×',granularity:.5,
      values:new Map(inventory.filter(r=>r.products>=5&&r.sold>=20&&r.stock_pair>0).map(r=>[r.company_id,2*r.sold/r.stock_pair]))}
  ]
}
