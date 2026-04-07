const { pool } = require('../../db');

const LOCK_EXPIRY_SECONDS = 60;

async function createFxLock(data) {
  const { fromCurrency, toCurrency, rate, amount } = data;
  const expiresAt = new Date(Date.now() + LOCK_EXPIRY_SECONDS * 1000);
  const lockedAmount = amount;

  const result = await pool.query(
    `INSERT INTO fx_locks (from_currency, to_currency, rate, amount, locked_amount, expires_at, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [fromCurrency, toCurrency, rate, amount, lockedAmount, expiresAt, 'active']
  );

  return result.rows[0];
}

async function getFxLockById(id) {
  const result = await pool.query(
    'SELECT * FROM fx_locks WHERE id = $1',
    [id]
  );
  return result.rows[0];
}

async function consumeFxLock(id) {
  const result = await pool.query(
    `UPDATE fx_locks 
     SET status = 'used', locked_amount = 0
     WHERE id = $1 AND status = 'active' AND expires_at > CURRENT_TIMESTAMP
     RETURNING *`,
    [id]
  );
  return result.rows[0];
}

function isLockValid(lock) {
  if (!lock) return { valid: false, reason: 'Lock not found' };
  if (lock.status !== 'active') return { valid: false, reason: `Lock is ${lock.status}` };
  if (new Date(lock.expires_at) < new Date()) return { valid: false, reason: 'Lock has expired' };
  return { valid: true };
}

function calculateExpiry() {
  return new Date(Date.now() + LOCK_EXPIRY_SECONDS * 1000);
}

module.exports = {
  createFxLock,
  getFxLockById,
  consumeFxLock,
  isLockValid,
  calculateExpiry,
  LOCK_EXPIRY_SECONDS
};
