const express = require('express');
const { authMiddleware, ROLES } = require('../auth/auth.middleware');
const {
  createReversal,
  getReversalById,
  processReversal
} = require('./reversal.model');

const router = express.Router();

router.post('/', authMiddleware([ROLES.USER, ROLES.AGENT]), async (req, res) => {
  try {
    const { transactionId, reason, amount, currency } = req.body;
    
    if (!transactionId || !reason) {
      return res.status(400).json({ error: 'transactionId and reason required' });
    }

    const reversal = await createReversal({
      originalTransactionId: transactionId,
      userId: req.user.id,
      reason,
      amount: amount || 0,
      currency: currency || 'USD'
    });

    res.status(201).json(reversal);
  } catch (err) {
    console.error('Reversal error:', err);
    res.status(500).json({ error: 'Failed to create reversal' });
  }
});

router.get('/:id', authMiddleware(), async (req, res) => {
  try {
    const reversal = await getReversalById(req.params.id);
    
    if (!reversal) {
      return res.status(404).json({ error: 'Reversal not found' });
    }

    res.json(reversal);
  } catch (err) {
    console.error('Reversal get error:', err);
    res.status(500).json({ error: 'Failed to get reversal' });
  }
});

router.post('/:id/process', authMiddleware([ROLES.ADMIN]), async (req, res) => {
  try {
    const { approved } = req.body;
    
    const result = await processReversal(req.params.id, approved);
    
    res.json(result);
  } catch (err) {
    console.error('Reversal process error:', err);
    res.status(err.status || 500).json({ error: err.message || 'Failed to process reversal' });
  }
});

module.exports = router;
