import {randomBytes} from 'node:crypto'
import {all,audit,insertId,one,run,transaction} from './db.js'
import {button,card,csrf,e,field,flash,headline,link,shell} from './view.js'
import {retailModule} from './plans.js'
import {sectors,serviceTemplates,packageTemplates,petGoods} from './catalog/pet-items.js'

export const brl=n=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n/100)
const sku=()=> 'PET-S-'+randomBytes(8).toString('hex').toUpperCase()
const labels={service:'Serviço avulso',extra:'Adicional',package:'Pacote'}
const goods=Object.entries(petGoods).flatMap(([group,items],i)=>items.map((name,j)=>({group,name,key:i+'-'+j})))
export const suggestedProductName=key=>goods.find(row=>row.key===key)?.name||''
const post=(ctx,path,body)=>`<form class="stack" method="post" action="${e(path)}">${csrf(ctx)}${body}</form>`
const hidden=(key,val)=>`<input type="hidden" name="${key}" value="${e(val)}">`
const priceField=(price)=>field('Preço (R$)','amount',{required:true,max:12,value:price?(price/100).toFixed(2).replace('.',','):'',placeholder:'Ex.: 59,90',inputmode:'decimal'})
const num=(raw,min,max,errors,label)=>{
  if (!/^\d{1,10}$/.test(raw||'')||Number(raw)<min||Number(raw)>max) errors.bad('Confira '+label+'.')
  return Number(raw)
}
export function catalogItems(ctx,sector){
  return all(ctx.db,`SELECT p.id,p.name,p.price,p.sku,m.category,m.active,m.composition,m.validity,m.template
    FROM pet_service_catalog m JOIN products p ON p.company_id=m.company_id AND p.id=m.product_id
    WHERE m.company_id=? AND m.sector=? ORDER BY m.category,p.name,p.id`,ctx.company.id,sector)
}
export async function petCatalogRoute(ctx,sector,errors){
  if (ctx.company.role!=='owner'||!retailModule(ctx.company)) errors.forbidden()
  const root=ctx.base+'/empresa/'+ctx.company.slug
  const path=root+'/catalogo-pet/'+sector
  if (sector==='produtos') {
    if (ctx.method!=='GET') errors.missing()
    const fold=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
    const q=(ctx.url.searchParams.get('q')||'').trim().slice(0,90)
    return {html:shell(ctx,'Modelos de produtos',headline('Modelos de produtos pet','Selecione um modelo e complete o cadastro com preço, SKU e código de barras, se houver.',link('Voltar ao estoque',root+'/estoque','box'))+
      `<form method="get" class="stack">${field('Buscar modelo','q',{value:q,type:'search',max:90})}${button('Buscar','search')}</form>`+
      Object.keys(petGoods).map(group=>{
        const rows=goods.filter(g=>g.group===group&&fold(g.name).includes(fold(q)))
        return rows.length?card(group,`<div class="service-actions">${rows.map(g=>link(g.name,root+'/estoque?acao=cadastrar&modelo='+g.key+'#form-produto','plus')).join('')}</div>`):''
      }).join(''),{styles:['/assets/service-panels.css']})}
  }
  if (!Object.hasOwn(sectors,sector)) errors.missing()
  const models=Object.entries(serviceTemplates[sector]).flatMap(([category,names])=>names.map((name,i)=>({category,name,key:sector+':'+category+':'+i})))
  if (ctx.method==='POST') {
    const {db,company,user,form}=ctx
    const {bad,missing,conflict,value,select}=errors
    await transaction(db,async()=>{
      const items=await catalogItems(ctx,sector)
      const product=form.get('product')
      const current=product?items.find(i=>String(i.id)===product):null
      if (product&&!current) missing()
      if (select(form,'action',['save','toggle'])==='toggle'){
        if (!current) missing()
        if (!current.active&&current.category==='package'&&JSON.parse(current.composition).some(line=>!items.some(i=>i.id===line.id&&i.active)))
          conflict('Ative primeiro os componentes do pacote.')
        await run(db,'UPDATE pet_service_catalog SET active=? WHERE company_id=? AND product_id=?',current.active?0:1,company.id,current.id)
        await audit(db,company.id,user.id,'Disponibilidade do catálogo alterada',current.id)
        return
      }
      const key=form.get('template')
      const model=key?models.find(i=>i.key===key):null
      if (key&&(!model||items.some(i=>i.template===key))) conflict('Modelo inválido ou já cadastrado.')
      const category=current?.category||model?.category||select(form,'category',Object.keys(labels))
      const name=model?.name||value(form,'name',90,true)
      const raw=value(form,'amount',12,true)
      if (!/^\d{1,7}(?:,\d{1,2})?$/.test(raw)) bad('Informe um preço como 59,90.')
      const [units,decimal='']=raw.split(',')
      const price=Number(units)*100+Number(decimal.padEnd(2,'0'))
      if (price<=0||price>100000000) bad('Informe um preço positivo de até R$ 1.000.000,00.')
      if (items.some(i=>i.id!==current?.id&&i.name.toLowerCase()===name.toLowerCase())) conflict('Já existe um item com esse nome neste setor.')
      const validity=category==='package'?num(form.get('validity'),1,730,errors,'a validade do pacote'):null
      const old=JSON.parse(current?.composition||'[]')
      const composition=category==='package'?items.filter(i=>i.category!=='package'&&(i.active||old.some(l=>l.id===i.id))).flatMap(i=>{
        const quantity=num(form.get('qty_'+i.id)||'0',0,100,errors,'a quantidade de '+i.name)
        return quantity?[{id:i.id,name:i.name,quantity}]:[]
      }):[]
      if (category==='package'&&(!composition.length||composition.length>30)) bad('O pacote deve incluir de 1 a 30 itens diferentes.')
      let id=current?.id
      if (id) {
        await run(db,'UPDATE products SET name=?,price=? WHERE company_id=? AND id=?',name,price,company.id,id)
        await run(db,'UPDATE pet_service_catalog SET validity=?,composition=? WHERE company_id=? AND product_id=?',validity,JSON.stringify(composition),company.id,id)
      } else {
        id=await insertId(db,"INSERT INTO products(company_id,name,sku,price,created_at,item_type) VALUES (?,?,?,?,?,'service')",company.id,name,sku(),price,Date.now())
        await run(db,'INSERT INTO pet_service_catalog(company_id,product_id,sector,category,template,validity,composition) VALUES (?,?,?,?,?,?,?)',
          company.id,id,sector,category,model?.key||null,validity,JSON.stringify(composition))
      }
      await audit(db,company.id,user.id,'Catálogo pet atualizado',id)
    })
    return {redirect:path+'?salvo'}
  }
  const items=await catalogItems(ctx,sector)
  const common=(name='',price=0)=>field('Nome','name',{value:name,required:true,max:90})+priceField(price)
  const components=(validity=30,preset={},old=[])=>field('Validade após pagamento (dias)','validity',{type:'number',value:validity,required:true})+
    '<fieldset class="service-choice-grid"><legend>Quantidades incluídas</legend>'+items.filter(i=>i.category!=='package'&&(i.active||old.some(l=>l.id===i.id))).map(i=>
    `<label>${e(i.name)} <input type="number" name="qty_${i.id}" min="0" max="100" step="1" value="${old.find(l=>l.id===i.id)?.quantity??preset[i.name]??0}"></label>`).join('')+'</fieldset>'
  const packageForm=(name='',days=30,preset={})=>post(ctx,path,hidden('action','save')+hidden('category','package')+common(name)+components(days,preset)+button('Salvar pacote','check'))
  const active=items.some(i=>i.active&&i.category!=='package')
  const catalog=items.map(i=>`<details class="card section"><summary>${e(i.name)} · ${e(labels[i.category])} · ${e(brl(i.price))}${i.active?'':' · Inativo'}</summary>
    ${post(ctx,path,hidden('action','save')+hidden('product',i.id)+common(i.name,i.price)+(i.category==='package'?components(i.validity,{},JSON.parse(i.composition)):'')+button('Salvar alterações','check'))}
    ${post(ctx,path,hidden('action','toggle')+hidden('product',i.id)+button(i.active?'Desativar':'Reativar'))}</details>`).join('')
  const modelsPanel=Object.entries(labels).filter(([key])=>key!=='package').map(([key,title])=>card(title+' · modelos',models.filter(i=>i.category===key&&!items.some(row=>row.template===i.key)).map(i=>
    `<details><summary>${e(i.name)}</summary>${post(ctx,path,hidden('action','save')+hidden('template',i.key)+priceField(0)+button('Ativar modelo','plus'))}</details>`).join('')||'<p>Todos os modelos já foram cadastrados.</p>')).join('')
  const presets=packageTemplates[sector].map(([name,days,preset])=>{
    const missing=Object.keys(preset).filter(n=>!items.some(i=>i.active&&i.name===n))
    return `<details><summary>${e(name)}</summary>${missing.length?`<p>Ative primeiro: ${e(missing.join(', '))}.</p>`:packageForm(name,days,preset)}</details>`
  }).join('')
  return {html:shell(ctx,'Catálogo · '+sectors[sector],headline('Catálogo · '+sectors[sector],'Defina os preços da empresa, combine itens e ajuste a validade de cada pacote.',link('Voltar ao setor',root+'/cuidados?area='+sector,'chevron'))+
    flash(ctx.url.searchParams.has('salvo')?'Catálogo atualizado.':'')+card('Itens cadastrados',catalog||'<p>Comece ativando um modelo ou cadastre um item.</p>')+
    `<div class="form-grid"><div>${modelsPanel}${card('Cadastrar serviço ou adicional',post(ctx,path,hidden('action','save')+common()+field('Tipo','category',{choices:[['service',labels.service],['extra',labels.extra]],required:true})+button('Cadastrar','plus')))}</div>
    <div>${card('Montar pacote personalizado',active?packageForm():'<p>Ative pelo menos um serviço para montar um pacote.</p>')}${card('Modelos de pacotes',presets)}</div></div>`,
    {styles:['/assets/service-panels.css']})}
}

