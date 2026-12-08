const area=document.querySelector('[data-offline]')
if (area) initializeOffline()

function initializeOffline() {
  const form=area.querySelector('form')
  const password=form.elements.passphrase
  const status=area.querySelector('[data-offline-status]')
  const listing=area.querySelector('[data-offline-list]')
  const tools=area.querySelector('[data-offline-tools]')
  const summary=area.querySelector('[data-offline-count]')
  const prepare=area.querySelector('[data-offline-prepare]')
  const unlock=area.querySelector('[data-offline-unlock]')
  const sync=area.querySelector('[data-offline-sync]')
  let state,key,salt,db,wait=false,locked=false
  const encoder=new TextEncoder()
  const duration=24*3600000

  if (!window.indexedDB||!globalThis.crypto?.subtle) {
    status.textContent='O armazenamento criptografado está indisponível neste navegador.'
    for (const button of form.querySelectorAll('button')) button.disabled=true
    return
  }
  function database() {
    if (db) return db
    db=new Promise((resolve,reject)=>{
      const request=indexedDB.open('orlevet-fila-local',1)
      request.onupgradeneeded=()=>request.result.createObjectStore('vaults')
      request.onsuccess=()=>resolve(request.result)
      request.onerror=()=>reject(request.error)
    })
    return db
  }
  async function read(id) {
    const storage=await database()
    return new Promise((resolve,reject)=>{
      const request=storage.transaction('vaults').objectStore('vaults').get(id)
      request.onsuccess=()=>resolve(request.result)
      request.onerror=()=>reject(request.error)
    })
  }
  async function write(id,value) {
    const storage=await database()
    return new Promise((resolve,reject)=>{
      const transaction=storage.transaction('vaults','readwrite')
      transaction.objectStore('vaults').put(value,id)
      transaction.oncomplete=()=>resolve()
      transaction.onerror=()=>reject(transaction.error)
      transaction.onabort=()=>reject(transaction.error)
    })
  }
  const scoped=callback=>navigator.locks?navigator.locks.request('orlevet-fila-local',callback):callback()
  async function derive(phrase,storedSalt) {
    const seed=await crypto.subtle.importKey('raw',encoder.encode(phrase),'PBKDF2',false,['deriveKey'])
    return crypto.subtle.deriveKey({name:'PBKDF2',salt:storedSalt,iterations:240000,hash:'SHA-256'},seed,
      {name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  }
  async function openVault(vault,vaultKey) {
    const content=await crypto.subtle.decrypt({name:'AES-GCM',iv:vault.iv},vaultKey,vault.data)
    return JSON.parse(new TextDecoder().decode(content))
  }
  async function persist() {
    const iv=crypto.getRandomValues(new Uint8Array(12))
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,encoder.encode(JSON.stringify(state)))
    await write(state.identity,{iv,salt,data})
    await write('last',state.identity)
  }
  async function latest() {
    const recent=await read(state.identity)
    if (recent) state=await openVault(recent,key)
  }
  function validated(snapshot) {
    if (!/^[0-9a-f]{64}$/.test(snapshot.identity)||!Array.isArray(snapshot.cases)||!Array.isArray(snapshot.appointments)) throw new Error()
    return snapshot
  }
  async function fetchSnapshot(base) {
    const result=await fetch(base+'/offline/fila',{cache:'no-store'})
    if (result.redirected||!result.ok) throw new Error('Entre na mesma conta da Orlevet para atualizar a fila.')
    return validated(await result.json())
  }
  function protectExpiry() {
    return state.updated+duration<Date.now()
  }
  function action(label,fn) {
    const button=document.createElement('button')
    button.type='button'
    button.className='button secondary'
    button.textContent=label
    button.addEventListener('click',fn)
    return button
  }
  const paragraph=text=>{
    const el=document.createElement('p')
    el.textContent=text
    return el
  }
  function panel(label) {
    const el=document.createElement('section')
    el.className='card section'
    const heading=document.createElement('h2')
    heading.textContent=label
    el.append(heading)
    return el
  }
  function render() {
    listing.replaceChildren()
    tools.hidden=!state
    if (!state) { summary.textContent='';return }
    const stale=protectExpiry()
    const count=state.queue.length
    summary.textContent=count+' alteração(ões) guardada(s). '+(stale?'A cópia da fila venceu. Sincronize para atualizar.':
      'Fila de '+new Date(state.updated).toLocaleString('pt-BR')+'.')
    const section=panel('Fila deste aparelho')
    if (!stale) {
      for (const [items,type] of [[state.appointments,'arrive'],[state.cases,'stage']]) {
        for (const item of items) {
          const entry=document.createElement('div')
          entry.className='fieldwork-local-item'
          entry.append(paragraph(item.label+' · '+item.state))
          const pending=state.queue.find(change=>change.type===type&&change.id===item.id)
          if (pending) entry.append(paragraph('Alteração pendente de sincronização.'))
          else if (type==='arrive'&&item.arrive) entry.append(action('Registrar chegada na fila',()=>addChange(type,item)))
          else if (type==='stage') item.next.forEach(([step,label])=>entry.append(action('Marcar '+label,()=>addChange(type,item,step))))
          section.append(entry)
        }
      }
    }
    if (!section.querySelector('.fieldwork-local-item')) section.append(paragraph(stale?'Atualize a lista antes de iniciar novos registros.':'Nenhuma chegada ou etapa de serviço disponível.'))
    listing.append(section)
    if (count) {
      const review=panel('Alterações pendentes')
      for (const change of state.queue) {
        const item=document.createElement('div')
        item.className='fieldwork-local-item'
        item.append(paragraph(change.label+' · '+(change.failed||'Aguardando envio')))
        if (change.failed) item.append(action('Remover da fila local',()=>remove(change.token)))
        review.append(item)
      }
      listing.append(review)
    }
    sync.disabled=!navigator.onLine||wait
  }
  async function checked(fn) {
    if (wait||locked) return
    wait=true
    sync.disabled=true
    if (prepare) prepare.disabled=true
    unlock.disabled=true
    try { await scoped(fn) } catch(error) { status.textContent=error.message||'A operação local não foi concluída.' }
    finally {
      wait=false
      if (prepare) prepare.disabled=false
      unlock.disabled=false
      render()
    }
  }
  const newToken=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
  function addChange(type,item,stage) {
    checked(async()=>{
      await latest()
      if (protectExpiry()) throw new Error('A fila precisa ser atualizada antes de novos registros.')
      if (state.queue.some(change=>change.type===type&&change.id===item.id)) return
      state.queue.push({type,id:item.id,label:item.label,stage,expected_stage:item.stage,token:newToken()})
      await persist()
      status.textContent='Registrado neste aparelho. A alteração será confirmada pelo servidor ao sincronizar.'
    })
  }
  function remove(id) {
    checked(async()=>{
      await latest()
      state.queue=state.queue.filter(change=>change.token!==id)
      await persist()
      status.textContent='Alteração removida da fila deste aparelho.'
    })
  }
  async function synchronize() {
    if (!state||!navigator.onLine) return
    await checked(async()=>{
      await latest()
      let fresh=await fetchSnapshot(state.base)
      if (fresh.identity!==state.identity) throw new Error('Entre com a conta que preparou esta fila para enviar as alterações.')
      let sent=0
      for (const change of [...state.queue]) {
        if (change.failed) continue
        const body={csrf:fresh.csrf,identity:state.identity,type:change.type,id:change.id,operation:change.token}
        if (change.type==='stage') { body.stage=change.stage;body.expected_stage=change.expected_stage }
        const response=await fetch(state.base+'/offline/fila',{method:'POST',body:new URLSearchParams(body)})
        if (response.redirected) throw new Error('Entre novamente na conta para continuar a sincronização.')
        if (response.ok) {
          state.queue=state.queue.filter(item=>item.token!==change.token)
          sent++
        } else if ([400,403,404,409].includes(response.status)) {
          change.failed=response.status===409?'A etapa mudou ou o horário encerrou. Confira no painel.':
            'A ação precisa ser revista no painel antes de repetir.'
        } else throw new Error('Envio interrompido. Os registros guardados serão tentados novamente.')
        await persist()
      }
      fresh=await fetchSnapshot(state.base)
      if (fresh.identity!==state.identity) throw new Error('A conta mudou. Desbloqueie a fila novamente.')
      Object.assign(state,{cases:fresh.cases,appointments:fresh.appointments,updated:fresh.updated})
      await persist()
      status.textContent=sent?sent+' alteração(ões) confirmada(s) pelo servidor.':'Fila atualizada com a operação da empresa.'
    })
  }
  form.addEventListener('submit',event=>{
    event.preventDefault()
    if (!form.reportValidity()) return
    checked(async()=>{
      const onlineBase=area.dataset.offline
      let identity=await read('last')
      if (onlineBase&&navigator.onLine) {
        try { identity=(await fetchSnapshot(onlineBase)).identity } catch { /* A prepared vault can still be unlocked locally. */ }
      }
      if (!identity) throw new Error('Prepare a fila no painel da Orlevet com internet antes de usar este aparelho offline.')
      const vault=await read(identity)
      if (!vault) throw new Error('Ainda não há uma cópia preparada para esta conta.')
      const vaultKey=await derive(password.value,vault.salt)
      let opened
      try { opened=await openVault(vault,vaultKey) } catch { throw new Error('A frase da fila não corresponde à usada na preparação.') }
      key=vaultKey
      salt=vault.salt
      state=opened
      password.value=''
      status.textContent='Fila desbloqueada.'
    }).then(synchronize)
  })
  prepare?.addEventListener('click',()=>{
    if (!form.reportValidity()) return
    checked(async()=>{
      const base=area.dataset.offline
      const fresh=await fetchSnapshot(base)
      const previous=await read(fresh.identity)
      const nextSalt=previous?.salt||crypto.getRandomValues(new Uint8Array(16))
      const nextKey=await derive(password.value,nextSalt)
      let queue=[]
      if (previous) {
        try { queue=(await openVault(previous,nextKey)).queue } catch { throw new Error('Use a mesma frase da fila preparada anteriormente.') }
      }
      state={identity:fresh.identity,base,updated:fresh.updated,cases:fresh.cases,appointments:fresh.appointments,queue}
      salt=nextSalt
      key=nextKey
      await persist()
      password.value=''
      status.textContent='Fila criptografada neste aparelho. Mantenha a frase para desbloquear quando precisar.'
    })
  })
  function lock() {
    if (wait) return
    state=null;key=null;salt=null
    status.textContent='Fila bloqueada.'
    password.value=''
    render()
  }
  area.querySelector('[data-offline-lock]').addEventListener('click',lock)
  sync.addEventListener('click',synchronize)
  window.addEventListener('online',synchronize)
  window.addEventListener('offline',render)
  window.addEventListener('pagehide',()=>{state=null;key=null;salt=null;locked=true})
  if ('serviceWorker' in navigator&&area.dataset.offline) navigator.serviceWorker.register('/sw.js').catch(()=>{})
}
