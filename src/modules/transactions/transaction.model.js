const { pool } = require('../../db');
const { createOutboxEvent } = require('../outbox/outbox.model');

const MAX_RETRY_ATTEMPTS = 3;
const RETRY_DELAY_MS = 100;

const transferQueue = [];

function processQueue() {
  while (transferQueue.length > 0) {
    const fn = transferQueue.shift();
    processQueueAsync(fn.fromAccountId, fn.toAccountId, fn.amount, fn.description, fn.transactionId)
      .then(() => {})
      .catch(err => console.error('Async transfer error:', err));
  }
}

setInterval(processQueue, 50);

async function processQueueAsync(fromAccountId, toAccountId, amount, description, transactionId) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const accountsResult = await client.query(
      'SELECT * FROM accounts WHERE id IN ($1, $2) FOR UPDATE',
      [fromAccountId, toAccountId]
    );
    
    const accountsMap = new Map(accountsResult.rows.map(a => [a.id, a]));
    const sender = accountsMap.get(fromAccountId);
    const receiver = accountsMap.get(toAccountId);
    
    if (!sender || sender.status !== 'active') {
      await updateTransactionStatus(client, transactionId, 'failed', 'Sender account not found or inactive');
      await client.query('COMMIT');
      return;
    }
    
    if (parseFloat(sender.balance) < parseFloat(amount)) {
      await updateTransactionStatus(client, transactionId, 'failed', 'Insufficient balance');
      await client.query('COMMIT');
      return;
    }
    
    if (!receiver || receiver.status !== 'active') {
      await updateTransactionStatus(client, transactionId, 'failed', 'Receiver account not found or inactive');
      await client.query('COMMIT');
      return;
    }
    
    await updateAccountBalance(client, fromAccountId, -amount);
    await updateAccountBalance(client, toAccountId, amount);
    
    await createLedgerEntry(client, {
      transactionId,
      accountId: fromAccountId,
      entryType: 'debit',
      amount,
      currency: sender.currency,
      ledgerDate: new Date(),
      description: description || `Transfer to ${toAccountId}`
    });
    
    await createLedgerEntry(client, {
      transactionId,
      accountId: toAccountId,
      entryType: 'credit',
      amount,
      currency: receiver.currency,
      ledgerDate: new Date(),
      description: description || `Transfer from ${fromAccountId}`
    });
    
    await updateTransactionStatus(client, transactionId, 'completed');
    await client.query('COMMIT');
    
    await createOutboxEvent({
      aggregateType: 'Transaction',
      aggregateId: transactionId,
      eventType: 'TransactionCompleted',
      payload: { transactionId, fromAccountId, toAccountId, amount: parseFloat(amount) }
    });
    
  } catch (err) {
    await client.query('ROLLBACK');
    try {
      const c = await pool.connect();
      await updateTransactionStatus(c, transactionId, 'failed', err.message);
      c.release();
    } catch (e) {}
  } finally {
    client.release();
  }
}

