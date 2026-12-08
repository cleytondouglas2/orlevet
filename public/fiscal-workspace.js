const upload=document.querySelector('[data-stock-xml-form]')
if (upload) {
  const input=upload.querySelector('[data-stock-file]')
  const encoded=upload.querySelector('[data-stock-xml]')
  const status=upload.querySelector('[data-file-status]')
  const submit=upload.querySelector('button')
  input.addEventListener('change',()=>{
    const file=input.files[0]
    encoded.value=''
    input.setCustomValidity('')
    status.textContent=''
    submit.disabled=false
    if (!file) return
    if (!/\.xml$/i.test(file.name)||file.size<1||file.size>Number(input.dataset.max)) {
      input.setCustomValidity('Selecione um arquivo XML de até 700 KB.')
      input.reportValidity()
      return
    }
    submit.disabled=true
    const reader=new FileReader()
    reader.addEventListener('load',()=>{
      if (file!==input.files[0]) return
      encoded.value=reader.result.split(',')[1]
      status.textContent='XML pronto para consultar.'
      submit.disabled=false
    })
    reader.addEventListener('error',()=>{
      if (file!==input.files[0]) return
      input.setCustomValidity('Não foi possível ler o XML. Selecione o arquivo novamente.')
      input.reportValidity()
      submit.disabled=false
    })
    reader.readAsDataURL(file)
  })
  upload.addEventListener('submit',event=>{
    if (encoded.value) return
    event.preventDefault()
    input.setCustomValidity('Selecione o arquivo XML para consultar.')
    input.reportValidity()
  })
}

const issue=document.querySelector('[data-fiscal-issue]')
if (issue) {
  const model=issue.elements.model
  const environment=issue.elements.environment
  const consent=issue.elements.confirm_production
  const address=issue.querySelector('[data-buyer-address]')
  const production=issue.querySelector('[data-production-consent]')
  const requirements=issue.querySelector('[data-issue-requirements]')
  const submit=issue.querySelector('[data-submit-invoice]')
  const preview=issue.querySelector('[data-submit-preview]')
  const labels={nfce:'NFC-e',nfe:'NF-e'}
  const update=()=>{
    const nfe=model.value==='nfe'
    address.hidden=!nfe
    for (const input of address.querySelectorAll('input,select')) input.disabled=!nfe
    for (const input of issue.querySelectorAll('[data-required-in-nfe]')) input.required=nfe
    const needsIE=nfe&&issue.elements.buyer_ie_type.value==='1'
    issue.elements.buyer_ie.required=needsIE
    const live=environment.value==='producao'
    production.hidden=!live
    consent.required=false
    if (!live) consent.checked=false
    const ready=Boolean(model.value&&environment.value)&&issue.dataset[model.value+environment.value]==='true'
    requirements.textContent=!model.value?'Selecione o modelo fiscal.':ready?'':`${labels[model.value]} indisponível neste ambiente. Revise a configuração fiscal.`
    submit.disabled=!ready
    preview.disabled=!ready
  }
  issue.addEventListener('submit',event=>{
    if (event.submitter===preview||environment.value!=='producao'||consent.checked) return
    event.preventDefault()
    consent.required=true
    consent.reportValidity()
    consent.required=false
  })
  issue.addEventListener('change',update)
  update()
}

for (const button of document.querySelectorAll('[data-use-registration]')) {
  button.addEventListener('click',()=>{
    const input=document.querySelector('[data-fiscal-form] input[name="inscricao_estadual"]')
    input.value=button.dataset.useRegistration
    input.focus()
  })
}
