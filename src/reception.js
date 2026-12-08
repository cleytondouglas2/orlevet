import { all, one } from './db.js'
import { retailModule } from './plans.js'
import { dayKey, services } from './pages.js'
import { allowsDutyService } from './staff-functions.js'
import { appointmentChip, card, chip, e, empty, icon, link, shell } from './view.js'

export async function receptionPage(ctx) {
  const {company,user,db}=ctx
  const root=ctx.base+'/empresa/'+company.slug
  const today=dayKey()
  const allowed=services.filter(service=>allowsDutyService(company,service))
  const serviceList=allowed.map(()=>'?').join(',')
  const cashier=retailModule(company)
  const [visits,requests,cash]=await Promise.all([
    all(db,`SELECT a.id,a.starts_at,a.status,a.service,a.professional,a.partner_hold_until,p.name AS pet FROM appointments a
      JOIN pets p ON p.company_id=a.company_id AND p.id=a.pet_id WHERE a.company_id=? AND a.starts_at>=? AND a.starts_at<?
      AND a.status IN ('Agendado','Em atendimento') AND a.service IN (${serviceList})
      ORDER BY CASE WHEN a.status='Em atendimento' THEN 0 ELSE 1 END,a.starts_at,a.id LIMIT 15`,company.id,today+'T00:00',today+'T24:00',...allowed),
    one(db,`SELECT COUNT(*) AS total FROM booking_requests WHERE company_id=? AND status='pending' AND service IN (${serviceList})`,company.id,...allowed),
    cashier?one(db,'SELECT id FROM cash_registers WHERE company_id=? AND operator_id=? AND closed_at IS NULL',company.id,user.id):null
  ])
  const entry=(label,sub,symbol,path)=>`<a class="ops-metric ops-violet" href="${root+path}"><span class="ops-stat-icon">${icon(symbol)}</span>
    <div><strong>${e(label)}</strong><span>${e(sub)}</span></div><span class="ops-stat-arrow">${icon('diagonal')}</span></a>`
  const tiles=[
    entry('Chegadas e chamadas','Confirme a chegada e chame a senha','barcode','/mobilidade'),
    entry('Agenda','Agende e atualize os atendimentos','calendar','/agenda'),
    entry('Solicitações',requests.total+' aguardando resposta','clock','/solicitacoes'),
    entry('Pacientes','Cadastro e anamnese inicial','paw','/pacientes'),
    entry('Tutores','Cadastros e contatos','users','/tutores'),
    ...(cashier?[entry('Receber pagamento',cash?'Caixa aberto':'Abra seu caixa para receber','cart',cash?'/pdv':'/pdv/caixa'),
      entry('Meu caixa','Abertura, conferência e fechamento','wallet','/pdv/caixa')]:[])
  ].join('')
  return shell(ctx,'Recepção',`<div class="ops-home"><section class="partner-hero"><div><span>ORLEVET · AMBIENTE DA EQUIPE</span>
    <h1>Recepção</h1><p>${e(user.name.split(/\s+/)[0])}, ${cashier?'acompanhe as chegadas, organize a agenda e receba os pagamentos do seu caixa.':
      'acompanhe as chegadas, organize a agenda e gerencie as solicitações dos tutores.'}</p></div>
    <span class="partner-hero-mark">${icon('calendar')}</span></section>
    <section class="ops-metrics" aria-label="Atalhos da recepção">${tiles}</section>
    <section class="ops-card ops-agenda"><header><div><h2>Fila de hoje</h2><p>Acompanhamento da chegada e do início de atendimento</p></div>
      ${link('Abrir encaixes',root+'/parceiro?aba=agenda','calendar')}</header>
      ${visits.length?`<ul>${visits.map(item=>`<li><span class="ops-appointment-time">${e(item.starts_at.slice(11,16))}</span>
        <span class="ops-stat-icon">${icon('paw')}</span><div class="ops-pet-name"><strong>${e(item.pet)}</strong><small>${e(item.service+' · '+item.professional)}</small></div>
        ${item.partner_hold_until?chip('Reserva de encaixe','amber'):appointmentChip(item.status)}</li>`).join('')}</ul>`:
        empty('calendar','Fila vazia','Os agendamentos de hoje aparecerão aqui.')}</section>
    ${cashier?card('Atendimentos a receber',link('Abrir fila de cobrança',root+'/agenda?cobrancas=1','wallet')):''}</div>`,
  {styles:['/assets/partner.css?v=1']})
}
