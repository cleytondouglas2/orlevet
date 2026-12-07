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
