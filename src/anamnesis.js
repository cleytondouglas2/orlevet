import { breedField, breedScript } from './pet-breeds.js'
import { all, audit, insertId, one, transaction } from './db.js'
import { careRoot, displayTime, once } from './care.js'
import { extensionAssets, startForm } from './care-pages.js'
import { button, card, chip, e, empty, field, flash, headline, icon, link, shell } from './view.js'
import { petPhotoField, photoScript, photoStyle } from './photo-field.js'
import { functionOf } from './staff-functions.js'

const groups=[
  ['geral','Queixa e estado geral','activity',[
    ['disposicao','Está com menos disposição que de costume?'],['peso','Houve alteração recente de peso?'],
    ['dor','Demonstrou sinais de dor ou desconforto?'],['febre','Houve febre relatada?']]],
  ['alimentacao','Alimentação, digestão e urina','paw',[
    ['apetite','Houve alteração de apetite?'],['sede','Houve alteração no consumo de água?'],['vomito','Apresentou vômito ou regurgitação?'],
    ['fezes','Apresentou diarreia ou outra alteração nas fezes?'],['urina','Houve alteração de frequência, volume ou aspecto da urina?'],
    ['urinacao','Demonstrou dificuldade ou desconforto para urinar?'],['dieta','Segue alguma dieta prescrita ou restrição alimentar?']]],
  ['respiracao','Respiração e circulação','activity',[
    ['tosse','Apresentou tosse ou espirros frequentes?'],['respirar','Apresentou dificuldade para respirar?'],
    ['fadiga','Cansou mais rápido do que de costume?'],['desmaio','Houve desmaio ou perda de consciência?']]],
  ['pele','Pele, ouvidos, olhos e boca','search',[
    ['coceira','Apresenta coceira ou se lambe com frequência?'],['lesao','Há feridas, caroços ou falhas na pelagem?'],
    ['parasitas','Foram observadas pulgas, carrapatos ou outros parasitas?'],['ouvido','Apresenta desconforto ou secreção nos ouvidos?'],
    ['olhos','Apresenta secreção ou alteração nos olhos?'],['boca','Apresenta mau hálito, sangramento ou dificuldade para mastigar?']]],
  ['mobilidade','Mobilidade e comportamento','activity',[
    ['locomocao','Apresentou mancar ou dificuldade de locomoção?'],['movimentos','Houve tremores, crises ou movimentos incomuns?'],
    ['comportamento','Houve mudança de comportamento?'],['manuseio','Há histórico de agressividade ou medo durante o manuseio?']]],
  ['historico','Histórico de saúde','file',[
    ['doenca','Tem doença ou condição de saúde conhecida?'],['alergia','Tem alergia ou já apresentou reação adversa a algum produto?'],
    ['medicamento','Usa medicamentos ou suplementos atualmente?'],['cirurgia','Já fez cirurgia ou recebeu anestesia?'],
    ['internacao','Já esteve internado?']]],
  ['prevencao','Prevenção e reprodução','shield',[
    ['vacinas','As vacinas estão em dia segundo o tutor?'],['verme','A vermifugação está em dia segundo o tutor?'],
    ['antiparasitario','Usa controle regular de pulgas, carrapatos ou outros parasitas?'],
    ['castracao','É castrado?'],['gestacao','Há gestação, lactação ou cio relatado?']]],
  ['ambiente','Ambiente e rotina','building',[
    ['rua','Tem acesso à rua ou a áreas externas sem supervisão?'],['convivencia','Convive com outros animais?'],
    ['exposicao','Teve contato recente com animais doentes?'],['mudanca','Houve mudança recente de ambiente, alimentação ou rotina?'],
    ['exposicao_produtos','Há suspeita de contato com plantas, produtos ou objetos que possam ter sido ingeridos?']]]
]
const choices=[['sim','Sim'],['nao','Não'],['desconhecido','Não sabe'],['nao_aplicavel','Não se aplica']]
const statuses=Object.fromEntries(choices)
const assets={...extensionAssets,styles:[...extensionAssets.styles,'/assets/anamnesis.css']}
const basePath=(ctx,pet)=>careRoot(ctx)+'/pacientes/'+pet+'/anamnese'
const latest=(ctx,pet)=>one(ctx.db,`SELECT a.*,u.name AS author FROM patient_anamneses a JOIN users u ON u.id=a.author_id
  WHERE a.company_id=? AND a.pet_id=? ORDER BY a.id DESC LIMIT 1`,ctx.company.id,pet)

function submitted(form) {
  const answers={}
  const notes={}
  for (const [group,,,questions] of groups) {
    for (const [key] of questions) {
      const value=form.get('anam_'+key)
      if (Object.hasOwn(statuses,value)) answers[key]=value
    }
    notes[group]=form.get('anam_nota_'+group)||''
  }
  return {answers,notes,reason:form.get('anam_queixa')||'',respondent:form.get('anam_informante')||'',
    onset:form.get('anam_inicio')||'',sex:form.get('anam_sexo')||''}
}

