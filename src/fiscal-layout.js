import { e, icon, shell } from './view.js'

export const fiscalAssets={styles:['/assets/fiscal-workspace.css?v=2'],scripts:['/assets/fiscal-workspace.js?v=4']}
export const fiscalLayout=(ctx,title,markup)=>shell(ctx,title,`<div class="fiscal-workspace">${markup}</div>`,fiscalAssets)

export const fiscalHero=(section,title,description,actions='',symbol='file')=>`<header class="fiscal-hero">
  <div><span class="fiscal-kicker">${e(section)}</span><h1>${e(title)}</h1><p>${e(description)}</p>
  ${actions?`<div class="fiscal-actions">${actions}</div>`:''}</div><span class="fiscal-hero-icon">${icon(symbol)}</span></header>`
export const fiscalPanel=(title,description,body)=>`<section class="fiscal-panel"><header><h2>${e(title)}</h2>
  ${description?`<p>${e(description)}</p>`:''}</header>${body}</section>`
