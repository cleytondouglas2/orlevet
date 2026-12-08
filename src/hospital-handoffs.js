import { all, audit, insertId, one, run, transaction } from './db.js'
import { requireClinicalIdentity } from './auth.js'
import { careRoot, displayTime, once } from './care.js'
import { startForm } from './care-pages.js'
import { doseQuery, routes } from './veterinary.js'
import { button, card, chip, e, empty, field, flash, headline, link, shell } from './view.js'

export const handoffsPath=ctx=>careRoot(ctx)+'/veterinaria/plantao'
const windowMs=12*3600000

async function snapshotFor(ctx,stay,now) {
  const {db,company:{id}}=ctx
  const doseScope=' WHERE p.company_id=? AND p.hospital_id=?'
  const [latest,last,pending,counts,vitals,notes,exams,alerts]=await Promise.all([
    one(db,doseQuery+doseScope+" AND o.outcome='given' ORDER BY o.occurred_at DESC LIMIT 1",id,stay.id),
    all(db,doseQuery+doseScope+" AND o.outcome IS NOT NULL AND o.occurred_at>=? ORDER BY o.occurred_at DESC LIMIT 12",id,stay.id,now-windowMs),
    all(db,doseQuery+doseScope+" AND p.stopped_at IS NULL AND o.slot_id IS NULL AND s.scheduled_at<=? ORDER BY s.scheduled_at,s.id LIMIT 20",id,stay.id,now+windowMs),
    one(db,`SELECT COUNT(CASE WHEN s.scheduled_at<? THEN 1 END) AS overdue,COUNT(CASE WHEN s.scheduled_at>=? THEN 1 END) AS upcoming
      FROM medication_slots s JOIN medication_plans m ON m.company_id=s.company_id AND m.id=s.plan_id
      LEFT JOIN medication_outcomes o ON o.company_id=s.company_id AND o.slot_id=s.id
      WHERE s.company_id=? AND m.hospital_id=? AND m.stopped_at IS NULL AND o.slot_id IS NULL AND s.scheduled_at<=?`,now,now,id,stay.id,now+windowMs),
    one(db,`SELECT observed_at,temp_tenths,heart_rate,respiratory_rate,systolic,diastolic,oxygen_pct,pain_score,weight_grams,notes FROM clinical_observations
      WHERE company_id=? AND hospital_id=? ORDER BY observed_at DESC,id DESC LIMIT 1`,id,stay.id),
    all(db,`SELECT x.internal_note,x.created_at,u.name AS author FROM care_events x JOIN users u ON u.id=x.author_id
      WHERE x.company_id=? AND x.case_id=? AND x.internal_note<>'' AND x.created_at>=? ORDER BY x.id DESC LIMIT 5`,id,stay.id,now-windowMs),
    all(db,"SELECT id,title FROM care_cases WHERE company_id=? AND pet_id=? AND kind='lab' AND finished_at IS NULL ORDER BY id DESC LIMIT 12",id,stay.pet_id),
    all(db,"SELECT title FROM clinical_flags WHERE company_id=? AND pet_id=? AND resolved_at IS NULL ORDER BY id DESC LIMIT 12",id,stay.pet_id)
  ])
  const dose=item=>({name:item.name,dose:item.dose,time:item.occurred_at||item.scheduled_at,
    route:routes[item.administration_route]||item.administration_route,outcome:item.outcome,notes:item.notes})
  return {latest:latest?dose(latest):null,last:last.map(dose),pending:pending.map(dose),counts,vitals,notes,exams,alerts,at:now}
}

