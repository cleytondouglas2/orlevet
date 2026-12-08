import { clinicalModule } from './plans.js'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { one, run, transaction, insertId } from './db.js'
const derive = promisify(scrypt)
export const token = () => randomBytes(32).toString('base64url')
export const digest = value => createHash('sha256').update(value).digest('hex')
export const normalizeEmail = value => value.trim().toLowerCase()
export const isEmail = value => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
export const hour = 3600000

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + (await derive(password, salt, 64)).toString('hex')
}

export async function verifyPassword(password, encoded) {
  const [salt, hash] = (encoded || 'd69cd0766c287c9d:'.padEnd(145, '0')).split(':')
  const candidate = await derive(password, salt, 64)
  return Boolean(encoded) && timingSafeEqual(candidate, Buffer.from(hash, 'hex'))
}

export async function issueClaim(db, userId) {
  const value = token()
  await run(db, 'DELETE FROM claims WHERE user_id = ? OR expires_at < ?', userId, Date.now())
  await run(db, 'INSERT INTO claims VALUES (?,?,?)', digest(value), userId, Date.now() + 48 * hour)
  return value
}
export async function bootstrapAdmin(db, configuration = '') {
  if (!configuration) return
  const separator = configuration.lastIndexOf(':')
  const email = normalizeEmail(configuration.slice(0, separator))
  const claimHash = configuration.slice(separator + 1)
  if (separator < 1 || !isEmail(email) || !/^[0-9a-f]{64}$/.test(claimHash)) {
    throw new Error('Configuração inicial de superadministrador inválida.')
  }
  await transaction(db, async () => {
    if (await one(db, 'SELECT 1 FROM users WHERE superadmin=1 OR email=?', email)) return
    const id = await insertId(db, 'INSERT INTO users(name,email,superadmin) VALUES (?,?,1)', 'Administrador', email)
    await run(db, 'INSERT INTO claims VALUES (?,?,?)', claimHash, id, Date.now() + 48 * hour)
  })
}

export function redeemClaim(db, hash, passwordHash) {
  return transaction(db, async () => {
    const claim = await one(db, 'SELECT user_id FROM claims WHERE hash = ? AND expires_at > ?', hash, Date.now())
    if (!claim) return null
    await run(db, 'UPDATE users SET password = ? WHERE id = ?', passwordHash, claim.user_id)
    await run(db, 'DELETE FROM sessions WHERE user_id = ?', claim.user_id)
    await run(db, 'DELETE FROM claims WHERE user_id = ?', claim.user_id)
    return claim.user_id
  })
}

export async function newSession(db, userId, previous) {
  const value = token()
  await run(db, 'DELETE FROM sessions WHERE expires_at < ? OR hash = ?', Date.now(), digest(previous || ''))
  await run(db, 'INSERT INTO sessions VALUES (?,?,?,?)', digest(value), userId, token(), Date.now() + 12 * hour)
  return value
}

export async function findSession(db, value) {
  return value && await one(db, `SELECT users.*, sessions.csrf,
    CASE WHEN EXISTS (SELECT 1 FROM fiscal_lab_access WHERE fiscal_lab_access.user_id=users.id) THEN 1 ELSE 0 END AS fiscal_lab
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.hash = ? AND sessions.expires_at > ?`, digest(value), Date.now())
}

export async function attempt(db, key, limit, windowMs) {
  const now = Date.now()
  if (Math.random() < 0.02) await run(db, 'DELETE FROM login_attempts WHERE reset_at < ?', now)
  return (await run(db, `INSERT INTO login_attempts VALUES (?,1,?)
    ON CONFLICT(key) DO UPDATE SET
      attempts = CASE WHEN login_attempts.reset_at <= ? THEN 1 ELSE login_attempts.attempts + 1 END,
      reset_at = CASE WHEN login_attempts.reset_at <= ? THEN excluded.reset_at ELSE login_attempts.reset_at END
    WHERE login_attempts.reset_at <= ? OR login_attempts.attempts < ?`, key, now + windowMs, now, now, now, limit)).changes === 1
}

export async function requireClinicalIdentity(ctx,{forbidden}) {
  if (!clinicalModule(ctx.company)) forbidden()
  const credential=await one(ctx.db,`SELECT crmv FROM veterinarians WHERE company_id=? AND user_id=? AND enabled=1`,
    ctx.company.id,ctx.user.id)
  if (!credential||credential.crmv!==ctx.company.crmv||ctx.company.role==='tutor') forbidden()
}
