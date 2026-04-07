const express = require('express');
const { createLoan, getLoanById, disburseLoan, repayLoan } = require('./loans.model');
const { authMiddleware } = require('../auth/auth.middleware');

const router = express.Router();

function validateLoanApplication(data) {
  const errors = [];

  if (!data.accountId) {
    errors.push('accountId is required');
  }

  if (!data.amount || parseFloat(data.amount) <= 0) {
    errors.push('amount must be greater than 0');
  }

  if (!data.termMonths || parseInt(data.termMonths) <= 0) {
    errors.push('termMonths must be greater than 0');
  }

  return errors;
}

function validateDisbursement(data) {
  const errors = [];

  if (!data.loanId) {
    errors.push('loanId is required');
  }

  if (!data.accountId) {
    errors.push('accountId is required');
  }

  return errors;
}

function validateRepayment(data) {
  const errors = [];

  if (!data.loanId) {
    errors.push('loanId is required');
  }

  if (!data.accountId) {
    errors.push('accountId is required');
  }

  if (!data.amount || parseFloat(data.amount) <= 0) {
    errors.push('amount must be greater than 0');
  }

  return errors;
}

router.post('/apply', authMiddleware(), async (req, res) => {
  try {
    const errors = validateLoanApplication(req.body);
    if (errors.length > 0) {
      return res.status(400).json({ errors });
    }

    const { accountId, amount, termMonths, purpose } = req.body;
    const userId = req.user?.id;
    const interestRate = 5;

    const loan = await createLoan({
      userId,
      accountId,
      amount: parseFloat(amount),
      interestRate,
      termMonths: parseInt(termMonths),
      purpose: purpose || 'personal'
    });

    res.status(201).json({
      id: loan.id,
      accountId: loan.account_id,
      amount: parseFloat(loan.amount),
      interestRate: parseFloat(loan.interest_rate),
      termMonths: loan.term_months,
      purpose: loan.purpose,
      status: loan.status,
      createdAt: loan.created_at
    });
  } catch (err) {
    console.error('Loan application error:', err);
    res.status(500).json({ error: 'Failed to apply for loan' });
  }
});

router.get('/:loanId', async (req, res) => {
  try {
    const { loanId } = req.params;
    const loan = await getLoanById(loanId);

    if (!loan) {
      return res.status(404).json({ error: 'Loan not found' });
    }

    res.json({
      id: loan.id,
      accountId: loan.account_id,
      amount: parseFloat(loan.amount),
      interestRate: parseFloat(loan.interest_rate),
      termMonths: loan.term_months,
      purpose: loan.purpose,
      status: loan.status,
      metadata: loan.metadata ? JSON.parse(loan.metadata) : null,
      createdAt: loan.created_at,
      updatedAt: loan.updated_at
    });
  } catch (err) {
    console.error('Get loan error:', err);
    res.status(500).json({ error: 'Failed to get loan' });
  }
});

router.post('/:loanId/disburse', async (req, res) => {
  try {
    const errors = validateDisbursement(req.body);
    if (errors.length > 0) {
      return res.status(400).json({ errors });
    }

    const { loanId } = req.params;
    const { accountId } = req.body;

    const result = await disburseLoan(loanId, accountId);
    
    res.json({
      message: 'Loan disbursed successfully',
      ...result
    });
  } catch (err) {
    console.error('Loan disbursement error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: err.message || 'Failed to disburse loan' });
  }
});

router.post('/:loanId/repay', async (req, res) => {
  try {
    const errors = validateRepayment(req.body);
    if (errors.length > 0) {
      return res.status(400).json({ errors });
    }

    const { loanId } = req.params;
    const { accountId, amount } = req.body;

    const result = await repayLoan(loanId, accountId, parseFloat(amount));
    
    res.json({
      message: result.status === 'fully_repaid' ? 'Loan fully repaid' : 'Payment received',
      ...result
    });
  } catch (err) {
    console.error('Loan repayment error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: err.message || 'Failed to repay loan' });
  }
});

module.exports = router;