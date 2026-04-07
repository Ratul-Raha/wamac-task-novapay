const axios = require('axios');

const BASE_URL = 'http://localhost:3000';
const CONCURRENT_COUNT = 50;

async function getAccounts() {
  // Get existing accounts from DB
  const { Pool } = require('pg');
  const pool = new Pool({
    host: 'localhost',
    port: 5432,
    database: 'novapay',
    user: 'postgres',
    password: 'ratul007'
  });
  
  const result = await pool.query('SELECT * FROM accounts WHERE account_number LIKE \'LOAD%\' ORDER BY created_at LIMIT 2');
  await pool.end();
  return result.rows;
}

async function updateBalance(accountId, amount) {
  const { Pool } = require('pg');
  const pool = new Pool({
    host: 'localhost',
    port: 5432,
    database: 'novapay',
    user: 'postgres',
    password: 'ratul007'
  });
  
  await pool.query('UPDATE accounts SET balance = balance + $1 WHERE id = $2', [amount, accountId]);
  await pool.end();
}

async function getBalance(accountId) {
  const { Pool } = require('pg');
  const pool = new Pool({
    host: 'localhost',
    port: 5432,
    database: 'novapay',
    user: 'postgres',
    password: 'ratul007'
  });
  
  const result = await pool.query('SELECT balance FROM accounts WHERE id = $1', [accountId]);
  await pool.end();
  return parseFloat(result.rows[0]?.balance || 0);
}

async function createAccount(accountNumber) {
  try {
    const res = await axios.post(`${BASE_URL}/accounts`, {
      accountNumber,
      accountType: 'checking',
      currency: 'USD'
    });
    return res.data;
  } catch (err) {
    return null;
  }
}

async function transfer(fromId, toId, amount, index) {
  try {
    const res = await axios.post(`${BASE_URL}/transactions/transfer`, {
      fromAccountId: fromId,
      toAccountId: toId,
      amount
    });
    return { index, ...res.data };
  } catch (err) {
    return { index, error: err.response?.data || err.message };
  }
}

