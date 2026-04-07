const express = require('express');
const accountRoutes = require('./modules/accounts/account.routes');
const transactionRoutes = require('./modules/transactions/transaction.routes');
const fxRoutes = require('./modules/fx/fx.routes');
const authRoutes = require('./modules/auth/auth.routes');
const reversalRoutes = require('./modules/reversals/reversal.routes');
const webhookRoutes = require('./modules/webhooks/webhook.routes');
const loanRoutes = require('./modules/loans/loans.routes');
const payrollRoutes = require('./modules/payroll/payroll.routes');
const adminRoutes = require('./modules/admin/admin.routes');
const { createIdempotencyMiddleware } = require('./modules/idempotency');
const { generalLimiter, authLimiter, transferLimiter } = require('./modules/rate-limiter/rate-limiter');
const { authMiddleware } = require('./modules/auth/auth.middleware');

const app = express();

app.use(express.json());

app.use(generalLimiter);

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/metrics', (req, res) => {
  res.json({
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    timestamp: new Date().toISOString()
  });
});

app.use(createIdempotencyMiddleware());

app.use('/auth', authLimiter, authRoutes);

app.use('/accounts', accountRoutes);
app.use('/transactions', transferLimiter, transactionRoutes);
app.use('/fx', fxRoutes);
app.use('/loans', loanRoutes);
app.use('/payroll', payrollRoutes);
app.use('/reversals', reversalRoutes);
app.use('/webhooks', webhookRoutes);
app.use('/admin', adminRoutes);

module.exports = app;
