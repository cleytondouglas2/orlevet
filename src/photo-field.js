import { e } from './view.js'

export const photoScript='/assets/vaccine-label.js?v=2'
export const photoStyle='/assets/vaccination.css?v=2'

export function photoField(key,label,hint,{current='',required=false}={}) {
  return `<div class="vax-photo-field"><label class="field"><span>${e(label)}</span>
    <input type="file" data-label-picker="${e(key)}" accept="image/jpeg,image/png,image/webp" disabled ${required?'required':''}></label>
    <input type="hidden" name="${e(key)}"><img class="vax-photo-preview" data-label-preview alt="${e(`Prévia de ${label.toLocaleLowerCase('pt-BR')}`)}" ${current?`src="${e(current)}"`:'hidden'}>
    <small>${e(hint)}</small><p class="vet-live-status" data-label-status role="status"></p></div>`
}

export const petPhotoField=current=>photoField('pet_photo','Foto do pet','A foto aparece na carteira de vacinação digital e no próximo PDF emitido.',{current})
