import { brand, e, icon, loadingAssets, navigationLoader } from './view.js'
import { sectorStyles } from './sector-design.js'
import { publicPlans } from './subscription-pages.js'
import { ticoAssets, ticoWidget } from './tico.js'

const description='Agenda, prontuário veterinário, PDV, estoque, banho e tosa, hotel e creche. Conheça a Orlevet e teste por 7 dias.'
const cover='/assets/orlevet-par-pet.webp'
const sectors=[
  {id:'clinica',sector:'veterinary',color:'ocean',icon:'activity',name:'Clínica veterinária',title:'Toda a história do pet, à mão.',
    text:'Da agenda à alta, consulte o histórico e registre cada etapa do cuidado no mesmo espaço.',
    image:'orlevet-veterinaria.webp',alt:'Cachorro de bandana na recepção de uma clínica veterinária',
    features:['Prontuários, receitas e termos','Vacinação digital e reforços','Medicações, exames e internação'],plan:'clinica'},
  {id:'pet-shop',sector:'retail',color:'apricot',icon:'cart',name:'Pet shop',title:'Do balcão ao estoque, tudo conectado.',
    text:'Venda no PDV, atualize o saldo dos produtos e prepare os pedidos da loja para retirada.',
    image:'operacao-estoque.webp',alt:'Produtos e rações organizados em um estoque pet',
    features:['Caixa e aprovação de descontos','Controle de lotes e vencimentos','NF-e e NFC-e com configuração fiscal'],plan:'petshop'},
  {id:'banho-e-tosa',sector:'grooming',color:'rose',icon:'paw',name:'Banho e tosa',title:'A tosa termina. O tutor já sabe.',
    text:'Acompanhe o andamento dos serviços e compartilhe as atualizações pelo portal do tutor.',
    image:'operacao-grooming.webp',alt:'Cão recebendo cuidados de banho e tosa',
    features:['Fila por etapa do serviço','Registro de observações','Agenda do setor e retirada'],plan:'petshop'},
  {id:'hotel-e-creche',sector:'boarding',color:'grass',icon:'building',name:'Hotel e creche',title:'Uma boa estadia, da chegada à volta pra casa.',
    text:'Organize vagas, acompanhe os animais hospedados e atualize o tutor durante a estadia.',
    image:'operacao-boarding.webp',alt:'Cães em um espaço de hospedagem pet',
    features:['Mapa de vagas e ocupação','Recebimento, estadia e entrega','Acompanhamento pelo portal'],plan:'petshop'}
]
const questions=[
  ['O que acontece após os 7 dias?', 'O acesso à operação é pausado até a confirmação de um pagamento mensal via Pix. O teste começa sem cobrança e sem débito automático.'],
  ['Qual plano inclui banho e tosa ou hotel?', 'Pet Shop e Completo incluem banho e tosa, hotel e creche, PDV e estoque. O plano Clínica Veterinária reúne os recursos clínicos.'],
  ['Minha equipe pode ter acessos diferentes?', 'Sim. O proprietário envia o convite e escolhe a função da pessoa. Recepção, veterinário, banho e tosa e hotel visualizam as ferramentas do seu trabalho.'],
  ['O que preciso para emitir NF-e ou NFC-e?', 'Configure os dados do emitente, o certificado digital A1, a numeração e a tributação dos produtos. Para NFC-e, configure também o CSC da sua UF quando exigido. Valide a emissão em homologação.'],
  ['Posso usar a logomarca da minha empresa?', 'Sim. O proprietário pode enviar o logotipo, personalizar as cores e configurar o site da empresa para publicação.']
]
const ticoQuestions=['Qual plano serve para clínica e pet shop?','Como funciona o teste gratuito?','Como funciona a carteira de vacinação digital?']