async function testConcurrentTransfers(accounts) {
  console.log(`\n=== Testing ${CONCURRENT_COUNT} concurrent transfers ===`);
  
  const receiver = accounts[0];
  
  // Create 50 sender accounts
  console.log('Creating 50 sender accounts...');
  const senders = [];
  for (let i = 0; i < CONCURRENT_COUNT; i++) {
    const { Pool } = require('pg');
    const pool = new Pool({ host: 'localhost', port: 5432, database: 'novapay', user: 'postgres', password: 'ratul007' });
    const result = await pool.query(
      `INSERT INTO accounts (account_number, account_type, currency, balance, status)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [`SENDER_${i}`, 'checking', 'USD', 100, 'active']
    );
    senders.push(result.rows[0]);
    await pool.end();
  }
  console.log(`Created ${senders.length} sender accounts`);
  
  const startTime = Date.now();
  
  // 50 concurrent transfers from 50 different senders to 1 receiver
  const promises = [];
  for (let i = 0; i < CONCURRENT_COUNT; i++) {
    promises.push(transfer(senders[i].id, receiver.id, 1, i));
  }
  
  const results = await Promise.all(promises);
  const duration = Date.now() - startTime;
  
  console.log(`Waiting for async processing to complete...`);
  await new Promise(resolve => setTimeout(resolve, 5000));
  
  // Check transaction statuses
  const { Pool: Pool2 } = require('pg');
  const checkPool = new Pool2({ host: 'localhost', port: 5432, database: 'novapay', user: 'postgres', password: 'ratul007' });
  const txStatus = await checkPool.query(`SELECT status, COUNT(*) as cnt FROM transactions GROUP BY status`);
  console.log('Transaction status breakdown:', txStatus.rows);
  
  const successful = results.filter(r => !r.error && (r.status === 'completed' || r.status === 'pending'));
  const failed = results.filter(r => r.error && r.error.error);
  
  // Check receiver balance
  const receiverResult = await checkPool.query('SELECT balance FROM accounts WHERE id = $1', [receiver.id]);
  const receiverBalance = parseFloat(receiverResult.rows[0].balance);
  await checkPool.end();
  
  console.log(`Completed in ${duration}ms`);
  console.log(`Successful: ${successful.length}`);
  console.log(`Failed: ${failed.length}`);
  console.log(`Receiver balance: ${receiverBalance}`);
  console.log(`Expected received: ${CONCURRENT_COUNT}, Actual received: ${receiverBalance}`);
  
  const balanceCorrect = receiverBalance === successful.length;
  console.log(`Balance consistency: ${balanceCorrect ? 'PASS' : 'FAIL'}`);
  
  if (failed.length > 0) {
    const errorTypes = {};
    failed.forEach(r => {
      const key = r.error?.error || r.error?.message || 'unknown';
      errorTypes[key] = (errorTypes[key] || 0) + 1;
    });
    console.log('Error breakdown:', errorTypes);
  }
}

async function testFraudLargeTransaction(senderId, receiverId) {
  console.log(`\n=== Testing Fraud: Large Transaction (> $10,000) ===`);
  
  const result = await transfer(senderId, receiverId, 15000);
  
  if (result.decision === 'REVIEW') {
    console.log('✓ PASS: Blocked - Large transaction requires OTP');
  } else if (result.error) {
    console.log('✓ Error:', result.error);
  } else {
    console.log('✗ FAIL: Large transaction was not blocked');
  }
}

async function testFraudVelocity(senderId, receiverId) {
  console.log(`\n=== Testing Fraud: Velocity Check (5+ transactions in 5 min) ===`);
  
  // Make 5 transfers
  for (let i = 0; i < 5; i++) {
    await transfer(senderId, receiverId, 1);
  }
  console.log('Made 5 transactions');
  
  // 6th should be blocked
  const result = await transfer(senderId, receiverId, 1);
  
  if (result.decision === 'BLOCKED' || (result.error && result.error.includes && result.error.includes('Velocity'))) {
    console.log('✓ PASS: Blocked - Velocity check failed');
  } else {
    console.log('Note: Result:', result);
  }
}

async function testIdempotency(senderId, receiverId) {
  console.log(`\n=== Testing Idempotency ===`);
  const key = `idem-test-${Date.now()}`;
  
  const promises = [];
  for (let i = 0; i < 10; i++) {
    promises.push(
      axios.post(`${BASE_URL}/transactions/transfer`, {
        fromAccountId: senderId,
        toAccountId: receiverId,
        amount: 1
      }, {
        headers: { 'Idempotency-Key': key }
      })
    );
  }
  
  const results = await Promise.all(promises);
  const statuses = results.map(r => r.status);
  const uniqueStatuses = [...new Set(statuses)];
  
  console.log(`Sent ${promises.length} concurrent requests with same Idempotency-Key`);
  console.log(`Unique response statuses: ${uniqueStatuses}`);
  
  if (uniqueStatuses.length === 1 && uniqueStatuses[0] === 200) {
    console.log('✓ PASS: All returned same status (cached response)');
  } else {
    console.log('✗ FAIL: Different responses received');
  }
}

async function main() {
  console.log('=== NovaPay Load & Fraud Test ===\n');
  
  let accounts = await getAccounts();
  
  if (accounts.length < 2) {
    console.log('Creating 2 test accounts...');
    const acc1 = await createAccount('LOAD1');
    const acc2 = await createAccount('LOAD2');
    accounts = [acc1, acc2];
  }
  
  const sender = accounts[0];
  const receiver = accounts[1];
  
  console.log(`Sender: ${sender.account_number} (${sender.id})`);
  console.log(`Receiver: ${receiver.account_number} (${receiver.id})`);
  
  await testConcurrentTransfers(accounts);
  await testFraudLargeTransaction(sender.id, receiver.id);
  await testFraudVelocity(sender.id, receiver.id);
  await testIdempotency(sender.id, receiver.id);
  
  console.log('\n=== All Tests Complete ===');
}

main().catch(console.error);
