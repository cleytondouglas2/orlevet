import { all, audit, insertId, one, run, transaction } from './db.js'
import { careRoot, dateKey, displayTime, once } from './care.js'
import { startForm } from './care-pages.js'
import { clinicalModule, retailModule } from './plans.js'
import { functionJoins, functionLabels, functionOf, isClinicalOperator, staffFunctionColumn } from './staff-functions.js'
import { button, card, chip, e, empty, field, flash, headline, link, shell } from './view.js'

export const automationPath=ctx=>careRoot(ctx)+'/automacoes'
const events={
  fiscal:{title:'Nota fiscal rejeitada',condition:'NF-e ou NFC-e rejeitada ou denegada',filter:retailModule},
  stock:{title:'Estoque abaixo do limite',condition:'Saldo igual ou abaixo do limite da regra',caption:'Saldo máximo para alertar (unidades)',min:0,max:1000000,filter:retailModule},
  medication:{title:'Medicação hospitalar atrasada',condition:'Dose pendente de internação ativa',caption:'Minutos de atraso antes de alertar',min:0,max:1440,filter:clinicalModule},
  agenda:{title:'Atendimento com atraso',condition:'Atendimento agendado para hoje, sem início',caption:'Minutos de atraso antes de alertar',min:1,max:720,filter:()=>true}
}
const definitions=company=>Object.entries(events).filter(([,event])=>event.filter(company))
function canReceive(member,event) {
  if (event==='medication') return ['owner','veterinary'].includes(member.function_code)&&Boolean(member.crmv)
  if (event==='agenda') return ['owner','reception'].includes(member.function_code)
  return member.function_code==='owner'
}
const membersFor=(db,id)=>all(db,`SELECT u.id,u.name,CASE WHEN v.enabled=1 THEN v.crmv END AS crmv,${staffFunctionColumn}
  FROM members m JOIN users u ON u.id=m.user_id ${functionJoins} WHERE m.company_id=? AND m.role IN ('owner','staff') ORDER BY u.name`,id)
const fieldId=id=>'<input type="hidden" name="id" value="'+id+'">'
const hour=3600000
const local=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'})
const rejectionStatuses=['erro_autorizacao','rejeitado','denegado']
const fiscalSource=row=>({id:row.id,key:[row.id,row.digest||row.reference,row.authority_code||row.status].join(':'),text:
  (row.model==='nfce'?'NFC-e':'NF-e')+' '+row.number+' · Série '+row.series+' · '+
  [row.authority_code,row.authority_message].filter(Boolean).join(' · ').slice(0,850)})

async function enqueueTasks(db,company,rule,sources,now) {
  let created=0
  for (const source of sources) {
    const changes=await run(db,`INSERT INTO operation_tasks(company_id,rule_id,assignee_id,source_key,source_id,evidence,created_at,due_at)
      SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (
        SELECT 1 FROM operation_tasks WHERE company_id=? AND rule_id=? AND source_id=? AND closed_at IS NULL
      ) ON CONFLICT DO NOTHING`,company,rule.id,rule.assignee_id,source.key,source.id,source.text,now,now+rule.deadline_hours*hour,
    company,rule.id,source.id)
    created+=changes.changes
  }
  return created
}

export async function queueFiscalRejection(ctx,row,change,now) {
  if (row.environment!=='producao'||!rejectionStatuses.includes(change.status)) return
  const {db,company:{id}}=ctx
  const rules=await all(db,`SELECT r.* FROM operation_rules r JOIN members m ON m.company_id=r.company_id AND m.user_id=r.assignee_id
    WHERE r.company_id=? AND r.event='fiscal' AND r.active=1 AND m.role='owner' ORDER BY r.id LIMIT 40`,id)
  const source=fiscalSource({...row,status:change.status,authority_code:change.code,authority_message:change.message})
  for (const rule of rules) await enqueueTasks(db,id,rule,[source],now)
}

