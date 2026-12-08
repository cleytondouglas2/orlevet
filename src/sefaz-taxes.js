import { elements, node } from './sefaz-soap.js'
import { taxFields } from './product-tax-fields.js'

const m=value=>Number(value).toFixed(2)
const r=value=>Number(value).toFixed(4)
const cents=value=>Math.round(Number(value||0)*100)
const taxDefinitions=new Map(taxFields.map(([key,label])=>[key,label]))
const sum=(items,field)=>items.reduce((result,item)=>result+cents(item[field]),0)
const total=(items,field)=>m(sum(items,field)/100)

export function itemTaxes(item,bad) {
  const used=new Set()
  function val(key,format=String,required=false) {
    used.add(key)
    const amount=item[key]
    if (amount===undefined||amount==='') {
      if (required) bad('Preencha '+(taxDefinitions.get(key)||key)+' na ficha fiscal de '+item.descricao+'.')
      return undefined
    }
    return format(amount)
  }
  const any=(...keys)=>keys.some(key=>item[key]!==undefined)
  const own=(reduction=false,mode='regular')=>elements({
    modBC:val('icms_modalidade_base_calculo',String,mode!=='deferred'),
    ...(mode==='other'?{
      vBC:val('icms_base_calculo',m,true),pRedBC:val('icms_reducao_base_calculo',r),
      cBenefRBC:val('icms_codigo_beneficio_fiscal_reducao_base_calculo')
    }:{
      pRedBC:reduction?val('icms_reducao_base_calculo',r,mode!=='deferred'):undefined,
      cBenefRBC:mode==='deferred'?val('icms_codigo_beneficio_fiscal_reducao_base_calculo'):undefined,
      vBC:val('icms_base_calculo',m,mode!=='deferred')
    }),
    pICMS:val('icms_aliquota',r,mode!=='deferred'),
    ...((mode==='deferred'||mode==='other'&&any('icms_valor_operacao','icms_percentual_diferimento','icms_valor_diferido'))?{
      vICMSOp:val('icms_valor_operacao',m,mode==='other'),pDif:val('icms_percentual_diferimento',r,mode==='other'),
      vICMSDif:val('icms_valor_diferido',m,mode==='other')
    }:{}),
    vICMS:val('icms_valor',m,mode!=='deferred')
  })
  function fcp(kind='',base=true) {
    const suffix=kind==='ST'?'_st':kind==='STRet'?'_retido_st':''
    const keys=['fcp_base_calculo','fcp_percentual','fcp_valor'].map(key=>key+suffix)
    if (!any(...keys)) return ''
    return elements({
      ['vBCFCP'+kind]:base?val(keys[0],m,true):undefined,['pFCP'+kind]:val(keys[1],r,true),['vFCP'+kind]:val(keys[2],m,true)
    })
  }
  const st=()=>elements({
    modBCST:val('icms_modalidade_base_calculo_st',String,true),pMVAST:val('icms_margem_valor_adicionado_st',r),
    pRedBCST:val('icms_reducao_base_calculo_st',r),vBCST:val('icms_base_calculo_st',m,true),
    pICMSST:val('icms_aliquota_st',r,true),vICMSST:val('icms_valor_st',m,true)
  })+fcp('ST')
  const deson=()=>any('icms_valor_desonerado','icms_motivo_desoneracao','icms_deducao_desoneracao')?elements({
    vICMSDeson:val('icms_valor_desonerado',m,true),motDesICMS:val('icms_motivo_desoneracao',String,true),
    indDeduzDeson:val('icms_deducao_desoneracao')
  }):''
  const retained=()=>{
    const keys=['icms_base_calculo_retido_st','icms_aliquota_final','icms_valor_substituto','icms_valor_retido_st']
    const amounts=any(...keys)?elements({
      vBCSTRet:val(keys[0],m,true),pST:val(keys[1],r,true),vICMSSubstituto:val(keys[2],m),vICMSSTRet:val(keys[3],m,true)
    }):''
    const effective=any('icms_reducao_base_calculo_efetiva','icms_base_calculo_efetiva','icms_aliquota_efetiva','icms_valor_efetivo')?elements({
      pRedBCEfet:val('icms_reducao_base_calculo_efetiva',r,true),vBCEfet:val('icms_base_calculo_efetiva',m,true),
      pICMSEfet:val('icms_aliquota_efetiva',r,true),vICMSEfet:val('icms_valor_efetivo',m,true)
    }):''
    return amounts+fcp('STRet')+effective
  }
  const credit=()=>elements({pCredSN:val('icms_aliquota_credito_simples',r,true),vCredICMSSN:val('icms_valor_credito_simples',m,true)})
  function icms() {
    const code=item.icms_situacao_tributaria
    const simple=code.length===3
    const otherOwn=()=>any('icms_base_calculo','icms_modalidade_base_calculo','icms_valor','icms_aliquota')
    const otherST=()=>any('icms_base_calculo_st','icms_modalidade_base_calculo_st','icms_valor_st','icms_aliquota_st')
    const groups={
      '00':['00',()=>own()+fcp('',false)],'10':['10',()=>own()+fcp()+st()],
      '20':['20',()=>own(true)+fcp()+deson()],'30':['30',()=>st()+deson()],
      '40':['40',deson],'41':['40',deson],'50':['40',deson],
      '51':['51',()=>own(true,'deferred')+fcp()],'60':['60',retained],
      '70':['70',()=>own(true)+fcp()+st()+deson()],
      '90':['90',()=>(otherOwn()?own(true,'other')+fcp():'')+(otherST()?st():'')+deson()],
      '101':['SN101',credit],'102':['SN102',()=>''],'103':['SN102',()=>''],
      '300':['SN102',()=>''],'400':['SN102',()=>''],'500':['SN500',retained],
      '201':['SN201',()=>st()+credit()],'202':['SN202',st],'203':['SN202',st],
      '900':['SN900',()=>(otherOwn()?elements({
        modBC:val('icms_modalidade_base_calculo',String,true),vBC:val('icms_base_calculo',m,true),
        pRedBC:val('icms_reducao_base_calculo',r),pICMS:val('icms_aliquota',r,true),vICMS:val('icms_valor',m,true)
      }):'')+(otherST()?st():'')+(any('icms_aliquota_credito_simples','icms_valor_credito_simples')?credit():'')]
    }
    if (!groups[code]) bad('Revise o CST ou CSOSN de '+item.descricao+'.')
    const [name,render]=groups[code]
    return node('ICMS',node('ICMS'+name,elements({orig:item.icms_origem,[simple?'CSOSN':'CST']:code})+render()))
  }
  function contribution(name,tag) {
    const code=item[name+'_situacao_tributaria']
    const base=(st='')=>elements({vBC:val(name+'_base_calculo'+st,m,true),['p'+tag]:val(name+'_aliquota_porcentual'+st,r,true)})
    const unit=(st='')=>elements({qBCProd:val(name+'_quantidade_vendida'+st,r,true),vAliqProd:val(name+'_aliquota_valor'+st,r,true)})
    const choice=(st='',required=false)=>any(name+'_quantidade_vendida'+st,name+'_aliquota_valor'+st)?unit(st):
      any(name+'_base_calculo'+st,name+'_aliquota_porcentual'+st)||required?base(st):''
    const nt=['04','05','06','07','08','09'].includes(code)
    const kind=nt?'NT':['01','02'].includes(code)?'Aliq':code==='03'?'Qtde':'Outr'
    const content=nt?'':(kind==='Aliq'?base():kind==='Qtde'?unit():choice('',true))+
      elements({['v'+tag]:val(name+'_valor',m,true)})
    const outer=node(tag,node(tag+kind,elements({CST:code})+content))
    const hasST=any(name+'_base_calculo_st',name+'_aliquota_porcentual_st',name+'_quantidade_vendida_st',name+'_aliquota_valor_st',name+'_valor_st','inclui_'+name+'_st_no_total')
    return outer+(hasST?node(tag+'ST',choice('_st',true)+elements({
      ['v'+tag]:val(name+'_valor_st',m,true),['indSoma'+tag+'ST']:val('inclui_'+name+'_st_no_total')
    })):'')
  }
  function ipi() {
    if (!item.ipi_situacao_tributaria) return ''
    const code=item.ipi_situacao_tributaria
    const taxed=['50','99'].includes(code)
    const value=taxed?(any('ipi_quantidade_total','ipi_valor_por_unidade_tributavel')?elements({
      qUnid:val('ipi_quantidade_total',r,true),vUnid:val('ipi_valor_por_unidade_tributavel',r,true)
    }):elements({vBC:val('ipi_base_calculo',m,true),pIPI:val('ipi_aliquota',r,true)}))+
      elements({vIPI:val('ipi_valor',m,true)}):''
    return node('IPI',elements({cEnq:item.ipi_codigo_enquadramento_legal})+node(taxed?'IPITrib':'IPINT',elements({CST:code})+value))
  }
  function rtcGroup(prefix,tag) {
    const diff=any(prefix+'_percentual_diferimento',prefix+'_valor_diferido')?node('gDif',elements({
      pDif:val(prefix+'_percentual_diferimento',r,true),vDif:val(prefix+'_valor_diferido',m,true)
    })):''
    const reduced=any(prefix+'_percentual_reducao_aliquota',prefix+'_aliquota_efetiva')?node('gRed',elements({
      pRedAliq:val(prefix+'_percentual_reducao_aliquota',r,true),pAliqEfet:val(prefix+'_aliquota_efetiva',r,true)
    })):''
    return node('g'+tag,elements({['p'+tag]:val(prefix+'_aliquota',r,true)})+diff+reduced+
      elements({['v'+tag]:val(prefix+'_valor',m,true)}))
  }
  function ibsCbs() {
    if (!item.ibs_cbs_situacao_tributaria) return ''
    const group=any('ibs_cbs_base_calculo','ibs_uf_aliquota','ibs_mun_aliquota','cbs_aliquota')?node('gIBSCBS',
      elements({vBC:val('ibs_cbs_base_calculo',m,true)})+rtcGroup('ibs_uf','IBSUF')+rtcGroup('ibs_mun','IBSMun')+
      elements({vIBS:val('ibs_valor_total',m,true)})+rtcGroup('cbs','CBS')):''
    return node('IBSCBS',elements({CST:item.ibs_cbs_situacao_tributaria,cClassTrib:item.ibs_cbs_classificacao_tributaria})+group)
  }
  function selective() {
    if (!item.is_situacao_tributaria) return ''
    return node('IS',elements({CSTIS:item.is_situacao_tributaria,cClassTribIS:item.is_classificacao_tributaria,
      vBCIS:val('is_base_calculo',m,true),pIS:val('is_aliquota',r,true),vIS:val('is_valor',m,true)}))
  }
  const result=node('imposto',elements({vTotTrib:val('valor_total_tributos',m)})+icms()+ipi()+contribution('pis','PIS')+
    contribution('cofins','COFINS')+selective()+ibsCbs())
  for (const key of [...taxDefinitions.keys(),'icms_codigo_beneficio_fiscal_reducao_base_calculo']) {
    if (!used.has(key)&&item[key]!==undefined)
      bad('O campo '+(taxDefinitions.get(key)||'cBenefRBC')+' não pertence ao grupo fiscal selecionado de '+item.descricao+'.')
  }
  return result
}