const list=(rows,render,fallback)=>rows.length?'<ul class="workflow-timeline">'+rows.map(item=>'<li>'+render(item)+'</li>').join('')+'</ul>':'<p class="workflow-hint">'+fallback+'</p>'
function snapshotMarkup(ctx,stay,data) {
  const base=careRoot(ctx), patient=base+'/veterinaria/paciente/'+stay.pet_id+'?internacao='+stay.id
  const vitals=data.vitals
  const readings=vitals?[vitals.temp_tenths!=null?String(vitals.temp_tenths/10).replace('.',',')+' °C':'',
    vitals.heart_rate!=null?'FC '+vitals.heart_rate+' bpm':'',vitals.respiratory_rate!=null?'FR '+vitals.respiratory_rate+' irpm':'',
    vitals.systolic!=null?'PA '+vitals.systolic+'/'+vitals.diastolic+' mmHg':'',
    vitals.oxygen_pct!=null?'SpO₂ '+vitals.oxygen_pct+'%':'',vitals.pain_score!=null?'Dor '+vitals.pain_score+'/10':'',
    vitals.weight_grams!=null?String(vitals.weight_grams/1000).replace('.',',')+' kg':''].filter(Boolean):[]
  return `<div class="workflow-status"><span>${chip(data.counts.overdue+' atrasada(s)',data.counts.overdue?'rose':'gray')}</span>
  <span>${chip(data.counts.upcoming+' nas próximas 12 h','violet')}</span></div>
  <div class="workflow-columns">
    <section><h4>Última dose administrada</h4>${data.latest?`<p><strong>${e(data.latest.name)} · ${e(data.latest.dose)}</strong> · ${e(displayTime(data.latest.time))}</p>`:
      '<p class="workflow-hint">Sem administração registrada nesta internação.</p>'}
    <h4>Medicações registradas nas últimas 12 h</h4>
    ${list(data.last,item=>`<strong>${e(item.name)} · ${e(item.dose)}</strong> · ${e(displayTime(item.time))} · ${item.outcome==='given'?'Administrada':'Omitida'}${item.notes?' · '+e(item.notes):''}`,'Sem administração ou omissão registrada nesse período.')}
    <h4>Doses pendentes</h4>${list(data.pending,item=>`<strong>${e(item.name)} · ${e(item.dose)}</strong> · ${e(item.route)} · ${e(displayTime(item.time))}`,'Sem doses pendentes nessa janela.')}
    ${data.counts.overdue+data.counts.upcoming>data.pending.length?'<p class="workflow-hint">Exibindo as 20 primeiras doses. Confira a fila completa.</p>':''}
    ${link('Abrir medicações do paciente',patient+'&aba=medicacoes','clock')}</section>
    <section><h4>Última aferição da internação</h4>${vitals?`<p><strong>${e(displayTime(vitals.observed_at))}</strong> · ${e(readings.join(' · '))}${vitals.notes?'<br>'+e(vitals.notes):''}</p>`:'<p class="workflow-hint">Ainda não há aferição registrada.</p>'}
    <h4>Observações do plantão</h4>${list(data.notes,item=>`<small>${e(displayTime(item.created_at))} · ${e(item.author)}</small>${e(item.internal_note)}`,'Sem observações internas nas últimas 12 h.')}
    <h4>Exames em aberto</h4>${list(data.exams,item=>`<a class="text-link" href="${base}/cuidados/atendimento/${item.id}">${e(item.title)}</a>`,'Sem exames em aberto registrados.')}
    <h4>Alertas ativos</h4>${list(data.alerts,item=>e(item.title),'Sem alertas clínicos ativos registrados.')}
    ${link('Abrir ficha da internação',patient+'&aba=evolucao','file')}</section>
  </div>`
}

