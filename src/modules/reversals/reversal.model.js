const { pool } = require('../../db');

async function createReversal(data) {
  const { originalTransactionId, userId, reason, amount, currency } = data;

  const result = await pool.query(
    `INSERT INTO reversals (original_transaction_id, user_id, reason, amount, currency, status)
     VALUES ($1, $2, $3, $4, $5, 'pending')
     RETURNING *`,
    [originalTransactionId, userId, reason, amount, currency]
  );

  return result.rows[0];
}

async function getReversalById(id) {
  const result = await pool.query(
    'SELECT * FROM reversals WHERE id = $1',
    [id]
  );
  return result.rows[0];
}

async function getReversalsByTransactionId(transactionId) {
  const result = await pool.query(
    'SELECT * FROM reversals WHERE original_transaction_id = $1',
    [transactionId]
  );
  return result.rows[0];
}

async function processReversal(id, approved) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const reversal = await client.query(
      'SELECT * FROM reversals WHERE id = $1 FOR UPDATE',
      [id]
    );
    
    if (!reversal.rows[0]) {
      throw { status: 404, message: 'Reversal not found' };
    }
    
    if (reversal.rows[0].status !== 'pending') {
      throw { status: 400, message: 'Reversal already processed' };
    }
    
    if (!approved) {
      await client.query(
        'UPDATE reversals SET status = $1, processed_at = CURRENT_TIMESTAMP WHERE id = $2',
        ['rejected', id]
      );
      await client.query('COMMIT');
      return { status: 'rejected' };
    }
    
    const originalTransaction = await client.query(
      'SELECT * FROM transactions WHERE id = $1',
      [reversal.rows[0].original_transaction_id]
    );
    
    if (!originalTransaction.rows[0]) {
      throw { status: 404, message: 'Original transaction not found' };
    }
    
    const txn = originalTransaction.rows[0];
    
    await client.query(
      'UPDATE accounts SET balance = balance + $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [txn.amount, txn.account_id]
    );
    
    await client.query(
      'UPDATE reversals SET status = $1, processed_at = CURRENT_TIMESTAMP WHERE id = $2',
      ['completed', id]
    );
    
    await client.query('COMMIT');
    
    return { status: 'completed' };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  createReversal,
  getReversalById,
  getReversalsByTransactionId,
  processReversal
};
