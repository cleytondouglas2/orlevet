import { brand, e, icon, loadingAssets, navigationLoader } from './view.js'
import { publicPlans } from './subscription-pages.js'
import { ticoAssets, ticoWidget } from './tico.js'

const description = 'Agenda online, acompanhamento dos pets, banho e tosa, internação, loja para retirada e PDV em uma plataforma para clínicas veterinárias e pet shops.'
const cover = '/assets/orlevet-cuidado.webp'

const resources = [
  {
    id:'agenda', symbol:'calendar', color:'lavender', title:'Agenda e atendimento',
    text:'Receba pedidos de horário dos tutores e confirme cada consulta diretamente na agenda da equipe.'
  },
  {
    id:'prontuario', symbol:'paw', color:'mint', title:'Prontuário veterinário',
    text:'Reúna prontuário, carteira de vacinação e evolução do peso na ficha do paciente, com autoria e acesso controlado.'
  },
  {
    id:'cuidados', symbol:'activity', color:'lavender', title:'Central de cuidados',
    text:'Organize banho e tosa, exames, leitos de internação e vagas de hospedagem. Compartilhe atualizações pelo portal.'
  },
  {
    id:'pdv', symbol:'cart', color:'peach', title:'PDV e retaguarda',
    text:'Abra o caixa com permissão, registre vendas e peça aprovação de descontos por item.'
  },
  {
    id:'estoque', symbol:'box', color:'peach', title:'Estoque e financeiro',
    text:'Acompanhe o saldo de mercadorias e controle vencimentos. Liquide contas a pagar e receber no fluxo de caixa.'
  },
  {
    id:'fiscal', symbol:'file', color:'lavender', title:'NF-e e NFC-e',
    text:'Configure certificado A1, CSC e numeração por ambiente. Emita pela integração fiscal e consulte XML e DANFE.'
  },
  {
    id:'marca', symbol:'globe', color:'mint', title:'Sua marca e portal do tutor',
    text:'Personalize logomarca e cores. O tutor acompanha o atendimento, consulta a carteira e solicita horário pelo portal.'
  },
  {
    id:'loja', symbol:'cart', color:'mint', title:'Loja para retirada',
    text:'Publique mercadorias do seu estoque. Receba os pedidos no painel e encaminhe a cobrança ao PDV.'
  }
]

const questions = [
  ['O que acontece após os 7 dias?', 'O acesso à operação é pausado até a confirmação de um pagamento mensal via Pix. O teste começa sem cobrança e sem débito automático.'],
  ['Para quem é a Orlevet?', 'Para clínicas veterinárias e pet shops que precisam organizar atendimentos, cadastros e vendas em um espaço próprio.'],
  ['Como minha equipe entra na plataforma?', 'O administrador da empresa gera um convite e define as permissões de cada pessoa. A pessoa convidada ativa o acesso pelo link recebido e cria a própria senha.'],
  ['O que preciso para emitir NF-e ou NFC-e?', 'A empresa precisa configurar o emitente e a tributação dos produtos, vincular uma conta na Focus NFe e validar a emissão em homologação. A configuração inclui certificado A1 e CSC para NFC-e.'],
  ['Posso usar a logomarca da minha empresa?', 'Sim. O administrador pode enviar a logomarca, escolher as cores e configurar o site da empresa. O site passa pelo fluxo de revisão e publicação.']
]

