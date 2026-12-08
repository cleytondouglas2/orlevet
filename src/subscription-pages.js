import { pixServer, pixServers } from './argus-pay.js'
import { token } from './auth.js'
import { clinicalModule, listPlans, plans, localDate, planChange, price, subscriptionActive, trialDays } from './plans.js'
import { companyPayment, gatewayConfiguration, paymentHistory } from './subscriptions.js'
import { brand, button, chip, csrf, e, field, flash, icon, layout, link, shell } from './view.js'

const assets={styles:['/assets/subscriptions.css?v=4'],scripts:['/assets/subscriptions.js?v=4']}
const planIcon = plan => `<span class="tile plan-icon ${plan.theme}">${icon(plan.icon)}</span>`
const planFeatures = plan => `<ul class="plan-features">${plan.features.map(item=>`<li>${icon('check')}${e(item)}</li>`).join('')}</ul>`
const dateFor = company => localDate(Math.max(company.trial_ends_at,company.paid_until||0))
const money = cents => `<strong class="plan-price">${price(cents)}<small> / mês</small></strong>`

export function publicPlans(rows) {
  return `<section class="marketing-wrap marketing-section public-plans" id="planos" aria-labelledby="plans-title">
    <div class="section-intro"><p class="marketing-label">Planos mensais</p><h2 id="plans-title">Escolha o plano da sua empresa</h2>
      <p>Teste seu plano por ${trialDays} dias. Depois, renove por Pix quando quiser continuar.</p></div>
    <div class="plan-grid">${rows.map(row=>{
      const plan=plans[row.code]
      return `<article class="plan-card ${plan.theme}">${planIcon(plan)}<h3>${plan.name}</h3><p>${plan.summary}</p>
        ${money(row.price_cents)}${planFeatures(plan)}
        <a class="marketing-button ${row.code==='completo'?'button-primary':'button-outline'}" href="/cadastro?plano=${row.code}">Testar ${plan.name} ${icon('arrow')}</a></article>`
    }).join('')}</div>
  </section>`
}

export async function registrationPage(ctx,{message='',form}={}) {
  const rows=await listPlans(ctx.db)
  const selected=form?.get('plan')||ctx.url.searchParams.get('plano')
  return layout('Cadastrar empresa',`<header class="self-header"><a class="brand" href="/" aria-label="Orlevet, início">${brand}</a>
      <a class="button secondary" href="${ctx.user?'/espacos':'/login'}">${ctx.user?'Meus espaços':'Já tenho conta'} ${icon('arrow')}</a></header>
    <main class="self-onboarding" id="main">
      <aside class="trial-intro">
        <div class="trial-intro-content"><span class="trial-duration">${icon('clock')}${trialDays} dias de teste gratuito</span>
          <h1>Crie o espaço da sua empresa</h1>
          <p>Escolha os módulos da sua operação e comece com uma agenda, equipe e identidade visual próprias.</p>
          <p class="trial-terms">Seu acesso começa na hora. Ao fim do teste, você pode continuar com pagamento mensal por Pix. Sem débito automático.</p>
        </div>
      </aside>
      <section class="onboarding-form"><h2>Cadastre sua empresa</h2>${flash(message,'bad')}
        <form method="post" action="/cadastro" class="stack">
          ${ctx.user?csrf(ctx):''}
          <div class="registration-fields">
            ${field('Nome da empresa','company',{required:true,max:90,value:form?.get('company'),placeholder:'Ex.: Clínica Quatro Patas'})}
            ${ctx.user?`<p class="registration-account">Responsável <strong>${e(ctx.user.email)}</strong></p>`:
              field('Seu nome','name',{required:true,max:90,value:form?.get('name'),autocomplete:'name'})+
              field('Seu e-mail','email',{type:'email',required:true,max:254,value:form?.get('email'),autocomplete:'email'})+
              field('Senha','password',{type:'password',required:true,max:128,autocomplete:'new-password',placeholder:'Pelo menos 12 caracteres'})+
              field('Confirme a senha','confirmation',{type:'password',required:true,max:128,autocomplete:'new-password'})}
          </div>
          <fieldset class="plan-picker"><legend>Escolha um plano</legend>
          ${rows.map(row=>`<label class="plan-choice"><input type="radio" name="plan" value="${row.code}" required${row.code===selected?' checked':''}>
            ${planIcon(plans[row.code])}<span><b>${plans[row.code].name}</b><small>${plans[row.code].summary}</small></span>${money(row.price_cents)}</label>`).join('')}
          </fieldset>
          ${button('Iniciar meu teste gratuito','arrow')}
        </form>
      </section>
    </main>`,{publicPage:true,...assets})
}

