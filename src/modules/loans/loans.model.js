const { pool } = require('../../db');

async function createLoan(data) {
  const { userId, accountId, amount, interestRate, termMonths, purpose } = data;
  
  const result = await pool.query(
    `INSERT INTO loans (user_id, account_id, amount, interest_rate, term_months, purpose, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [userId, accountId, amount, interestRate, termMonths, purpose, 'pending']
  );

  return result.rows[0];
}

async function getLoanById(id) {
  const result = await pool.query('SELECT * FROM loans WHERE id = $1', [id]);
  return result.rows[0];
}

async function updateLoanStatus(id, status, metadata = null) {
  const result = await pool.query(
    'UPDATE loans SET status = $1, metadata = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3 RETURNING *',
    [status, metadata ? JSON.stringify(metadata) : null, id]
  );
  return result.rows[0];
}

async function disburseLoan(loanId, accountId) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const loanResult = await client.query('SELECT * FROM loans WHERE id = $1', [loanId]);
    const loan = loanResult.rows[0];
    
    if (!loan) {
      throw { status: 404, message: 'Loan not found' };
    }
    
    if (loan.status !== 'approved') {
      throw { status: 400, message: 'Loan must be approved before disbursement' };
    }
    
    const totalRepayment = parseFloat(loan.amount) * (1 + parseFloat(loan.interest_rate) / 100);
    
    await client.query(
      `UPDATE accounts SET balance = balance + $1 WHERE id = $2`,
      [loan.amount, accountId]
    );
    
    await updateLoanStatus.call({ pool: client }, loanId, 'active', { 
      disbursedAt: new Date(),
      totalRepayment
    });
    
    await client.query(
      `INSERT INTO ledger_entries (transaction_id, account_id, entry_type, amount, currency, ledger_date, description)
       SELECT id, $1, 'credit', amount, currency, CURRENT_DATE, 'Loan disbursement'
       FROM loans WHERE id = $2`,
      [accountId, loanId]
    );
    
    await client.query('COMMIT');
    
    return { status: 'disbursed', amount: loan.amount };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function repayLoan(loanId, accountId, amount) {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    
    const loanResult = await client.query('SELECT * FROM loans WHERE id = $1', [loanId]);
    const loan = loanResult.rows[0];
    
    if (!loan || loan.status !== 'active') {
      throw { status: 400, message: 'Loan not found or not active' };
    }
    
    const remainingAmount = parseFloat(loan.amount) * (1 + parseFloat(loan.interest_rate) / 100);
    
    const accountResult = await client.query('SELECT * FROM accounts WHERE id = $1', [accountId]);
    if (parseFloat(accountResult.rows[0].balance) < parseFloat(amount)) {
      throw { status: 400, message: 'Insufficient balance' };
    }
    
    await client.query(
      'UPDATE accounts SET balance = balance - $1 WHERE id = $2',
      [amount, accountId]
    );
    
    const newPaid = (loan.metadata ? JSON.parse(loan.metadata).paidAmount || 0 : 0) + parseFloat(amount);
    const isFullyPaid = newPaid >= remainingAmount;
    
    await updateLoanStatus.call({ pool: client }, loanId, isFullyPaid ? 'repaid' : 'active', {
      paidAmount: newPaid,
      lastRepaymentAt: new Date()
    });
    
    await client.query('COMMIT');
    
    return {
      status: isFullyPaid ? 'fully_repaid' : 'partial_payment',
      amountPaid: parseFloat(amount),
      remainingAmount: remainingAmount - newPaid
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  createLoan,
  getLoanById,
  updateLoanStatus,
  disburseLoan,
  repayLoan
};