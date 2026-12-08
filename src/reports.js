import { e, field, icon, link, card, dataTable, empty, shell, layout } from './view.js'
import { dayKey } from './pages.js'
import { money } from './pdv.js'
import { availableReports, readReport, reportCap } from './report-catalog.js'
import { csvFile, excelFile, reportPdf } from './report-files.js'

const displayDate=value=>value.split('-').reverse().join('/')
const integer=new Intl.NumberFormat('pt-BR')
const dateTime=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'})
const statusIcon={'Recepção':'calendar','Pet shop':'cart','Estoque':'box','Fiscal':'file','Financeiro':'wallet',
  'Clínica veterinária':'activity','Banho e tosa':'paw','Hotel e creche':'building','Internação':'activity','Exames':'file','Gestão':'grid'}
const future=new Set(['reforcos','medicacoes','lotes','contas','agenda','pedidos-agenda'])
const isNumber=column=>['number','money'].includes(column.kind)

function filtersFor(params,report,validDate,bad) {
  const today=dayKey()
  const monthStart=today.slice(0,7)+'-01'
  const coming=dayKey(new Date(Date.now()+30*86400000))
  const from=report.period&&(params.get('de')||monthStart)
  const to=report.period&&(params.get('ate')||(future.has(report.id)?coming:today))
  if (report.period&&(!validDate(from)||!validDate(to)||from>to)) bad('Escolha um período com datas válidas, do início ao fim.')
  const monthSearch=params.get('q')?.trim().slice(0,100)||''
  const selected=new Set(params.getAll('coluna'))
  const columns=report.columns.filter(column=>!selected.size||selected.has(column.key))
  const group=params.get('grupo')
  const groups=report.columns.filter(column=>!isNumber(column))
  const metric=params.get('medida')
  const metrics=report.columns.filter(isNumber)
  return {from,to,query:monthSearch,columns:columns.length?columns:report.columns,groups,metrics,
    group:group==='nenhum'?'nenhum':groups.some(column=>column.key===group)?group:report.group||'nenhum',
    metric:metric==='contagem'?'contagem':metrics.some(column=>column.key===metric)?metric:report.metric||'contagem'}
}

function cell(report,column,input,raw=false) {
  if (input===null||input===undefined||input==='') return raw?'':'—'
  const format=report.format?.[column.key]
  if (format) return format(input)
  if (column.kind==='time') return dateTime.format(Number(input))
  if (column.kind==='date') return displayDate(input)
  if (column.kind==='money') return raw?Number(input)/100:money(Number(input))
  if (column.kind==='number') return raw?Number(input):integer.format(Number(input))
  if (column.key==='day'&&report.period?.type==='local') return displayDate(input.slice(0,10))+' '+input.slice(11,16)
  return String(input)
}

function chartModel(report,rows,filters) {
  if (filters.group==='nenhum') return null
  const column=report.columns.find(column=>column.key===filters.group)
  const metric=report.columns.find(column=>column.key===filters.metric)
  const groups=new Map()
  let total=0
  for (const row of rows) {
    const label=cell(report,column,row[column.key])
    const value=metric?Number(row[metric.key]||0):1
    groups.set(label,(groups.get(label)||0)+value)
    total+=value
  }
  const ordered=[...groups].sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]))
  return {column,metric,total,groups:ordered.slice(0,8),count:groups.size}
}
const displayMetric=(metric,value)=>metric?.kind==='money'?money(value):integer.format(value)
function chartView(model) {
  if (!model?.groups.length) return ''
  const max=Math.max(1,...model.groups.map(([,value])=>Math.abs(value)))
  return `<section class="report-chart card section"><div><h2>${e(model.metric?.label||'Registros')} por ${e(model.column.label.toLowerCase())}</h2>
    <p>${model.count>8?'Mostrando as oito maiores categorias em valor absoluto.':'Distribuição dos registros filtrados.'}</p></div>
    <ul>${model.groups.map(([label,value])=>`<li><span>${e(label)}</span><div class="report-bar" aria-hidden="true"><span${value<0?' class="negative"':''} style="--bar:${Math.abs(value)*100/max}%"></span></div><strong>${e(displayMetric(model.metric,value))}</strong></li>`).join('')}</ul></section>`
}

