import { retailModule } from './plans.js'
import { functionOf, isClinicalOperator, serviceDepartment } from './staff-functions.js'

export const ticoAssets=`<link rel="stylesheet" href="/assets/tico.css?v=5"><script defer src="/assets/tico-voice.js?v=2"></script><script defer src="/assets/tico.js?v=16"></script>`

export function ticoContext(ctx,veterinary=false) {
  if (ctx.company) {
    const root=ctx.base+'/empresa/'+ctx.company.slug
    if (ctx.subscriptionLocked) return {
      kind:ctx.company.role==='owner'?'subscription':'account',root:ctx.company.role==='owner'?root:ctx.base
    }
    const duty=functionOf(ctx.company)
    const department=serviceDepartment(ctx.company)
    const first=ctx.user.name.trim().split(/\s+/)[0]
    if (department&&retailModule(ctx.company)) return {kind:'department',root,department,first,chatCsrf:ctx.user.csrf,scheduleCsrf:ctx.user.csrf}
    if (ctx.company.role==='staff'&&!['reception','veterinary'].includes(duty)||duty==='veterinary'&&!isClinicalOperator(ctx.company)) {
      return {kind:'account',root:ctx.base,first}
    }
    return {kind:veterinary?'veterinary':ctx.company.role==='tutor'?'tutor':'workspace',role:ctx.company.role,duty,
      root,company:ctx.company.name,first,chatCsrf:ctx.user.csrf,scheduleCsrf:ctx.company.role!=='tutor'?ctx.user.csrf:undefined,
      retail:retailModule(ctx.company),subscription:!ctx.demo&&ctx.company.role==='owner',clinical:isClinicalOperator(ctx.company),review:Boolean(ctx.company.reviewer_id),demo:ctx.demo}
  }
  if (ctx.user) return {kind:ctx.user.superadmin?'admin':'account',root:ctx.base,first:ctx.user.name.trim().split(/\s+/)[0]}
  return {kind:'public'}
}

export function ticoWidget(context={kind:'public'}) {
  return `<div class="tico-shell" data-tico-context="${encodeURIComponent(JSON.stringify(context))}" hidden>
    <div class="tico-welcome" data-tico-welcome hidden>
      <div><strong>Tico</strong><button type="button" data-tico-welcome-dismiss aria-label="Dispensar apresentação">×</button></div>
      <p data-tico-intro></p><button type="button" data-tico-intro-talk>Ouvir o Tico</button>
    </div>
    <section class="tico-chat" id="tico-chat" aria-labelledby="tico-title" hidden>
      <header class="tico-chat-head"><div><h2 id="tico-title">Tico</h2><p>Assistente com IA</p></div>
        <button type="button" data-tico-voice="off" aria-pressed="false">Ouvir o Tico</button>
        <button type="button" data-tico-close aria-label="Fechar assistente">×</button></header>
      <div class="tico-log" data-tico-log role="log" aria-live="polite" aria-label="Conversa com Tico"></div>
      <div class="tico-topics" data-tico-topics aria-label="Assuntos que o Tico pode ajudar"></div>
      <form class="tico-message" data-tico-form><label class="tico-sr" for="tico-question">Pergunta para o Tico</label>
        <p class="tico-audio-status" data-tico-audio-status role="status" hidden>O áudio não tocou. Toque em Ouvir o Tico para tentar de novo.</p>
        <p class="tico-audio-status" data-tico-thinking role="status" hidden>Tico está pensando…</p>
        <input id="tico-question" name="question" maxlength="450" placeholder="Pergunte ao Tico" required autocomplete="off">
        <button type="submit">Enviar</button></form>
    </section>
    <audio data-tico-audio preload="none"></audio>
    <button class="tico-launcher" type="button" data-tico-open aria-label="Abrir conversa com Tico" aria-controls="tico-chat" aria-expanded="false">
      <span class="tico-dog" data-tico-pose="idle" aria-hidden="true">
        <img class="tico-frame is-visible" src="/assets/tico.webp?v=2" width="168" height="168" alt="" decoding="async">
      </span><span class="tico-name">Tico <span aria-hidden="true">✦</span></span>
    </button>
  </div>`
}
