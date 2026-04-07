require('dotenv').config();
const { pool } = require('./src/db');

async function create500Accounts() {
  console.log('Creating 500 accounts...');
  
  const accountTypes = ['checking', 'savings', 'ledger'];
  const currencies = ['USD', 'EUR', 'GBP', 'BDT', 'JPY', 'AUD', 'CAD', 'INR'];
  
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const values = [];
    const params = [];
    let paramIndex = 1;
    
    for (let i = 1; i <= 500; i++) {
      const accountNumber = `ACC${String(i).padStart(6, '0')}`;
      const accountType = accountTypes[i % 3];
      const currency = currencies[i % currencies.length];
      
      values.push(`($${paramIndex}, $${paramIndex + 1}, $${paramIndex + 2}, 0, 'active')`);
      params.push(accountNumber, accountType, currency);
      paramIndex += 3;
    }
    
    const query = `
      INSERT INTO accounts (account_number, account_type, currency, balance, status)
      VALUES ${values.join(', ')}
      RETURNING id, account_number, account_type, currency, balance, status
    `;
    
    const result = await client.query(query, params);
    await client.query('COMMIT');
    
    console.log(`Successfully created ${result.rows.length} accounts`);
    
    const countResult = await pool.query('SELECT COUNT(*) FROM accounts');
    console.log(`Total accounts in DB: ${countResult.rows[0].count}`);
    
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error:', err.message);
  } finally {
    client.release();
    await pool.end();
  }
}

create500Accounts();