export function readAnamnesis(form,{bad,value,select}) {
  const data=submitted(form)
  data.reason=value(form,'anam_queixa',800)
  data.respondent=value(form,'anam_informante',90)
  data.onset=value(form,'anam_inicio',160)
  data.sex=form.get('anam_sexo')?select(form,'anam_sexo',['Macho','Fêmea','Não sabe']):''
  for (const [group,,,questions] of groups) {
    for (const [key] of questions) {
      const marked=form.getAll('anam_'+key)
      if (marked.length>1||marked.length===1&&!Object.hasOwn(statuses,marked[0])) bad('Selecione uma resposta válida para cada pergunta.')
    }
    data.notes[group]=value(form,'anam_nota_'+group,650)
  }
  if (!data.reason&&!Object.keys(data.answers).length&&!Object.values(data.notes).some(Boolean)) {
    bad('Registre a queixa, descreva o histórico ou marque pelo menos uma resposta na anamnese.')
  }
  return data
}

export async function storeAnamnesis(ctx,pet,data) {
  const id=await insertId(ctx.db,`INSERT INTO patient_anamneses(company_id,pet_id,author_id,schema_version,answers,created_at)
    VALUES (?,?,?,?,?,?)`,ctx.company.id,pet,ctx.user.id,1,JSON.stringify(data),Date.now())
  await audit(ctx.db,ctx.company.id,ctx.user.id,'Anamnese registrada',id)
}

function questionnaire(data={}) {
  const {reason,onset,respondent,sex,answers={},notes={}}=data
  return `<section class="card section anam-context"><h2>Anamnese</h2><p>Registre as informações relatadas pelo tutor. Questões sem marcação ficam em branco.</p>
    <div class="anam-fields">${field('Quem forneceu as informações','anam_informante',{value:respondent,max:90})}
    ${field('Sexo informado','anam_sexo',{value:sex,choices:['Macho','Fêmea','Não sabe'].map(item=>[item,item])})}
    ${field('Quando começou e como evoluiu','anam_inicio',{value:onset,max:160})}</div>
    ${field('Motivo do atendimento ou observações iniciais','anam_queixa',{value:reason,max:800,multiline:true,placeholder:'Descreva a queixa ou registre que o tutor informou não haver queixas.'})}</section>
    <div class="anam-groups">${groups.map(([key,label,symbol,questions],index)=>`<details class="anam-group"${index===0||questions.some(([q])=>answers[q])||notes[key]?' open':''}>
      <summary><span class="anam-icon">${icon(symbol)}</span><strong>${label}</strong>${icon('chevron')}</summary>
      <div class="anam-questions">${questions.map(([id,question])=>`<fieldset class="anam-question"><legend>${question}</legend>
        <div>${choices.map(([value,label])=>`<label><input type="radio" name="anam_${id}" value="${value}"${answers[id]===value?' checked':''}><span>${label}</span></label>`).join('')}</div></fieldset>`).join('')}
        ${field('Detalhes sobre '+label.toLocaleLowerCase('pt-BR'),'anam_nota_'+key,{value:notes[key],max:650,multiline:true})}</div></details>`).join('')}</div>`
}

function actions(cancel,save) {
  return `<div class="anam-actions">${link('Cancelar',cancel,'x')}${button(save,'check')}</div>`
}

export async function newPatientPage(ctx,species,{form,message}={}) {
  const root=careRoot(ctx)
  const list=root+'/pacientes'
  const tutors=await all(ctx.db,'SELECT id,name FROM clients WHERE company_id=? ORDER BY name,id',ctx.company.id)
  const identity=`<div class="anam-fields">${field('Nome do paciente','name',{value:form?.get('name'),max:90,required:true})}
    ${field('Tutor','client',{value:form?.get('client'),choices:tutors.map(t=>[t.id,t.name]),required:true})}
    ${field('Espécie','species',{value:form?.get('species'),choices:species.map(item=>[item,item]),required:true})}
    ${breedField(form?.get('breed'))}${field('Data de nascimento','birth_date',{value:form?.get('birth_date'),type:'date'})}</div>`
  return shell(ctx,'Novo paciente',`<div class="anam-page">${headline('Novo paciente','Preencha o cadastro e a anamnese inicial.',link('Voltar a Pacientes',list,'chevron'))}${flash(message,'bad')}
    ${tutors.length?startForm(ctx,list,`<input type="hidden" name="anamnese_no_cadastro" value="1">${card('Identificação',identity+petPhotoField())}
      ${questionnaire(form&&submitted(form))}${actions(list,'Salvar paciente e anamnese')}`):
      card('Responsável pelo paciente',empty('users','Cadastre um tutor primeiro','O paciente precisa estar vinculado ao responsável.')+link('Cadastrar tutor',root+'/tutores','plus','primary'))}</div>`,
    {...assets,styles:[...assets.styles,photoStyle],scripts:['/assets/pet-breed-catalog.js',breedScript,photoScript]})
}