function renderReports(ctx,root,available,report,filters,result,caption,headers,rows,model,urls) {
  const filterLinks=available.reduce((areas,item)=>{
    const items=areas.get(item.area)||[]
    items.push(item)
    return areas.set(item.area,items)
  },new Map())
  return shell(ctx,'Relatórios',`<div class="report-workspace">
    <section class="report-hero"><div><p>${icon('trend')} Inteligência de gestão</p><h1>Central de relatórios</h1><p>${e(ctx.company.name)}</p></div>
      <div class="report-hero-number"><strong>${available.length}</strong><span>relatórios disponíveis</span></div></section>
    <div class="report-layout">
      <details class="report-catalog card section" open><summary>Explorar relatórios</summary>
        <nav class="report-directory" aria-label="Catálogo de relatórios"><label class="field" data-report-catalog-search hidden><span>Buscar no catálogo</span><input type="search" placeholder="Ex.: vacinas, vendas"></label>
        ${[...filterLinks].map(([area,items])=>`<div class="report-category"><h3>${icon(statusIcon[area]||'file')}${e(area)}</h3>
          ${items.map(item=>`<a href="${e(root)}?tipo=${item.id}" ${item.id===report.id?'aria-current="page"':''}>${e(item.title)}</a>`).join('')}</div>`).join('')}
        <p data-report-catalog-empty hidden>Nenhum relatório encontrado.</p>
      </nav></details>
      <div class="report-results">
        <section class="card section report-filters"><div><h2>${e(report.title)}</h2><p>${e(report.description)}</p></div>
          <form method="get" action="${e(root)}" data-report-filters>
            <input type="hidden" name="tipo" value="${report.id}">
            <div class="report-filter-grid">${report.period?field('De','de',{type:'date',value:filters.from,required:true})+
              field('Até','ate',{type:'date',value:filters.to,required:true}):''}${field('Buscar nos dados','q',{type:'search',max:100,value:filters.query,placeholder:'Nome, situação ou categoria'})}</div>
            <details><summary>Personalizar gráfico e colunas</summary>
              <div class="report-filter-grid">${field('Agrupar por','grupo',{value:filters.group,required:true,choices:[['nenhum','Sem gráfico'],...filters.groups.map(c=>[c.key,c.label])]})}
              ${field('Medida do gráfico','medida',{value:filters.metric,required:true,choices:[['contagem','Contagem de registros'],...filters.metrics.map(c=>[c.key,c.label])]})}</div>
              <fieldset class="report-columns"><legend>Colunas da tabela e dos arquivos</legend>${report.columns.map(c=>`<label><input type="checkbox" name="coluna" value="${c.key}" ${filters.columns.includes(c)?'checked':''}> ${e(c.label)}</label>`).join('')}</fieldset>
            </details>
            <div class="report-actions"><button type="submit" class="button primary">${icon('search')} Aplicar filtros</button>
              <a class="button secondary" href="${e(root)}?tipo=${report.id}">Limpar</a></div>
          </form>
          <div class="report-saved" data-report-library="${ctx.company.id}:${ctx.user.id}" hidden>
            <form data-report-save>${field('Nome da visualização','nome',{max:60,required:true,placeholder:'Ex.: estoque semanal'})}
              <button class="button secondary" type="submit">${icon('plus')} Salvar visualização</button></form>
            <ul data-report-views></ul><p data-report-feedback role="status"></p>
          </div>
        </section>
        <div class="report-summary">
          <div><span>Registros exibidos</span><strong>${integer.format(rows.length)}${result.truncated?'+':''}</strong></div>
          <div><span>Recorte</span><strong>${e(caption)}</strong></div>
          ${model?.metric?`<div><span>${e(model.metric.label)} agrupado</span><strong>${e(displayMetric(model.metric,model.total))}</strong></div>`:''}
        </div>
        ${result.truncated?`<p class="notice">Foram exibidos os primeiros ${integer.format(reportCap)} registros. Reduza o período ou refine a busca para exportar o recorte completo.</p>`:''}
        ${chartView(model)}
        ${card('Resultados',`<div class="report-actions report-downloads">
          ${link('Excel',urls('xlsx'),'file')}${link('CSV',urls('csv'),'file')}${link('PDF',urls('pdf'),'file')}${link('Imprimir',urls('imprimir'),'file')}
        </div>${rows.length?dataTable(headers,rows.slice(0,100).map(row=>row.map(e))):empty('search','Nenhum registro encontrado','Tente outro período ou termo de busca.')}`
        + (rows.length>100?`<p class="section-subtitle">Prévia de 100 registros. Os arquivos incluem os ${integer.format(rows.length)} registros exibidos.</p>`:'') )}
      </div>
    </div>
    </div>`,{styles:['/assets/reports.css'],scripts:['/assets/reports.js']})
}

