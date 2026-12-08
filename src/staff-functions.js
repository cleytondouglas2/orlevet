import { all, audit, one, run } from './db.js'
import { allowsService, clinicalModule, retailModule } from './plans.js'

export const functionLabels={owner:'Proprietário',reception:'Recepção',veterinary:'Veterinário',grooming:'Banho e tosa',boarding:'Hotelzinho e creche',tutor:'Tutor'}
const serviceDepartments={grooming:'Banho e tosa',boarding:'Hospedagem'}
export const staffFunctionColumn="CASE WHEN m.role='staff' THEN COALESCE(sf.function_code,CASE WHEN v.user_id IS NULL THEN 'reception' ELSE 'veterinary' END) ELSE m.role END AS function_code"
export const functionJoins=`LEFT JOIN staff_functions sf ON sf.company_id=m.company_id AND sf.user_id=m.user_id
  LEFT JOIN veterinarians v ON v.company_id=m.company_id AND v.user_id=m.user_id`
export const functionOf=company=>company.role==='staff'?(company.function_code||(company.crmv?'veterinary':'reception')):company.role
export const serviceDepartment=company=>Object.hasOwn(serviceDepartments,functionOf(company))?functionOf(company):null
export const canOperateCash=company=>['owner','reception'].includes(functionOf(company))
export const isClinicalOperator=company=>Boolean(company.crmv&&clinicalModule(company)&&['owner','veterinary'].includes(functionOf(company)))
export const functionChoices=(company,includeOwner=false)=>[
  ...(includeOwner?['owner']:[]),'reception',...(clinicalModule(company)?['veterinary']:[]),...(retailModule(company)?['grooming','boarding']:[])
]
export const functionHome=company=>{
  const code=functionOf(company)
  if (code==='veterinary'&&isClinicalOperator(company)) return '/veterinaria'
  const department=serviceDepartment(company)
  return department&&retailModule(company)?'/cuidados?area='+department:''
}

export function allowsDutyService(company,service) {
  if (!allowsService(company,service)) return false
  const department=serviceDepartment(company)
  if (department) return serviceDepartments[department]===service
  if (functionOf(company)==='veterinary') return !Object.values(serviceDepartments).includes(service)
  return true
}

export function allowsCareKind(company,kind) {
  const clinical=['hospital','lab'].includes(kind)
  if (clinical) return isClinicalOperator(company)
  return retailModule(company)&&(company.role==='owner'||serviceDepartment(company)===kind)
}

const at=(path,prefix)=>path===prefix||path.startsWith(prefix+'/')
const patientAdministrative=/^cuidados\/paciente(?:\/\d+(?:\/pesagem)?)?$/
const patientPhoto=/^pacientes\/\d+\/foto$/
const anamnesis=/^pacientes\/\d+\/anamnese$/
const careCase=/^cuidados\/atendimento\/\d+(?:\/(?:avancar|anotar|cancelar))?$/
export function allowsCompanyRoute(company,path,area) {
  if (company.role!=='staff'||path===''||path==='logo') return true
  const code=functionOf(company)
  if (path==='relatorios') return functionChoices(company).includes(code)&&(code!=='veterinary'||isClinicalOperator(company))
  if (/^tico\/(conversa|voz)$/.test(path)) return functionChoices(company).includes(code)&&(code!=='veterinary'||isClinicalOperator(company))
  if (code==='reception') {
    return ['operacao','operacao/ao-vivo','parceiro','mobilidade','agenda','solicitacoes','pacientes','tutores','pdv','vendas','pedidos','whatsapp','automacoes'].some(prefix=>at(path,prefix))||
      (company.reviewer_id&&at(path,'retaguarda'))||patientAdministrative.test(path)
  }
  if (code==='veterinary') {
    if (!isClinicalOperator(company)) return false
    return ['veterinaria','prontuario','parceiro','mobilidade','cuidados/paciente','automacoes'].some(prefix=>at(path,prefix))||
      patientPhoto.test(path)||anamnesis.test(path)||path==='cuidados/abrir'||careCase.test(path)||
      (path==='cuidados'&&(!area||['hospital','lab'].includes(area)))
  }
  return Boolean(retailModule(company)&&(at(path,'agenda')||at(path,'solicitacoes')||at(path,'mobilidade')||at(path,'parceiro/tico/agendar')||path==='cuidados/abrir'||careCase.test(path)||
    (path==='cuidados'&&(!area||area===serviceDepartment(company)))))
}

