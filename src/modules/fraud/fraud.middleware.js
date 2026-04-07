const { pool } = require('../../db');

const LARGE_TRANSACTION_THRESHOLD = 10000;
const VELOCITY_TIME_WINDOW_SECONDS = 60;
const VELOCITY_MAX_TRANSACTIONS = 5;
const NEW_DEVICE_THRESHOLD = 500;
const UNUSUAL_HOUR_THRESHOLD = 200;
const RECIPIENT_VELOCITY_THRESHOLD = 20;
const RECIPIENT_VELOCITY_WINDOW_HOURS = 1;

const UNUSUAL_HOURS_START = 2;
const UNUSUAL_HOURS_END = 5;

const DECISION = {
  APPROVED: 'APPROVED',
  REVIEW: 'REVIEW',
  BLOCKED: 'BLOCKED'
};

async function countRecentTransactions(accountId, timeWindowSeconds) {
  const result = await pool.query(
    `SELECT COUNT(*) as count FROM transactions 
     WHERE account_id = $1 
     AND created_at > NOW() - INTERVAL '1 second' * $2`,
    [accountId, timeWindowSeconds]
  );
  return parseInt(result.rows[0].count);
}

async function checkLargeTransaction(amount, requiresOtp) {
  if (parseFloat(amount) > LARGE_TRANSACTION_THRESHOLD && !requiresOtp) {
    return {
      rule: 'large_transaction',
      decision: DECISION.REVIEW,
      reason: `Large transaction ($${amount}) requires OTP verification`
    };
  }
  return null;
}

async function checkVelocity(accountId) {
  const count = await countRecentTransactions(accountId, VELOCITY_TIME_WINDOW_SECONDS);
  
  if (count >= VELOCITY_MAX_TRANSACTIONS) {
    return {
      rule: 'velocity',
      decision: DECISION.BLOCKED,
      reason: `Velocity check failed: ${count} transactions in last ${VELOCITY_TIME_WINDOW_SECONDS}s`
    };
  }
  
  if (count >= VELOCITY_MAX_TRANSACTIONS - 1) {
    return {
      rule: 'velocity',
      decision: DECISION.REVIEW,
      reason: `High velocity: ${count} transactions in last ${VELOCITY_TIME_WINDOW_SECONDS}s`
    };
  }
  
  return null;
}

async function checkNewDevice(req, amount) {
  const userId = req.user?.id;
  if (!userId) return null;
  
  const deviceId = req.headers['x-device-id'] || req.body.deviceId;
  if (!deviceId) return null;
  
  const hasTransactedBefore = await pool.query(
    `SELECT COUNT(*) as count FROM transactions t
     JOIN users u ON u.account_id = t.account_id
     WHERE u.id = $1`,
    [userId]
  );
  
  const deviceKnown = await pool.query(
    `SELECT COUNT(*) as count FROM transactions t
     JOIN users u ON u.account_id = t.account_id
     WHERE u.id = $1 AND t.metadata ? 'deviceId'`,
    [userId]
  );
  
  const deviceKnownCount = parseInt(deviceKnown.rows[0].count) > 0;
  
  if (!deviceKnownCount && parseFloat(amount) > NEW_DEVICE_THRESHOLD) {
    return {
      rule: 'new_device',
      decision: DECISION.REVIEW,
      reason: `New device detected with amount ($${amount}) above threshold $${NEW_DEVICE_THRESHOLD}`
    };
  }
  
  return null;
}

async function checkUnusualHour(req, amount) {
  const accountId = req.body.fromAccountId || req.body.accountId;
  if (!accountId) return null;
  
  const currentHour = new Date().getUTCHours();
  
  if (currentHour >= UNUSUAL_HOURS_START && currentHour < UNUSUAL_HOURS_END) {
    const hasNightTransactions = await pool.query(
      `SELECT COUNT(*) as count FROM transactions
       WHERE account_id = $1
       AND EXTRACT(HOUR FROM created_at) BETWEEN 2 AND 5`,
      [accountId]
    );
    
    const nightTxCount = parseInt(hasNightTransactions.rows[0].count);
    
    if (nightTxCount === 0 && parseFloat(amount) > UNUSUAL_HOUR_THRESHOLD) {
      return {
        rule: 'unusual_hour',
        decision: DECISION.REVIEW,
        reason: `Unusual transaction at ${currentHour}:00 UTC with amount $${amount} (user typically doesn't transact 2am-5am)`
      };
    }
  }
  
  return null;
}