async function createPendingTransfer(client, data) {
  const { fromAccountId, toAccountId, amount, description, type = 'transfer' } = data;
  
  const result = await client.query(
    `INSERT INTO transactions (account_id, amount, type, description, status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [fromAccountId, amount, type, description, 'pending']
  );
  
  return result.rows[0];
}

async function createPendingDeposit(client, accountId, amount, description) {
  const result = await client.query(
    `INSERT INTO transactions (account_id, amount, type, description, status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [accountId, amount, 'deposit', description || 'Deposit', 'pending']
  );
  return result.rows[0];
}

async function createPendingWithdraw(client, accountId, amount, description) {
  const result = await client.query(
    `INSERT INTO transactions (account_id, amount, type, description, status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [accountId, amount, 'withdrawal', description || 'Withdrawal', 'pending']
  );
  return result.rows[0];
}

async function updateTransactionStatus(client, transactionId, status, error = null) {
  const completedAt = status === 'completed' ? new Date() : null;
  await client.query(
    `UPDATE transactions SET status = $1, completed_at = $2, metadata = $3 WHERE id = $4`,
    [status, completedAt, error ? JSON.stringify({ error }) : null, transactionId]
  );
}

async function createLedgerEntry(client, data) {
  const { transactionId, accountId, entryType, amount, currency, ledgerDate, description, balanceBefore, balanceAfter, fxRate } = data;
  
  const result = await client.query(
    `INSERT INTO ledger_entries (transaction_id, account_id, entry_type, amount, balance_before, balance_after, currency, fx_rate_used, ledger_date, description)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING *`,
    [transactionId, accountId, entryType, amount, balanceBefore, balanceAfter, currency, fxRate || null, ledgerDate, description]
  );
  
  return result.rows[0];
}

async function updateAccountBalance(client, accountId, amount) {
  const result = await client.query(
    `UPDATE accounts 
     SET balance = balance + $1, updated_at = CURRENT_TIMESTAMP
     WHERE id = $2
     RETURNING *`,
    [amount, accountId]
  );
  return result.rows[0];
}

async function getAccountForUpdate(client, accountId) {
  const result = await client.query(
    'SELECT * FROM accounts WHERE id = $1 FOR UPDATE',
    [accountId]
  );
  return result.rows[0];
}

async function transferAsync(fromAccountId, toAccountId, amount, description) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const senderCheck = await client.query('SELECT * FROM accounts WHERE id = $1', [fromAccountId]);
    const receiverCheck = await client.query('SELECT * FROM accounts WHERE id = $1', [toAccountId]);
    
    if (senderCheck.rows.length === 0 || senderCheck.rows[0].status !== 'active') {
      throw { status: 400, message: 'Sender account not found or inactive' };
    }
    if (receiverCheck.rows.length === 0 || receiverCheck.rows[0].status !== 'active') {
      throw { status: 400, message: 'Receiver account not found or inactive' };
    }
    if (parseFloat(senderCheck.rows[0].balance) < parseFloat(amount)) {
      throw { status: 400, message: 'Insufficient balance', code: 'INSUFFICIENT_BALANCE' };
    }
    
    const transaction = await createPendingTransfer(client, {
      fromAccountId,
      toAccountId,
      amount,
      description
    });
    
    await client.query('COMMIT');
    client.release();
    
    transferQueue.push({
      fromAccountId,
      toAccountId,
      amount,
      description,
      transactionId: transaction.id
    });
    
    return {
      transactionId: transaction.id,
      fromAccountId,
      toAccountId,
      amount: parseFloat(amount),
      status: 'pending'
    };
    
  } catch (err) {
    await client.query('ROLLBACK');
    client.release();
    throw err;
  }
}

async function transfer(fromAccountId, toAccountId, amount, description) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const accountsResult = await client.query(
      'SELECT * FROM accounts WHERE id IN ($1, $2) FOR UPDATE',
      [fromAccountId, toAccountId]
    );
    
    const accountsMap = new Map(accountsResult.rows.map(a => [a.id, a]));
    const sender = accountsMap.get(fromAccountId);
    const receiver = accountsMap.get(toAccountId);
    
    if (!sender) {
      throw { status: 404, message: 'Sender account not found' };
    }
    if (sender.status !== 'active') {
      throw { status: 400, message: 'Sender account is not active' };
    }
    if (parseFloat(sender.balance) < parseFloat(amount)) {
      throw { status: 400, message: 'Insufficient balance', code: 'INSUFFICIENT_BALANCE' };
    }
    
    if (!receiver) {
      throw { status: 404, message: 'Receiver account not found' };
    }
    if (receiver.status !== 'active') {
      throw { status: 400, message: 'Receiver account is not active' };
    }
    
    await updateAccountBalance(client, fromAccountId, -amount);
    await updateAccountBalance(client, toAccountId, amount);
    
    const senderBalanceBefore = parseFloat(sender.balance);
    const senderBalanceAfter = senderBalanceBefore - parseFloat(amount);
    const receiverBalanceBefore = parseFloat(receiver.balance);
    const receiverBalanceAfter = receiverBalanceBefore + parseFloat(amount);
    
    const transaction = await createTransactionSync(client, {
      accountId: fromAccountId,
      amount,
      type: 'transfer',
      description: description || `Transfer to ${toAccountId}`,
    });
    
    const transactionId = transaction.id;
    
    await createLedgerEntry(client, {
      transactionId,
      accountId: fromAccountId,
      entryType: 'debit',
      amount,
      balanceBefore: senderBalanceBefore,
      balanceAfter: senderBalanceAfter,
      currency: sender.currency,
      ledgerDate: new Date(),
      description: description || `Transfer to ${toAccountId}`
    });
    
    await createLedgerEntry(client, {
      transactionId,
      accountId: toAccountId,
      entryType: 'credit',
      amount,
      balanceBefore: receiverBalanceBefore,
      balanceAfter: receiverBalanceAfter,
      currency: receiver.currency,
      ledgerDate: new Date(),
      description: description || `Transfer from ${fromAccountId}`
    });
    
    verifyDoubleEntryInvariant(transactionId);
    
    await client.query('COMMIT');
    
    await createOutboxEvent({
      aggregateType: 'Transaction',
      aggregateId: transactionId,
      eventType: 'TransactionCompleted',
      payload: { transactionId, fromAccountId, toAccountId, amount: parseFloat(amount) }
    });
    
    return {
      transactionId,
      fromAccountId,
      toAccountId,
      amount: parseFloat(amount),
      status: 'completed'
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function createTransactionSync(client, data) {
  const { accountId, amount, type, description } = data;
  
  const result = await client.query(
    `INSERT INTO transactions (account_id, amount, type, description, status, completed_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [accountId, amount, type, description, 'completed', new Date()]
  );
  
  return result.rows[0];
}

async function getTransactionStatus(transactionId) {
  const result = await pool.query(
    'SELECT id, account_id, amount, type, status, metadata, created_at, completed_at FROM transactions WHERE id = $1',
    [transactionId]
  );
  
  if (result.rows.length === 0) return null;
  
  const tx = result.rows[0];
  
  const ledgerResult = await pool.query(
    'SELECT * FROM ledger_entries WHERE transaction_id = $1',
    [transactionId]
  );
  
  return {
    transactionId: tx.id,
    accountId: tx.account_id,
    amount: parseFloat(tx.amount),
    type: tx.type,
    status: tx.status,
    createdAt: tx.created_at,
    completedAt: tx.completed_at,
    ledgerEntries: ledgerResult.rows,
    error: tx.metadata ? JSON.parse(tx.metadata).error : null
  };
}

async function depositAsync(accountId, amount, description) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const accountCheck = await client.query('SELECT * FROM accounts WHERE id = $1', [accountId]);
    
    if (accountCheck.rows.length === 0 || accountCheck.rows[0].status !== 'active') {
      throw { status: 400, message: 'Account not found or inactive' };
    }
    
    const transaction = await createPendingDeposit(client, accountId, amount, description || 'Deposit');
    
    await client.query('COMMIT');
    client.release();
    
    depositQueue.push({
      accountId,
      amount,
      description: description || 'Deposit',
      transactionId: transaction.id
    });
    
    return {
      transactionId: transaction.id,
      accountId,
      amount: parseFloat(amount),
      status: 'pending'
    };
    
  } catch (err) {
    await client.query('ROLLBACK');
    client.release();
    throw err;
  }
}

