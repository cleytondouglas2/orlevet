const ncmBox=document.querySelector('[data-ncm-url]')
if (ncmBox) {
  const query=ncmBox.querySelector('[data-ncm-query]')
  const button=ncmBox.querySelector('[data-ncm-search]')
  const status=ncmBox.querySelector('[data-ncm-status]')
  const results=ncmBox.querySelector('[data-ncm-results]')
  ncmBox.hidden=false
  async function searchNcm() {
    const term=query.value.trim()
    results.replaceChildren()
    if (term.length<2) {
      status.textContent='Informe pelo menos dois caracteres.'
      return
    }
    button.disabled=true
    status.textContent='Consultando a tabela…'
    try {
      const url=new URL(ncmBox.dataset.ncmUrl,location.origin)
      url.searchParams.set('q',term)
      const response=await fetch(url,{signal:AbortSignal.timeout(10000)})
      if (!response.ok) throw new Error('Consulta indisponível')
      const data=await response.json()
      status.textContent=data.results.length
        ? 'Fonte: Classif / Siscomex. '+data.version+'. Selecione a classificação adequada.'
        : 'Nenhum NCM vigente encontrado. Tente um código ou termos mais específicos.'
      for (const item of data.results) {
        const row=document.createElement('button')
        row.type='button'
        const code=document.createElement('strong')
        code.textContent=item.code
        row.append(code,document.createTextNode(' '+item.description))
        row.addEventListener('click',()=>{
          const target=ncmBox.closest('form').elements.codigo_ncm
          target.value=item.code
          target.dispatchEvent(new Event('input'))
          target.focus()
          results.replaceChildren()
          status.textContent='NCM '+item.code+' selecionado. '+item.description
        })
        results.append(row)
      }
    } catch {
      status.textContent='A tabela oficial está indisponível. Você pode preencher o NCM manualmente.'
    } finally {
      button.disabled=false
    }
  }
  button.addEventListener('click',searchNcm)
  query.addEventListener('keydown',event=>{
    if (event.key==='Enter') {
      event.preventDefault()
      if (!button.disabled) searchNcm()
    }
  })
}

const xmlBox=document.querySelector('[data-product-xml]')
if (xmlBox) {
  const fileInput=xmlBox.querySelector('[data-xml-file]')
  const choice=xmlBox.querySelector('[data-xml-choice]')
  const select=xmlBox.querySelector('[data-xml-item]')
  const use=xmlBox.querySelector('[data-xml-use]')
  const status=xmlBox.querySelector('[data-xml-status]')
  let items=[]
  xmlBox.hidden=false
  fileInput.addEventListener('change',async()=>{
    const file=fileInput.files[0]
    items=[]
    choice.hidden=use.hidden=true
    select.replaceChildren()
    status.textContent=''
    if (!file) return
    try {
      if (file.size>2*1024*1024) throw new Error('Selecione um XML de até 2 MB.')
      const text=await file.text()
      if (fileInput.files[0]!==file) return
      if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('Envie um XML de NF-e sem declaração de entidades.')
      const xml=new DOMParser().parseFromString(text,'application/xml')
      const ns='http://www.portalfiscal.inf.br/nfe'
      const invoice=xml.getElementsByTagNameNS(ns,'infNFe')
      if (invoice.length!==1 || xml.querySelector('parsererror')) throw new Error('Selecione um XML de NF-e válido.')
      items=[...invoice[0].getElementsByTagNameNS(ns,'prod')].map(prod=>{
        const get=tag=>prod.getElementsByTagNameNS(ns,tag)[0]?.textContent.trim()||''
        return {sku:get('cProd'),name:get('xProd'),gtin:get('cEAN'),codigo_ncm:get('NCM'),
          codigo_cest:get('CEST'),unidade_comercial:get('uCom')}
      }).filter(item=>item.name)
      if (!items.length) throw new Error('O XML não contém produtos.')
      select.append(...items.map((item,i)=>new Option((i+1)+'. '+item.name,i)))
      choice.hidden=use.hidden=false
      status.textContent=items.length+' item(ns) encontrado(s).'
    } catch (error) {
      if (fileInput.files[0]===file) status.textContent=error.message||'Não foi possível abrir o XML.'
    }
  })
  use.addEventListener('click',()=>{
    const item=items[Number(select.value)]
    if (!item) return
    const form=xmlBox.closest('form')
    for (const [key,value] of Object.entries(item)) {
      const input=form.elements[key]
      if (!input || !value || (key==='gtin'&&!/^\d+$/.test(value))) continue
      if (key==='sku'&&input.value.trim()) continue
      input.value=value.slice(0,input.maxLength)
    }
    form.elements.codigo_ncm?.dispatchEvent(new Event('input'))
    status.textContent='Dados preenchidos. Confira o código, o preço e a tributação antes de salvar.'
  })
}