async function checkRecipientVelocity(toAccountId) {
  if (!toAccountId) return null;
  
  const result = await pool.query(
    `SELECT COUNT(DISTINCT from_account_id) as sender_count
     FROM transactions
     WHERE account_id = $1
     AND created_at > NOW() - INTERVAL '1 hour' * $2`,
    [toAccountId, RECIPIENT_VELOCITY_WINDOW_HOURS]
  );
  
  const senderCount = parseInt(result.rows[0].sender_count);
  
  if (senderCount >= RECIPIENT_VELOCITY_THRESHOLD) {
    return {
      rule: 'recipient_velocity',
      decision: DECISION.BLOCKED,
      reason: `Recipient has received ${senderCount} transactions from different senders in last hour - potential money mule pattern`
    };
  }
  
  if (senderCount >= RECIPIENT_VELOCITY_THRESHOLD - 5) {
    return {
      rule: 'recipient_velocity',
      decision: DECISION.REVIEW,
      reason: `Recipient has received ${senderCount} transactions from different senders in last hour - high velocity`
    };
  }
  
  return null;
}

async function holdTransactionForReview(transactionId, accountId, amount, decision, reason, triggeredRules) {
  await pool.query(
    `INSERT INTO fraud_held_transactions (transaction_id, account_id, amount, decision, reason, triggered_rules)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [transactionId, accountId, amount, decision, reason, JSON.stringify(triggeredRules)]
  );
}

async function evaluateTransaction(req, res, next) {
  const { fromAccountId, toAccountId, amount, requiresOtp } = req.body;

  if (!fromAccountId && !req.body.accountId) {
    return next();
  }

  const accountId = fromAccountId || req.body.accountId;

  try {
    const rules = [
      checkLargeTransaction(amount, requiresOtp),
      checkVelocity(accountId),
      checkNewDevice(req, amount),
      checkUnusualHour(req, amount),
      checkRecipientVelocity(toAccountId)
    ];
    
    const results = await Promise.all(rules);
    const triggeredRules = results.filter(r => r !== null);
    
    let finalDecision = DECISION.APPROVED;
    let finalReason = 'All checks passed';
    
    for (const result of triggeredRules) {
      if (result.decision === DECISION.BLOCKED) {
        finalDecision = DECISION.BLOCKED;
        finalReason = result.reason;
        break;
      }
      if (result.decision === DECISION.REVIEW && finalDecision !== DECISION.BLOCKED) {
        finalDecision = DECISION.REVIEW;
        finalReason = result.reason;
      }
    }
    
    if (finalDecision === DECISION.BLOCKED) {
      return res.status(403).json({
        decision: DECISION.BLOCKED,
        error: finalReason,
        triggeredRules
      });
    }
    
    if (finalDecision === DECISION.REVIEW) {
      req.fraudCheck = {
        decision: DECISION.REVIEW,
        reason: finalReason,
        triggeredRules
      };
      
      if (req.body.transactionId) {
        await holdTransactionForReview(
          req.body.transactionId,
          accountId,
          amount,
          finalDecision,
          finalReason,
          triggeredRules
        );
      }
      
      return res.status(200).json({
        decision: DECISION.REVIEW,
        reason: finalReason,
        requiresOtp: true,
        triggeredRules
      });
    }
    
    req.fraudCheck = { decision: DECISION.APPROVED };
    next();
    
  } catch (err) {
    console.error('Fraud check error:', err);
    req.fraudCheck = { 
      decision: DECISION.REVIEW,
      reason: 'Fraud system error - defaulting to review',
      error: err.message 
    };
    next();
  }
}

module.exports = {
  evaluateTransaction,
  checkLargeTransaction,
  checkVelocity,
  checkNewDevice,
  checkUnusualHour,
  checkRecipientVelocity,
  countRecentTransactions,
  holdTransactionForReview,
  DECISION,
  LARGE_TRANSACTION_THRESHOLD,
  VELOCITY_MAX_TRANSACTIONS,
  VELOCITY_TIME_WINDOW_SECONDS
};