import { all } from './db.js'
import { allowsService, subscriptionActive, subscriptionColumns } from './plans.js'
import { scanOperationRules } from './operation-rules.js'
import { processWhatsapp, whatsappCompanies, whatsappSettings } from './whatsapp.js'

export function startOperationalWorker(ctx,services,errors) {
  const {db}=ctx
  let working, stopped=false
  const tick=()=>{
    if (working||stopped) return
    working=(async()=>{
      const companies=await all(db,`SELECT c.*,${subscriptionColumns} FROM companies c
        LEFT JOIN platform_subscriptions s ON s.company_id=c.id
        WHERE EXISTS (SELECT 1 FROM operation_rules r WHERE r.company_id=c.id AND r.active=1) ORDER BY c.id`)
      for (const company of companies.filter(company=>subscriptionActive(company))) {
        if (stopped) return
        try { await scanOperationRules(db,company) }
        catch (error) { console.error('operations_scan_error',error.code||error.name) }
      }
      if (!ctx.billingKey) return
      for (const company of (await whatsappCompanies(db)).filter(company=>subscriptionActive(company))) {
        if (stopped) return
        try {
          const settings=await whatsappSettings(db,company.id)
          if (settings?.enabled) await processWhatsapp({...ctx,company},settings,services.filter(service=>allowsService(company,service)),errors)
        } catch(error) { console.error('whatsapp_queue_error',error.code||error.name) }
      }
    })().catch(error=>console.error('operational_worker_error',error.code||error.name)).finally(()=>{working=null})
  }
  const timer=setInterval(tick,60000)
  timer.unref()
  tick()
  return ()=>{stopped=true;clearInterval(timer);return working}
}
