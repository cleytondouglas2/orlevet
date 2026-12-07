import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bootstrapAdmin, digest, redeemClaim, token } from '../src/auth.js'
import { all, one, openDatabase } from '../src/db.js'

test('Render bootstrap creates a single-use invitation only on an unprovisioned database', async () => {
  const db = openDatabase(':memory:')
  try {
    const hash = digest(token())
    const config = 'Admin@Example.test:' + hash
    await bootstrapAdmin(db)
    assert.equal((await all(db, 'SELECT * FROM users')).length, 0)
    await assert.rejects(async () => await bootstrapAdmin(db, 'invalid'), /inválida/)
    await bootstrapAdmin(db, config)
    const user = await one(db, 'SELECT * FROM users')
    const claim = await one(db, 'SELECT * FROM claims')
    assert.equal(user.email, 'admin@example.test')
    assert.equal(user.superadmin, 1)
    assert.equal(user.password, null)
    assert.equal(claim.hash, hash)
    await bootstrapAdmin(db, 'another@example.test:' + digest(token()))
    assert.deepEqual(await all(db, 'SELECT * FROM claims'), [claim])
    assert.equal(await redeemClaim(db, hash, 'encoded-password'), user.id)
    await bootstrapAdmin(db, config)
    assert.equal((await all(db, 'SELECT * FROM claims')).length, 0)
    assert.equal((await all(db, 'SELECT * FROM users')).length, 1)
  } finally {
    await db.close()
  }
})
