import { AsyncLocalStorage } from 'node:async_hooks'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { dirname } from 'node:path'
import pg from 'pg'

const activeTransaction = new AsyncLocalStorage()

export function openDatabase(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const connection = new DatabaseSync(path)
  connection.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;')
  connection.exec('CREATE TABLE IF NOT EXISTS migrations (filename TEXT PRIMARY KEY) STRICT')
  const directory = new URL('../migrations/', import.meta.url)
  for (const file of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    connection.exec('BEGIN IMMEDIATE')
    try {
      if (!connection.prepare('SELECT 1 FROM migrations WHERE filename = ?').get(file)) {
        connection.exec(readFileSync(new URL(file, directory), 'utf8'))
        connection.prepare('INSERT INTO migrations VALUES (?)').run(file)
      }
      connection.exec('COMMIT')
    } catch (error) {
      connection.exec('ROLLBACK')
      connection.close()
      throw error
    }
  }

  let queue = Promise.resolve()
  return {
    begin: 'BEGIN IMMEDIATE',
    use(operation) {
      const next = queue.then(() => operation(connection))
      queue = next.catch(() => {})
      return next
    },
    query(connection, kind, sql, values) {
      const statement = connection.prepare(sql)
      if (kind === 'insert') return statement.run(...values).lastInsertRowid
      return statement[kind](...values)
    },
    control: (connection, sql) => connection.exec(sql),
    close: () => connection.close()
  }
}

function safeInteger(value) {
  const number = Number(value)
  if (!Number.isSafeInteger(number)) throw new RangeError('Número fora da faixa inteira suportada.')
  return number
}

export async function openPostgres(connectionString, { tls = true, ca = process.env.DATABASE_TLS_CA } = {}) {
  const endpoint = new URL(connectionString)
  for (const parameter of ['ssl', 'sslmode', 'sslcert', 'sslkey', 'sslrootcert']) {
    endpoint.searchParams.delete(parameter)
  }
  const pool = new pg.Pool({
    connectionString: endpoint.toString(),
    ssl: tls ? { rejectUnauthorized: true, ...(ca ? { ca } : {}) } : false,
    max: 4,
    connectionTimeoutMillis: 5000,
    query_timeout: 8000,
    idleTimeoutMillis: 15000,
    types: {
      getTypeParser(oid, format) {
        if (format === 'text' && (oid === 20 || oid === 1700)) return safeInteger
        return pg.types.getTypeParser(oid, format)
      }
    }
  })
  pool.on('error', error => console.error('database_connection', error.code || error.name))
  const initialized = new WeakSet()
  const database = {
    begin: 'BEGIN',
    async use(operation) {
      const connection = await pool.connect()
      let failure
      try {
        if (!initialized.has(connection)) {
          await connection.query('SET search_path TO orlevet, pg_catalog')
          initialized.add(connection)
        }
        return await operation(connection)
      } catch (error) {
        failure = error
        throw error
      } finally {
        connection.release(failure)
      }
    },
    async query(connection, kind, sql, values) {
      // Application queries use question marks exclusively as bound parameter markers.
      let index = 0
      const statement = sql.replace(/\?/g, () => '$' + ++index) + (kind === 'insert' ? ' RETURNING id' : '')
      const result = await connection.query(statement, values)
      if (kind === 'get') return result.rows[0]
      if (kind === 'insert') return result.rows[0].id
      if (kind === 'run') return { changes: result.rowCount }
      return result.rows
    },
    async control(connection, sql) {
      await connection.query(sql)
      if (sql === 'BEGIN') {
        // Preserve the write serialization of SQLite while allowing concurrent reads.
        await connection.query('SELECT pg_advisory_xact_lock(1894823011, 1)')
      }
    },
    close: () => pool.end()
  }
  try {
    if (!await one(database, "SELECT 1 FROM migrations WHERE filename='orlevet-postgres-v12'")) {
      throw new Error('O esquema PostgreSQL da Orlevet ainda não está instalado.')
    }
    return database
  } catch (error) {
    await pool.end()
    throw error
  }
}

function query(db, kind, sql, values) {
  const active = activeTransaction.getStore()
  const execute = connection => db.query(connection, kind, sql, values)
  return active?.db === db ? execute(active.connection) : db.use(execute)
}

export const one = (db, sql, ...values) => query(db, 'get', sql, values)
export const all = (db, sql, ...values) => query(db, 'all', sql, values)
export const run = (db, sql, ...values) => query(db, 'run', sql, values)
export const insertId = (db, sql, ...values) => query(db, 'insert', sql, values)

export function transaction(db, fn) {
  return db.use(async connection => {
    try {
      await db.control(connection, db.begin)
      const result = await activeTransaction.run({ db, connection }, fn)
      await db.control(connection, 'COMMIT')
      return result
    } catch (error) {
      await db.control(connection, 'ROLLBACK')
      throw error
    }
  })
}

export function audit(db, companyId, userId, action, target) {
  return run(db, 'INSERT INTO audit(company_id,user_id,action,target,created_at) VALUES (?,?,?,?,?)',
    companyId, userId, action, String(target), Date.now())
}
