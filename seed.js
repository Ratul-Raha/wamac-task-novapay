require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'novapay',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres'
});

const accountTypes = ['checking', 'savings', 'ledger'];
const currencies = ['USD', 'EUR', 'GBP', 'BDT', 'JPY', 'AUD', 'CAD', 'INR'];

async function seedAccounts(count) {
  console.log(`Seeding ${count} accounts...`);
  
  const values = [];
  const params = [];
  let paramIndex = 1;
  
  for (let i = 1; i <= count; i++) {
    const accountNumber = `SEED_ACC${String(i).padStart(6, '0')}`;
    const accountType = accountTypes[i % 3];
    const currency = currencies[i % currencies.length];
    const balance = Math.floor(Math.random() * 10000);
    
    values.push(`($${paramIndex}, $${paramIndex + 1}, $${paramIndex + 2}, $${paramIndex + 3}, 'active')`);
    params.push(accountNumber, accountType, currency, balance);
    paramIndex += 4;
  }
  
  const query = `
    INSERT INTO accounts (account_number, account_type, currency, balance, status)
    VALUES ${values.join(', ')}
    ON CONFLICT (account_number) DO NOTHING
    RETURNING id, account_number, account_type, currency, balance
  `;
  
  try {
    const result = await pool.query(query, params);
    console.log(`Successfully seeded ${result.rowCount} accounts`);
    console.log(`Total accounts in DB: ${(await pool.query('SELECT COUNT(*) FROM accounts')).rows[0].count}`);
  } catch (err) {
    console.error('Error seeding accounts:', err.message);
  }
}

async function seedUsers(count) {
  console.log(`Seeding ${count} users with accounts...`);
  
  const bcrypt = require('bcryptjs');
  const passwordHash = await bcrypt.hash('password123', 10);
  
  for (let i = 1; i <= count; i++) {
    try {
      const accountResult = await pool.query(
        `INSERT INTO accounts (account_number, account_type, currency, balance, status)
         VALUES ($1, $2, $3, $4, 'active')
         ON CONFLICT (account_number) DO NOTHING
         RETURNING id`,
        [`USER_ACC${i}`, 'checking', 'USD', Math.floor(Math.random() * 5000)]
      );
      
      if (accountResult.rows.length === 0) {
        console.log(`Account USER_ACC${i} already exists, skipping`);
        continue;
      }
      
      const accountId = accountResult.rows[0].id;
      
      await pool.query(
        `INSERT INTO users (email, password_hash, role, account_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO NOTHING`,
        [`user${i}@novapay.test`, passwordHash, 'user', accountId]
      );
      
      console.log(`Created user${i}@novapay.test with account`);
    } catch (err) {
      console.error(`Error creating user ${i}:`, err.message);
    }
  }
  
  console.log('Done seeding users');
}

async function seedTestAccounts() {
  console.log('Seeding LOAD1 and LOAD2 test accounts...');
  
  try {
    await pool.query(
      `INSERT INTO accounts (account_number, account_type, currency, balance, status)
       VALUES ('LOAD1', 'checking', 'USD', 0, 'active')
       ON CONFLICT (account_number) DO UPDATE SET balance = 0`
    );
    
    await pool.query(
      `INSERT INTO accounts (account_number, account_type, currency, balance, status)
       VALUES ('LOAD2', 'checking', 'USD', 0, 'active')
       ON CONFLICT (account_number) DO UPDATE SET balance = 0`
    );
    
    console.log('LOAD1 and LOAD2 created');
  } catch (err) {
    console.error('Error:', err.message);
  }
}

async function seedTransferAccounts() {
  console.log('Seeding SENDER_001 and RECEIVER_001...');
  
  try {
    await pool.query(
      `INSERT INTO accounts (account_number, account_type, currency, balance, status)
       VALUES ('SENDER_001', 'checking', 'USD', 10000, 'active')
       ON CONFLICT (account_number) DO UPDATE SET balance = 10000`
    );
    
    await pool.query(
      `INSERT INTO accounts (account_number, account_type, currency, balance, status)
       VALUES ('RECEIVER_001', 'checking', 'USD', 0, 'active')
       ON CONFLICT (account_number) DO UPDATE SET balance = 0`
    );
    
    console.log('SENDER_001 and RECEIVER_001 created');
  } catch (err) {
    console.error('Error:', err.message);
  }
}

async function clearTransactions() {
  console.log('Clearing all transaction data...');
  
  try {
    await pool.query('DELETE FROM ledger_entries');
    await pool.query('DELETE FROM transactions');
    console.log('Transaction data cleared');
  } catch (err) {
    console.error('Error:', err.message);
  }
}

