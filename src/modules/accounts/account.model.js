const { pool } = require('../../db');

const VALID_ACCOUNT_TYPES = ['checking', 'savings', 'ledger'];
const VALID_CURRENCIES = ['USD', 'EUR', 'GBP', 'BDT', 'JPY', 'AUD', 'CAD', 'INR'];

const OVERDRAFT_LIMIT_DEFAULT = 0;

async function createAccount(accountData) {
  const { accountNumber, accountType, currency } = accountData;

  const result = await pool.query(
    `INSERT INTO accounts (account_number, account_type, currency, balance, status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [accountNumber, accountType, currency || 'USD', 0, 'active']
  );

  return result.rows[0];
}

async function getAccountById(id) {
  const result = await pool.query(
    'SELECT * FROM accounts WHERE id = $1',
    [id]
  );
  return result.rows[0];
}

async function getBalance(id) {
  const result = await pool.query(
    'SELECT balance, overdraft_limit FROM accounts WHERE id = $1',
    [id]
  );
  return result.rows[0];
}

async function getAccountStatement(accountId, startDate, endDate, limit) {
  let query = `
    SELECT 
      le.id,
      le.entry_type,
      le.amount,
      le.currency,
      le.description,
      le.ledger_date,
      le.created_at,
      t.type as transaction_type,
      t.id as transaction_id
    FROM ledger_entries le
    LEFT JOIN transactions t ON t.id = le.transaction_id
    WHERE le.account_id = $1
  `;
  
  const params = [accountId];
  
  if (startDate) {
    params.push(startDate);
    query += ` AND le.created_at >= $${params.length}`;
  }
  
  if (endDate) {
    params.push(endDate);
    query += ` AND le.created_at <= $${params.length}`;
  }
  
  params.push(limit);
  query += ` ORDER BY le.created_at DESC LIMIT $${params.length}`;
  
  const result = await pool.query(query, params);
  
  return result.rows.map(row => ({
    id: row.id,
    entryType: row.entry_type,
    amount: parseFloat(row.amount),
    currency: row.currency,
    description: row.description,
    ledgerDate: row.ledger_date,
    createdAt: row.created_at,
    transactionType: row.transaction_type,
    transactionId: row.transaction_id
  }));
}

async function freezeAccount(id) {
  const result = await pool.query(
    'UPDATE accounts SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *',
    ['frozen', id]
  );
  return result.rows[0];
}

async function unfreezeAccount(id) {
  const result = await pool.query(
    'UPDATE accounts SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *',
    ['active', id]
  );
  return result.rows[0];
}

async function checkBalanceWithOverdraft(id, amount) {
  const account = await getAccountById(id);
  if (!account) return { available: false, reason: 'Account not found' };
  
  const availableBalance = parseFloat(account.balance) + parseFloat(account.overdraft_limit || 0);
  
  if (availableBalance >= parseFloat(amount)) {
    return { available: true };
  }
  return { available: false, reason: 'Insufficient balance' };
}

function validateAccountData(data) {
  const errors = [];

  if (!data.accountNumber || typeof data.accountNumber !== 'string') {
    errors.push('accountNumber is required');
  } else if (data.accountNumber.length > 50) {
    errors.push('accountNumber must be at most 50 characters');
  }

  if (!data.accountType || !VALID_ACCOUNT_TYPES.includes(data.accountType)) {
    errors.push(`accountType must be one of: ${VALID_ACCOUNT_TYPES.join(', ')}`);
  }

  if (data.currency && !VALID_CURRENCIES.includes(data.currency)) {
    errors.push(`currency must be one of: ${VALID_CURRENCIES.join(', ')}`);
  }

  return errors;
}

module.exports = {
  createAccount,
  getAccountById,
  getBalance,
  getAccountStatement,
  freezeAccount,
  unfreezeAccount,
  validateAccountData,
  VALID_ACCOUNT_TYPES,
  VALID_CURRENCIES
};
