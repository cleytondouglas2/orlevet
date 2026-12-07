import { openDatabase, one, run, transaction } from './db.js'
import { issueClaim, normalizeEmail, isEmail } from './auth.js'
import { writeFileSync } from 'node:fs'
process.umask(0o077)
const [emailInput, name, output] = process.argv.slice(2)
const email = normalizeEmail(emailInput || '')
if (!isEmail(email) || !name?.trim() || !output) {
  console.error('Uso: npm run provision -- email "Nome" caminho-do-convite')
  process.exit(1)
}
const origin = new URL(process.env.APP_ORIGIN || process.env.RENDER_EXTERNAL_URL || 'http://localhost:3000').origin
const db = openDatabase(process.env.DATABASE_PATH || 'data/orlevet.sqlite')
transaction(db, () => {
  if (!one(db, 'SELECT id FROM users WHERE email = ?', email)) {
    run(db, 'INSERT INTO users(name,email,superadmin) VALUES (?,?,1)', name.trim(), email)
  }
  const user = one(db, 'SELECT id,superadmin FROM users WHERE email = ?', email)
  if (!user.superadmin) throw new Error('Este e-mail pertence a uma conta de empresa.')
  const value = issueClaim(db, user.id)
  writeFileSync(output, origin + '/ativar/' + value + '\n', { mode: 0o600, flag: 'wx' })
})
console.log('Convite de superadministrador criado. Validade de 48 horas.')
