const express = require('express');
const { transferAsync, getTransactionStatus, depositAsync, withdrawAsync, reverseTransaction } = require('./transaction.model');
const { evaluateTransaction } = require('../fraud/fraud.middleware');

const router = express.Router();

function validateTransferData(data) {
  const errors = [];

  if (!data.fromAccountId || !data.toAccountId) {
    errors.push('fromAccountId and toAccountId are required');
  } else if (data.fromAccountId === data.toAccountId) {
    errors.push('Cannot transfer to the same account');
  }

  if (!data.amount || parseFloat(data.amount) <= 0) {
    errors.push('amount must be greater than 0');
  }

  if (data.description && data.description.length > 500) {
    errors.push('description must be at most 500 characters');
  }

  return errors;
}

function validateDepositData(data) {
  const errors = [];

  if (!data.accountId) {
    errors.push('accountId is required');
  }

  if (!data.amount || parseFloat(data.amount) <= 0) {
    errors.push('amount must be greater than 0');
  }

  if (data.description && data.description.length > 500) {
    errors.push('description must be at most 500 characters');
  }

  return errors;
}

function validateWithdrawData(data) {
  const errors = [];

  if (!data.accountId) {
    errors.push('accountId is required');
  }

  if (!data.amount || parseFloat(data.amount) <= 0) {
    errors.push('amount must be greater than 0');
  }

  return errors;
}

router.post('/transfer', evaluateTransaction, async (req, res) => {
  try {
    const errors = validateTransferData(req.body);
    if (errors.length > 0) {
      return res.status(400).json({ errors });
    }

    const { fromAccountId, toAccountId, amount, description } = req.body;

    const result = await transferAsync(fromAccountId, toAccountId, amount, description);
    res.status(202).json({
      ...result,
      message: 'Transfer queued for processing',
      fraudCheck: req.fraudCheck
    });
  } catch (err) {
    console.error('Transfer error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: err.message || 'Transfer failed' });
  }
});

router.post('/deposit', evaluateTransaction, async (req, res) => {
  try {
    const errors = validateDepositData(req.body);
    if (errors.length > 0) {
      return res.status(400).json({ errors });
    }

    const { accountId, amount, description } = req.body;

    const result = await depositAsync(accountId, amount, description);
    res.status(202).json({
      ...result,
      message: 'Deposit queued for processing',
      fraudCheck: req.fraudCheck
    });
  } catch (err) {
    console.error('Deposit error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: err.message || 'Deposit failed' });
  }
});

router.post('/withdraw', evaluateTransaction, async (req, res) => {
  try {
    const errors = validateWithdrawData(req.body);
    if (errors.length > 0) {
      return res.status(400).json({ errors });
    }

    const { accountId, amount, description } = req.body;

    const result = await withdrawAsync(accountId, amount, description);
    res.status(202).json({
      ...result,
      message: 'Withdrawal queued for processing',
      fraudCheck: req.fraudCheck
    });
  } catch (err) {
    console.error('Withdraw error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: err.message || 'Withdrawal failed' });
  }
});

router.post('/:transactionId/reverse', async (req, res) => {
  try {
    const { transactionId } = req.params;
    const { reason } = req.body;

    const result = await reverseTransaction(transactionId, reason);
    res.json(result);
  } catch (err) {
    console.error('Reverse error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: err.message || 'Reverse failed' });
  }
});

router.get('/transfer/:transactionId/status', async (req, res) => {
  try {
    const { transactionId } = req.params;
    const status = await getTransactionStatus(transactionId);
    
    if (!status) {
      return res.status(404).json({ error: 'Transaction not found' });
    }
    
    res.json(status);
  } catch (err) {
    console.error('Status check error:', err);
    res.status(500).json({ error: 'Failed to get transaction status' });
  }
});

router.get('/:transactionId', async (req, res) => {
  try {
    const { transactionId } = req.params;
    const transaction = await getTransactionStatus(transactionId);
    
    if (!transaction) {
      return res.status(404).json({ error: 'Transaction not found' });
    }
    
    res.json(transaction);
  } catch (err) {
    console.error('Transaction get error:', err);
    res.status(500).json({ error: 'Failed to get transaction' });
  }
});

module.exports = router;