const billingMessages = {
  emitido:'Aguardando pagamento',
  pago:'Pagamento confirmado. Confira o plano e o período ativo acima.',
  consulta:'Não foi possível consultar o pagamento. Tente novamente em instantes.',
  recusado:'Não foi possível emitir o Pix. Verifique o CPF ou CNPJ do pagador.',
  expired:'O Pix expirou. Você pode gerar uma nova cobrança.',
  failed:'A cobrança foi encerrada. Você pode gerar uma nova cobrança.',
  cancelado:'Pix cancelado na Orlevet. Descarte o código anterior e escolha o plano que deseja pagar.',
  cancelamento_indisponivel:'Não foi possível confirmar se o Pix já foi pago. Tente cancelar em instantes.',
  pago_cancelado:'Foi recebido um pagamento pelo código de um Pix cancelado. Consulte o histórico e fale com o suporte.',
  aguarde:'Aguardando pagamento',
  configuracao:'A cobrança Pix está aguardando configuração.'
}

const paymentActions={subscribe:'Contratar',renew:'Renovar',upgrade:'Fazer upgrade',downgrade:'Fazer downgrade',switch:'Trocar plano'}
const paymentDescriptions={
  subscribe:'Após a confirmação do Pix, a empresa passa a usar os módulos exibidos para este plano.',
  renew:'O novo mês será acrescentado ao período vigente. Se ele já venceu, começa na confirmação.',
  upgrade:'O novo plano entra em vigor na confirmação do Pix. O período restante é preservado e a mensalidade acrescenta um mês.',
  downgrade:'A confirmação do Pix limita imediatamente a operação aos módulos escolhidos. Os registros permanecem guardados e a mensalidade acrescenta um mês ao acesso.',
  switch:'Os módulos deste plano substituem os atuais na confirmação do Pix. Os registros permanecem guardados e a mensalidade acrescenta um mês ao acesso.'
}

function comparisonPlans(path,rows,current,selected,invoice) {
  return `<section class="subscription-comparison" aria-labelledby="compare-plans"><h2 id="compare-plans">Planos da empresa</h2>
    <p>${invoice?'Há uma cobrança aberta. Para escolher outro plano, cancele este Pix.':
      'Compare os módulos e escolha o próximo pagamento da empresa.'}</p>
    <p>Todos os planos incluem cadastro de pacientes e tutores, agenda, portal do tutor e financeiro. A agenda e o portal seguem os serviços do plano.</p>
    <div class="plan-grid">${rows.map(row=>{
      const item=plans[row.code]
      const selectedHere=selected===row.code
      const badges=(row.code===current?chip('Plano atual','purple'):'')+
        (selectedHere?chip(invoice?'Cobrança aberta':'Selecionado para o Pix','green'):'')
      return `<article class="subscription-card subscription-option${selectedHere?' selected':''}">
        <div class="subscription-option-head">${planIcon(item)}<div class="subscription-badges">${badges}</div></div>
        <h3>${item.name}</h3><p>${item.summary}</p>${money(selectedHere&&invoice?invoice.amount_cents:row.price_cents)}${planFeatures(item)}
        ${invoice?(selectedHere?link('Gerenciar Pix',path+'#pagamento','arrow'):''):link(paymentActions[planChange(current,row.code)],path+'?plano='+row.code+'#pagamento','arrow',selectedHere?'primary':'secondary')}</article>`
    }).join('')}</div></section>`
}

