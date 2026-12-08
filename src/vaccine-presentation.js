import { all } from './db.js'
import { dateKey, displayDate } from './care.js'
import { e, empty, icon } from './view.js'
import { photoField, photoScript, photoStyle } from './photo-field.js'

export const vaccinationStyles=[photoStyle]
export const vaccinationScripts=[photoScript,'/assets/vaccination-sticker.js']
const fullDate=new Intl.DateTimeFormat('pt-BR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})
export const vaccineDate=day=>day?fullDate.format(new Date(day+'T12:00:00Z')):'Sem data informada'

export function vaccineDoses(ctx,pet,{current=false,photos=false}={}) {
  return all(ctx.db,`SELECT v.id,v.name,v.manufacturer,v.batch,v.applied_on,v.expires_on,v.due_on,v.crmv,
    v.label_image IS NOT NULL AS has_label${photos?',v.label_image':''}, CASE WHEN EXISTS (SELECT 1 FROM preventive_doses later
      WHERE later.company_id=v.company_id AND later.pet_id=v.pet_id AND later.vaccine_key=v.vaccine_key
      ${current?'AND later.client_id=v.client_id':''}
      AND (later.applied_on>v.applied_on OR (later.applied_on=v.applied_on AND later.id>v.id))) THEN 0 ELSE 1 END AS latest
    FROM preventive_doses v WHERE v.company_id=? AND v.pet_id=?${current?' AND v.client_id=?':''}
    ORDER BY v.applied_on DESC,v.id DESC`,ctx.company.id,pet.id,...(current?[pet.client_id]:[]))
}

export function vaccineLabelField(required=false) {
  return photoField('label_photo',`Foto do rótulo da vacina${required?'':' (opcional)'}`,
    'A carteira gera uma etiqueta Orlevet automaticamente. Você também pode anexar a foto do rótulo original.',{required})
}

export function vaccineColor(name) {
  const normalized=name.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase()
  if (/\bv[- ]?10\b/.test(normalized)) return 'coral'
  if (/\bv[- ]?8\b/.test(normalized)) return 'teal'
  if (normalized.includes('raiv')||normalized.includes('rabic')) return 'violet'
  return 'gold'
}

export function vaccineOverview(vaccines) {
  const today=dateKey()
  const due=vaccines.filter(d=>d.latest&&d.due_on).sort((a,b)=>a.due_on.localeCompare(b.due_on))
  const next=due.find(d=>d.due_on>=today)
  const late=due.filter(d=>d.due_on<today).length
  return `<div class="vax-overview" aria-label="Resumo da carteira">
    <div>${icon('shield')}<span>Aplicações registradas</span><strong>${vaccines.length}</strong></div>
    <div>${icon('calendar')}<span>Próximo reforço</span><strong>${next?e(vaccineDate(next.due_on)):'Sem data futura'}</strong>${next?`<small>${e(next.name)}</small>`:''}</div>
    <div class="${late?'vax-overdue':''}">${icon('clock')}<span>Reforços vencidos</span><strong>${late}</strong></div></div>`
}

export function vaccineBlocks(vaccines,{photoPath,labelEditor}={}) {
  if (!vaccines.length) return empty('shield','Nenhuma vacina registrada','As aplicações e os reforços registrados aparecem nesta carteira.')
  const today=dateKey()
  return `<div class="vax-grid">${vaccines.map(d=>{
    const photo=d.has_label&&photoPath?photoPath(d.id):null
    const dueStatus=!d.due_on?'':!d.latest?'histórico':d.due_on<today?'vencido':d.due_on===today?'hoje':'programado'
    const statusLabel=({histórico:'Data registrada na aplicação anterior',vencido:'Reforço vencido',hoje:'Reforço hoje',programado:'Reforço programado'})[dueStatus]
    const photoLabel='Foto do rótulo da vacina '+d.name
    return `<article class="vax-dose vax-${vaccineColor(d.name)}" id="dose-${d.id}">
      <div class="vax-sticker"><div class="vax-sticker-main"><span class="vax-sticker-mark">Orlevet · Etiqueta digital</span>
        <h3 class="vax-sticker-name">${e(d.name)}</h3><p class="vax-sticker-maker">${e(d.manufacturer)}</p></div>
        <dl class="vax-sticker-code"><div><dt>Lote</dt><dd data-sticker-batch>${e(d.batch)}</dd></div>
          <div><dt>Validade da vacina</dt><dd><time data-sticker-expiry datetime="${e(d.expires_on)}">${e(displayDate(d.expires_on))}</time></dd></div></dl></div>
      <dl class="vax-dose-data"><div><dt>Aplicada em</dt><dd><time datetime="${e(d.applied_on)}">${e(displayDate(d.applied_on))}</time></dd></div>
        <div><dt>CRMV da aplicação</dt><dd>${e(d.crmv)}</dd></div></dl>
      <div class="vax-due${dueStatus==='vencido'?' vax-overdue':''}">${icon('calendar')}<div><span>${statusLabel||'Próximo reforço'}</span>
        ${d.due_on?`<time datetime="${e(d.due_on)}">${e(vaccineDate(d.due_on))}</time>`:'<strong>Sem data informada</strong>'}</div></div>
      <div class="vax-sticker-actions"><button type="button" class="button secondary" hidden data-sticker-save>${icon('file')} Baixar etiqueta</button>
      ${photo?`<a class="button secondary" href="${e(photo)}" target="_blank" rel="noopener" aria-label="${e('Abrir '+photoLabel)}">${icon('diagonal')} Foto do rótulo</a>`:''}</div>
      ${labelEditor?labelEditor(d):''}</article>`
  }).join('')}</div>`
}
