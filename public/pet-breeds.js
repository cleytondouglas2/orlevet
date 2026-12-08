'use strict'

for (const control of document.querySelectorAll('[data-breed-field]')) {
  const species=control.closest('form')?.elements.species
  const list=control.querySelector('datalist')
  const input=control.querySelector('input')
  const hint=control.querySelector('[data-breed-hint]')
  const catalog=window.orlevetPetBreeds
  const picker=control.querySelector('[data-breed-picker]')
  const select=control.querySelector('[data-breed-select]')
  if (!species||!catalog) continue

  const normalize=word=>word.trim().normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('pt-BR')
  const render=()=>{
    const breeds=catalog[species.value]||[]
    const query=normalize(input.value)
    const matches=breeds.filter(breed=>normalize(breed).includes(query))
    list.replaceChildren(...matches.map(breed=>new Option(breed,breed)))
    if (select.dataset.species!==species.value) {
      select.replaceChildren(new Option('Selecione a raça',''),...breeds.map(breed=>new Option(breed,breed)))
      select.dataset.species=species.value
    }
    select.value=breeds.find(breed=>normalize(breed)===query)||''
    picker.hidden=!breeds.length
    hint.textContent=breeds.length
      ? `${matches.length} ${matches.length===1?'opção':'opções'} no catálogo. Você também pode digitar a raça.`
      : 'Escolha a espécie para ver as raças. Se a raça não aparecer, digite o nome.'
  }
  select.addEventListener('change',()=>{
    if (select.value) input.value=select.value
    render()
  })
  species.addEventListener('change',render)
  input.addEventListener('input',render)
  render()
}