function pixHistoryStatus(row) {
  if (row.cancelled_at) return row.status==='paid'?chip('Pago após cancelamento','amber'):chip('Cancelado na Orlevet','gray')
  const statuses={paid:['Confirmado','green'],expired:['Expirado','gray'],failed:['Encerrado','rose']}
  return chip(...statuses[row.status])
}

function historyPanel(path,rows,before) {
  if (!rows.length) return ''
  const show=rows.slice(0,10)
  return `<section class="subscription-card subscription-history" id="historico-pix"><h2>Histórico de pagamentos</h2>
    <ul>${show.map(item=>`<li><div><strong>${plans[item.plan_code].name}</strong>
      <small>Pix #${item.id} · ${e(localDate(item.paid_at||item.created_at))}</small>
      ${item.access_until?`<small>Acesso concedido até ${e(localDate(item.access_until))}</small>`:''}</div>
      <div class="payment-history-amount"><strong>${price(item.amount_cents)}</strong>${pixHistoryStatus(item)}</div></li>`).join('')}</ul>
    <div class="subscription-badges">${before?link('Pagamentos recentes',path+'#historico-pix','clock'):''}
    ${rows.length>10?link('Pagamentos anteriores',path+'?anteriores='+show.at(-1).id+'#historico-pix','chevron'):''}</div>
  </section>`
}

function cancelPixForm(ctx,path,invoice) {
  return `<details class="pix-cancel"><summary>Cancelar Pix e trocar de plano</summary>
    <p>O código anterior pode continuar válido no banco até vencer. Descarte-o após cancelar. Se você já pagou, verifique o pagamento primeiro.</p>
    <form method="post" action="${path}/cancelar-pix">${csrf(ctx)}
      <input type="hidden" name="invoice" value="${invoice.id}">
      ${button('Confirmar cancelamento','x')}
    </form>
  </details>`
}

function pixPaymentWindow(ctx,path,invoice,plan) {
  const total=price(invoice.amount_cents)
  const code=invoice.pix_code
  const codePreview=code?code.slice(0,Math.min(20,code.length-1))+'…':''
  return `<p>${plan.name} · ${total}</p>
    <button class="button primary" type="button" data-pix-open aria-haspopup="dialog" aria-controls="pix-dialog" hidden>
      ${icon('arrow')} Abrir Pix</button>
    <dialog id="pix-dialog" class="pix-dialog" data-pix-dialog open aria-labelledby="pix-title" aria-describedby="pix-payment-info">
      <header class="pix-dialog-header">
        <div><h2 id="pix-title">Pagar com Pix</h2><p id="pix-payment-info">${plan.name} <span>·</span> <strong>${total}</strong></p></div>
        <button class="icon-button" type="button" data-pix-close aria-label="Fechar janela do Pix" title="Fechar" autofocus hidden>${icon('x')}</button>
      </header>
      <p class="pix-invoice">Cobrança #${invoice.id}${invoice.expires_at?' · Válida até '+e(localDate(invoice.expires_at)):''}</p>
      ${invoice.qr_png?`<figure class="pix-scan">
        <img class="pix-qr" width="208" height="208" src="${e(invoice.qr_png)}" alt="QR Code da cobrança Pix">
        <figcaption>Escaneie no aplicativo do seu banco.</figcaption>
      </figure>`:''}
      ${code?`<div class="pix-copy">
        <span class="pix-copy-label" id="pix-copy-label">Pix Copia e Cola</span>
        <div class="pix-copy-row">
          <code class="pix-code-preview" data-pix-preview>${e(codePreview)}</code>
          <input class="pix-copy-field" type="text" value="${e(code)}" data-pix-code readonly hidden aria-label="Código Pix completo">
          <button type="button" data-copy-pix class="button secondary" aria-label="Copiar código Pix" hidden>Copiar</button>
        </div>
        <p class="pix-copy-status" data-pix-copy-status role="status"></p>
      </div>`:'<p class="payment-note">O código Pix está sendo gerado. Aguarde alguns instantes.</p>'}
      <div class="pix-actions">
        <form method="post" action="${path}/verificar" data-pix-check>${csrf(ctx)}
          <input type="hidden" name="invoice" value="${invoice.id}">${button('Verificar pagamento','check')}
        </form>
        <span role="status" data-pix-status>Aguardando pagamento</span>
      </div>
      ${cancelPixForm(ctx,path,invoice)}
    </dialog>`
}