export function landingPage(origin,plans) {
  const canonical=e(new URL('/',origin).href)
  const imageUrl=e(new URL(cover,origin).href)
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Orlevet · Gestão veterinária e pet shop</title><meta name="description" content="${e(description)}">
  <meta name="theme-color" content="#fffcf7"><link rel="canonical" href="${canonical}">
  <meta property="og:type" content="website"><meta property="og:locale" content="pt_BR"><meta property="og:site_name" content="Orlevet">
  <meta property="og:title" content="Orlevet · Gestão veterinária e pet shop"><meta property="og:description" content="${e(description)}">
  <meta property="og:url" content="${canonical}"><meta property="og:image" content="${imageUrl}">
  <meta property="og:image:alt" content="Um golden retriever e um gato tigrado lado a lado">
  <meta name="twitter:card" content="summary_large_image"><link rel="icon" href="/assets/icon.svg">
  <link rel="preload" href="/assets/landing-display.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/assets/subscriptions.css"><link rel="stylesheet" href="/assets/landing.css?v=3">
  <link rel="stylesheet" href="${sectorStyles}">
  <script defer src="/assets/landing.js?v=1"></script>${loadingAssets}${ticoAssets}
</head>
<body class="marketing">
  <a class="marketing-skip" href="#conteudo">Ir para o conteúdo</a>
  <header class="marketing-header">
    <div class="marketing-wrap header-inner">
      <a class="marketing-brand" href="/" aria-label="Orlevet, início">${brand}</a>
      <nav aria-label="Navegação da página" class="marketing-nav">
        <a href="#recursos">Ambientes</a><a href="#tico">Tico com IA</a><a href="#planos">Planos</a><a href="#duvidas">Dúvidas</a>
      </nav>
      <div class="marketing-account"><a class="marketing-simple-link" href="/login">Entrar</a>
        <a class="marketing-button button-primary" href="/cadastro">Testar grátis ${icon('arrow')}</a></div>
    </div>
  </header>
  <main id="conteudo" tabindex="-1">
    <section class="marketing-wrap marketing-hero" aria-labelledby="titulo">
      <div class="hero-copy">
        <p class="marketing-label">${icon('paw')} Gestão para negócios pet</p>
        <h1 id="titulo" aria-label="Sua clínica e seu pet shop do seu jeito.">Sua clínica e seu <span class="hero-pet-shop">pet shop</span> <em>do seu jeito.</em></h1>
        <p class="hero-description">Atenda, venda e acompanhe os pets com ferramentas próprias para cada equipe. Da consulta à tosa, do estoque ao caixa.</p>
        <div class="hero-links"><a class="marketing-button button-primary" href="/cadastro">Começar 7 dias grátis ${icon('arrow')}</a>
          <a class="marketing-button button-outline" href="#recursos">Explorar ambientes</a></div>
      </div>
      <div class="hero-picture">
        <img src="${cover}" alt="Um golden retriever e um gato tigrado lado a lado" width="1280" height="960" fetchpriority="high">
        <a href="#tico" class="hero-tico">${icon('spark')} Tire dúvidas com o Tico</a>
      </div>
    </section>

    <section class="marketing-wrap marketing-section" id="recursos" aria-labelledby="sectors-title">
      <div class="section-intro"><h2 id="sectors-title">Cada equipe no seu ambiente.</h2>
        <p>Escolha um setor para conhecer a rotina, as ferramentas e o plano que atende sua empresa.</p></div>
      <div data-sector-explorer>
        <div class="sector-tabs" aria-label="Ambientes da Orlevet">
          ${sectors.map(sector=>`<a data-market-tab href="#ambiente-${sector.id}" class="sector-tab ${sector.color}">${icon(sector.icon)}${e(sector.name)}</a>`).join('')}
        </div>
        ${sectors.map(sector=>`<article id="ambiente-${sector.id}" class="market-sector ${sector.color}" data-sector="${sector.sector}" data-market-panel>
          <div class="market-sector-copy"><p class="marketing-label">${icon(sector.icon)} ${e(sector.name)}</p><h3>${e(sector.title)}</h3>
            <p>${e(sector.text)}</p><ul>${sector.features.map(feature=>`<li>${icon('check')}${e(feature)}</li>`).join('')}</ul>
            <a class="marketing-simple-link" href="/cadastro?plano=${sector.plan}">Testar este ambiente ${icon('diagonal')}</a></div>
          <img src="/assets/${sector.image}" alt="${e(sector.alt)}" width="960" height="640" loading="lazy">
        </article>`).join('')}
      </div>
    </section>

    <section class="market-connected" aria-label="Ferramentas que conectam a equipe"><div class="marketing-wrap">
      <article>${icon('calendar')}<h3>Agenda e portal do tutor</h3><p>O tutor pede horário e acompanha o pet. A recepção confirma os atendimentos e organiza o dia.</p></article>
      <article>${icon('trend')}<h3>Relatórios sob medida</h3><p>Compare os registros da empresa, escolha filtros e colunas e exporte em Excel, PDF ou CSV.</p></article>
      <article>${icon('globe')}<h3>Um site com a sua marca</h3><p>Apresente sua empresa, publique serviços e conecte o agendamento e a loja de retirada.</p></article>
    </div></section>

    <section class="marketing-wrap marketing-section" id="tico" aria-labelledby="tico-market-title">
      <div class="market-tico"><div class="market-tico-art"><img src="/assets/tico.webp" width="380" height="410" alt="Tico, um cachorrinho marrom" loading="lazy"></div>
        <div class="market-tico-copy"><p class="marketing-label">${icon('spark')} Assistente com IA</p>
          <h2 id="tico-market-title">Ei, eu sou o Tico. Posso aujudar?</h2>
          <p>Pergunte sobre planos ou recursos. Posso responder por escrito ou falar com você em português.</p>
          <div class="tico-starters" data-market-tico hidden>
            ${ticoQuestions.map(q=>`<button type="button" data-tico-question="${e(q)}">${e(q)} ${icon('arrow')}</button>`).join('')}
            <button type="button" class="marketing-button button-primary" data-market-tico-open>Conversar com o Tico ${icon('paw')}</button>
          </div>
        </div>
      </div>
    </section>

    ${publicPlans(plans)}

    <section class="marketing-wrap marketing-section questions-section" id="duvidas" aria-labelledby="faq-title">
      <div class="section-intro"><h2 id="faq-title">Perguntas frequentes</h2><a class="marketing-simple-link" href="#tico">Pergunte ao Tico ${icon('arrow')}</a></div>
      <div class="question-list">${questions.map(([q,a])=>`<details><summary>${e(q)}<span>${icon('plus')}</span></summary><p>${e(a)}</p></details>`).join('')}</div>
    </section>
  </main>
  <footer class="marketing-footer"><div class="marketing-wrap footer-inner">
    <a class="marketing-brand" href="/" aria-label="Orlevet, início">${brand}</a>
    <p>© ${new Date().getFullYear()} Orlevet</p><a href="/login">Acessar minha conta ${icon('diagonal')}</a>
  </div></footer>
  ${ticoWidget()}${navigationLoader}
</body></html>`
}