export async function handoffRoute(ctx,caseId,action,errors) {
  await requireClinicalIdentity(ctx,errors)
  const {db,company,user,form}=ctx
  const base=handoffsPath(ctx)
  let stay
  if (caseId) {
    stay=await one(db,`SELECT b.*,p.name AS pet,s.name AS bed FROM care_cases b JOIN pets p ON p.company_id=b.company_id AND p.id=b.pet_id
      JOIN care_spaces s ON s.company_id=b.company_id AND s.id=b.space_id WHERE b.company_id=? AND b.id=? AND b.kind='hospital'`,company.id,caseId)
    if (!stay) errors.missing()
  }
  if (action) {
    return transaction(db,async()=>{
      await requireClinicalIdentity(ctx,errors)
      if (!await once(ctx,errors)) return {redirect:base+'/'+caseId+'?salvo'}
      const now=Date.now()
      if (action==='registrar') {
        if (!await one(db,"SELECT 1 FROM care_cases WHERE company_id=? AND id=? AND kind='hospital' AND finished_at IS NULL",company.id,caseId))
          errors.conflict('A internação foi encerrada.')
        const note=errors.value(form,'note',1600,true)
        const snapshot=await snapshotFor(ctx,stay,now)
        const saved=await insertId(db,`INSERT INTO hospital_handoffs(company_id,case_id,author_id,crmv,note,snapshot,created_at)
          VALUES (?,?,?,?,?,?,?)`,company.id,caseId,user.id,company.crmv,note,JSON.stringify(snapshot),now)
        await audit(db,company.id,user.id,'Passagem de plantão registrada',saved)
      } else {
        const target=errors.numeric(form.get('handoff'))
        const latest=await one(db,'SELECT id FROM hospital_handoffs WHERE company_id=? AND case_id=? ORDER BY id DESC LIMIT 1',company.id,caseId)
        if (latest?.id!==target) errors.conflict('Já existe uma passagem mais recente. Confira o registro atualizado.')
        const updated=await run(db,`UPDATE hospital_handoffs SET acknowledged_at=?,acknowledged_by=? WHERE company_id=? AND case_id=?
          AND id=? AND author_id<>? AND acknowledged_at IS NULL`,now,user.id,company.id,caseId,target,user.id)
        if (!updated.changes) errors.conflict('A leitura só pode ser confirmada uma vez, por outro veterinário.')
        await audit(db,company.id,user.id,'Leitura da passagem de plantão confirmada',target)
      }
      return {redirect:base+'/'+caseId+'?salvo'}
    })
  }
  const opts={styles:['/assets/workflows.css?v=1'],clinicalSection:'internacoes'}
  if (!stay) {
    const rows=await all(db,`SELECT b.id,p.name AS pet,s.name AS bed,h.acknowledged_at,h.id AS handoff
      FROM care_cases b JOIN pets p ON p.company_id=b.company_id AND p.id=b.pet_id JOIN care_spaces s ON s.company_id=b.company_id AND s.id=b.space_id
      LEFT JOIN hospital_handoffs h ON h.company_id=b.company_id AND h.id=(SELECT MAX(hh.id) FROM hospital_handoffs hh WHERE hh.company_id=b.company_id AND hh.case_id=b.id)
      WHERE b.company_id=? AND b.kind='hospital' AND b.finished_at IS NULL ORDER BY s.name,p.name LIMIT 150`,company.id)
    return {html:shell(ctx,'Passagem de plantão',headline('Passagem de plantão','Confira as pendências e compartilhe o registro com o próximo veterinário.',
      link('Voltar às internações',careRoot(ctx)+'/veterinaria?aba=internacoes','activity'))+
      (rows.length?'<div class="workflow-option-grid">'+rows.map(item=>card(item.pet,`<p>${e(item.bed)}</p>
      ${chip(item.acknowledged_at?'Leitura confirmada':item.handoff?'Aguardando leitura':'Sem registro',item.acknowledged_at?'green':'amber')}
      <p>${link('Abrir plantão',base+'/'+item.id,'arrow')}</p>`)).join('')+'</div>':empty('activity','Nenhuma internação ativa','Os pacientes internados aparecem aqui.')),opts)}
  }
  const now=Date.now()
  const previous=await all(db,`SELECT h.*,u.name AS author,v.name AS reader FROM hospital_handoffs h JOIN users u ON u.id=h.author_id
    LEFT JOIN users v ON v.id=h.acknowledged_by WHERE h.company_id=? AND h.case_id=? ORDER BY h.id DESC LIMIT 12`,company.id,caseId)
  const recent=previous.map((item,i)=>`<details class="workflow-summary"${i?'':' open'}><summary>${e(displayTime(item.created_at))} · ${e(item.author)} · CRMV ${e(item.crmv)}</summary>
    <p>${e(item.note)}</p>${item.acknowledged_at?chip('Lido por '+item.reader+' · '+displayTime(item.acknowledged_at),'green'):
      i===0&&item.author_id!==user.id?startForm(ctx,base+'/'+caseId+'/confirmar',`<input type="hidden" name="handoff" value="${item.id}">`+button('Confirmar leitura','check')):chip('Aguardando leitura','amber')}
    ${snapshotMarkup(ctx,stay,JSON.parse(item.snapshot))}</details>`).join('')
  const live=stay.finished_at?'':card('Dados atuais',snapshotMarkup(ctx,stay,await snapshotFor(ctx,stay,now))+
    startForm(ctx,base+'/'+caseId+'/registrar',field('Orientações para o próximo plantão','note',{required:true,max:1600,multiline:true})+button('Registrar passagem','check')))
  return {html:shell(ctx,'Plantão de '+stay.pet,headline('Plantão de '+stay.pet,stay.bed+' · '+stay.title,link('Voltar ao plantão',base,'chevron'))+
    flash(ctx.url.searchParams.has('salvo')?'Plantão atualizado.':'')+live+card('Histórico de passagens',recent||'<p class="workflow-hint">Nenhuma passagem registrada.</p>'),opts)}
}
