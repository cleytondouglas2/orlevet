import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { one, run, transaction } from './db.js'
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

export function issueClaim(db, userId) {
  const value = token()
  run(db, 'DELETE FROM claims WHERE user_id = ? OR expires_at < ?', userId, Date.now())
  run(db, 'INSERT INTO claims VALUES (?,?,?)', digest(value), userId, Date.now() + 48 * hour)
  return value
}
export function bootstrapAdmin(db, configuration = '') {
  if (!configuration) return
  const separator = configuration.lastIndexOf(':')
  const email = normalizeEmail(configuration.slice(0, separator))
  const claimHash = configuration.slice(separator + 1)
  if (separator < 1 || !isEmail(email) || !/^[0-9a-f]{64}$/.test(claimHash)) {
    throw new Error('Configuração inicial de superadministrador inválida.')
  }
  transaction(db, () => {
    if (one(db, 'SELECT 1 FROM users WHERE superadmin=1 OR email=?', email)) return
    const id = run(db, 'INSERT INTO users(name,email,superadmin) VALUES (?,?,1)', 'Administrador', email).lastInsertRowid
    run(db, 'INSERT INTO claims VALUES (?,?,?)', claimHash, id, Date.now() + 48 * hour)
  })
}

export function redeemClaim(db, hash, passwordHash) {
  return transaction(db, () => {
    const claim = one(db, 'SELECT user_id FROM claims WHERE hash = ? AND expires_at > ?', hash, Date.now())
    if (!claim) return null
    run(db, 'UPDATE users SET password = ? WHERE id = ?', passwordHash, claim.user_id)
    run(db, 'DELETE FROM sessions WHERE user_id = ?', claim.user_id)
    run(db, 'DELETE FROM claims WHERE user_id = ?', claim.user_id)
    return claim.user_id
  })
}

export function newSession(db, userId, previous) {
  const value = token()
  run(db, 'DELETE FROM sessions WHERE expires_at < ? OR hash = ?', Date.now(), digest(previous || ''))
  run(db, 'INSERT INTO sessions VALUES (?,?,?,?)', digest(value), userId, token(), Date.now() + 12 * hour)
  return value
}

export function findSession(db, value) {
  return value && one(db, `SELECT users.*, sessions.csrf FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.hash = ? AND sessions.expires_at > ?`, digest(value), Date.now())
}

export function attempt(db, key, limit, windowMs) {
  const now = Date.now()
  if (Math.random() < 0.02) run(db, 'DELETE FROM login_attempts WHERE reset_at < ?', now)
  return run(db, `INSERT INTO login_attempts VALUES (?,1,?)
    ON CONFLICT(key) DO UPDATE SET
      attempts = CASE WHEN reset_at <= ? THEN 1 ELSE attempts + 1 END,
      reset_at = CASE WHEN reset_at <= ? THEN excluded.reset_at ELSE reset_at END
    WHERE reset_at <= ? OR attempts < ?`, key, now + windowMs, now, now, now, limit).changes === 1
}
