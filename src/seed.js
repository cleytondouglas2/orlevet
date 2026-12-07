import { one, run, transaction, insertId } from './db.js'
import { dayKey } from './pages.js'

export async function seedDemo(db) {
  await transaction(db,async ()=>{
    await run(db,"INSERT INTO users(name,email,superadmin) VALUES ('Admin Orlevet','superadmin@example.test',1) ON CONFLICT DO NOTHING")
    if (await one(db,'SELECT 1 FROM companies LIMIT 1')) return
    const now=Date.now()
    const company=await insertId(db,`INSERT INTO companies(name,slug,kind,headline,description,services,created_at)
      VALUES (?,?,?,?,?,?,?)`,'Patas & Companhia','patasecompanhia','Clínica veterinária','Cuidado próximo em cada fase da vida',
      'Somos uma clínica de demonstração para conhecer a Orlevet.','Consultas\nVacinação\nBanho e tosa',now)
    const user=await insertId(db,'INSERT INTO users(name,email) VALUES (?,?)','Marina Costa','marina@example.test')
    await run(db,"INSERT INTO members VALUES (?,?,'owner')",company,user)
    const examples=[
      ['Juliana Almeida','Luna','Canina','Shih-tzu'],['Rafael Santos','Thor','Canina','Golden retriever'],
      ['Camila Rodrigues','Nina','Felina','SRD'],['Pedro Martins','Bob','Canina','Pug'],
      ['Isabela Lima','Mel','Canina','SRD'],['Bruno Alves','Bento','Canina','Border collie'],
      ['Alícia Barros','Milo','Felina','Siamês'],['Larissa Pereira','Amora','Felina','Persa']
    ]
    const records=[]
    for (const [index,[client,pet,species,breed]] of examples.entries()) {
      const id=await insertId(db,"INSERT INTO clients(company_id,name,email,phone,created_at) VALUES (?,?,?,?,?)",company,client,'tutor'+(index+1)+'@example.test','',now)
      records.push(await insertId(db,'INSERT INTO pets(company_id,client_id,name,species,breed) VALUES (?,?,?,?,?)',company,id,pet,species,breed))
    }
    const visits=[
      ['09:00','Consulta','Dra. Marina Costa','Concluído'],['10:30','Vacinação','Dr. André Ribeiro','Em atendimento'],
      ['11:15','Retorno','Dra. Marina Costa','Agendado'],['14:00','Banho e tosa','Aline Melo','Agendado'],
      ['15:20','Consulta','Dr. André Ribeiro','Agendado']
    ]
    const today=dayKey()
    for (const [i,[time,service,professional,status]] of visits.entries()) {
      await run(db,'INSERT INTO appointments(company_id,pet_id,service,professional,starts_at,status) VALUES (?,?,?,?,?,?)',company,records[i],service,professional,today+'T'+time,status)
    }
    for (const [index,total] of [4,7,5,8,6,3].entries()) {
      const day=dayKey(new Date(now-(6-index)*86400000))
      for (let n=0;n<total;n++) {
        await run(db,'INSERT INTO appointments(company_id,pet_id,service,professional,starts_at,status) VALUES (?,?,?,?,?,?)',
          company,records[n%records.length],'Consulta','Dra. Marina Costa',day+'T'+String(n+9).padStart(2,'0')+':00', n%3?'Concluído':'Cancelado')
      }
    }
  })
}