async function clearAll() {
  console.log('Clearing ALL data...');
  
  try {
    await pool.query('DELETE FROM ledger_entries');
    await pool.query('DELETE FROM transactions');
    await pool.query('DELETE FROM idempotency_keys');
    await pool.query('DELETE FROM fx_locks');
    await pool.query('DELETE FROM outbox_events');
    await pool.query('DELETE FROM webhooks');
    await pool.query('DELETE FROM users');
    await pool.query('DELETE FROM accounts WHERE account_number NOT LIKE \'SYS%\'');
    console.log('All data cleared');
  } catch (err) {
    console.error('Error:', err.message);
  }
}

async function deleteAccounts(...accountNumbers) {
  console.log(`Deleting accounts: ${accountNumbers.join(', ')}`);
  
  try {
    for (const num of accountNumbers) {
      await pool.query('DELETE FROM ledger_entries WHERE account_id IN (SELECT id FROM accounts WHERE account_number = $1)', [num]);
      await pool.query('DELETE FROM transactions WHERE account_id IN (SELECT id FROM accounts WHERE account_number = $1)', [num]);
      await pool.query('DELETE FROM accounts WHERE account_number = $1', [num]);
      console.log(`Deleted ${num}`);
    }
  } catch (err) {
    console.error('Error:', err.message);
  }
}

async function seedLoans(count) {
  console.log(`Seeding ${count} loans...`);
  
  try {
    const accounts = await pool.query('SELECT id FROM accounts LIMIT 10');
    
    for (let i = 0; i < count && i < accounts.rows.length; i++) {
      await pool.query(
        `INSERT INTO loans (user_id, account_id, amount, interest_rate, term_months, purpose, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending')`,
        [accounts.rows[i].id, accounts.rows[i].id, 1000 + (i * 500), 5, 6, 'personal']
      );
    }
    
    console.log(`Seeded ${Math.min(count, accounts.rows.length)} loans`);
  } catch (err) {
    console.error('Error:', err.message);
  }
}

async function seedPayrollJobs(count) {
  console.log(`Seeding ${count} payroll jobs...`);
  
  try {
    const accounts = await pool.query('SELECT id FROM accounts LIMIT 5');
    
    for (let i = 0; i < count && i < accounts.rows.length; i++) {
      await pool.query(
        `INSERT INTO payroll_jobs (employer_id, total_amount, employee_count, status)
         VALUES ($1, $2, $3, 'completed')`,
        [accounts.rows[i].id, 10000 + (i * 5000), 10 + i]
      );
    }
    
    console.log(`Seeded ${Math.min(count, accounts.rows.length)} payroll jobs`);
  } catch (err) {
    console.error('Error:', err.message);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  const value = args[1];
  
  switch (command) {
    case 'accounts':
      const count = parseInt(value) || 100;
      await seedAccounts(count);
      break;
      
    case 'users':
      const userCount = parseInt(value) || 10;
      await seedUsers(userCount);
      break;
      
    case 'test-accounts':
      await seedTestAccounts();
      break;
      
    case 'test-transfer':
      await seedTransferAccounts();
      break;
      
    case 'loans':
      const loanCount = parseInt(value) || 10;
      await seedLoans(loanCount);
      break;
      
    case 'payroll':
      const jobCount = parseInt(value) || 5;
      await seedPayrollJobs(jobCount);
      break;
      
    case 'clear-transactions':
      await clearTransactions();
      break;
      
    case 'clear-all':
      await clearAll();
      break;
      
    case 'delete':
      const toDelete = args.slice(1);
      if (toDelete.length > 0) {
        await deleteAccounts(...toDelete);
      } else {
        console.log('Please specify account numbers to delete');
      }
      break;
      
    case 'stats':
      const accounts = await pool.query('SELECT COUNT(*) as cnt FROM accounts');
      const transactions = await pool.query('SELECT COUNT(*) as cnt FROM transactions');
      const users = await pool.query('SELECT COUNT(*) as cnt FROM users');
      console.log('Database Stats:');
      console.log(`  Accounts: ${accounts.rows[0].cnt}`);
      console.log(`  Transactions: ${transactions.rows[0].cnt}`);
      console.log(`  Users: ${users.rows[0].cnt}`);
      break;
      
    default:
      console.log('NovaPay Seeding Commands:');
      console.log('  node seed.js accounts <count>    - Seed random accounts (default 100)');
      console.log('  node seed.js users <count>       - Seed test users with accounts');
      console.log('  node seed.js test-accounts       - Seed LOAD1 and LOAD2');
      console.log('  node seed.js test-transfer       - Seed SENDER_001 and RECEIVER_001');
      console.log('  node seed.js loans <count>      - Seed sample loans');
      console.log('  node seed.js payroll <count>    - Seed sample payroll jobs');
      console.log('  node seed.js clear-transactions - Clear transaction data');
      console.log('  node seed.js clear-all           - Clear all data');
      console.log('  node seed.js delete <acc1> <acc2> - Delete specific accounts');
      console.log('  node seed.js stats               - Show database statistics');
  }
  
  await pool.end();
  process.exit(0);
}

main();