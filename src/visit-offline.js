import { digest } from './auth.js'
import { all, transaction } from './db.js'
import { careAction, getCase, nextSteps, once, stepName } from './care.js'
import { hasReception, retailCase, staffArrive, visitQueue } from './connected-visits.js'
import { allowsCareKind } from './staff-functions.js'

export const offlineIdentity=ctx=>digest('offline-v1:'+ctx.company.id+':'+ctx.user.id)
export async function offlineSnapshot(ctx) {
  const {db,company}=ctx
  const [live,cases]=await Promise.all([
    hasReception(ctx)?visitQueue(ctx):{visits:[]},
    all(db,`SELECT c.*,p.name AS pet FROM care_cases c JOIN pets p ON p.company_id=c.company_id AND p.id=c.pet_id
      WHERE c.company_id=? AND c.finished_at IS NULL AND c.kind IN ('grooming','boarding') ORDER BY c.id DESC LIMIT 80`,company.id)
  ])
  return {identity:offlineIdentity(ctx),csrf:ctx.user.csrf,updated:Date.now(),
    cases:cases.filter(c=>allowsCareKind(company,c.kind)).map(c=>({id:c.id,label:c.pet+' · '+(c.kind==='grooming'?'Banho e tosa':'Hotel e creche'),
      stage:c.stage,state:stepName(c),next:nextSteps(c).filter(step=>!(c.kind==='grooming'&&step===6||c.kind==='boarding'&&step===2))
        .map(step=>[step,stepName(c,step)])})),
    appointments:live.visits.map(a=>({id:a.id,label:a.pet+' · '+a.service+' · '+a.starts_at.slice(11),
      state:a.arrived_at?'Chegada confirmada':a.status,arrive:!a.arrived_at&&a.status==='Agendado'}))}
}
export async function syncOffline(ctx,errors) {
  const {form}=ctx
  if (form.get('identity')!==offlineIdentity(ctx)) errors.forbidden()
  const action=errors.select(form,'type',['arrive','stage'])
  const target=errors.numeric(form.get('id'))
  if (action==='arrive') {
    await transaction(ctx.db,async()=>{
      if (await once(ctx,errors)) await staffArrive(ctx,target,errors)
    })
    return {saved:true}
  }
  const row=await getCase(ctx,target,errors)
  if (!retailCase(row.kind)) errors.forbidden()
  if (!/^\d$/.test(form.get('expected_stage')||'')) errors.bad('Confira a etapa-base em que a operação foi registrada.')
  const stage=form.get('stage')
  if (row.kind==='grooming'&&stage==='6'||row.kind==='boarding'&&stage==='2') errors.forbidden()
  form.delete('internal_note')
  form.delete('shared_note')
  await careAction(ctx,'advance',target,errors)
  return {saved:true}
}