const paidPackages=`SELECT p.case_id,p.lines,c.pet_id,c.client_id,s.closed_at FROM pet_case_catalog p
  JOIN care_cases c ON c.company_id=p.company_id AND c.id=p.case_id
  JOIN pet_case_sales l ON l.company_id=p.company_id AND l.case_id=p.case_id AND l.released_at IS NULL
  JOIN sales_carts s ON s.company_id=l.company_id AND s.id=l.cart_id AND s.closed_at IS NOT NULL AND s.cancelled_at IS NULL
  WHERE p.company_id=? AND c.kind=? AND c.outcome='completed' AND p.package_case_id IS NULL AND s.closed_at>=?`
const day=86400000
export async function packageBalances(ctx,sector,pet){
  const rows=await all(ctx.db,paidPackages+(pet?' AND c.pet_id=? AND c.client_id=?':'')+' ORDER BY s.closed_at DESC',ctx.company.id,sector,Date.now()-730*day,...(pet?[pet.id,pet.client_id]:[]))
  if (!rows.length) return []
  const used=await all(ctx.db,`SELECT p.package_case_id,p.package_product_id,COUNT(*) AS used FROM pet_case_catalog p
    JOIN care_cases c ON c.company_id=p.company_id AND c.id=p.case_id
    WHERE p.company_id=? AND p.package_case_id IS NOT NULL AND (c.outcome IS NULL OR c.outcome='completed')
    GROUP BY p.package_case_id,p.package_product_id`,ctx.company.id)
  return rows.flatMap(row=>JSON.parse(row.lines).filter(line=>line.category==='package'&&row.closed_at+line.validity*day>Date.now())
    .flatMap(line=>line.components.map(item=>({
      ...item,pet:row.pet_id,client:row.client_id,case:row.case_id,package:line.name,
      left:item.quantity-(used.find(u=>u.package_case_id===row.case_id&&u.package_product_id===item.id)?.used||0)
    })).filter(item=>item.left>0)))
}