function responseDetails(record) {
  const data=JSON.parse(record.answers)
  const extra=[['Informante',data.respondent],['Sexo informado',data.sex],['Motivo do atendimento',data.reason],['Início e evolução',data.onset]].filter(([,value])=>value)
  return `<p class="anam-meta">${e(record.author)} · ${e(displayTime(record.created_at))}</p>
    ${extra.length?`<dl class="anam-answer-list">${extra.map(([label,value])=>`<div><dt>${label}</dt><dd>${e(value)}</dd></div>`).join('')}</dl>`:''}
    ${groups.map(([key,label,,questions])=>{
      const answered=questions.filter(([id])=>data.answers[id])
      const note=data.notes[key]
      if (!answered.length&&!note) return ''
      return `<section class="anam-answer-group"><h3>${label}</h3><dl class="anam-answer-list">${answered.map(([id,question])=>
        `<div><dt>${question}</dt><dd>${chip(statuses[data.answers[id]],'gray')}</dd></div>`).join('')}</dl>
        ${note?`<p class="anam-note">${e(note)}</p>`:''}</section>`
    }).join('')}`
}

export async function clinicalAnamnesis(ctx,pet) {
  const record=await latest(ctx,pet.id)
  const path=basePath(ctx,pet.id)
  return card('Anamnese informada ao estabelecimento',record?
    responseDetails(record)+link('Abrir ficha de anamnese',path,'file','primary'):
    empty('file','Nenhuma anamnese registrada','Registre as informações fornecidas pelo tutor na ficha inicial.')+link('Preencher anamnese',path+'?editar','plus','primary'))
}

async function findPatient(ctx,id,{missing}) {
  const pet=await one(ctx.db,`SELECT p.id,p.name,p.species,c.name AS tutor FROM pets p JOIN clients c ON c.company_id=p.company_id AND c.id=p.client_id
    WHERE p.company_id=? AND p.id=?`,ctx.company.id,id)
  if (!pet) missing()
  return pet
}

export async function anamnesisPage(ctx,id,errors,{form,message}={}) {
  const pet=await findPatient(ctx,id,errors)
  const path=basePath(ctx,id)
  const history=await all(ctx.db,`SELECT a.id,a.created_at,u.name AS author FROM patient_anamneses a JOIN users u ON u.id=a.author_id
    WHERE a.company_id=? AND a.pet_id=? ORDER BY a.id DESC LIMIT 25`,ctx.company.id,id)
  const current=history[0]
  const editing=!!form||ctx.url.searchParams.has('editar')||!current
  const version=ctx.url.searchParams.get('versao')
  const selected=version&&!editing?errors.numeric(version):current?.id
  const record=selected?await one(ctx.db,`SELECT a.*,u.name AS author FROM patient_anamneses a JOIN users u ON u.id=a.author_id
    WHERE a.company_id=? AND a.pet_id=? AND a.id=?`,ctx.company.id,id,selected):null
  if (selected&&!record) errors.missing()
  await audit(ctx.db,ctx.company.id,ctx.user.id,'Anamnese consultada',record?.id||id)
  const clinical=functionOf(ctx.company)==='veterinary'
  const back=careRoot(ctx)+(clinical?'/veterinaria/paciente/'+id:'/pacientes')
  const cancel=current?path:back
  const messageText=message?flash(message,'bad'):flash(ctx.url.searchParams.has('salvo')?'Anamnese salva.':'')
  return shell(ctx,'Anamnese',`<div class="anam-page">${headline('Anamnese de '+pet.name,pet.species+' · Tutor: '+pet.tutor,link(clinical?'Voltar à ficha veterinária':'Voltar a Pacientes',back,'chevron'))}
    ${messageText}${editing?startForm(ctx,path,`<input type="hidden" name="revision" value="${current?.id||0}">
      ${questionnaire(form?submitted(form):record?JSON.parse(record.answers):undefined)}${actions(cancel,'Salvar anamnese')}`):
      card(record.id===current.id?'Ficha registrada':'Versão anterior',responseDetails(record)+`<div class="anam-actions">
        ${link(record.id===current.id?'Editar anamnese':'Voltar à ficha atual',path+(record.id===current.id?'?editar':''),'file','primary')}
        ${ctx.company.crmv?link('Ver na ficha veterinária',careRoot(ctx)+'/veterinaria/paciente/'+id+'?aba=anamnese','activity'):''}</div>`)+
      (history.length>1?card('Versões da anamnese',`<ul class="anam-history">${history.map(item=>`<li>${link(displayTime(item.created_at)+' · '+item.author,path+'?versao='+item.id,'clock')}</li>`).join('')}</ul>`):'')}</div>`,assets)
}

export async function updateAnamnesis(ctx,id,errors) {
  const data=readAnamnesis(ctx.form,errors)
  return transaction(ctx.db,async()=>{
    await findPatient(ctx,id,errors)
    if (!await once(ctx,errors)) return
    const current=await latest(ctx,id)
    if (String(current?.id||0)!==ctx.form.get('revision')) errors.conflict('A anamnese foi atualizada em outra sessão. Abra a ficha atual antes de editar novamente.')
    await storeAnamnesis(ctx,id,data)
  })
}
