# NovaPay Commands

## Running the Application

### Start Server
```bash
# Development
npm run dev

# Production
npm start
```

### Environment Setup
```bash
# Copy example env file
cp .env.example .env

# View current config
node -e "require('dotenv').config(); console.log(process.env.DB_NAME)"
```

### Database Setup
```bash
# Create database
psql -U postgres -c "CREATE DATABASE novapay;"

# Run schema
psql -U postgres -d novapay -f schema.sql

# Drop database (CAUTION)
psql -U postgres -c "DROP DATABASE IF EXISTS novapay;"
```

---

## Running Tests

```bash
# Run all tests (Jest)
npm test
```

### Test Results
- ✓ Fraud Detection Logic (4 tests)
- ✓ FX Model Logic (4 tests)
- ✓ Validation Functions (4 tests)
- ✓ Health Check
- ✓ Accounts API (4 tests)
- ✓ FX Locks API (4 tests)
- ✓ Idempotency (2 tests)

---

## Database Seeding

### Seed Accounts
```bash
# Seed 100 random accounts
node seed.js accounts 100

# Seed 500 random accounts
node seed.js accounts 500

# Seed 1000 random accounts
node seed.js accounts 1000
```

### Seed Users
```bash
# Seed 10 test users with accounts
node seed.js users 10

# Seed 50 test users
node seed.js users 50
```

### Seed Test Data
```bash
# Seed LOAD1 and LOAD2 test accounts
node seed.js test-accounts

# Seed SENDER_001 and RECEIVER_001
node seed.js test-transfer
```

### Clear Data
```bash
# Clear all transaction data (keep accounts)
node seed.js clear-transactions

# Clear all data (accounts, transactions, etc)
node seed.js clear-all

# Delete specific account numbers
node seed.js delete ACC001 ACC002
```

---

## Manual Testing with curl

### 1. Health Check
```bash
curl http://localhost:3000/health

# Response: {"status": "ok"}
```

### 2. Create Account
```bash
curl -X POST http://localhost:3000/accounts \
  -H "Content-Type: application/json" \
  -d '{"accountNumber": "ACC001", "accountType": "checking", "currency": "USD"}'

# Response: { "id": "...", "account_number": "ACC001", "balance": "0.0000", ... }
```

### 3. Get Balance
```bash
curl http://localhost:3000/accounts/<ACCOUNT_ID>/balance

# Response: { "accountId": "...", "balance": 1000.00 }
```

### 4. Get Account Statement (Ledger-Reconstructed)
```bash
curl "http://localhost:3000/accounts/<ACCOUNT_ID>/statement?limit=50"

# Response: { "accountId": "...", "currentBalance": 1000, "entries": [...] }
```

### 5. Transfer (with idempotency)
```bash
curl -X POST http://localhost:3000/transactions/transfer \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: txn-001" \
  -d '{
    "fromAccountId": "<FROM_UUID>",
    "toAccountId": "<TO_UUID>",
    "amount": 100,
    "description": "Test transfer"
  }'

# Response: { "transactionId": "...", "status": "completed", ... }
```

### 6. Retry Transfer (Idempotency)
```bash
# Same key again - returns cached response
curl -X POST http://localhost:3000/transactions/transfer \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: txn-001" \
  -d '{
    "fromAccountId": "<FROM_UUID>",
    "toAccountId": "<TO_UUID>",
    "amount": 100
  }'
```

### 7. Different Payload with Same Key (Should Fail)
```bash
# Same key but different amount - returns 409
curl -X POST http://localhost:3000/transactions/transfer \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: txn-001" \
  -d '{
    "fromAccountId": "<FROM_UUID>",
    "toAccountId": "<TO_UUID>",
    "amount": 500
  }'

# Response: { "error": "Idempotency key already exists with different payload" }
```

### 8. Get Transaction Details
```bash
curl http://localhost:3000/transactions/<TRANSACTION_ID>

# Response: { "transactionId": "...", "ledgerEntries": [...], ... }
```

### 9. Reverse Transaction
```bash
curl -X POST http://localhost:3000/transactions/<TX_ID>/reverse \
  -H "Content-Type: application/json" \
  -d '{"reason": "Customer request"}'

# Response: { "transactionId": "...", "status": "reversed", ... }
```

### 10. Create FX Lock (60s TTL)
```bash
curl -X POST http://localhost:3000/fx/lock-rate \
  -H "Content-Type: application/json" \
  -d '{
    "fromCurrency": "USD",
    "toCurrency": "EUR",
    "rate": 0.92,
    "amount": 1000
  }'

# Response: { "id": "...", "rate": 0.92, "expiresAt": "...", ... }
```

### 11. Get Lock Status
```bash
curl http://localhost:3000/fx/lock/<LOCK_ID>

# Response: { "id": "...", "isValid": true, "expiresAt": "...", ... }
```

### 12. International Transfer
```bash
curl -X POST http://localhost:3000/transfers/international \
  -H "Content-Type: application/json" \
  -d '{
    "fromAccountId": "<UUID>",
    "toAccountId": "<UUID>",
    "lockId": "<LOCK_UUID>",
    "amount": 100
  }'
```

### 13. Deposit
```bash
curl -X POST http://localhost:3000/transactions/deposit \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: dep-001" \
  -d '{
    "accountId": "<UUID>",
    "amount": 500,
    "description": "Cash deposit"
  }'
```

### 14. Withdraw
```bash
curl -X POST http://localhost:3000/transactions/withdraw \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: wdr-001" \
  -d '{
    "accountId": "<UUID>",
    "amount": 100,
    "description": "ATM withdrawal"
  }'
```

### 15. Register User
```bash
curl -X POST http://localhost:3000/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "email": "user@example.com",
    "password": "password123",
    "role": "user"
  }'
```