async function sources(db,company,rule,now) {
  const since=Math.max(rule.created_at,now-14*24*hour)
  if (rule.event==='fiscal') {
    const rows=await all(db,`SELECT id,model,number,series,authority_code,authority_message,updated_at,digest,reference,status FROM fiscal_documents
      WHERE company_id=? AND environment='producao' AND status IN ('erro_autorizacao','rejeitado','denegado') AND updated_at>=?
      ORDER BY updated_at DESC,id DESC LIMIT 80`,company,since)
    return rows.map(fiscalSource)
  }
  if (rule.event==='stock') {
    const rows=await all(db,`SELECT p.id,p.name,p.sku,p.stock,
      COALESCE((SELECT MAX(m.id) FROM stock_movements m WHERE m.company_id=p.company_id AND m.product_id=p.id),0) AS movement
      FROM products p WHERE p.company_id=? AND p.item_type='goods' AND p.stock<=? ORDER BY p.stock,p.id LIMIT 150`,company,rule.threshold)
    return rows.map(row=>({id:row.id,key:row.id+':'+row.movement+':'+row.stock,text:row.name+' · SKU '+row.sku+
      ' · Saldo '+row.stock+' · Limite '+rule.threshold}))
  }
  if (rule.event==='agenda') {
    const latest=local.format(new Date(now-rule.threshold*60000)).replace(' ','T')
    const rows=await all(db,`SELECT a.id,a.starts_at,a.professional,a.service,p.name AS pet FROM appointments a
      JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id WHERE a.company_id=? AND a.status='Agendado'
      AND a.partner_hold_until IS NULL AND a.starts_at>=? AND a.starts_at<=? ORDER BY a.starts_at LIMIT 100`,company,dateKey(new Date(now))+'T00:00',latest)
    return rows.map(row=>({id:row.id,key:row.id+':'+row.starts_at,text:row.pet+' · '+row.service+' · '+row.professional+' · Horário '+row.starts_at.slice(11)}))
  }
  const rows=await all(db,`SELECT s.id,s.scheduled_at,m.name,m.dose,p.name AS pet FROM medication_slots s
    JOIN medication_plans m ON m.company_id=s.company_id AND m.id=s.plan_id
    JOIN care_cases b ON b.company_id=m.company_id AND b.id=m.hospital_id AND b.finished_at IS NULL
    JOIN pets p ON p.company_id=m.company_id AND p.id=m.pet_id
    LEFT JOIN medication_outcomes o ON o.company_id=s.company_id AND o.slot_id=s.id
    WHERE s.company_id=? AND s.scheduled_at<=? AND o.slot_id IS NULL AND m.stopped_at IS NULL
    ORDER BY s.scheduled_at DESC,s.id LIMIT 100`,company,now-rule.threshold*60000)
  return rows.map(row=>({id:row.id,key:String(row.id),text:row.pet+' · '+row.name+' · '+row.dose+' · Prevista '+displayTime(row.scheduled_at)}))
}

export async function scanOperationRules(db,company,now=Date.now()) {
  const active=await all(db,'SELECT * FROM operation_rules WHERE company_id=? AND active=1 ORDER BY id LIMIT 40',company.id)
  if (!active.length) return 0
  const members=await membersFor(db,company.id)
  let created=0
  for (const rule of active) {
    const member=members.find(item=>item.id===rule.assignee_id)
    if (!member||!canReceive(member,rule.event)||!events[rule.event].filter(company)) continue
    const matches=await sources(db,company.id,rule,now)
    if (!matches.length) continue
    await transaction(db,async()=>{
      const current=await one(db,'SELECT active FROM operation_rules WHERE company_id=? AND id=?',company.id,rule.id)
      if (!current?.active) return
      const targets=(await membersFor(db,company.id)).find(item=>item.id===rule.assignee_id)
      if (!targets||!canReceive(targets,rule.event)) return
      if (!events[rule.event].filter(company)) return
      created+=await enqueueTasks(db,company.id,rule,matches,now)
    })
  }
  return created
}

