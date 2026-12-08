import { all } from './db.js'

export const plans = {
  petshop: {name:'Pet Shop', kind:'Pet shop', icon:'cart', theme:'mint', summary:'Para lojas, banho e tosa e hospedagem.',
    features:['PDV, caixa e estoque','Banho e tosa, hotel e creche','Loja para retirada e configuração fiscal']},
  clinica: {name:'Clínica Veterinária', kind:'Clínica veterinária', icon:'activity', theme:'lilac', summary:'Para equipes que acompanham a saúde dos pets.',
    features:['Agenda clínica e prontuário','Vacinação digital, exames e internações','Portal do tutor e gestão financeira']},
  completo: {name:'Completo', kind:'Clínica veterinária', icon:'grid', theme:'peach', summary:'Para quem atende e vende no mesmo espaço.',
    features:['Todos os recursos do Pet Shop','Toda a Central Veterinária','Uma agenda e um portal para a operação']}
}

// An administratively created company keeps its existing access while its first Pix is open.
export const subscriptionColumns=`CASE WHEN s.registered_by IS NULL AND s.paid_until IS NULL THEN NULL ELSE s.plan_code END AS subscription_plan,
  s.trial_ends_at,s.paid_until`

export function planChange(current,target) {
  if (current===target) return 'renew'
  if (!current) return 'subscribe'
  if (target==='completo') return 'upgrade'
  return current==='completo'?'downgrade':'switch'
}

export const trialDays=7
export const maxPixCents=10000
export const price = cents => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100)
export const localDate = instant => new Intl.DateTimeFormat('pt-BR',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(instant)
export const retailModule = company => company.subscription_plan!=='clinica'
export const clinicalModule = company => company.subscription_plan!=='petshop'
export const subscriptionActive = (company,now=Date.now()) =>
  !company.subscription_plan || Math.max(company.trial_ends_at,company.paid_until||0)>now
export const allowsService = (company,service) =>
  ['Banho e tosa','Hospedagem'].includes(service)?retailModule(company):clinicalModule(company)

export function listPlans(db) {
  return all(db,"SELECT code,price_cents FROM platform_plans ORDER BY CASE code WHEN 'petshop' THEN 1 WHEN 'clinica' THEN 2 ELSE 3 END")
}
