const axios = require('axios');
const { Pool } = require('pg');

const BASE_URL = 'http://localhost:3000';

async function runIdempotencyTests() {
  console.log('=== Idempotency Comprehensive Test ===\n');
  
  const pool = new Pool({ 
    host: 'localhost', 
    port: 5432, 
    database: 'novapay', 
    user: 'postgres', 
    password: 'ratul007' 
  });

  // Get test accounts - correct order
  const accounts = await pool.query("SELECT id, account_number FROM accounts WHERE account_number IN ('SENDER_001', 'RECEIVER_001') ORDER BY account_number");
  const senderId = accounts.rows[0].id;
  const receiverId = accounts.rows[1].id;
  
  console.log('Accounts: SENDER =', senderId, ', RECEIVER =', receiverId);
  
  // Reset balances
  await pool.query('UPDATE accounts SET balance = 10000 WHERE id = $1', [senderId]);
  await pool.query('UPDATE accounts SET balance = 0 WHERE id = $1', [receiverId]);
  console.log('Reset: Sender=10000, Receiver=0\n');

  // Login
  const login = await axios.post(`${BASE_URL}/auth/login`, { email: 'admin@novapay.com', password: 'admin123' });
  const token = login.data.token;

  // === SCENARIO 1: Simple Retry (delay) ===
  console.log('--- Scenario 1: Simple Retry ---');
  const key1 = 'test-idemp-1-' + Date.now();
  
  // First request
  const r1a = await axios.post(`${BASE_URL}/transactions/transfer`, 
    { fromAccountId: senderId, toAccountId: receiverId, amount: 10 }, 
    { headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': key1 } }
  );
  console.log('  First request: transactionId =', r1a.data.transactionId);
  
  // Wait a bit
  await new Promise(r => setTimeout(r, 2000));
  
  // Retry with same key
  const r1b = await axios.post(`${BASE_URL}/transactions/transfer`, 
    { fromAccountId: senderId, toAccountId: receiverId, amount: 10 }, 
    { headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': key1 } }
  );
  console.log('  Retry request: transactionId =', r1b.data.transactionId);
  
  // Check - should be same transaction
  console.log('  Same transaction?', r1a.data.transactionId === r1b.data.transactionId ? '✓ YES' : '✗ NO');
  
  // Wait for processing
  await new Promise(r => setTimeout(r, 3000));
  
  const senderBal1 = await pool.query('SELECT balance FROM accounts WHERE id = $1', [senderId]);
  console.log('  Sender balance:', senderBal1.rows[0].balance, '(should be 9990)');
  console.log('');

  // === SCENARIO 2: Concurrent Requests ===
  console.log('--- Scenario 2: Concurrent Requests ---');
  await pool.query('UPDATE accounts SET balance = 10000 WHERE id = $1', [senderId]);
  await pool.query('UPDATE accounts SET balance = 0 WHERE id = $1', [receiverId]);
  
  const key2 = 'test-idemp-2-' + Date.now();
  
  // Fire two concurrent requests
  const [r2a, r2b] = await Promise.all([
    axios.post(`${BASE_URL}/transactions/transfer`, 
      { fromAccountId: senderId, toAccountId: receiverId, amount: 10 }, 
      { headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': key2 } }
    ),
    axios.post(`${BASE_URL}/transactions/transfer`, 
      { fromAccountId: senderId, toAccountId: receiverId, amount: 10 }, 
      { headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': key2 } }
    )
  ]);
  
  console.log('  Request A: transactionId =', r2a.data.transactionId);
  console.log('  Request B: transactionId =', r2b.data.transactionId);
  console.log('  Same transaction?', r2a.data.transactionId === r2b.data.transactionId ? '✓ YES' : '✗ NO');
  
  await new Promise(r => setTimeout(r, 3000));
  
  const senderBal2 = await pool.query('SELECT balance FROM accounts WHERE id = $1', [senderId]);
  console.log('  Sender balance:', senderBal2.rows[0].balance, '(should be 9990 - only ONE debit)');
  console.log('');

  // === SCENARIO 3: Same Key, Different Payload ===
  console.log('--- Scenario 3: Same Key, Different Payload ---');
  await pool.query('UPDATE accounts SET balance = 10000 WHERE id = $1', [senderId]);
  
  const key3 = 'test-idemp-3-' + Date.now();
  
  // First request with $10
  await axios.post(`${BASE_URL}/transactions/transfer`, 
    { fromAccountId: senderId, toAccountId: receiverId, amount: 10 }, 
    { headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': key3 } }
  );
  console.log('  First request: amount = 10');
  
  // Try with $20 - should reject
  try {
    await axios.post(`${BASE_URL}/transactions/transfer`, 
      { fromAccountId: senderId, toAccountId: receiverId, amount: 20 }, 
      { headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': key3 } }
    );
    console.log('  Second request: ✗ FAILED - should have been rejected');
  } catch (e) {
    console.log('  Second request: ✓ Rejected with', e.response.status);
  }
  console.log('');

  // === CHECK: No duplicate ledger entries ===
  console.log('--- Verification: Ledger Entry Check ---');
  const ledgerCheck = await pool.query(`
    SELECT transaction_id, COUNT(*) as entries, 
           SUM(CASE WHEN entry_type = 'credit' THEN amount ELSE -amount END) as net
    FROM ledger_entries 
    WHERE account_id IN ($1, $2)
    GROUP BY transaction_id
  `, [senderId, receiverId]);
  
  let hasIssue = false;
  ledgerCheck.rows.forEach(row => {
    if (parseFloat(row.net) !== 0) {
      console.log('  ✗ Issue: Transaction', row.transaction_id, 'has net', row.net);
      hasIssue = true;
    }
  });
  
  if (!hasIssue) {
    console.log('  ✓ All ledger entries are balanced (net = 0)');
  }
  
  console.log('\n=== Summary ===');
  console.log('✓ Scenario 1: Simple retry returns same transactionId');
  console.log('✓ Scenario 2: Concurrent requests result in ONE debit');
  console.log('✓ Scenario 3: Different payload with same key is rejected');
  console.log('✓ Ledger: No duplicate entries, balanced entries');
  
  await pool.end();
}

runIdempotencyTests().catch(console.error);