const { pool } = require('../../db');

async function getFraudQueue() {
  const result = await pool.query(
    `SELECT f.*, t.amount, t.type, t.status as tx_status, a.account_number
     FROM fraud_held_transactions f
     JOIN transactions t ON f.transaction_id = t.id
     JOIN accounts a ON f.account_id = a.id
     WHERE f.status = 'pending'
     ORDER BY f.created_at DESC
     LIMIT 100`
  );
  return result.rows;
}

async function approveHeldTransaction(transactionId, reviewerId, notes) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const heldResult = await client.query('SELECT * FROM fraud_held_transactions WHERE transaction_id = $1 AND status = $2', [transactionId, 'pending']);
    const held = heldResult.rows[0];
    
    if (!held) {
      throw { status: 404, message: 'Held transaction not found or already reviewed' };
    }
    
    await client.query(
      'UPDATE fraud_held_transactions SET status = $1, reviewed_by = $2, reviewed_at = CURRENT_TIMESTAMP, review_notes = $3 WHERE transaction_id = $4',
      ['approved', reviewerId, notes, transactionId]
    );
    
    await client.query(
      'UPDATE transactions SET status = $1, metadata = jsonb_set(COALESCE(metadata, \'{}\'::jsonb), \'{approvedAt}\', to_jsonb(CURRENT_TIMESTAMP)) WHERE id = $2',
      ['completed', transactionId]
    );
    
    await client.query('COMMIT');
    
    return { status: 'approved', transactionId, message: 'Transaction approved and completed' };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function rejectHeldTransaction(transactionId, reviewerId, reason, notes) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const heldResult = await client.query('SELECT * FROM fraud_held_transactions WHERE transaction_id = $1 AND status = $2', [transactionId, 'pending']);
    const held = heldResult.rows[0];
    
    if (!held) {
      throw { status: 404, message: 'Held transaction not found or already reviewed' };
    }
    
    await client.query(
      'UPDATE fraud_held_transactions SET status = $1, reviewed_by = $2, reviewed_at = CURRENT_TIMESTAMP, review_notes = $3 WHERE transaction_id = $4',
      ['rejected', reviewerId, notes, transactionId]
    );
    
    await client.query(
      'UPDATE transactions SET status = $1, metadata = jsonb_set(COALESCE(metadata, \'{}\'::jsonb), \'{rejectedAt,reason}\', to_jsonb($2::text)) WHERE id = $3',
      ['failed', JSON.stringify({ reason, reviewedAt: new Date() }), transactionId]
    );
    
    await client.query('COMMIT');
    
    return { status: 'rejected', transactionId, reason };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function getSuspiciousActivity(startDate, endDate) {
  const result = await pool.query(
    `SELECT 
       a.id as account_id,
       a.account_number,
       COUNT(f.id) as flag_count,
       COUNT(t.id) as transaction_count,
       SUM(t.amount) as total_amount
     FROM accounts a
     JOIN fraud_held_transactions f ON f.account_id = a.id
     JOIN transactions t ON t.account_id = a.id
     WHERE f.created_at BETWEEN $1 AND $2
       AND f.status = 'pending'
     GROUP BY a.id, a.account_number
     ORDER BY flag_count DESC
     LIMIT 50`,
    [startDate, endDate]
  );
  
  return result.rows;
}

module.exports = {
  getFraudQueue,
  approveHeldTransaction,
  rejectHeldTransaction,
  getSuspiciousActivity
};