import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { dirname } from 'node:path'

export function openDatabase(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;')
  db.exec('CREATE TABLE IF NOT EXISTS migrations (filename TEXT PRIMARY KEY) STRICT')
  const directory = new URL('../migrations/', import.meta.url)
  for (const file of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    transaction(db, () => {
      if (!one(db, 'SELECT 1 FROM migrations WHERE filename = ?', file)) {
        db.exec(readFileSync(new URL(file, directory), 'utf8'))
        run(db, 'INSERT INTO migrations VALUES (?)', file)
      }
    })
  }
  return db
}
export const one = (db, sql, ...values) => db.prepare(sql).get(...values)
export const all = (db, sql, ...values) => db.prepare(sql).all(...values)
export const run = (db, sql, ...values) => db.prepare(sql).run(...values)

export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function audit(db, companyId, userId, action, target) {
  run(db, 'INSERT INTO audit(company_id,user_id,action,target,created_at) VALUES (?,?,?,?,?)',
    companyId, userId, action, String(target), Date.now())
}