### 16. Login
```bash
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email": "user@example.com", "password": "password123"}'

# Response: { "token": "eyJ...", "user": {...} }
```

### 17. Generate OTP (for large transactions)
```bash
curl -X POST http://localhost:3000/auth/otp/generate \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"userId": "<USER_UUID>"}'

# Response: { "otp": "123456", "expiresIn": 300 }
```

### 18. Verify OTP
```bash
curl -X POST http://localhost:3000/auth/otp/verify \
  -H "Content-Type: application/json" \
  -d '{"userId": "<USER_UUID>", "otp": "123456"}'
```

---

## Fraud Detection Testing

### Test Large Transaction (> $10k)
```bash
curl -X POST http://localhost:3000/transactions/transfer \
  -H "Content-Type: application/json" \
  -d '{"fromAccountId": "...", "toAccountId": "...", "amount": 15000}'

# Response: { "decision": "REVIEW", "reason": "Large transaction requires OTP", "requiresOtp": true }
```

### Test Velocity (> 5 in 60s)
```bash
# Send 6 rapid requests - 6th should be blocked
for i in {1..6}; do
  curl -X POST http://localhost:3000/transactions/transfer \
    -H "Content-Type: application/json" \
    -d "{\"fromAccountId\": \"...\", \"toAccountId\": \"...\", \"amount\": 10}"
done

# 6th response: { "error": "Velocity check failed: 6 transactions in last 60s" }
```

---

## Admin Operations

### Freeze Account
```bash
curl -X POST http://localhost:3000/admin/accounts/<ID>/freeze \
  -H "Authorization: Bearer <ADMIN_TOKEN>"

# Response: { "message": "Account frozen", "accountId": "...", "status": "frozen" }
```

### Unfreeze Account
```bash
curl -X POST http://localhost:3000/admin/accounts/<ID>/unfreeze \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

### Get Fraud Queue
```bash
curl http://localhost:3000/admin/fraud/queue \
  -H "Authorization: Bearer <ADMIN_TOKEN>"

# Response: { "count": 5, "transactions": [{ "id": "...", "decision": "REVIEW", "reason": "...", "triggeredRules": [...] }] }
```

### Approve Held Transaction
```bash
curl -X POST http://localhost:3000/admin/fraud/<TX_ID>/approve \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"notes": "Verified with customer"}'
```

### Reject Held Transaction
```bash
curl -X POST http://localhost:3000/admin/fraud/<TX_ID>/reject \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"reason": "Suspicious activity", "notes": "Flagged by fraud team"}'
```

### Suspicious Activity Report
```bash
curl "http://localhost:3000/admin/reports/suspicious-activity?startDate=2026-01-01&endDate=2026-04-07" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

---

## Loans

### Apply for Loan
```bash
curl -X POST http://localhost:3000/loans/apply \
  -H "Content-Type: application/json" \
  -d '{
    "accountId": "<UUID>",
    "amount": 5000,
    "termMonths": 6,
    "interestRate": 12.5,
    "purpose": "business"
  }'
```

### Get Loan Details
```bash
curl http://localhost:3000/loans/<LOAN_ID>
```

### Disburse Loan
```bash
curl -X POST http://localhost:3000/loans/<LOAN_ID>/disburse \
  -H "Content-Type: application/json" \
  -d '{"accountId": "<UUID>"}'
```

### Repay Loan
```bash
curl -X POST http://localhost:3000/loans/<LOAN_ID>/repay \
  -H "Content-Type: application/json" \
  -d '{"accountId": "<UUID>", "amount": 875}'
```

---

## Payroll

### Upload Payroll CSV
```bash
curl -X POST http://localhost:3000/payroll/upload \
  -H "Content-Type: application/json" \
  -d '{
    "employerId": "<UUID>",
    "csvContent": "EMP001,uuid1,5000\nEMP002,uuid2,4500\nEMP003,uuid3,6000"
  }'

# Response: { "jobId": "...", "status": "pending", "employeeCount": 3 }
```

### Get Payroll Status
```bash
curl http://localhost:3000/payroll/<JOB_ID>/status

# Response: { "jobId": "...", "status": "processing", "processed": 2, "failed": 0 }
```

### Get Payroll Report
```bash
curl http://localhost:3000/payroll/<JOB_ID>/report

# Response: { "jobId": "...", "status": "completed", "total": 3, "processed": 3, "failed": 0 }
```

---

## Metrics

### System Metrics
```bash
curl http://localhost:3000/metrics

# Response: { "uptime": 3600, "memory": {...}, "timestamp": "..." }
```

---

## Database Queries (for verification)

### Verify Double-Entry Invariant
```sql
SELECT SUM(CASE WHEN entry_type = 'CREDIT' THEN amount ELSE -amount END) as net
FROM ledger_entries
WHERE transaction_id = 'YOUR-TRANSACTION-ID';
-- Must return 0
```

### Reconcile Account Balance
```sql
-- Cache balance
SELECT balance FROM accounts WHERE id = 'YOUR-ACCOUNT-ID';

-- Ledger sum
SELECT SUM(CASE WHEN entry_type = 'CREDIT' THEN amount ELSE -amount END) as ledger_balance
FROM ledger_entries WHERE account_id = 'YOUR-ACCOUNT-ID';
-- Should match
```

### Check Incomplete Transactions (Crash Recovery)
```sql
SELECT * FROM incomplete_transactions 
WHERE created_at > NOW() - INTERVAL '1 hour';
```

### Check Fraud Held Transactions
```sql
SELECT f.*, t.amount, t.type 
FROM fraud_held_transactions f
JOIN transactions t ON f.transaction_id = t.id
WHERE f.status = 'pending';
```