const depositQueue = [];
const withdrawQueue = [];

function processQueues() {
  while (depositQueue.length > 0) {
    const fn = depositQueue.shift();
    processDepositAsync(fn.accountId, fn.amount, fn.description, fn.transactionId)
      .then(() => {})
      .catch(err => console.error('Deposit error:', err));
  }
  while (withdrawQueue.length > 0) {
    const fn = withdrawQueue.shift();
    processWithdrawAsync(fn.accountId, fn.amount, fn.description, fn.transactionId)
      .then(() => {})
      .catch(err => console.error('Withdraw error:', err));
  }
}

setInterval(processQueues, 50);

async function processDepositAsync(accountId, amount, description, transactionId) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const accountsResult = await client.query(
      'SELECT * FROM accounts WHERE id = $1 FOR UPDATE',
      [accountId]
    );
    
    const account = accountsResult.rows[0];
    
    if (!account || account.status !== 'active') {
      await updateTransactionStatus(client, transactionId, 'failed', 'Account not found or inactive');
      await client.query('COMMIT');
      return;
    }
    
    await updateAccountBalance(client, accountId, amount);
    
    await createLedgerEntry(client, {
      transactionId,
      accountId,
      entryType: 'credit',
      amount,
      currency: account.currency,
      ledgerDate: new Date(),
      description: description || 'Deposit'
    });
    
    await updateTransactionStatus(client, transactionId, 'completed');
    await client.query('COMMIT');
    
  } catch (err) {
    await client.query('ROLLBACK');
    try {
      const c = await pool.connect();
      await updateTransactionStatus(c, transactionId, 'failed', err.message);
      c.release();
    } catch (e) {}
  } finally {
    client.release();
  }
}

async function processWithdrawAsync(accountId, amount, description, transactionId) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const accountsResult = await client.query(
      'SELECT * FROM accounts WHERE id = $1 FOR UPDATE',
      [accountId]
    );
    
    const account = accountsResult.rows[0];
    
    if (!account || account.status !== 'active') {
      await updateTransactionStatus(client, transactionId, 'failed', 'Account not found or inactive');
      await client.query('COMMIT');
      return;
    }
    
    if (parseFloat(account.balance) < parseFloat(amount)) {
      await updateTransactionStatus(client, transactionId, 'failed', 'Insufficient balance');
      await client.query('COMMIT');
      return;
    }
    
    await updateAccountBalance(client, accountId, -amount);
    
    await createLedgerEntry(client, {
      transactionId,
      accountId,
      entryType: 'debit',
      amount,
      currency: account.currency,
      ledgerDate: new Date(),
      description: description || 'Withdrawal'
    });
    
    await updateTransactionStatus(client, transactionId, 'completed');
    await client.query('COMMIT');
    
  } catch (err) {
    await client.query('ROLLBACK');
    try {
      const c = await pool.connect();
      await updateTransactionStatus(c, transactionId, 'failed', err.message);
      c.release();
    } catch (e) {}
  } finally {
    client.release();
  }
}

