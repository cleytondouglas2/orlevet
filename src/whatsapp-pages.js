import { startForm } from './care-pages.js'
import { careRoot, displayTime } from './care.js'
import { canOperateCash } from './staff-functions.js'
import { manualConfirmation, processWhatsapp, retryWhatsapp, saveWhatsapp, whatsappDashboard, whatsappPath, whatsappSettings } from './whatsapp.js'
import { button, card, chip, dataTable, dateTime, e, empty, field, flash, headline, link, shell } from './view.js'

const check=(key,label,checked=false,value='1')=>`<label class="check-field"><input type="checkbox" name="${key}" value="${value}" ${checked?'checked':''}> ${e(label)}</label>`
const labels={queued:'Na fila',sending:'Enviando',sent:'Aceita pela Meta',failed:'Falhou',review:'Revisar na Meta',cancelled:'Cancelada'}
const kinds={confirmation:'Confirmação',invitation:'Convite de encaixe',options:'Opções de remarcação',notice:'Resposta ao tutor'}
const weekdays=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado']

export async function whatsappRoute(ctx,action,services,errors) {
  if (!canOperateCash(ctx.company)||ctx.demo) errors.forbidden()
  const {db,company}=ctx, root=whatsappPath(ctx)
  if (action==='configurar') { await saveWhatsapp(ctx,errors);return {redirect:root+'?salvo#configuracao'} }
  if (action==='confirmar'||action==='retentar') {
    if (action==='confirmar') await manualConfirmation(ctx,errors)
    else await retryWhatsapp(ctx,errors)
    const settings=await whatsappSettings(db,company.id)
    if (settings) await processWhatsapp(ctx,settings,services,errors,{automatic:false,limit:1})
    return {redirect:root+'?fila'}
  }
  if (action==='sincronizar') {
    if (company.role!=='owner') errors.forbidden()
    const settings=await whatsappSettings(db,company.id)
    if (!settings?.enabled||!ctx.billingKey) errors.conflict('Configure e ative o WhatsApp primeiro.')
    await processWhatsapp(ctx,settings,services,errors,{limit:2})
    return {redirect:root+'?fila'}
  }
  const {settings,visits,jobs,checkedAt}=await whatsappDashboard(ctx)
  const owned=company.role==='owner'
  const path=careRoot(ctx)
  const enabled=Boolean(settings?.enabled&&ctx.billingKey)
  const schedule=settings?JSON.parse(settings.schedule):{days:[1,2,3,4,5],from:9,to:17}
  const setup=owned?card('Conexão com a Meta',`<div id="configuracao">
    ${!ctx.billingKey?'<p>Configure a chave de criptografia no servidor para cadastrar a integração.</p>':''}
    <p>Configure a assinatura de eventos <strong>messages</strong> na Meta. Use este endereço no campo URL de retorno.</p>
    <p class="workflow-hint"><code>${e(ctx.origin+'/integracoes/whatsapp/'+company.slug)}</code></p>
    <p>Use modelos aprovados pela Meta com três variáveis no corpo, na ordem <strong>animal, serviço e horário</strong>. Adicione dois botões de resposta rápida.</p>
    <ul class="workflow-timeline"><li>Confirmação com <strong>Confirmar</strong> e <strong>Remarcar</strong>.</li>
    <li>Encaixe com <strong>Aceitar</strong> e <strong>Recusar</strong>.</li></ul>
    ${startForm(ctx,root+'/configurar',
      field('ID do número de telefone na Meta','phone_id',{required:true,max:25,value:settings?.phone_id,inputmode:'numeric'})+
      field('Versão da Graph API','graph_version',{required:true,max:12,value:settings?.graph_version||'v24.0'})+
      field('Idioma do modelo','language',{required:true,choices:[['pt_BR','Português do Brasil'],['pt','Português']],value:settings?.language||'pt_BR'})+
      field('Modelo de confirmação aprovado','confirmation_template',{required:true,max:100,value:settings?.confirmation_template})+
      field('Modelo de encaixe aprovado','invitation_template',{max:100,value:settings?.invitation_template})+
      field('Token de acesso da Meta','access_token',{type:'password',max:2000,required:!settings,autocomplete:'new-password'})+
      field('Segredo do aplicativo da Meta','app_secret',{type:'password',max:160,required:!settings,autocomplete:'new-password'})+
      field('Token de verificação do webhook','verify_token',{type:'password',max:160,required:!settings,autocomplete:'new-password'})+
      (settings?'<p class="workflow-hint">Deixe as credenciais em branco para manter as que já foram salvas.</p>':'')+
      '<fieldset><legend>Horários que podem ser oferecidos via WhatsApp (Brasília)</legend>'+
      '<p class="workflow-hint">Use a faixa em que os profissionais podem receber remarcações. A Orlevet checa a agenda antes de oferecer e de confirmar.</p>'+
      '<div class="workflow-status">'+weekdays.map((day,i)=>check('work_days',day,schedule.days.includes(i),String(i))).join('')+'</div>'+
      field('Hora de abertura (0 a 23)','opens_at',{max:2,required:true,value:schedule.from,inputmode:'numeric'})+
      field('Hora de encerramento (1 a 24)','closes_at',{max:2,required:true,value:schedule.to,inputmode:'numeric'})+'</fieldset>'+
      check('enabled','Ativar envio de confirmações e recebimento de respostas',settings?.enabled)+
      check('automatic_invites','Oferecer cancelamentos para a lista de espera automaticamente',settings?.automatic_invites)+button('Salvar integração','check'))}</div>`):''
  const queue=card('Próximos atendimentos com consentimento',
    visits.length?dataTable(['Paciente','Serviço e horário','Confirmação'],visits.slice(0,40).map(visit=>[
      '<strong>'+e(visit.pet)+'</strong>',e(visit.service+' · '+dateTime(visit.starts_at)),
      visit.tutor_confirmed_at?chip('Confirmado pelo tutor','green'):
      jobs.some(job=>job.appointment_id===visit.id&&job.kind==='confirmation'&&job.appointment_time===visit.starts_at)
        ?chip('Consta no histórico','violet'):enabled?startForm(ctx,root+'/confirmar','<input type="hidden" name="visit" value="'+visit.id+'">'+button('Pedir confirmação','arrow')):chip('Integração desativada','gray')
    ])):empty('calendar','Nenhum atendimento elegível','Confira o telefone e o consentimento específico para WhatsApp em Tutores.'))
  const history=card('Histórico da fila',
    jobs.length?dataTable(['Destinatário','Tipo','Resultado','Atualização'],jobs.map(job=>[
      e(job.pet)+'<small>Telefone termina em '+e(job.contact.slice(-4))+'</small>',e(kinds[job.kind]),
      chip(labels[job.status],job.status==='sent'?'green':['failed','review'].includes(job.status)?'rose':'amber')+'<small>'+e(job.note)+'</small>'+
        (enabled&&job.status==='failed'&&!job.used_at&&job.expires_at>Date.now()?startForm(ctx,root+'/retentar',
          '<input type="hidden" name="id" value="'+job.id+'">'+button('Tentar novamente','arrow')):''),
      e(displayTime(job.updated_at))
    ])):empty('clock','Nenhuma mensagem registrada','As tentativas e os retornos oficiais da Meta aparecem aqui.'))
  const status=card('Estado da integração',`<div class="workflow-status">${chip(enabled?'Ativada':'Desativada',enabled?'green':'gray')}
    ${chip(settings?.automatic_invites&&enabled?'Encaixes automáticos':'Encaixes manuais','violet')}</div>
    <p>${enabled?'As confirmações entram na fila nas 24 horas anteriores ao atendimento.':'O envio depende de credenciais válidas e de modelos aprovados no WhatsApp Business.'}</p>
    <p class="workflow-hint">Consulta de ${e(checkedAt)}. O histórico distingue aceitação da Meta, entrega e leitura.</p>
    ${owned&&enabled?startForm(ctx,root+'/sincronizar',button('Processar fila agora','activity')):''}
    ${link('Abrir lista de espera',path+'/parceiro?aba=agenda','calendar')}`)
  return {html:shell(ctx,'Recepção no WhatsApp',headline('Recepção no WhatsApp','Confirme, remarque e ofereça encaixes com o WhatsApp oficial da empresa.',
    link('Abrir agenda',path+'/agenda','calendar'))+flash(ctx.url.searchParams.has('salvo')?'Configuração salva.':ctx.url.searchParams.has('fila')?'Confira o resultado no histórico da fila.':'')+
    status+queue+history+setup,{styles:['/assets/workflows.css?v=1']})}
}