export async function reportsRoute(ctx,root,{bad,missing,forbidden,validDate}) {
  const available=availableReports(ctx.company)
  if (!available.length) forbidden()
  const params=ctx.url.searchParams
  const type=params.get('tipo')
  const report=type?available.find(item=>item.id===type):available[0]
  if (!report) missing()
  const format=params.get('formato')
  if (format&&!['csv','xlsx','pdf','imprimir'].includes(format)) missing()
  const filters=filtersFor(params,report,validDate,bad)
  const result=await readReport(ctx.db,ctx.company,ctx.user,report,filters)
  const headers=filters.columns.map(column=>column.label)
  const rows=result.rows.map(row=>filters.columns.map(column=>cell(report,column,row[column.key],['csv','xlsx'].includes(format))))
  const caption=report.period?`${displayDate(filters.from)} a ${displayDate(filters.to)}`:'Cadastro atual'
  const filename='orlevet-'+report.id+(filters.to?'-'+filters.to:'')
  const availability=`${integer.format(rows.length)} registros${result.truncated?' (limite de exportação)':''}`
  if (format==='csv') return {file:csvFile(headers,rows),filename:filename+'.csv',type:'text/csv; charset=utf-8'}
  if (format==='xlsx') return {file:excelFile(headers,rows),filename:filename+'.xlsx',type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}
  if (format==='pdf') return {file:await reportPdf({company:ctx.company,title:report.title,caption,headers,rows,
    labels:[availability,filters.query?'Busca: '+filters.query:''].filter(Boolean),logo:ctx.company.logo}),filename:filename+'.pdf',type:'application/pdf'}
  if (format==='imprimir') return {html:layout(report.title,`<main class="report-print"><div class="report-print-controls"><a class="button secondary" href="${e(root+'?'+new URLSearchParams([...params].filter(([key])=>key!=='formato')))}">Voltar</a>
    <button class="button primary" data-report-print type="button">Imprimir relatório</button></div>
    <p>${e(ctx.company.name)}</p><h1>${e(report.title)}</h1><p>${e(caption)} · ${e(availability)}</p>
    ${dataTable(headers,rows.map(row=>row.map(e)))}</main>`,{styles:['/assets/reports.css'],scripts:['/assets/reports.js']})}
  const exportParams=new URLSearchParams({tipo:report.id})
  if (report.period) {
    exportParams.set('de',filters.from)
    exportParams.set('ate',filters.to)
  }
  if (filters.query) exportParams.set('q',filters.query)
  for (const column of filters.columns) exportParams.append('coluna',column.key)
  const links=format=>root+'?'+exportParams+'&formato='+format
  return {html:renderReports(ctx,root,available,report,filters,result,caption,headers,rows,chartModel(report,result.rows,filters),links)}
}