export function landingPage(origin,plans) {
  const canonical = e(new URL('/', origin).href)
  const imageUrl = e(new URL(cover, origin).href)
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Orlevet · Gestão veterinária e pet shop</title>
  <meta name="description" content="${e(description)}">
  <meta name="theme-color" content="#fbf9ff">
  <link rel="canonical" href="${canonical}">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="pt_BR">
  <meta property="og:site_name" content="Orlevet">
  <meta property="og:title" content="Orlevet · Gestão veterinária e pet shop">
  <meta property="og:description" content="${e(description)}">
  <meta property="og:url" content="${canonical}">
  <meta property="og:image" content="${imageUrl}">
  <meta property="og:image:alt" content="Cachorro de bandana roxa no balcão de uma clínica veterinária">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="/assets/icon.svg">
  <link rel="preload" href="/assets/landing-display.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/assets/landing.css?v=2"><link rel="stylesheet" href="/assets/subscriptions.css">${loadingAssets}${ticoAssets}
</head>
<body class="marketing">
  <a class="marketing-skip" href="#conteudo">Ir para o conteúdo</a>
  <header class="marketing-header">
    <div class="marketing-wrap header-inner">
      <a class="marketing-brand" href="/" aria-label="Orlevet, início">${brand}</a>
      <nav aria-label="Navegação da página" class="marketing-nav">
        <a href="#recursos">Recursos</a><a href="#planos">Planos</a><a href="#duvidas">Dúvidas</a>
      </nav>
      <div class="marketing-account"><a class="marketing-button button-outline" href="/login">Entrar</a>
        <a class="marketing-button button-primary" href="/cadastro">Testar grátis ${icon('arrow')}</a></div>
    </div>
  </header>
  <main id="conteudo" tabindex="-1">
    <section class="marketing-hero" aria-labelledby="titulo">
      <div class="marketing-wrap hero-grid">
        <div class="hero-copy">
          <p class="marketing-category"><span></span> Gestão veterinária e pet shop</p>
          <h1 id="titulo">Sua clínica e seu pet shop <em>em um só lugar.</em></h1>
          <p class="hero-description">Do pedido de horário ao acompanhamento do pet e ao pagamento no caixa. Sua equipe e os tutores acompanham cada etapa.</p>
          <div class="hero-links">
            <a class="marketing-button button-primary" href="/cadastro">Começar 7 dias grátis ${icon('arrow')}</a>
            <a class="marketing-simple-link" href="/login">Já tenho conta ${icon('diagonal')}</a>
          </div>
        </div>
        <div class="hero-picture">
          <div class="picture-decoration" aria-hidden="true"></div>
          <img src="${cover}" alt="Cachorro de bandana roxa no balcão de uma clínica veterinária." width="1350" height="900" fetchpriority="high">
        </div>
      </div>
    </section>

    <div class="quick-resources">
      <nav class="marketing-wrap quick-inner" aria-label="Atalhos para os recursos">
        <a href="#agenda"><span class="quick-icon lavender">${icon('calendar')}</span> Agenda pelo portal ${icon('chevron')}</a>
        <a href="#cuidados"><span class="quick-icon peach">${icon('activity')}</span> Central de cuidados ${icon('chevron')}</a>
        <a href="#loja"><span class="quick-icon mint">${icon('cart')}</span> Loja e retirada ${icon('chevron')}</a>
      </nav>
    </div>

    <section class="marketing-wrap marketing-section" id="recursos">
      <div class="section-intro">
        <p class="marketing-label">Recursos</p>
        <h2>Atendimento, vendas e gestão</h2>
        <p>Confirme os pedidos do portal, registre o que aconteceu no atendimento e acompanhe o que ainda precisa ser feito.</p>
      </div>
      <div class="resource-grid">
        ${resources.map(item=>`<article class="marketing-resource" id="${item.id}">
          <span class="resource-icon ${item.color}">${icon(item.symbol)}</span>
          <h3>${e(item.title)}</h3><p>${e(item.text)}</p>
        </article>`).join('')}
      </div>
    </section>

    <section class="marketing-audience" id="para-quem">
      <div class="marketing-wrap marketing-section audience-inner">
        <div class="section-intro">
          <p class="marketing-label">Para quem</p>
          <h2>Um espaço para a sua equipe.</h2>
          <p>Acesse a operação da sua empresa com os recursos e as permissões de que cada profissional precisa.</p>
        </div>
        <div class="audience-grid">
          <article class="audience-card clinical">
            <span class="resource-icon lavender">${icon('paw')}</span>
            <h3>Clínicas veterinárias</h3>
            <p>Registre os atendimentos e mantenha os históricos dos pacientes organizados.</p>
            <ul><li>${icon('check')} Agenda com solicitações do portal</li><li>${icon('check')} Vacinação, exames e internação</li><li>${icon('check')} Prontuário com acesso por perfil</li></ul>
          </article>
          <article class="audience-card retail">
            <span class="resource-icon mint">${icon('cart')}</span>
            <h3>Pet shops</h3>
            <p>Acompanhe as vendas e atualize o estoque junto com o fechamento do caixa.</p>
            <ul><li>${icon('check')} Loja para retirada conectada ao PDV</li><li>${icon('check')} Acompanhamento de banho e tosa</li><li>${icon('check')} Contas a pagar e receber</li></ul>
          </article>
        </div>
      </div>
    </section>

    ${publicPlans(plans)}

    <section class="marketing-wrap marketing-section questions-section" id="duvidas">
      <div class="section-intro"><p class="marketing-label">Dúvidas</p><h2>Perguntas frequentes</h2></div>
      <div class="question-list">${questions.map(([q,a])=>`<details><summary>${e(q)}<span>${icon('plus')}</span></summary><p>${e(a)}</p></details>`).join('')}</div>
    </section>

    <aside class="marketing-wrap marketing-cta-wrap">
      <div class="marketing-cta">
        <div><h2>Já usa a Orlevet?</h2><p>Entre para acessar o painel da sua empresa.</p></div>
        <a class="marketing-button button-white" href="/login">Acessar minha conta ${icon('arrow')}</a>
      </div>
    </aside>
  </main>
  <footer class="marketing-footer">
    <div class="marketing-wrap footer-inner">
      <a class="marketing-brand" href="/" aria-label="Orlevet, início">${brand}</a>
      <p>© ${new Date().getFullYear()} Orlevet</p>
      <a href="/login">Acessar plataforma ${icon('diagonal')}</a>
    </div>
  </footer>
${ticoWidget()}${navigationLoader}</body>
</html>`
}
