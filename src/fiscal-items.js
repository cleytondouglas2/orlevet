import { one } from './db.js'
import { fiscalCodes, fiscalItemData, fiscalReady, productFiscalRegime } from './product-fiscal.js'
import { findCest } from './cest.js'
import { isCurrentNcm } from './ncm.js'
import { itemTaxes } from './sefaz-taxes.js'

export function invoiceItem(item,index,regime,model,bad) {
  const profile=JSON.parse(item.tax||'{}')
  const label=item.label||item.name
  if (!fiscalReady(profile,regime)) bad('Complete NCM, CFOP, unidade, origem e CST ou CSOSN de ICMS, PIS e COFINS para '+label+'.')
  if (!isCurrentNcm(profile.codigo_ncm)) bad('O NCM de '+label+' não consta como vigente na tabela do Siscomex.')
  const {cst,csosn}=fiscalCodes(profile)
  const tax=fiscalItemData(profile,regime||(csosn?1:3),model,{...item,label},bad)
  const st=['10','30','60','70','201','202','203','500'].includes(regime?[1,4].includes(Number(regime))?csosn:cst:csosn||cst)||
    /^54/.test(tax.cfop)
  if (st&&!tax.codigo_cest) bad('Informe o CEST de '+label+' para a operação com ICMS-ST.')
  const candidates=tax.codigo_cest?findCest(tax.codigo_ncm):[]
  if (tax.codigo_cest&&!candidates.some(entry=>entry.code===tax.codigo_cest)) bad('O CEST informado para '+label+' não corresponde ao NCM na tabela de referência.')
  const charge=(amount,base,rate)=>amount>0||(base>0&&rate>0)
  if (charge(tax.icms_valor_st,tax.icms_base_calculo_st,tax.icms_aliquota_st)||
    charge(tax.fcp_valor_st,tax.fcp_base_calculo_st,tax.fcp_percentual_st)||
    charge(tax.ipi_valor,tax.ipi_base_calculo,tax.ipi_aliquota)||(tax.ipi_quantidade_total>0&&tax.ipi_valor_por_unidade_tributavel>0)||
    charge(tax.is_valor,tax.is_base_calculo,tax.is_aliquota)||(tax.icms_deducao_desoneracao===1&&tax.icms_valor_desonerado>0)||
    (tax.inclui_pis_st_no_total===1&&tax.pis_valor_st>0)||(tax.inclui_cofins_st_no_total===1&&tax.cofins_valor_st>0)) {
    bad('Os tributos de '+label+' alteram o total a pagar. Revise a tributação e a cobrança.')
  }
  const checkAmount=(total,base,rate,kind,scale=100)=>{
    if ([total,base,rate].some(value=>value===undefined)) return
    if (Math.abs(Math.round(total*100)-Math.round(base*rate*100/scale))>1)
      bad('Confira a base, a alíquota e o valor de '+kind+' para '+label+'.')
  }
  const icmsBase=tax.icms_valor_operacao!==undefined?tax.icms_valor_operacao:tax.icms_valor
  checkAmount(icmsBase,tax.icms_base_calculo,tax.icms_aliquota,'ICMS')
  checkAmount(tax.fcp_valor,tax.fcp_base_calculo??tax.icms_base_calculo,tax.fcp_percentual,'FCP')
  for (const [kind,name] of [['pis','PIS'],['cofins','COFINS']]) {
    checkAmount(tax[kind+'_valor'],tax[kind+'_base_calculo'],tax[kind+'_aliquota_porcentual'],name)
    checkAmount(tax[kind+'_valor'],tax[kind+'_quantidade_vendida'],tax[kind+'_aliquota_valor'],name,1)
  }
  const row={...tax,numero_item:String(index+1),codigo_produto:item.sku,descricao:label,inclui_no_total:1,
    quantidade_comercial:item.quantity,valor_unitario_comercial:item.unit_price/100,
    valor_bruto:item.quantity*item.unit_price/100,valor_desconto:(item.discount||0)/100}
  return row
}

export function fiscalItemIssue(row,regime,model='nfe') {
  if (row.item_type==='service') return ''
  try {
    const prepared=invoiceItem({...row,quantity:row.quantity??1,unit_price:row.unit_price??row.price,
      tax:row.tax??row.profile},0,regime,model,message=>{throw new Error(message)})
    itemTaxes(prepared,message=>{throw new Error(message)})
    return ''
  } catch(error) {
    if (error instanceof SyntaxError) return 'A ficha fiscal de '+(row.label||row.name)+' precisa ser revista.'
    return error.message
  }
}

export async function enforceFiscalGoods(ctx,product,errors,regime) {
  if (ctx.demo||product.item_type==='service') return
  const tax=Object.hasOwn(product,'tax')?product.tax:(await one(ctx.db,'SELECT profile FROM fiscal_products WHERE company_id=? AND product_id=?',
    ctx.company.id,product.product_id||product.id))?.profile
  const issue=fiscalItemIssue({...product,tax},regime??await productFiscalRegime(ctx))
  if (issue) errors.conflict(issue)
}