async function withdrawAsync(accountId, amount, description) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const accountCheck = await client.query('SELECT * FROM accounts WHERE id = $1', [accountId]);
    
    if (accountCheck.rows.length === 0 || accountCheck.rows[0].status !== 'active') {
      throw { status: 400, message: 'Account not found or inactive' };
    }
    
    if (parseFloat(accountCheck.rows[0].balance) < parseFloat(amount)) {
      throw { status: 400, message: 'Insufficient balance' };
    }
    
    const transaction = await createPendingTransfer(client, {
      fromAccountId: accountId,
      toAccountId: null,
      amount,
      description: description || 'Withdrawal'
    });
    
    await client.query('COMMIT');
    client.release();
    
    withdrawQueue.push({
      accountId,
      amount,
      description: description || 'Withdrawal',
      transactionId: transaction.id
    });
    
    return {
      transactionId: transaction.id,
      accountId,
      amount: parseFloat(amount),
      status: 'pending'
    };
    
  } catch (err) {
    await client.query('ROLLBACK');
    client.release();
    throw err;
  }
}

async function reverseTransaction(transactionId, reason) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const txResult = await client.query(
      'SELECT * FROM transactions WHERE id = $1',
      [transactionId]
    );
    
    if (txResult.rows.length === 0) {
      throw { status: 404, message: 'Transaction not found' };
    }
    
    const tx = txResult.rows[0];
    
    if (tx.status !== 'completed') {
      throw { status: 400, message: 'Can only reverse completed transactions' };
    }
    
    const ledgerResult = await client.query(
      'SELECT * FROM ledger_entries WHERE transaction_id = $1',
      [transactionId]
    );
    
    for (const entry of ledgerResult.rows) {
      const reverseAmount = entry.entry_type === 'credit' ? -parseFloat(entry.amount) : parseFloat(entry.amount);
      await updateAccountBalance(client, entry.account_id, reverseAmount);
      
      await createLedgerEntry(client, {
        transactionId,
        accountId: entry.account_id,
        entryType: entry.entry_type === 'credit' ? 'debit' : 'credit',
        amount: entry.amount,
        currency: entry.currency,
        ledgerDate: new Date(),
        description: `Reversal: ${entry.description}`
      });
    }
    
    await client.query(
      'UPDATE transactions SET status = $1, metadata = $2 WHERE id = $3',
      ['reversed', JSON.stringify({ reason, reversedAt: new Date() }), transactionId]
    );
    
    await client.query('COMMIT');
    
    return {
      transactionId,
      status: 'reversed',
      reason,
      message: 'Transaction reversed successfully'
    };
    
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function verifyDoubleEntryInvariant(transactionId) {
  const result = await pool.query(
    `SELECT SUM(CASE WHEN entry_type = 'CREDIT' THEN amount ELSE -amount END) as net
     FROM ledger_entries WHERE transaction_id = $1`,
    [transactionId]
  );
  const net = parseFloat(result.rows[0].net) || 0;
  if (Math.abs(net) > 0.0001) {
    console.error(`CRITICAL: Double-entry invariant violated for transaction ${transactionId}. Net: ${net}`);
    throw new Error(`Double-entry invariant violated: net = ${net}`);
  }
}

async function reconcileAccount(accountId) {
  const accountResult = await pool.query('SELECT balance FROM accounts WHERE id = $1', [accountId]);
  const cachedBalance = parseFloat(accountResult.rows[0]?.balance) || 0;
  
  const ledgerResult = await pool.query(
    `SELECT SUM(CASE WHEN entry_type = 'CREDIT' THEN amount ELSE -amount END) as ledger_balance
     FROM ledger_entries WHERE account_id = $1`,
    [accountId]
  );
  const ledgerBalance = parseFloat(ledgerResult.rows[0].ledger_balance) || 0;
  
  const variance = Math.abs(cachedBalance - ledgerBalance);
  
  return {
    accountId,
    cachedBalance,
    ledgerBalance,
    variance,
    isReconciled: variance < 0.0001
  };
}

module.exports = {
  transfer,
  transferAsync,
  depositAsync,
  withdrawAsync,
  reverseTransaction,
  getTransactionStatus,
  createTransaction: createTransactionSync,
  createLedgerEntry,
  updateAccountBalance,
  getAccountForUpdate,
  verifyDoubleEntryInvariant,
  reconcileAccount
};