export const memberFunction=(db,companyId,userId)=>one(db,`SELECT m.role,m.user_id,v.crmv,v.enabled,${staffFunctionColumn}
  FROM members m ${functionJoins} WHERE m.company_id=? AND m.user_id=?`,companyId,userId)

export const cashierMembers=(db,companyId)=>all(db,`SELECT u.id,u.name FROM members m JOIN users u ON u.id=m.user_id ${functionJoins}
  WHERE m.company_id=? AND (m.role='owner' OR (m.role='staff' AND COALESCE(sf.function_code,CASE WHEN v.user_id IS NULL THEN 'reception' ELSE 'veterinary' END)='reception')) ORDER BY u.name`,companyId)

export function checkedCrmv(crmv,errors,required=false) {
  const normalized=crmv.trim().toUpperCase()
  if ((normalized||required)&&!/^[A-Z]{2}-[0-9]{1,9}$/.test(normalized)) errors.bad('Informe o CRMV no formato UF-número, como SP-12345.')
  return normalized
}

export async function saveStaffFunction(ctx,target,current,code,crmv,errors) {
  const {db,company,user}=ctx
  const old=current?functionOf(current):null
  if (!functionChoices(company).includes(code)) errors.forbidden()
  if (current&&current.role!=='staff') errors.missing()
  if (crmv&&code!=='veterinary') errors.bad('Informe o CRMV apenas para a função veterinária.')
  if (old==='reception'&&code!=='reception'&&await one(db,`SELECT 1 FROM cash_registers WHERE company_id=? AND operator_id=? AND closed_at IS NULL
    UNION ALL SELECT 1 FROM sales_carts WHERE company_id=? AND operator_id=? AND closed_at IS NULL AND cancelled_at IS NULL LIMIT 1`,
    company.id,target,company.id,target)) errors.conflict('Finalize as vendas em andamento e feche o caixa antes de alterar a função.')
  if (code==='veterinary') {
    const credential=checkedCrmv(crmv||current?.crmv||'',errors,true)
    // A suspended credential stays suspended unless the owner activates it explicitly.
    const enabled=old==='veterinary'&&current?.crmv?(current.enabled?1:0):1
    await run(db,`INSERT INTO veterinarians(company_id,user_id,crmv,enabled) VALUES (?,?,?,?)
      ON CONFLICT(company_id,user_id) DO UPDATE SET crmv=excluded.crmv,enabled=excluded.enabled`,company.id,target,credential,enabled)
  } else if (old==='veterinary') {
    await run(db,'UPDATE veterinarians SET enabled=0 WHERE company_id=? AND user_id=?',company.id,target)
  }
  if (old==='reception'&&code!=='reception') {
    await run(db,'DELETE FROM sales_reviewers WHERE company_id=? AND user_id=?',company.id,target)
    await run(db,'UPDATE cash_permissions SET open_allowed=0,close_allowed=0 WHERE company_id=? AND user_id=?',company.id,target)
  }
  if (code==='reception'&&old!=='reception'&&retailModule(company)) {
    await run(db,`INSERT INTO cash_permissions(company_id,user_id,open_allowed,close_allowed) VALUES (?,?,1,1)
      ON CONFLICT(company_id,user_id) DO UPDATE SET open_allowed=1,close_allowed=1`,company.id,target)
  }
  await run(db,`INSERT INTO staff_functions(company_id,user_id,function_code) VALUES (?,?,?)
    ON CONFLICT(company_id,user_id) DO UPDATE SET function_code=excluded.function_code`,company.id,target,code)
  await audit(db,company.id,user.id,'Função de equipe definida · '+functionLabels[code],target)
}
