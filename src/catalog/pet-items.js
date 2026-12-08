export const sectors={grooming:'Banho e tosa',boarding:'Hotel e creche'}
export const serviceTemplates={
  grooming:{
    service:['Banho','Tosa higiênica','Tosa total','Banho + tosa higiênica','Banho + tosa total','Tosa na tesoura','Tosa na máquina','Escovação e desembolo'],
    extra:['Hidratação','Higienização das orelhas','Corte de unhas','Escovação dental','Desembolo adicional','Remoção de subpelo','Higienização das patas']
  },
  boarding:{
    service:['Diária de hotel','Pernoite','Meio período de creche','Período integral de creche','Creche avulsa','Adaptação supervisionada'],
    extra:['Hora extra','Transporte pet','Alimentação fornecida pelo hotel','Passeio adicional','Banho na saída']
  }
}
export const packageTemplates={
  grooming:[
    ['4 banhos em 30 dias',30,{'Banho':4}],
    ['4 banhos + 1 tosa higiênica em 30 dias',30,{'Banho':4,'Tosa higiênica':1}],
    ['4 banhos + 4 tosas higiênicas em 30 dias',30,{'Banho':4,'Tosa higiênica':4}],
    ['4 banhos + 1 tosa total em 30 dias',30,{'Banho':4,'Tosa total':1}],
    ['4 banhos + 1 hidratação em 30 dias',30,{'Banho':4,'Hidratação':1}],
  ],
  boarding:[
    ['5 diárias de hotel',30,{'Diária de hotel':5}],['7 pernoites',30,{'Pernoite':7}],
    ['5 meios períodos de creche',30,{'Meio período de creche':5}],['10 períodos integrais de creche',30,{'Período integral de creche':10}],
    ['20 períodos integrais de creche',30,{'Período integral de creche':20}],
  ]
}
export const petGoods={
  'Alimentação':['Ração seca para cães filhotes','Ração seca para cães adultos','Ração seca para cães idosos','Ração seca para gatos filhotes','Ração seca para gatos adultos','Ração para gatos castrados','Sachê para cães','Sachê para gatos','Patê para cães','Patê para gatos','Petisco para cães','Petisco para gatos','Alimento para peixes','Alimento para aves','Feno para coelhos','Ração para coelhos','Alimento para roedores'],
  'Higiene e limpeza':['Areia sanitária para gatos','Tapete higiênico','Sacos para coleta','Shampoo pet','Condicionador pet','Lenços de higiene pet','Limpa-orelhas pet','Escova dental pet','Creme dental pet','Removedor de odores pet','Granulado sanitário','Pá para areia'],
  'Passeio e segurança':['Coleira','Peitoral','Guia','Guia retrátil','Plaquinha de identificação','Caixa de transporte','Bolsa de transporte','Cinto de segurança pet','Focinheira','Roupa pet','Capa de chuva pet'],
  'Casa e alimentação':['Cama pet','Manta pet','Casinha pet','Comedouro','Comedouro lento','Bebedouro','Fonte de água para pets','Porta-ração','Bandeja sanitária','Fralda pet','Cercado pet','Arranhador para gatos','Cortador de unhas pet','Escova para pelos'],
  'Brinquedos e enriquecimento':['Bola pet','Mordedor','Brinquedo de corda','Brinquedo interativo','Varinha para gatos','Túnel para gatos','Brinquedo dispensador de petiscos','Poleiro para aves','Brinquedo para aves','Abrigo para roedores','Roda para roedores'],
  'Aquário e terrário':['Aquário','Filtro de aquário','Condicionador de água para aquário','Termômetro para aquário','Substrato para aquário','Terrário','Substrato para terrário','Abrigo para terrário','Lâmpada UVB para terrário']
}
