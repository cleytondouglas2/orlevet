import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bootstrapAdmin, digest, redeemClaim, token } from '../src/auth.js'
import { all, one, openDatabase } from '../src/db.js'

test('Render bootstrap creates a single-use invitation only on an unprovisioned database', () => {
  const db = openDatabase(':memory:')
  try {
    const hash = digest(token())
    const config = 'Admin@Example.test:' + hash
    bootstrapAdmin(db)
    assert.equal(all(db, 'SELECT * FROM users').length, 0)
    assert.throws(() => bootstrapAdmin(db, 'invalid'), /inválida/)
    bootstrapAdmin(db, config)
    const user = one(db, 'SELECT * FROM users')
    const claim = one(db, 'SELECT * FROM claims')
    assert.equal(user.email, 'admin@example.test')
    assert.equal(user.superadmin, 1)
    assert.equal(user.password, null)
    assert.equal(claim.hash, hash)
    bootstrapAdmin(db, 'another@example.test:' + digest(token()))
    assert.deepEqual(all(db, 'SELECT * FROM claims'), [claim])
    assert.equal(redeemClaim(db, hash, 'encoded-password'), user.id)
    bootstrapAdmin(db, config)
    assert.equal(all(db, 'SELECT * FROM claims').length, 0)
    assert.equal(all(db, 'SELECT * FROM users').length, 1)
  } finally {
    db.close()
  }
})