export async function subscriptionPage(ctx,{message='',result=''}={}) {
  const {company,form,url}=ctx
  const root='/empresa/'+company.slug
  const path=root+'/assinatura'
  const cursor=url.searchParams.get('anteriores')
  const before=/^\d{1,12}$/.test(cursor||'')&&Number(cursor)>0?Number(cursor):null
  const [rows,invoice,gateway,history]=await Promise.all([listPlans(ctx.db),companyPayment(ctx),gatewayConfiguration(ctx),paymentHistory(ctx,before)])
  const current=company.subscription_plan
  const choice=form?.get('plan')||url.searchParams.get('plano')
  const selected=invoice?.plan_code||(Object.hasOwn(plans,choice)?choice:current)
  const offering=rows.find(row=>row.code===selected)
  const selectedPlan=offering?plans[selected]:null
  const active=subscriptionActive(company)
  const paid=company.paid_until>Date.now()
  const enabled=gateway&&ctx.billingKey
  const status=!current?'Cadastro administrativo':active?(paid?'Assinatura ativa':'Teste ativo'):'Acesso bloqueado'
  const notified=Object.hasOwn(billingMessages,result)&&(result!=='pago'||paid)?billingMessages[result]:''
  return shell(ctx,'Assinatura',`<div class="subscription-page">
    <section class="subscription-hero"><div>
      <span class="subscription-status ${active?'':'suspended'}">${icon(active?'check':'clock')}${status}</span>
      <h1>Assinatura da empresa</h1><p>${e(company.name)}${current?' · '+plans[current].name:''}</p>
      <p>${!current?'Escolha um plano para contratar via Pix. Seu acesso atual continua até a confirmação.':
        active?(paid?'Acesso pago até ':'Teste gratuito até ')+e(dateFor(company)):'Seu período terminou. Confirme um pagamento Pix para voltar ao painel.'}</p>
      </div>${active?link('Voltar à operação',root,'arrow'):''}</section>
    ${flash(message||notified,message||['consulta','recusado','configuracao','expired','failed','cancelamento_indisponivel','pago_cancelado'].includes(result)?'bad':'good')}
    ${comparisonPlans(path,rows,current,selected,invoice)}
    ${active&&current&&clinicalModule(company)&&!company.crmv?`<div class="notice">
      Para abrir a Central veterinária, configure o CRMV e habilite o acesso de cada profissional.
      ${link('Configurar acesso veterinário',root+'/equipe#acesso-veterinario','shield')}</div>`:''}
    <section class="subscription-card checkout" id="pagamento">
      <h2>${invoice?'Seu Pix':selectedPlan?'Pagamento do plano '+selectedPlan.name:'Selecione um plano'}</h2>
      ${!enabled?'<p>A cobrança Pix está aguardando configuração.</p>':
        invoice?.provider_id?pixPaymentWindow(ctx,path,invoice,selectedPlan):
        invoice?`<p>A cobrança de ${price(invoice.amount_cents)} para ${selectedPlan.name} foi solicitada. Retome a emissão para recuperar o mesmo Pix.</p>
          <form method="post" action="${path}/pix">${csrf(ctx)}${button('Retomar emissão','arrow')}</form>${cancelPixForm(ctx,path,invoice)}`:
        selectedPlan?`<p>${paymentDescriptions[planChange(current,selected)]}</p>
          <form method="post" action="${path}/pix" class="stack">${csrf(ctx)}
            <input type="hidden" name="plan" value="${selected}">
            <input type="hidden" name="quoted_cents" value="${offering.price_cents}">
            <input type="hidden" name="operation" value="${token()}">
            ${field('Nome ou razão social do pagador','payer_name',{required:true,max:100})}
            <label class="field"><span>CPF ou CNPJ do pagador</span><input name="payer_document" required maxlength="21" inputmode="numeric" autocomplete="off"></label>
            <p class="payment-note">Os dados serão enviados ao serviço de pagamentos para emitir o Pix da assinatura.</p>
            ${button('Gerar Pix de '+price(offering.price_cents),'arrow')}</form>`:
        '<p>Escolha ao lado do plano para preencher os dados do pagador e gerar o Pix.</p>'}
    </section>
    ${historyPanel(path,history,before)}
  </div>`,assets)
}

