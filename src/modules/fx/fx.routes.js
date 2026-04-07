const express = require('express');
const { createFxLock, getFxLockById, isLockValid, consumeFxLock } = require('./fx.model');
const { transferAsync } = require('../transactions/transaction.model');
const { evaluateTransaction } = require('../fraud/fraud.middleware');

const router = express.Router();

const VALID_CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'BDT', 'INR'];

function validateFxLockData(data) {
  const errors = [];

  if (!data.fromCurrency || !VALID_CURRENCIES.includes(data.fromCurrency)) {
    errors.push(`fromCurrency must be one of: ${VALID_CURRENCIES.join(', ')}`);
  }

  if (!data.toCurrency || !VALID_CURRENCIES.includes(data.toCurrency)) {
    errors.push(`toCurrency must be one of: ${VALID_CURRENCIES.join(', ')}`);
  }

  if (data.fromCurrency === data.toCurrency) {
    errors.push('fromCurrency and toCurrency must be different');
  }

  if (!data.rate || parseFloat(data.rate) <= 0) {
    errors.push('rate must be greater than 0');
  }

  if (!data.amount || parseFloat(data.amount) <= 0) {
    errors.push('amount must be greater than 0');
  }

  return errors;
}

function validateInternationalTransferData(data) {
  const errors = [];

  if (!data.fromAccountId || !data.toAccountId) {
    errors.push('fromAccountId and toAccountId are required');
  }

  if (!data.lockId) {
    errors.push('lockId is required for international transfers');
  }

  if (!data.amount || parseFloat(data.amount) <= 0) {
    errors.push('amount must be greater than 0');
  }

  return errors;
}

router.post('/lock-rate', async (req, res) => {
  try {
    const errors = validateFxLockData(req.body);
    if (errors.length > 0) {
      return res.status(400).json({ errors });
    }

    const { fromCurrency, toCurrency, rate, amount } = req.body;

    const lock = await createFxLock({
      fromCurrency,
      toCurrency,
      rate: parseFloat(rate),
      amount: parseFloat(amount)
    });

    res.status(201).json({
      id: lock.id,
      fromCurrency: lock.from_currency,
      toCurrency: lock.to_currency,
      rate: parseFloat(lock.rate),
      amount: parseFloat(lock.amount),
      expiresAt: lock.expires_at,
      message: 'Rate locked for 60 seconds'
    });
  } catch (err) {
    console.error('FX lock error:', err);
    res.status(500).json({ error: 'Failed to create FX lock' });
  }
});

router.get('/lock/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const lock = await getFxLockById(id);

    const validation = isLockValid(lock);

    if (!lock) {
      return res.status(404).json({ error: 'FX lock not found' });
    }

    res.json({
      id: lock.id,
      fromCurrency: lock.from_currency,
      toCurrency: lock.to_currency,
      rate: parseFloat(lock.rate),
      amount: parseFloat(lock.amount),
      lockedAmount: parseFloat(lock.locked_amount),
      status: lock.status,
      expiresAt: lock.expires_at,
      isValid: validation.valid,
      reason: validation.reason
    });
  } catch (err) {
    console.error('FX lock get error:', err);
    res.status(500).json({ error: 'Failed to get FX lock' });
  }
});

router.post('/international', evaluateTransaction, async (req, res) => {
  try {
    const errors = validateInternationalTransferData(req.body);
    if (errors.length > 0) {
      return res.status(400).json({ errors });
    }

    const { fromAccountId, toAccountId, lockId, amount, description } = req.body;
    const userId = req.user?.id;

    const lock = await getFxLockById(lockId);
    const validation = isLockValid(lock);

    if (!lock) {
      return res.status(404).json({ error: 'FX lock not found' });
    }

    if (!validation.valid) {
      return res.status(400).json({ 
        error: validation.reason,
        lockExpired: true
      });
    }

    if (lock.status !== 'active') {
      return res.status(400).json({ 
        error: 'FX lock has already been used',
        lockStatus: lock.status
      });
    }

    if (parseFloat(lock.amount) < parseFloat(amount)) {
      return res.status(400).json({ 
        error: 'Amount exceeds locked amount',
        lockedAmount: lock.amount,
        requestedAmount: amount
      });
    }

    const convertedAmount = parseFloat(amount) * parseFloat(lock.rate);

    await consumeFxLock(lockId);

    const result = await transferAsync(fromAccountId, toAccountId, convertedAmount, description || `International transfer using FX lock ${lockId}`);

    res.status(202).json({
      ...result,
      message: 'International transfer queued for processing',
      fxLock: {
        id: lock.id,
        rate: parseFloat(lock.rate),
        fromCurrency: lock.from_currency,
        toCurrency: lock.to_currency,
        originalAmount: parseFloat(amount),
        convertedAmount: convertedAmount
      },
      fraudCheck: req.fraudCheck
    });
  } catch (err) {
    console.error('International transfer error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: err.message || 'International transfer failed' });
  }
});

module.exports = router;
