import { field } from './view.js'

export const breedField = breed => `<div class="breed-field" data-breed-field>
  ${field('Raça','breed',{value:breed,max:70,placeholder:'Busque ou informe a raça',list:'breed-options'})}
  <datalist id="breed-options"></datalist>
  <details data-breed-picker hidden><summary>Selecionar no catálogo</summary>
    <label class="field"><span>Raças e variedades desta espécie</span><select data-breed-select aria-label="Selecionar raça"></select></label>
  </details>
  <small data-breed-hint>Escolha a espécie para ver as raças. Se a raça não aparecer, digite o nome.</small>
</div>`
export const breedScript='/assets/pet-breeds.js'
