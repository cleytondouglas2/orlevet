import { all } from './db.js'
import { button, card, chip, csrf, dataTable, e, empty, field, headline, link, shell } from './view.js'
import { contextSearch } from './veterinary.js'
import { visitAssets, voiceControl } from './visit-pages.js'

const formatted = value => new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'}).format(value)
export const clinicalFields = [
  ['complaint','Queixa principal'], ['history','Anamnese e antecedentes'], ['examination','Exame físico'],
  ['assessment','Avaliação e diagnóstico registrado'], ['plan','Conduta e retorno']
]
export async function recordsPage(ctx, pet, record, context) {
  const {db,company,user}=ctx
  const root=ctx.base+'/empresa/'+company.slug+'/prontuario/'+pet.id
  const list=await all(db,`SELECT r.id,r.finalized_at,r.created_at,u.name AS author FROM records r
    JOIN users u ON r.author_id=u.id WHERE r.company_id=? AND r.pet_id=? ORDER BY r.id DESC LIMIT 100`,company.id,pet.id)
  const appendices=record?await all(db,`SELECT a.*,u.name AS author FROM addenda a JOIN users u ON a.author_id=u.id
    WHERE a.company_id=? AND a.record_id=? ORDER BY a.id`, company.id,record.id):[]
  const canEdit=!record || (!record.finalized_at && record.author_id===user.id)
  const vetPage=ctx.base+'/empresa/'+company.slug+'/veterinaria/paciente/'+pet.id+contextSearch(context,'prontuarios')
  const label=context.hospital?'Internação · '+context.hospital.bed:context.appointment?'Consulta · '+context.appointment.service:'Histórico clínico'
  const contextFields=!record?(context.appointment?`<input type="hidden" name="appointment" value="${context.appointment.id}">`:
    context.hospital?`<input type="hidden" name="hospital" value="${context.hospital.id}">`:''):''
  const editForm=()=>`<form class="stack" method="post" action="${root}${record?'/'+record.id:''}">${csrf(ctx)}
    ${contextFields}
    ${voiceControl(ctx,pet.id,context)}
    ${clinicalFields.map(([key,label],idx)=>field(label,key,{value:record?.[key],max:idx===0?500:4500,required:idx===0,multiline:true})).join('')}
    <div class="inline">${button('Salvar rascunho','check')}${record?'<button class="button secondary" name="finalizar" value="1">Finalizar registro</button>':''}</div>
    ${record?'<p>Após finalizar, o conteúdo poderá receber complementações registradas.</p>':''}</form>`
  const displayRecord=()=>`<p>${e(record.author)} · CRMV ${e(record.crmv)} · ${e(formatted(record.finalized_at||record.updated_at))}</p>
    <dl class="clinical-record">${clinicalFields.map(([key,label])=>`<dt>${e(label)}</dt><dd>${e(record[key]||'Sem registro')}</dd>`).join('')}</dl>
    ${appendices.length?'<h3>Complementações</h3>':''}
    ${appendices.map(a=>`<div class="appendix"><strong>${e(a.author)} · CRMV ${e(a.crmv)}</strong><small>${e(formatted(a.created_at))}</small><p>${e(a.content)}</p></div>`).join('')}
    ${record.finalized_at?`<form class="stack" method="post" action="${root}/${record.id}/complementar">${csrf(ctx)}
      ${field('Complementação','content',{max:4500,multiline:true,required:true})}${button('Registrar complementação')}</form>`:''}`
  return shell(ctx,'Prontuário',headline('Prontuário de '+pet.name,pet.species+' · '+label,`<div class="vet-actions">${link('Ficha veterinária',vetPage,'paw')}${link('Receitas e termos',ctx.base+'/empresa/'+company.slug+'/veterinaria/paciente/'+pet.id+'/documentos','file')}</div>`) +
    `<div class="form-grid">${card('Atendimentos clínicos',(list.length?dataTable(['Data','Profissional','Status',''],list.map(r=>[
      e(formatted(r.created_at)),e(r.author),r.finalized_at?chip('Finalizado','green'):chip('Rascunho','gray'),link('Abrir',root+'/'+r.id,'chevron')
    ])):empty('paw','Sem registros clínicos','As anotações de atendimento aparecem aqui.'))+(record?link('Novo registro',root+contextSearch(context),'plus'):''))}
    ${card(record?(record.finalized_at?'Registro finalizado':'Registro clínico'):'Novo registro clínico',canEdit?editForm():displayRecord())}</div>`,canEdit?visitAssets:undefined)
}
