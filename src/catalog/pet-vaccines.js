const catalog={
  Canina:[
    'Antirrábica (raiva)','Polivalente canina V8','Polivalente canina V10','Cinomose, adenovírus e parvovírus (DAP)',
    'Cinomose, adenovírus, parvovírus e parainfluenza (DAPP)','Cinomose e parvovírus (DP)','Parvovirose canina',
    'Leptospirose canina','Bordetella bronchiseptica','Bordetella e parainfluenza (tosse dos canis)',
    'Influenza canina','Borreliose canina (Lyme)'
  ],
  Felina:[
    'Antirrábica (raiva)','Tríplice felina V3 (panleucopenia, herpesvírus e calicivírus)',
    'Quádrupla felina V4 (tríplice + Chlamydia felis)','Quíntupla felina V5 (quádrupla + FeLV)',
    'Leucemia viral felina (FeLV)','Panleucopenia felina','Herpesvírus e calicivírus felinos','Bordetella felina'
  ],
  Equina:[
    'Antirrábica (raiva)','Tétano','Influenza equina','Herpesvírus equino (EHV-1/EHV-4)',
    'Encefalomielite equina','Tétano e influenza equina','Vírus do Nilo Ocidental','Garrotilho (Streptococcus equi)','Rotavírus equino','Botulismo equino'
  ],
  Galinha:['Doença de Marek','Doença de Newcastle','Bronquite infecciosa aviária','Bouba aviária','Doença de Gumboro (bursite infecciosa)','Laringotraqueíte infecciosa aviária'],
  Coelho:['Mixomatose','Doença hemorrágica viral (RHDV1)','Doença hemorrágica viral tipo 2 (RHDV2)','Mixomatose e doença hemorrágica viral (RHD)'],
  Furão:['Antirrábica (raiva) — formulação para furões','Cinomose — formulação para furões'],
}
export function vaccineOptions(species,breed) {
  // Existing records often use Outra for lagomorphs and mustelids.
  const name=String(breed||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  return catalog[Object.hasOwn(catalog,species)?species:species==='Ave'&&/\b(?:galinha|galo|pintinho)\b/.test(name)?'Galinha':
    species==='Outra'&&/\bcoelho\b/.test(name)?'Coelho':
    species==='Outra'&&/\b(?:furao|ferret)\b/.test(name)?'Furão':'']||[]
}