export function subscriptionBlocked(ctx) {
  return shell(ctx,'Acesso suspenso',`<section class="subscription-hero blocked-panel"><div>
    <span class="subscription-status suspended">${icon('clock')} Acesso bloqueado</span>
    <h1>O acesso da empresa expirou</h1><p>O administrador de ${e(ctx.company.name)} pode renovar a assinatura via Pix.</p>
    </div>${link('Meus espaços','/espacos','building')}</section>`,assets)
}

export async function subscriptionAdmin(ctx,{message=''}={}) {
  const [gateway,rows]=await Promise.all([gatewayConfiguration(ctx),listPlans(ctx.db)])
  const status=gateway?'Credenciais configuradas':'Aguardando credenciais'
  const base='/admin/assinaturas'
  return shell(ctx,'Assinaturas Orlevet',`<div class="subscription-page">
    <section class="subscription-hero"><div><h1>Planos e pagamentos</h1>
      <p>Defina os preços mensais e configure o Pix das assinaturas.</p></div></section>
    ${flash(message|| (ctx.url.searchParams.has('salvo')?'Alterações salvas.':''),message?'bad':'good')}
    <div class="subscription-grid">
      <section class="subscription-card"><h2>Configuração do Pix</h2><p>${status}${gateway?' · '+e(localDate(gateway.created_at)):''}.</p>
      ${!ctx.billingKey?'<p class="notice bad">Configure a chave de criptografia da plataforma para salvar as credenciais.</p>':''}
      <form method="post" action="${base}/gateway" class="stack" autocomplete="off">${csrf(ctx)}
        ${field('Servidor Pix','endpoint',{choices:pixServers.map(server=>[server.id,server.label]),value:pixServer(gateway?.endpoint)?.id||pixServers[0].id,required:true})}
        ${field('Chave API','api_key',{type:'password',required:true,max:240,autocomplete:'off'})}
        ${field('Secret da API','api_secret',{type:'password',required:true,max:240,autocomplete:'new-password'})}
        <p class="payment-note">Use credenciais da API de revendedor com permissão de criar Pix e consultar cobranças. As credenciais são criptografadas.</p>
        ${ctx.billingKey?button('Salvar credenciais','shield'):''}</form></section>
      <section class="subscription-card"><h2>Preços mensais</h2>
        <p>O preço público e as novas cobranças são atualizados juntos. Cobranças Pix já abertas preservam o valor original.</p>
        ${rows.map(row=>`<form class="price-editor" method="post" action="${base}/plano">${csrf(ctx)}
          <input type="hidden" name="plan" value="${row.code}">
          ${field(plans[row.code].name+' · R$','price',{required:true,max:7,value:(row.price_cents/100).toFixed(2).replace('.',',')})}
          ${button('Salvar','check')}</form>`).join('')}
        <p class="payment-note">Valor permitido por Pix de R$ 1,00 a R$ 100,00.</p>
      </section>
    </div></div>`,assets)
}
