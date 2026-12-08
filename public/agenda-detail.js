for(const block of document.querySelectorAll('[data-agenda-details]')){
  const cfg=JSON.parse(block.dataset.agendaDetails)
  const retail=cfg.retail||{}
  const form=block.closest('form')
  const {service,pet,starts_at:date,appointment_item:item,appointment_custom:custom,return_origin:origin,visit_address:address}=form.elements
  const vet=form.elements.veterinarian, professional=form.elements.professional
  const sections=Object.fromEntries(['items','complaint','return','home'].map(key=>[key,block.querySelector('[data-agenda-'+key+']')]))
  const refresh=(select,options)=>{
    const prior=select.value
    select.replaceChildren(new Option('Selecione',''),...options.map(([value,label])=>new Option(label,value)))
    if(options.some(([v])=>String(v)===prior)) select.value=prior
  }
  const display=(key,show)=>{
    const section=sections[key]
    section.hidden=!show
    for(const input of section.querySelectorAll('input,select,textarea')) input.disabled=!show
  }
  let previousService,previousPet
  const open=()=>{
    const s=service.value
    if(previousService!==undefined&&(s!==previousService||previousPet!==pet.value)){item.value='';custom.value='';origin.value=''}
    previousService=s;previousPet=pet.value
    if(vet){
      const applicable=!Object.hasOwn(retail,s)&&s!=='Banho e tosa'&&s!=='Hospedagem'
      vet.disabled=!applicable
      const label=vet.closest('label')
      if(label) label.hidden=!applicable
      professional.required=!applicable||!vet.value
    }
    const list=retail[s]||cfg.pets[pet.value]?.[s]||cfg.options[s]
    const hasItems=Boolean(list)||s==='Vacinação'||s==='Cirurgia'
    display('items',hasItems);display('complaint',s==='Consulta');display('return',s==='Retorno');display('home',s==='Atendimento domiciliar')
    refresh(item,list||[])
    item.required=hasItems&&!custom.value&&Boolean(list?.length)
    custom.required=hasItems&&!item.value&&!list?.length
    item.setCustomValidity(item.value&&custom.value?'Selecione um item ou informe outro, sem preencher os dois.':'')
    address.required=s==='Atendimento domiciliar'
    origin.required=s==='Retorno'
    const used=cfg.returns.find(r=>String(r.pet_id)===pet.value&&r.month===date.value.slice(0,7))?.n||0
    const options=(used>=cfg.limit?[]:cfg.origins).filter(r=>{
      const delta=Date.parse(date.value.slice(0,10))-Date.parse(r.starts_at.slice(0,10))
      return String(r.pet_id)===pet.value&&date.value>r.starts_at&&delta<=30*86400000
    }).map(r=>[r.id,r.starts_at.slice(0,10).split('-').reverse().join('/')+' às '+r.starts_at.slice(11)])
    refresh(origin,options)
    block.querySelector('[data-agenda-return-info]').textContent=used>=cfg.limit?'Limite mensal atingido para este pet.':options.length?'Vincule a consulta concluída.':'Sem consulta elegível para este pet na data selecionada.'
    block.querySelector('[data-agenda-help]').textContent=hasItems&&!list?.length?'Se não houver opção cadastrada, informe o nome manualmente.':''
  }
  for(const el of [service,pet,date,item]) el.addEventListener('change',open)
  vet?.addEventListener('change',open)
  custom.addEventListener('input',open)
  open()
  block.hidden=false
  form.elements.appointment_details.disabled=false
}
