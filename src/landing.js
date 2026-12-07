import { brand, e, icon } from './view.js'
import { ticoAssets, ticoWidget } from './tico.js'

const description = 'Gestão para clínicas veterinárias e pet shops. Organize agenda, prontuários, vendas, estoque e emissão fiscal na Orlevet.'
const cover = '/assets/orlevet-veterinaria.webp'

const resources = [
  {
    id:'agenda', symbol:'calendar', color:'lavender', title:'Agenda e atendimento',
    text:'Organize consultas por dia, cadastre tutores e pacientes e acompanhe o andamento dos atendimentos.'
  },
  {
    id:'prontuario', symbol:'paw', color:'mint', title:'Prontuário veterinário',
    text:'Registre o atendimento com acesso por perfil, finalização protegida e complementações com autoria.'
  },
  {
    id:'pdv', symbol:'cart', color:'peach', title:'PDV e retaguarda',
    text:'Abra o caixa com permissão, registre vendas e peça aprovação de descontos por item.'
  },
  {
    id:'estoque', symbol:'box', color:'peach', title:'Estoque e financeiro',
    text:'Acompanhe as movimentações. A finalização da venda registra a baixa de estoque e a entrada no caixa.'
  },
  {
    id:'fiscal', symbol:'file', color:'lavender', title:'NF-e e NFC-e',
    text:'Configure certificado A1, CSC e numeração por ambiente. Emita pela integração fiscal e consulte XML e DANFE.'
  },
  {
    id:'marca', symbol:'globe', color:'mint', title:'Sua marca e portal do tutor',
    text:'Personalize logomarca e cores, prepare o site da empresa e ofereça um portal para os tutores.'
  }
]

const questions = [
  ['Para quem é a Orlevet?', 'Para clínicas veterinárias e pet shops que precisam organizar atendimentos, cadastros e vendas em um espaço próprio.'],
  ['Como minha equipe entra na plataforma?', 'O administrador da empresa gera um convite e define as permissões de cada pessoa. A pessoa convidada ativa o acesso pelo link recebido e cria a própria senha.'],
  ['O que preciso para emitir NF-e ou NFC-e?', 'A empresa precisa configurar o emitente e a tributação dos produtos, vincular uma conta na Focus NFe e validar a emissão em homologação. A configuração inclui certificado A1 e CSC para NFC-e.'],
  ['Posso usar a logomarca da minha empresa?', 'Sim. O administrador pode enviar a logomarca, escolher as cores e configurar o site da empresa. O site passa pelo fluxo de revisão e publicação.']
]

export function landingPage(origin) {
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
  <meta property="og:image:alt" content="Veterinária atendendo um golden retriever">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="/assets/icon.svg">
  <link rel="preload" href="/assets/landing-display.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/assets/landing.css">${ticoAssets}
</head>
<body class="marketing">
  <a class="marketing-skip" href="#conteudo">Ir para o conteúdo</a>
  <header class="marketing-header">
    <div class="marketing-wrap header-inner">
      <a class="marketing-brand" href="/" aria-label="Orlevet, início">${brand}</a>
      <nav aria-label="Navegação da página" class="marketing-nav">
        <a href="#recursos">Recursos</a><a href="#para-quem">Para quem</a><a href="#duvidas">Dúvidas</a>
      </nav>
      <a class="marketing-button button-outline" href="/login">Entrar ${icon('arrow')}</a>
    </div>
  </header>
  <main id="conteudo" tabindex="-1">
    <section class="marketing-hero" aria-labelledby="titulo">
      <div class="marketing-wrap hero-grid">
        <div class="hero-copy">
          <p class="marketing-category"><span></span> Gestão veterinária e pet shop</p>
          <h1 id="titulo">Gestão em dia.<br><em>Cuidado em foco.</em></h1>
          <p class="hero-description">Organize a agenda, registre atendimentos e gerencie vendas e estoque em um só lugar.</p>
          <div class="hero-links">
            <a class="marketing-button button-primary" href="#recursos">Conhecer recursos <span class="down-arrow">${icon('arrow')}</span></a>
            <a class="marketing-simple-link" href="/login">Já tenho conta ${icon('diagonal')}</a>
          </div>
        </div>
        <div class="hero-picture">
          <div class="picture-decoration" aria-hidden="true"></div>
          <img src="${cover}" alt="Veterinária de uniforme lilás examina um golden retriever em uma clínica." width="1200" height="900" fetchpriority="high">
          <span class="picture-mark" aria-hidden="true">${icon('paw')}</span>
        </div>
      </div>
    </section>

    <div class="quick-resources">
      <nav class="marketing-wrap quick-inner" aria-label="Atalhos para os recursos">
        <a href="#agenda"><span class="quick-icon lavender">${icon('calendar')}</span> Agenda veterinária ${icon('chevron')}</a>
        <a href="#pdv"><span class="quick-icon peach">${icon('cart')}</span> PDV e estoque ${icon('chevron')}</a>
        <a href="#fiscal"><span class="quick-icon mint">${icon('file')}</span> NF-e e NFC-e ${icon('chevron')}</a>
      </nav>
    </div>

    <section class="marketing-wrap marketing-section" id="recursos">
      <div class="section-intro">
        <p class="marketing-label">Recursos</p>
        <h2>Da recepção ao caixa.</h2>
        <p>As ferramentas que sua equipe usa para atender, vender e acompanhar a operação.</p>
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
            <ul><li>${icon('check')} Agenda e cadastro de pacientes</li><li>${icon('check')} Prontuário com acesso por perfil</li><li>${icon('check')} Portal para os tutores</li></ul>
          </article>
          <article class="audience-card retail">
            <span class="resource-icon mint">${icon('cart')}</span>
            <h3>Pet shops</h3>
            <p>Acompanhe as vendas e atualize o estoque junto com o fechamento do caixa.</p>
            <ul><li>${icon('check')} PDV e painel de vendas</li><li>${icon('check')} Aprovação de descontos pela retaguarda</li><li>${icon('check')} Configuração de NF-e e NFC-e</li></ul>
          </article>
        </div>
      </div>
    </section>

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
${ticoWidget()}</body>
</html>`
}