const typeField=document.querySelector('.product-form select[name=item_type]')
if (typeField) {
  const goodsOnly=[...typeField.form.querySelectorAll('[data-goods-only]')]
  const refresh=()=>{
    const service=typeField.value==='service'
    for (const group of goodsOnly) {
      group.hidden=service
      for (const control of group.querySelectorAll('input,select,textarea')) control.disabled=service
    }
  }
  typeField.addEventListener('change',refresh)
  refresh()
}

function selectClassification(form,item) {
  const input=form.elements.codigo_ncm
  input.value=item.code
  input.dispatchEvent(new Event('input'))
  input.focus()
}

function classificationButton(form,item) {
  const button=document.createElement('button')
  button.type='button'
  const code=document.createElement('strong')
  code.textContent='NCM '+item.code
  const suffix=item.cest.length?' · '+item.cest.length+' possível(is) CEST':''
  button.append(code,document.createTextNode(' '+item.description+suffix))
  button.addEventListener('click',()=>selectClassification(form,item))
  return button
}

const productLookup=document.querySelector('[data-product-lookup]')
if (productLookup) {
  const form=productLookup.closest('form')
  const status=productLookup.querySelector('[data-lookup-status]')
  const results=productLookup.querySelector('[data-lookup-results]')
  const manual=productLookup.querySelector('[data-lookup-search]')
  const name=form.elements.name
  const gtin=form.elements.gtin
  productLookup.hidden=typeField?.value==='service'
  let timer, controller
  let lastField=gtin.value?gtin:name

  const create=(tag,value,cls='')=>{
    const element=document.createElement(tag)
    element.textContent=value
    element.className=cls
    return element
  }
  function action(label,run) {
    const button=create('button',label,'button secondary')
    button.type='button'
    button.addEventListener('click',run)
    return button
  }
  function companyCard(item) {
    const box=create('article','','lookup-match')
    box.append(create('span','Cadastro da empresa','lookup-source'),create('strong',item.name))
    const fiscalFields={codigo_ncm:'NCM',codigo_cest:'CEST',unidade_comercial:'Unidade',cfop:'CFOP',
      icms_origem:'Origem ICMS',icms_cst:'CST do ICMS',icms_csosn:'CSOSN',pis_situacao_tributaria:'PIS',cofins_situacao_tributaria:'COFINS'}
    const fiscal={...item.fiscal}
    if (fiscal.icms_situacao_tributaria) {
      const key=String(fiscal.icms_situacao_tributaria).length===2?'icms_cst':'icms_csosn'
      fiscal[key]??=fiscal.icms_situacao_tributaria
    }
    const summary=Object.entries(fiscalFields).filter(([key])=>fiscal[key]).map(([key,label])=>label+' '+fiscal[key])
    box.append(create('small',[item.sku,item.gtin,...summary].filter(Boolean).join(' · ')))
    const actions=create('div','','lookup-actions')
    if (String(item.id)!==productLookup.dataset.productId) {
      const link=create('a','Abrir cadastro','button secondary')
      link.href=productLookup.dataset.stockUrl+item.id
      actions.append(link)
    }
    if (summary.length) actions.append(action('Usar ficha fiscal',()=>{
      const skip=['numero_fci','codigo_barras_tributavel','informacoes_adicionais_item','base_valores_fiscais']
      for (const [key,value] of Object.entries(fiscal)) {
        if (typeof value==='string' && value && !skip.includes(key) && form.elements[key]) form.elements[key].value=value
      }
      for (const [key,value] of Object.entries(fiscal.extras||{})) {
        if (/aliquota|modalidade|reducao|margem/.test(key) && form.elements[key] && !form.elements[key].value) form.elements[key].value=value
      }
      form.elements.codigo_ncm.dispatchEvent(new Event('input'))
      status.textContent='Ficha aplicada. Revise os tributos e os valores específicos da operação antes de salvar.'
    }))
    box.append(actions)
    return box
  }
  function publicCard(item) {
    const box=create('article','','lookup-match')
    const source=create('a',item.source,'lookup-source')
    source.href=item.url
    source.target='_blank'
    source.rel='noreferrer'
    box.append(source,create('strong',item.name),create('small',[item.gtin,item.brand,item.quantity].filter(Boolean).join(' · ')))
    box.append(action('Usar nome e código',()=>{
      name.value=item.name.slice(0,name.maxLength)
      gtin.value=item.gtin
      status.textContent='Identificação preenchida. Confira o NCM sugerido e revise a tributação.'
    }))
    if (item.classifications.length) {
      const choices=create('div','','ncm-results')
      choices.append(...item.classifications.map(candidate=>classificationButton(form,candidate)))
      box.append(choices)
    }
    return box
  }

  async function search(input,makePublic) {
    clearTimeout(timer)
    controller?.abort()
    const kind=input===gtin?'barcode':'name'
    const term=input.value.trim()
    results.replaceChildren()
    if (productLookup.hidden) return
    const privateMinimum=term.length>=3
    if (kind==='barcode'?!/^(?:\d{8}|\d{12,14})$/.test(term):!privateMinimum) {
      status.textContent=kind==='barcode'?'Digite ou leia um código completo de 8, 12, 13 ou 14 dígitos.':'Digite pelo menos três caracteres do nome.'
      return
    }
    const request=controller=new AbortController()
    const external=makePublic && (kind==='barcode'||term.length>=5)
    status.textContent='Procurando dados do produto…'
    try {
      const url=new URL(productLookup.dataset.productLookup,location.origin)
      url.search=new URLSearchParams({tipo:kind,q:term,publico:external?'1':'0'})
      const response=await fetch(url,{signal:AbortSignal.any([request.signal,AbortSignal.timeout(8000)]),redirect:'error'})
      if (request.signal.aborted) return
      if (response.status===400) {
        status.textContent=(await response.json()).error
        return
      }
      if (!response.ok) throw new Error('Consulta indisponível')
      const data=await response.json()
      if (request.signal.aborted) return
      results.append(...data.matches.map(companyCard),...data.publicItems.map(publicCard))
      if (data.classifications.length) {
        const section=create('section','','lookup-match')
        section.append(create('strong','Sugestões de NCM pelo nome'),create('small','Classif / Siscomex. Confira a descrição da mercadoria.'))
        const choices=create('div','','ncm-results')
        choices.append(...data.classifications.map(item=>classificationButton(form,item)))
        section.append(choices)
        results.append(section)
      }
      const found=data.matches.length||data.publicItems.length||data.classifications.length
      if (data.publicState==='unavailable') {
        status.textContent=found?'Resultados locais disponíveis. O catálogo público está temporariamente indisponível.':
          'Catálogo público indisponível. Use a consulta de NCM ou importe o XML do fornecedor.'
      } else {
        status.textContent=found?'Confira a fonte e escolha os dados que deseja preencher.':
          'Nenhum resultado. Experimente um nome mais completo ou importe o XML do fornecedor.'
      }
    } catch {
      if (!request.signal.aborted) status.textContent='A consulta não respondeu. Você pode preencher a ficha ou importar o XML.'
    }
  }

  for (const input of [name,gtin]) input.addEventListener('input',()=>{
    lastField=input
    clearTimeout(timer)
    controller?.abort()
    results.replaceChildren()
    timer=setTimeout(()=>search(input,true),input===gtin?440:780)
  })
  gtin.addEventListener('keydown',event=>{
    if (event.key==='Enter'&&!productLookup.hidden&&gtin.value.trim()) {
      event.preventDefault()
      lastField=gtin
      search(gtin,true)
    }
  })
  manual.addEventListener('click',()=>{
    const input=lastField.value.trim()?lastField:(gtin.value.trim()?gtin:name)
    search(input,true)
  })
  typeField?.addEventListener('change',()=>{
    clearTimeout(timer)
    controller?.abort()
    results.replaceChildren()
    status.textContent='Digite o nome ou leia o código de barras para pesquisar.'
  })
}