async function taskView(ctx,row) {
  const root=careRoot(ctx)
  let href, label
  if (row.event==='fiscal') {
    const document=await one(ctx.db,'SELECT cart_id FROM fiscal_documents WHERE company_id=? AND id=?',ctx.company.id,row.source_id)
    href=document?root+'/fiscal/venda/'+document.cart_id:root+'/fiscal?aba=documentos&situacao=rejeitadas'
    label='Abrir retorno fiscal'
  }
  if (row.event==='stock') { href=root+'/estoque?editar='+row.source_id;label='Abrir estoque' }
  if (row.event==='medication') {
    const slot=await one(ctx.db,`SELECT m.pet_id,m.hospital_id FROM medication_slots s JOIN medication_plans m ON m.company_id=s.company_id AND m.id=s.plan_id
      WHERE s.company_id=? AND s.id=?`,ctx.company.id,row.source_id)
    if (slot) {href=root+'/veterinaria/paciente/'+slot.pet_id+'?internacao='+slot.hospital_id+'&aba=medicacoes';label='Abrir medicações'}
  }
  if (row.event==='agenda') {
    const item=await one(ctx.db,'SELECT starts_at FROM appointments WHERE company_id=? AND id=?',ctx.company.id,row.source_id)
    if (item) {href=root+'/agenda?dia='+item.starts_at.slice(0,10);label='Abrir agenda'}
  }
  return `<article class="workflow-task"><header><div><h3>${e(events[row.event].title)}</h3><small>${e(row.assignee)} · Prazo ${e(displayTime(row.due_at))}</small></div>
    ${chip(row.closed_at?'Concluída':row.due_at<Date.now()?'Atrasada':'Pendente',row.closed_at?'green':row.due_at<Date.now()?'rose':'amber')}</header>
    <p>${e(row.evidence)}</p>${href?link(label,href,'arrow'):''}
    ${row.closed_at?`<p><strong>Resultado</strong><br>${e(row.result)}<br><small>${e(row.closer)} · ${e(displayTime(row.closed_at))}</small></p>`:
      `<details><summary>Concluir tarefa</summary>${startForm(ctx,automationPath(ctx)+'/concluir',fieldId(row.id)+
        field('Resultado da ação','result',{required:true,max:600,multiline:true})+button('Registrar conclusão','check'))}</details>`}</article>`
}

