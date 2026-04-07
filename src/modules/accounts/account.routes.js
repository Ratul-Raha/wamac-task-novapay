const express = require('express');
const {
  createAccount,
  getAccountById,
  getBalance,
  validateAccountData,
  getAccountStatement
} = require('./account.model');

const router = express.Router();

router.post('/', async (req, res) => {
  try {
    const errors = validateAccountData(req.body);
    if (errors.length > 0) {
      return res.status(400).json({ errors });
    }

    const account = await createAccount(req.body);
    res.status(201).json(account);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Account number already exists' });
    }
    console.error('Error creating account:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/:id/balance', async (req, res) => {
  try {
    const { id } = req.params;
    
    const account = await getAccountById(id);
    if (!account) {
      return res.status(404).json({ error: 'Account not found' });
    }

    const balance = await getBalance(id);
    res.json({ accountId: id, balance: parseFloat(balance) });
  } catch (err) {
    console.error('Error getting balance:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/:id/statement', async (req, res) => {
  try {
    const { id } = req.params;
    const { startDate, endDate, limit = 50 } = req.query;
    
    const account = await getAccountById(id);
    if (!account) {
      return res.status(404).json({ error: 'Account not found' });
    }

    const statement = await getAccountStatement(id, startDate, endDate, parseInt(limit));
    
    const currentBalance = await getBalance(id);
    
    res.json({
      accountId: id,
      accountNumber: account.account_number,
      currentBalance: parseFloat(currentBalance),
      startDate: startDate || null,
      endDate: endDate || null,
      entries: statement
    });
  } catch (err) {
    console.error('Error getting statement:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