const cestBox=document.querySelector('[data-cest-url]')
if (cestBox) {
  const form=cestBox.closest('form')
  const ncm=form.elements.codigo_ncm
  const status=cestBox.querySelector('[data-cest-status]')
  const results=cestBox.querySelector('[data-cest-results]')
  let timer, controller
  async function refreshCest() {
    controller?.abort()
    results.replaceChildren()
    const code=ncm.value.trim().replaceAll('.','')
    cestBox.hidden=ncm.disabled||!/^\d{8}$/.test(code)
    if (cestBox.hidden) return
    const request=controller=new AbortController()
    status.textContent='Consultando os anexos do CONFAZ…'
    try {
      const url=new URL(cestBox.dataset.cestUrl,location.origin)
      url.search=new URLSearchParams({tipo:'ncm',q:code})
      const response=await fetch(url,{signal:AbortSignal.any([request.signal,AbortSignal.timeout(5000)]),redirect:'error'})
      if (!response.ok) throw new Error('Consulta indisponível')
      const data=await response.json()
      if (request.signal.aborted) return
      const date=data.cestSnapshot.split('-').reverse().join('/')
      status.textContent=data.cest.length?'CONFAZ · tabela de '+date+'. Confirme a descrição e a aplicação ao seu produto.':
        'Nenhum CEST associado nessa tabela. Confira a legislação aplicável.'
      for (const item of data.cest) {
        const button=document.createElement('button')
        button.type='button'
        const strong=document.createElement('strong')
        strong.textContent=item.code
        button.append(strong,document.createTextNode(' '+item.description))
        button.addEventListener('click',()=>{
          form.elements.codigo_cest.value=item.code
          form.elements.codigo_cest.focus()
        })
        results.append(button)
      }
    } catch {
      if (!request.signal.aborted) status.textContent='A consulta de CEST não respondeu.'
    }
  }
  ncm.addEventListener('input',()=>{
    clearTimeout(timer)
    controller?.abort()
    timer=setTimeout(refreshCest,180)
  })
  typeField?.addEventListener('change',refreshCest)
  refreshCest()
}
