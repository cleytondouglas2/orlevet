export const sectorStyles='/assets/sector-design.css?v=2'

export const sectorDetails = {
  management:{label:'Gestão da empresa',icon:'grid',photo:'orlevet-par-pet.webp'},
  reception:{label:'Recepção e agenda',icon:'calendar',photo:'orlevet-cuidado.webp'},
  veterinary:{label:'Clínica veterinária',icon:'activity',photo:'orlevet-veterinaria.webp'},
  retail:{label:'Pet shop e vendas',icon:'cart',photo:'operacao-estoque.webp'},
  inventory:{label:'Estoque e compras',icon:'box',photo:'operacao-estoque.webp'},
  grooming:{label:'Banho e tosa',icon:'paw',photo:'operacao-grooming.webp'},
  boarding:{label:'Hotel e creche',icon:'building',photo:'operacao-boarding.webp'},
  finance:{label:'Financeiro',icon:'wallet'},
  fiscal:{label:'Documentos fiscais',icon:'file'},
  reports:{label:'Relatórios',icon:'trend'},
  tutor:{label:'Portal do tutor',icon:'paw',photo:'orlevet-cuidado.webp'},
  settings:{label:'Configurações',icon:'settings'},
  admin:{label:'Administração da plataforma',icon:'shield'}
}

const belongs=(path,...sections)=>sections.some(section=>path===section||path.startsWith(section+'/'))
export function workspaceSector(ctx,root,{vetSpace,serviceArea,duty}) {
  if (!ctx.company) return ctx.user.superadmin?'admin':'tutor'
  if (duty==='tutor') return 'tutor'
  const path=ctx.url.pathname.slice(root.length).replace(/^\//,'')
  if (path==='relatorios') return 'reports'
  if (belongs(path,'marca','equipe','assinatura','auditoria')) return 'settings'
  if (belongs(path,'fiscal')||belongs(path,'estoque/notas')) return 'fiscal'
  if (belongs(path,'financeiro','pdv/caixa')) return 'finance'
  if (belongs(path,'estoque')) return 'inventory'
  if (belongs(path,'pdv','pedidos','vendas','retaguarda')) return 'retail'
  if (serviceArea==='grooming'||serviceArea==='boarding') return serviceArea
  if (vetSpace||['hospital','lab'].includes(serviceArea)) return 'veterinary'
  if (duty==='grooming'||duty==='boarding') return duty
  if (duty==='reception'||belongs(path,'agenda','solicitacoes','tutores','pacientes','mobilidade','whatsapp')) return 'reception'
  return 'management'
}

export function publicSector(kind) {
  const text=kind?.toLowerCase()||''
  if (text.includes('tosa')) return 'grooming'
  if (/(hotel|creche)/.test(text)) return 'boarding'
  if (/(clínic|veterin|hospital|consultór|laboratór)/.test(text)) return 'veterinary'
  if (/(shop|loja|farmácia)/.test(text)) return 'retail'
  return 'management'
}