export async function automationRoute(ctx,action,errors) {
  const {db,company,user,form}=ctx
  const duty=functionOf(company), owner=duty==='owner'
  if (!owner&&duty!=='reception'&&!isClinicalOperator(company)) errors.forbidden()
  const root=automationPath(ctx)
  const allowed=definitions(company)
  if (action) {
    if (action==='atualizar') {
      if (!owner) errors.forbidden()
      await scanOperationRules(db,company)
      return {redirect:root+'?salvo'}
    }
    await transaction(db,async()=>{
      if (!await once(ctx,errors)) return
      const now=Date.now()
      if (action==='criar') {
        if (!owner) errors.forbidden()
        const event=errors.select(form,'event',allowed.map(([key])=>key))
        const config=events[event]
        const member=(await membersFor(db,company.id)).find(item=>item.id===errors.numeric(form.get('assignee')))
        if (!member||!canReceive(member,event)) errors.bad('Escolha alguém com acesso ao módulo que gerou o evento.')
        const number=(key,min,max)=>{
          const value=errors.value(form,key,7,true)
          if (!/^\d+$/.test(value)||Number(value)<min||Number(value)>max) errors.bad('Confira o prazo e o limite da regra.')
          return Number(value)
        }
        const hours=number('deadline',1,168)
        const threshold=config.min===undefined?0:number('threshold',config.min,config.max)
        const count=await one(db,'SELECT COUNT(*) AS total FROM operation_rules WHERE company_id=? AND active=1',company.id)
        if (count.total>=40) errors.conflict('Desative uma regra antes de adicionar outra.')
        if (await one(db,'SELECT 1 FROM operation_rules WHERE company_id=? AND event=? AND assignee_id=? AND threshold=? AND active=1',
          company.id,event,member.id,threshold)) errors.conflict('Já existe uma regra ativa com esse gatilho, limite e responsável.')
        const id=await insertId(db,`INSERT INTO operation_rules(company_id,event,assignee_id,deadline_hours,threshold,authored_by,created_at)
          VALUES (?,?,?,?,?,?,?)`,company.id,event,member.id,hours,threshold,user.id,now)
        await audit(db,company.id,user.id,'Regra de automação criada',id)
        return
      }
      const target=errors.numeric(form.get('id'))
      if (action==='desativar') {
        if (!owner) errors.forbidden()
        if (!(await run(db,'UPDATE operation_rules SET active=0 WHERE company_id=? AND id=? AND active=1',company.id,target)).changes) errors.missing()
        await audit(db,company.id,user.id,'Regra de automação desativada',target)
        return
      }
      const item=await one(db,`SELECT t.assignee_id,r.event FROM operation_tasks t JOIN operation_rules r ON r.company_id=t.company_id AND r.id=t.rule_id
        WHERE t.company_id=? AND t.id=? AND t.closed_at IS NULL`,company.id,target)
      if (!item) errors.missing()
      if (!(owner||item.assignee_id===user.id&&canReceive({function_code:duty,crmv:company.crmv},item.event))||
        item.event==='medication'&&!isClinicalOperator(company)||!events[item.event].filter(company)) errors.forbidden()
      await run(db,'UPDATE operation_tasks SET closed_at=?,closed_by=?,result=? WHERE company_id=? AND id=?',
        now,user.id,errors.value(form,'result',600,true),company.id,target)
      await audit(db,company.id,user.id,'Tarefa de automação concluída',target)
    })
    if (action==='criar') await scanOperationRules(db,company)
    return {redirect:root+'?salvo'}
  }
  const access=allowed.map(([key])=>key).filter(event=>(event!=='medication'||isClinicalOperator(company))&&
    (owner||canReceive({function_code:duty,crmv:company.crmv},event)))
  const rows=access.length?await all(db,`SELECT t.*,r.event,u.name AS assignee,v.name AS closer FROM operation_tasks t
    JOIN operation_rules r ON r.company_id=t.company_id AND r.id=t.rule_id JOIN users u ON u.id=t.assignee_id
    LEFT JOIN users v ON v.id=t.closed_by WHERE t.company_id=? AND t.assignee_id${owner?' IS NOT NULL':'=?'}
    AND r.event IN (${access.map(()=>'?').join(',')}) ORDER BY CASE WHEN t.closed_at IS NULL THEN 0 ELSE 1 END,t.due_at,t.id DESC LIMIT 120`,
  company.id,...(owner?[]:[user.id]),...access):[]
  const rules=owner?await all(db,`SELECT r.*,u.name FROM operation_rules r JOIN users u ON u.id=r.assignee_id
    WHERE r.company_id=? ORDER BY r.active DESC,r.id DESC LIMIT 70`,company.id):[]
  const choices=owner?await membersFor(db,company.id):[]
  const builder=owner?card('Nova regra',`<div class="workflow-option-grid">${allowed.map(([key,config])=>{
    const recipients=choices.filter(item=>canReceive(item,key))
    return startForm(ctx,root+'/criar',`<strong>${e(config.title)}</strong><p class="workflow-hint">${e(config.condition)}</p>
      <input type="hidden" name="event" value="${key}">`+
      (recipients.length?field('Responsável','assignee',{choices:recipients.map(item=>[item.id,item.name+' · '+functionLabels[item.function_code]]),required:true})+
      (config.caption?field(config.caption,'threshold',{required:true,value:key==='stock'?5:15,max:7,inputmode:'numeric'}):'')+
      field('Prazo de atendimento em horas','deadline',{required:true,max:3,inputmode:'numeric',value:4})+
      button('Criar regra','plus'):'<p>Cadastre um profissional habilitado para receber esta tarefa.</p>'))
  }).join('')}</div>`)+card('Regras cadastradas',rules.map(row=>`<article class="workflow-task"><strong>${e(events[row.event].title)}</strong>
    <p>${e(row.name)} · ${row.deadline_hours} h de prazo ${chip(row.active?'Ativa':'Desativada',row.active?'green':'gray')}</p>
    ${row.active?startForm(ctx,root+'/desativar',fieldId(row.id)+button('Desativar','x')):''}</article>`).join('')||'<p>Nenhuma regra criada.</p>'):''
  const tasks=await Promise.all(rows.map(row=>taskView(ctx,row)))
  return {html:shell(ctx,'Automações e tarefas',headline('Automações e tarefas','Atribua exceções da operação a quem pode resolver e acompanhe o resultado.',
    owner?startForm(ctx,root+'/atualizar',button('Verificar eventos agora','activity')):'')+
    flash(ctx.url.searchParams.has('salvo')?'Central atualizada.':'')+card(owner?'Fila da empresa':'Minhas tarefas',
    tasks.join('')||empty('activity','Nenhuma tarefa nesta fila','As regras ativas encaminham os eventos para o responsável.'))+builder,{styles:['/assets/workflows.css?v=1']})}
}