export async function serviceSelection(ctx,sector,pet,errors){
  const {form}=ctx
  const service=form.get('service_product')
  const extras=form.getAll('service_extras')
  const redemption=form.get('use_package')
  if (!service&&!extras.length&&!redemption) return null
  const {bad,conflict}=errors
  if (!Object.hasOwn(sectors,sector)) bad('Seleção de catálogo fora do setor.')
  if (service&&redemption) bad('Escolha um serviço novo ou use um saldo do pacote.')
  const items=(await catalogItems(ctx,sector)).filter(i=>i.active)
  if (extras.length>12||new Set(extras).size!==extras.length) bad('Selecione até 12 adicionais diferentes.')
  const lines=[]
  let debit=null
  if (redemption){
    if (!/^\d+:\d+$/.test(redemption)) bad('Selecione um saldo de pacote válido.')
    const balance=(await packageBalances(ctx,sector,pet)).find(i=>i.case+':'+i.id===redemption)
    if (!balance) conflict('Este pacote não tem saldo válido para este pet e tutor.')
    debit={case:balance.case,id:balance.id}
    lines.push({id:balance.id,name:balance.name,quantity:1,price:0,category:'credit'})
  } else {
    const item=items.find(i=>String(i.id)===service&&i.category!=='extra')
    if (!item) bad('Selecione um serviço ativo deste setor.')
    const quantity=item.category==='package'?1:num(form.get('service_quantity')||'1',1,100,errors,'a quantidade')
    const components=JSON.parse(item.composition)
    if (item.category==='package'&&components.some(c=>!items.some(i=>i.id===c.id))) conflict('Este pacote tem um serviço inativo.')
    lines.push({id:item.id,name:item.name,sku:item.sku,category:item.category,quantity,price:item.price,validity:item.validity,components})
  }
  for (const key of extras){
    const item=items.find(i=>i.category==='extra'&&String(i.id)===key)
    if (!item) bad('Selecione adicionais ativos deste setor.')
    lines.push({id:item.id,name:item.name,sku:item.sku,category:item.category,quantity:1,price:item.price})
  }
  const total=lines.reduce((sum,line)=>sum+line.price*line.quantity,0)
  if (total>100000000) bad('O valor do atendimento supera o limite do caixa.')
  return {lines,total,debit}
}
