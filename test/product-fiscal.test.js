import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fiscalReady, fiscalItemData, productProfile } from '../src/product-fiscal.js'

const bad=message=>{throw new Error(message)}
const value=(form,key)=>form.get(key)?.trim()||''
const save=fields=>productProfile(new URLSearchParams(fields),{bad,value})
const goods={label:'Mercadoria',quantity:3,unit_price:1990,gtin:'7891234567895'}
const base={codigo_ncm:'2309.10.00',cfop:'5102',unidade_comercial:'UN',
  icms_origem:'0',pis_situacao_tributaria:'07',cofins_situacao_tributaria:'07'}

test('ICMS codes are selected separately for the issuer and legacy profiles still work',()=>{
  const profile=save({...base,icms_cst:'00',icms_csosn:'102',cfop_nfce:'5405',cfop_entrada:'1102',cfop_interestadual:'6102'})
  assert.equal(profile.codigo_ncm,'23091000')
  assert.equal(profile.icms_cst,'00')
  assert.equal(fiscalItemData(profile,1,'nfce',goods,bad).icms_situacao_tributaria,'102')
  assert.equal(fiscalItemData(profile,3,'nfe',goods,bad).icms_situacao_tributaria,'00')
  assert.equal(fiscalItemData(profile,2,'nfe',goods,bad).icms_situacao_tributaria,'00')
  assert.equal(fiscalItemData(profile,4,'nfce',goods,bad).icms_situacao_tributaria,'102')
  assert.equal(fiscalItemData(profile,1,'nfce',goods,bad).cfop,'5405')
  assert.equal(fiscalItemData(profile,1,'nfe',goods,bad).cfop,'5102')
  assert.equal(fiscalItemData(profile,1,'nfe',goods,bad).cfop_interestadual,undefined)
  const legacy=save({...base,icms_situacao_tributaria:'102',extras:'{"icms_valor":1.25}'})
  assert.equal(fiscalReady(legacy,1),true)
  assert.equal(fiscalReady(legacy,3),false)
  assert.equal(fiscalItemData(legacy,1,'nfce',goods,bad).icms_valor,1.25)
  assert.throws(()=>save({...base,icms_cst:'102'}),/CST/)
})

test('structured tax amounts, zero values and product unit conversion reach the invoice correctly',()=>{
  const profile=save({...base,icms_cst:'60',icms_csosn:'500',unidade_tributavel:'KG',fator_tributavel:'0,5',
    codigo_barras_tributavel:'3182550704625',base_valores_fiscais:'unit',fcp_valor_retido_st:'0,25',
    icms_valor_retido_st:'1,15',icms_modalidade_base_calculo:'0',icms_reducao_base_calculo:'0,00',
    ibs_cbs_situacao_tributaria:'000',ibs_cbs_classificacao_tributaria:'000001',ibs_cbs_base_calculo:'19,90',
    ibs_uf_valor:'0,02',ibs_mun_valor:'0,01',cbs_aliquota:'0,9',cbs_valor:'0,18'})
  const item=fiscalItemData(profile,3,'nfe',goods,bad)
  assert.equal(item.unidade_tributavel,'KG')
  assert.equal(item.quantidade_tributavel,1.5)
  assert.equal(item.valor_unitario_tributavel,39.8)
  assert.equal(item.codigo_barras_comercial,goods.gtin)
  assert.equal(item.codigo_barras_tributavel,'3182550704625')
  assert.equal(item.icms_valor_retido_st,3.45)
  assert.equal(item.fcp_valor_retido_st,0.75)
  assert.equal(item.icms_modalidade_base_calculo,0)
  assert.equal(item.icms_reducao_base_calculo,0)
  assert.equal(item.ibs_cbs_classificacao_tributaria,'000001')
  assert.equal(item.ibs_valor_total,0.09)
  assert.equal(item.cbs_aliquota,0.9)
  assert.equal(item.cbs_valor,0.54)
  assert.throws(()=>save({...base,unidade_tributavel:'KG'}),/fator/)
  assert.throws(()=>save({...base,icms_valor:'1,234'}),/ICMS/)
  assert.throws(()=>save({...base,ibs_cbs_situacao_tributaria:'200',ibs_cbs_classificacao_tributaria:'000001'}),/três primeiros/)
})
