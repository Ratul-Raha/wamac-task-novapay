const express = require('express');
const { 
  getFraudQueue, 
  approveHeldTransaction, 
  rejectHeldTransaction,
  getSuspiciousActivity 
} = require('./admin.model');
const { authMiddleware } = require('../auth/auth.middleware');
const { getAccountById, freezeAccount, unfreezeAccount } = require('../accounts/account.model');

const router = express.Router();

router.use(authMiddleware(['admin']));

router.post('/accounts/:id/freeze', async (req, res) => {
  try {
    const { id } = req.params;
    
    const account = await freezeAccount(id);
    
    res.json({
      message: 'Account frozen successfully',
      accountId: account.id,
      status: account.status
    });
  } catch (err) {
    console.error('Freeze account error:', err);
    res.status(500).json({ error: 'Failed to freeze account' });
  }
});

router.post('/accounts/:id/unfreeze', async (req, res) => {
  try {
    const { id } = req.params;
    
    const account = await unfreezeAccount(id);
    
    res.json({
      message: 'Account unfrozen successfully',
      accountId: account.id,
      status: account.status
    });
  } catch (err) {
    console.error('Unfreeze account error:', err);
    res.status(500).json({ error: 'Failed to unfreeze account' });
  }
});

router.get('/fraud/queue', async (req, res) => {
  try {
    const transactions = await getFraudQueue();
    
    res.json({
      count: transactions.length,
      transactions: transactions.map(t => ({
        id: t.id,
        transactionId: t.transaction_id,
        accountId: t.account_id,
        accountNumber: t.account_number,
        amount: parseFloat(t.amount),
        decision: t.decision,
        reason: t.reason,
        triggeredRules: t.triggered_rules,
        status: t.status,
        createdAt: t.created_at
      }))
    });
  } catch (err) {
    console.error('Get fraud queue error:', err);
    res.status(500).json({ error: 'Failed to get fraud queue' });
  }
});

router.post('/fraud/:id/approve', async (req, res) => {
  try {
    const { id } = req.params;
    const { notes } = req.body;
    const reviewerId = req.user?.id;
    
    const result = await approveHeldTransaction(id, reviewerId, notes);
    
    res.json({
      message: 'Transaction approved',
      ...result
    });
  } catch (err) {
    console.error('Approve fraud transaction error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: err.message || 'Failed to approve transaction' });
  }
});

router.post('/fraud/:id/reject', async (req, res) => {
  try {
    const { id } = req.params;
    const { reason, notes } = req.body;
    const reviewerId = req.user?.id;
    
    const result = await rejectHeldTransaction(id, reviewerId, reason, notes);
    
    res.json({
      message: 'Transaction rejected',
      ...result
    });
  } catch (err) {
    console.error('Reject fraud transaction error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: err.message || 'Failed to reject transaction' });
  }
});

router.get('/reports/suspicious-activity', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    
    const start = startDate || new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const end = endDate || new Date();
    
    const activity = await getSuspiciousActivity(start, end);
    
    res.json({
      count: activity.length,
      data: activity.map(a => ({
        accountId: a.account_id,
        accountNumber: a.account_number,
        flagCount: parseInt(a.flag_count),
        transactionCount: parseInt(a.transaction_count),
        totalAmount: parseFloat(a.total_amount)
      }))
    });
  } catch (err) {
    console.error('Get suspicious activity error:', err);
    res.status(500).json({ error: 'Failed to get suspicious activity' });
  }
});

module.exports = router;