const choices=rows=>Object.entries(rows).map(([code,label])=>[code,code+' — '+label])
export const origins=choices({
  0:'Nacional',1:'Estrangeira, importação direta',2:'Estrangeira, adquirida no mercado interno',
  3:'Nacional, conteúdo importado acima de 40% até 70%',4:'Nacional, processo produtivo básico',
  5:'Nacional, conteúdo importado até 40%',6:'Importação direta, sem similar nacional',
  7:'Estrangeira adquirida no mercado interno, sem similar nacional',8:'Nacional, conteúdo importado acima de 70%'
})
export const cstOptions=choices({
  '00':'Tributada integralmente','10':'Tributada com ICMS-ST','20':'Redução de base de cálculo',
  '30':'Isenta ou não tributada com ICMS-ST','40':'Isenta','41':'Não tributada','50':'Suspensão',
  '51':'Diferimento','60':'ICMS cobrado anteriormente por ST','70':'Redução de base com ICMS-ST','90':'Outras operações'
})
cstOptions.sort(([left],[right])=>left.localeCompare(right))
export const csosnOptions=choices({
  101:'Tributada com permissão de crédito',102:'Tributada sem permissão de crédito',103:'Isenção por faixa de receita',
  201:'Com permissão de crédito e ICMS-ST',202:'Sem permissão de crédito e com ICMS-ST',203:'Isenção por faixa e com ICMS-ST',
  300:'Imune',400:'Não tributada pelo Simples Nacional',500:'ICMS cobrado anteriormente por ST ou antecipação',900:'Outras operações'
})
export const contributionCst=choices({
  '01':'Tributável à alíquota básica','02':'Tributável à alíquota diferenciada','03':'Tributável por unidade',
  '04':'Revenda monofásica a alíquota zero','05':'Substituição tributária','06':'Alíquota zero','07':'Isenta',
  '08':'Sem incidência','09':'Suspensão','49':'Outras saídas','99':'Outras operações'
}).sort(([left],[right])=>left.localeCompare(right))
export const ipiCst=choices({
  50:'Saída tributada',51:'Saída a alíquota zero',52:'Saída isenta',53:'Saída não tributada',
  54:'Saída imune',55:'Saída com suspensão',99:'Outras saídas'
})
const modality=choices({0:'Margem de valor agregado',1:'Pauta',2:'Preço tabelado máximo',3:'Valor da operação'})
const modalitySt=choices({0:'Preço tabelado',1:'Lista negativa',2:'Lista positiva',3:'Lista neutra',4:'Margem de valor agregado',5:'Pauta',6:'Valor da operação'})
export const fiscalGroups=[
  ['ICMS próprio, diferimento e desoneração',[
    ['icms_modalidade_base_calculo','Modalidade da base do ICMS','select',modality],
    ['icms_aliquota','Alíquota do ICMS (%)','rate'],
    ['icms_reducao_base_calculo','Redução da base do ICMS (%)','percent'],
    ['icms_base_calculo','Base de cálculo do ICMS (R$)','money'],
    ['icms_valor','Valor do ICMS (R$)','money'],
    ['icms_percentual_diferimento','Percentual de diferimento (%)','percent'],
    ['icms_valor_operacao','ICMS da operação antes do diferimento (R$)','money'],
    ['icms_valor_diferido','ICMS diferido (R$)','money'],
    ['icms_valor_desonerado','ICMS desonerado (R$)','money'],
    ['icms_motivo_desoneracao','Motivo da desoneração','select',choices({
      1:'Táxi',3:'Produtor agropecuário',4:'Frotista ou locadora',5:'Diplomático ou consular',6:'Utilitários ou motocicletas',
      7:'SUFRAMA',9:'Outros',10:'Pessoa com deficiência condutora',11:'Pessoa com deficiência não condutora',12:'Fomento agropecuário',16:'Olimpíadas Rio 2016'
    })],
    ['icms_deducao_desoneracao','Desoneração deduz do total','select',choices({0:'Não deduz',1:'Deduz'})],
    ['icms_aliquota_credito_simples','Alíquota de crédito do Simples (%)','rate'],
    ['icms_valor_credito_simples','Crédito de ICMS do Simples (R$)','money']
  ]],
  ['ICMS-ST e ICMS retido anteriormente',[
    ['icms_modalidade_base_calculo_st','Modalidade da base do ICMS-ST','select',modalitySt],
    ['icms_margem_valor_adicionado_st','Margem de valor agregado — MVA (%)','rate'],
    ['icms_reducao_base_calculo_st','Redução da base da ST (%)','percent'],
    ['icms_base_calculo_st','Base de cálculo do ICMS-ST (R$)','money'],
    ['icms_aliquota_st','Alíquota do ICMS-ST (%)','rate'],
    ['icms_valor_st','Valor do ICMS-ST (R$)','money'],
    ['icms_base_calculo_retido_st','Base do ICMS-ST retido anteriormente (R$)','money'],
    ['icms_valor_retido_st','ICMS-ST retido anteriormente (R$)','money'],
    ['icms_aliquota_final','Alíquota suportada pelo consumidor (%)','rate'],
    ['icms_valor_substituto','ICMS próprio do substituto (R$)','money'],
    ['icms_reducao_base_calculo_efetiva','Redução da base efetiva (%)','percent'],
    ['icms_base_calculo_efetiva','Base efetiva do ICMS (R$)','money'],
    ['icms_aliquota_efetiva','Alíquota efetiva do ICMS (%)','rate'],
    ['icms_valor_efetivo','ICMS efetivo (R$)','money']
  ]],
  ['Fundo de Combate à Pobreza (FCP)',[
    ['fcp_percentual','Alíquota do FCP (%)','rate'],
    ['fcp_base_calculo','Base do FCP (R$)','money'],
    ['fcp_valor','Valor do FCP (R$)','money'],
    ['fcp_percentual_st','Alíquota do FCP-ST (%)','rate'],
    ['fcp_base_calculo_st','Base do FCP-ST (R$)','money'],
    ['fcp_valor_st','Valor do FCP-ST (R$)','money'],
    ['fcp_percentual_retido_st','Alíquota do FCP-ST retido (%)','rate'],
    ['fcp_base_calculo_retido_st','Base do FCP-ST retido (R$)','money'],
    ['fcp_valor_retido_st','Valor do FCP-ST retido (R$)','money']
  ]],
  ...[['pis','PIS'],['cofins','COFINS']].map(([key,label])=>[label+' e substituição tributária',[
    [key+'_base_calculo','Base do '+label+' (R$)','money'],
    [key+'_aliquota_porcentual','Alíquota do '+label+' (%)','rate'],
    [key+'_quantidade_vendida','Quantidade tributada do '+label,'quantity'],
    [key+'_aliquota_valor','Alíquota por unidade do '+label+' (R$)','unitRate'],
    [key+'_valor','Valor do '+label+' (R$)','money'],
    [key+'_base_calculo_st','Base da ST do '+label+' (R$)','money'],
    [key+'_aliquota_porcentual_st','Alíquota da ST do '+label+' (%)','rate'],
    [key+'_quantidade_vendida_st','Quantidade tributada da ST do '+label,'quantity'],
    [key+'_aliquota_valor_st','Alíquota por unidade da ST do '+label+' (R$)','unitRate'],
    [key+'_valor_st','Valor da ST do '+label+' (R$)','money'],
    ['inclui_'+key+'_st_no_total',label+'-ST compõe o total','select',choices({0:'Não compõe',1:'Compõe'})]
  ]]),
  ['IPI (NF-e)',[
    ['ipi_base_calculo','Base do IPI (R$)','money'],
    ['ipi_aliquota','Alíquota do IPI (%)','rate'],
    ['ipi_quantidade_total','Quantidade tributada do IPI','quantity'],
    ['ipi_valor_por_unidade_tributavel','IPI por unidade tributável (R$)','unitRate'],
    ['ipi_valor','Valor do IPI (R$)','money']
  ]],
  ['IBS, CBS e Imposto Seletivo',[
    ['ibs_cbs_base_calculo','Base de IBS/CBS (R$)','money'],
    ...[['ibs_uf','IBS estadual'],['ibs_mun','IBS municipal'],['cbs','CBS']].flatMap(([key,label])=>[
      [key+'_aliquota','Alíquota de '+label+' (%)','rate'],
      [key+'_percentual_reducao_aliquota','Redução da alíquota de '+label+' (%)','percent'],
      [key+'_aliquota_efetiva','Alíquota efetiva de '+label+' (%)','rate'],
      [key+'_percentual_diferimento','Diferimento de '+label+' (%)','percent'],
      [key+'_valor_diferido','Valor diferido de '+label+' (R$)','money'],
      [key+'_valor','Valor de '+label+' (R$)','money']
    ]),
    ['ibs_valor_total','Valor do IBS estadual e municipal (R$)','money'],
    ['is_base_calculo','Base do Imposto Seletivo (R$)','money'],
    ['is_aliquota','Alíquota do Imposto Seletivo (%)','rate'],
    ['is_valor','Valor do Imposto Seletivo (R$)','money']
  ]],
  ['Tributos aproximados',[
    ['valor_total_tributos','Valor aproximado dos tributos (R$)','money']
  ]]
]
export const taxFields=fiscalGroups.flatMap(([,fields])=>fields)

export const cfopOptions=choices({
  1101:'Compra para industrialização',1102:'Compra para comercialização',1403:'Compra para comercialização com ST',
  2101:'Compra interestadual para industrialização',2102:'Compra interestadual para comercialização',
  5101:'Venda de produção do estabelecimento',5102:'Venda de mercadoria de terceiros',5401:'Venda de produção com ST na condição de substituto',
  5403:'Venda de mercadoria de terceiros com ST na condição de substituto',5405:'Venda de mercadoria de terceiros com ST na condição de substituído',
  6101:'Venda interestadual de produção do estabelecimento',6102:'Venda interestadual de mercadoria de terceiros',
  6107:'Venda interestadual de produção destinada a não contribuinte',6108:'Venda interestadual de mercadoria de terceiros a não contribuinte',
  7101:'Venda de produção do estabelecimento ao exterior',7102:'Venda de mercadoria de terceiros ao exterior'
})