export const hasReformTax=item=>Boolean(item.ibs_cbs_situacao_tributaria||item.is_situacao_tributaria)
export function invoiceTaxTotals(items,invoice,bad) {
  const withIbs=items.some(item=>item.ibs_cbs_situacao_tributaria)
  const withIs=items.some(item=>item.is_situacao_tributaria)
  const taxToAdd=sum(items,'icms_valor_st')+sum(items,'fcp_valor_st')+sum(items,'ipi_valor')
  const deson=items.reduce((result,item)=>result+(item.icms_deducao_desoneracao===1?cents(item.icms_valor_desonerado):0),0)
  const contributionST=items.reduce((result,item)=>result+(item.inclui_pis_st_no_total===1?cents(item.pis_valor_st):0)+
    (item.inclui_cofins_st_no_total===1?cents(item.cofins_valor_st):0),0)
  if (cents(invoice.valor_total)!==cents(invoice.valor_produtos)-cents(invoice.valor_desconto)+taxToAdd-deson+contributionST)
    bad('Os tributos destacados alteram o total pago. Revise a cobrança antes de emitir.')
  if (invoice.data_emissao.slice(0,4)>='2027'&&(sum(items,'ibs_valor_total')||sum(items,'cbs_valor')||sum(items,'is_valor')))
    bad('O total da venda precisa refletir IBS, CBS e IS aplicáveis à data de emissão.')
  const classic=node('ICMSTot',elements({
    vBC:total(items,'icms_base_calculo'),vICMS:total(items,'icms_valor'),vICMSDeson:total(items,'icms_valor_desonerado'),
    vFCP:total(items,'fcp_valor'),vBCST:total(items,'icms_base_calculo_st'),vST:total(items,'icms_valor_st'),
    vFCPST:total(items,'fcp_valor_st'),vFCPSTRet:total(items,'fcp_valor_retido_st'),
    vProd:m(invoice.valor_produtos),vFrete:'0.00',vSeg:'0.00',vDesc:m(invoice.valor_desconto),vII:'0.00',
    vIPI:total(items,'ipi_valor'),vIPIDevol:'0.00',vPIS:total(items,'pis_valor'),vCOFINS:total(items,'cofins_valor'),
    vOutro:'0.00',vNF:m(invoice.valor_total),vTotTrib:items.some(item=>item.valor_total_tributos!==undefined)?total(items,'valor_total_tributos'):undefined
  }))
  const subtot=(prefix,tag)=>elements({vDif:total(items,prefix+'_valor_diferido'),vDevTrib:'0.00',['v'+tag]:total(items,prefix+'_valor')})
  const credits=elements({vCredPres:'0.00',vCredPresCondSus:'0.00'})
  return node('total',classic+
    (withIs?node('ISTot',elements({vIS:total(items,'is_valor')})):'')+
    (withIbs?node('IBSCBSTot',elements({vBCIBSCBS:total(items,'ibs_cbs_base_calculo')})+
      node('gIBS',node('gIBSUF',subtot('ibs_uf','IBSUF'))+node('gIBSMun',subtot('ibs_mun','IBSMun'))+
        elements({vIBS:total(items,'ibs_valor_total')})+credits)+node('gCBS',subtot('cbs','CBS')+credits)):'')+
    (withIs||withIbs?elements({vNFTot:m(invoice.valor_total)}):''))
}
