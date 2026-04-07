# NovaPay API Documentation

## Overview
NovaPay is a digital banking and payment infrastructure backend that handles concurrent transactions, idempotency, double-entry ledger, FX rate locking, real-time fraud detection, and event sourcing.

---

## Base URL
```
http://localhost:3000
```

---

## Authentication
Most endpoints require a JWT token in the Authorization header:
```
Authorization: Bearer <token>
```

---

## Endpoints

### 1. Auth

#### POST /auth/register
Register a new user account.

**Request:**
```json
{
  "email": "user@example.com",
  "password": "securePassword123",
  "role": "user",
  "accountId": "optional-account-id"
}
```

**Response (201):**
```json
{
  "user": {
    "id": "uuid",
    "email": "user@example.com",
    "role": "user"
  },
  "token": "jwt-token"
}
```

#### POST /auth/login
Authenticate and get JWT token.

**Request:**
```json
{
  "email": "admin@novapay.com",
  "password": "admin123"
}
```

**Response (200):**
```json
{
  "user": {
    "id": "uuid",
    "email": "admin@novapay.com",
    "role": "admin",
    "accountId": "uuid"
  },
  "token": "jwt-token"
}
```

#### POST /auth/otp/generate
Generate OTP for large transactions.

**Request:**
```json
{
  "userId": "uuid"
}
```

**Response (200):**
```json
{
  "message": "OTP sent successfully",
  "otp": "123456",
  "expiresIn": 300
}
```

#### POST /auth/otp/verify
Verify OTP for large transactions.

**Request:**
```json
{
  "userId": "uuid",
  "otp": "123456"
}
```

**Response (200):**
```json
{
  "message": "OTP verified successfully",
  "verified": true
}
```

---

### 2. Accounts

#### POST /accounts
Create a new wallet account.

**Request:**
```json
{
  "accountNumber": "ACC001",
  "accountType": "checking",
  "currency": "USD"
}
```

**Response (201):**
```json
{
  "id": "uuid",
  "accountNumber": "ACC001",
  "accountType": "checking",
  "currency": "USD",
  "balance": "0.0000",
  "status": "active"
}
```

#### GET /accounts/:id/balance
Get account balance.

**Response (200):**
```json
{
  "accountId": "uuid",
  "balance": 1000.00
}
```

#### GET /accounts/:id/statement
Get ledger-reconstructed account statement.

**Query Parameters:**
- `startDate` (optional): ISO date string
- `endDate` (optional): ISO date string
- `limit` (optional): default 50

**Response (200):**
```json
{
  "accountId": "uuid",
  "accountNumber": "ACC001",
  "currentBalance": 1000.00,
  "startDate": null,
  "endDate": null,
  "entries": [
    {
      "id": "uuid",
      "entryType": "credit",
      "amount": 100.00,
      "currency": "USD",
      "description": "Transfer from sender",
      "ledgerDate": "2026-04-06",
      "createdAt": "2026-04-06T10:00:00Z",
      "transactionType": "transfer",
      "transactionId": "uuid"
    }
  ]
}
```

---

### 3. Transactions

#### POST /transactions/transfer
Internal transfer (idempotent).

**Headers:**
```
Authorization: Bearer <token>
Idempotency-Key: <unique-key>
```

**Request:**
```json
{
  "fromAccountId": "uuid",
  "toAccountId": "uuid",
  "amount": 100.00,
  "description": "Payment for goods"
}
```

**Response (202):**
```json
{
  "transactionId": "uuid",
  "fromAccountId": "uuid",
  "toAccountId": "uuid",
  "amount": 100.00,
  "status": "pending",
  "message": "Transfer queued for processing",
  "fraudCheck": {
    "decision": "APPROVED"
  }
}
```

#### POST /transactions/deposit
Deposit funds (idempotent).

**Request:**
```json
{
  "accountId": "uuid",
  "amount": 500.00,
  "description": "Cash deposit"
}
```

**Response (202):**
```json
{
  "transactionId": "uuid",
  "accountId": "uuid",
  "amount": 500.00,
  "status": "pending",
  "message": "Deposit queued for processing"
}
```

#### POST /transactions/withdraw
Withdraw funds (idempotent).

**Request:**
```json
{
  "accountId": "uuid",
  "amount": 100.00,
  "description": "ATM withdrawal"
}
```

**Response (202):**
```json
{
  "transactionId": "uuid",
  "accountId": "uuid",
  "amount": 100.00,
  "status": "pending",
  "message": "Withdrawal queued for processing"
}
```

#### POST /transactions/:id/reverse
Reverse a completed transaction.

**Request:**
```json
{
  "reason": "Customer request"
}
```

**Response (200):**
```json
{
  "transactionId": "uuid",
  "status": "reversed",
  "reason": "Customer request",
  "message": "Transaction reversed successfully"
}
```

#### GET /transactions/:id
Get transaction details with all ledger entries.

**Response (200):**
```json
{
  "transactionId": "uuid",
  "accountId": "uuid",
  "amount": 100.00,
  "type": "transfer",
  "status": "completed",
  "createdAt": "2026-04-06T10:00:00Z",
  "completedAt": "2026-04-06T10:00:05Z",
  "ledgerEntries": [...],
  "error": null
}
```

#### GET /transactions/transfer/:transactionId/status
Check transfer status (for async processing).

**Response (200):**
```json
{
  "transactionId": "uuid",
  "amount": 100.00,
  "status": "completed",
  "createdAt": "2026-04-06T10:00:00Z",
  "completedAt": "2026-04-06T10:00:05Z",
  "error": null
}
```

---

### 4. FX

#### POST /fx/lock-rate
Lock FX rate (60 second TTL).

**Request:**
```json
{
  "fromCurrency": "USD",
  "toCurrency": "EUR",
  "rate": 0.92,
  "amount": 1000.00
}
```

**Response (201):**
```json
{
  "id": "uuid",
  "fromCurrency": "USD",
  "toCurrency": "EUR",
  "rate": 0.92,
  "amount": 1000.00,
  "expiresAt": "2026-04-06T10:01:00Z",
  "message": "Rate locked for 60 seconds"
}
```

#### GET /fx/lock/:id
Check lock validity and time remaining.

**Response (200):**
```json
{
  "id": "uuid",
  "fromCurrency": "USD",
  "toCurrency": "EUR",
  "rate": 0.92,
  "amount": 1000.00,
  "lockedAmount": 1000.00,
  "status": "active",
  "expiresAt": "2026-04-06T10:01:00Z",
  "isValid": true,
  "reason": null
}
```

#### POST /fx/international
Cross-currency transfer with FX lock.

**Request:**
```json
{
  "fromAccountId": "uuid",
  "toAccountId": "uuid",
  "lockId": "uuid",
  "amount": 100.00,
  "description": "International payment"
}
```

**Response (202):**
```json
{
  "transactionId": "uuid",
  "status": "pending",
  "message": "International transfer queued for processing",
  "fxLock": {
    "id": "uuid",
    "rate": 0.92,
    "fromCurrency": "USD",
    "toCurrency": "EUR",
    "originalAmount": 100.00,
    "convertedAmount": 92.00
  }
}
```

---

### 5. Loans

#### POST /loans/apply
Apply for a micro-loan.

**Request:**
```json
{
  "accountId": "uuid",
  "amount": 5000.00,
  "termMonths": 6,
  "purpose": "business"
}
```

**Response (201):**
```json
{
  "id": "uuid",
  "accountId": "uuid",
  "amount": 5000.00,
  "interestRate": 5.00,
  "termMonths": 6,
  "purpose": "business",
  "status": "pending",
  "createdAt": "2026-04-06T10:00:00Z"
}
```

#### GET /loans/:loanId
Get loan details.

**Response (200):**
```json
{
  "id": "uuid",
  "accountId": "uuid",
  "amount": 5000.00,
  "interestRate": 5.00,
  "termMonths": 6,
  "purpose": "business",
  "status": "active",
  "metadata": {
    "disbursedAt": "2026-04-06T10:00:00Z",
    "totalRepayment": 5250.00
  },
  "createdAt": "2026-04-06T10:00:00Z",
  "updatedAt": "2026-04-06T10:00:00Z"
}
```

#### POST /loans/:loanId/disburse
Disburse loan to wallet (admin only).

**Request:**
```json
{
  "accountId": "uuid"
}
```

**Response (200):**
```json
{
  "message": "Loan disbursed successfully",
  "status": "disbursed",
  "amount": 5000.00
}
```

#### POST /loans/:loanId/repay
Make loan repayment.

**Request:**
```json
{
  "accountId": "uuid",
  "amount": 875.00
}
```

**Response (200):**
```json
{
  "message": "Payment received",
  "status": "partial_payment",
  "amountPaid": 875.00,
  "remainingAmount": 4375.00
}
```

---

### 6. Payroll

#### POST /payroll/upload
Upload payroll CSV.

**CSV Format:**
```csv
employee_id,account_id,amount
EMP001,uuid,5000
EMP002,uuid,4500
```

**Request:**
```json
{
  "employerId": "uuid",
  "csvContent": "EMP001,uuid,5000\nEMP002,uuid,4500",
  "fileName": "payroll_april.csv"
}
```

**Response (201):**
```json
{
  "jobId": "uuid",
  "status": "pending",
  "totalAmount": 9500.00,
  "employeeCount": 2,
  "message": "Payroll uploaded. Processing started."
}
```

#### GET /payroll/:jobId/status
Get real-time processing progress.

**Response (200):**
```json
{
  "jobId": "uuid",
  "status": "completed",
  "totalAmount": 9500.00,
  "employeeCount": 2,
  "summary": {
    "total": 2,
    "completed": 2,
    "failed": 0,
    "pending": 0
  },
  "createdAt": "2026-04-06T10:00:00Z",
  "completedAt": "2026-04-06T10:01:00Z"
}
```

#### GET /payroll/:jobId/report
Get completion summary.

**Response (200):**
```json
{
  "jobId": "uuid",
  "employerId": "uuid",
  "status": "completed",
  "totalAmount": 9500.00,
  "employeeCount": 2,
  "fileName": "payroll_april.csv",
  "summary": {
    "total": 2,
    "processed": 2,
    "failed": 0
  },
  "employees": [
    {
      "employeeId": "EMP001",
      "employeeAccountId": "uuid",
      "amount": 5000.00,
      "status": "completed"
    }
  ],
  "createdAt": "2026-04-06T10:00:00Z",
  "completedAt": "2026-04-06T10:01:00Z"
}
```

---

### 7. Admin

#### POST /admin/accounts/:id/freeze
Freeze an account (admin only).

**Response (200):**
```json
{
  "message": "Account frozen successfully",
  "accountId": "uuid",
  "status": "frozen"
}
```

#### POST /admin/accounts/:id/unfreeze
Unfreeze an account (admin only).

**Response (200):**
```json
{
  "message": "Account unfrozen successfully",
  "accountId": "uuid",
  "status": "active"
}
```

#### GET /admin/fraud/queue
Get transactions held for review (admin only).

**Response (200):**
```json
{
  "count": 5,
  "transactions": [
    {
      "id": "uuid",
      "accountId": "uuid",
      "accountNumber": "ACC001",
      "amount": 15000.00,
      "type": "transfer",
      "status": "pending",
      "createdAt": "2026-04-06T10:00:00Z"
    }
  ]
}
```

#### POST /admin/fraud/:id/approve
Approve held transaction (admin only).

**Response (200):**
```json
{
  "message": "Transaction approved",
  "status": "approved",
  "transactionId": "uuid"
}
```

#### POST /admin/fraud/:id/reject
Reject held transaction (admin only).

**Request:**
```json
{
  "reason": "Suspicious activity"
}
```

**Response (200):**
```json
{
  "message": "Transaction rejected",
  "status": "rejected",
  "transactionId": "uuid",
  "reason": "Suspicious activity"
}
```

#### GET /admin/reports/suspicious-activity
Get suspicious activity report.

**Query Parameters:**
- `startDate` (optional): ISO date
- `endDate` (optional): ISO date

**Response (200):**
```json
{
  "count": 3,
  "data": [
    {
      "accountId": "uuid",
      "accountNumber": "ACC001",
      "transactionCount": 10,
      "totalAmount": 50000.00
    }
  ]
}
```

---

### 8. Webhooks

#### POST /webhooks
Create a webhook.

**Request:**
```json
{
  "url": "https://example.com/hook",
  "events": ["transaction.completed", "transaction.failed"]
}
```

**Response (201):**
```json
{
  "id": "uuid",
  "url": "https://example.com/hook",
  "events": ["transaction.completed", "transaction.failed"],
  "isActive": true
}
```

---

### 9. Health & Monitoring

#### GET /health
Health check endpoint.

**Response (200):**
```json
{
  "status": "ok",
  "timestamp": "2026-04-06T10:00:00Z"
}
```

#### GET /metrics
System metrics.

**Response (200):**
```json
{
  "uptime": 3600,
  "memory": {
    "rss": 150000000,
    "heapTotal": 50000000,
    "heapUsed": 30000000
  },
  "timestamp": "2026-04-06T10:00:00Z"
}
```

---

## Error Responses

All error responses follow this format:

```json
{
  "error": "Error message description"
}
```

Status codes:
- `400` - Bad Request (validation error)
- `401` - Unauthorized (invalid/missing token)
- `403` - Forbidden (insufficient permissions)
- `404` - Not Found
- `409` - Conflict (duplicate)
- `500` - Internal Server Error

---

## Idempotency

For all transaction endpoints (transfer, deposit, withdraw), include an `Idempotency-Key` header with a unique value. This ensures duplicate requests are handled correctly:

```
Idempotency-Key: unique-request-key-123
```

---

## Fraud Detection Rules

1. **Velocity Check**: >5 transactions in 60 seconds → REVIEW
2. **Large Transaction**: >$10,000 → REVIEW (requires OTP)
3. **New Device + Large Amount**: First-seen device + >$500 → REVIEW
4. **Unusual Hour**: Transaction 2am-5am + >$200 → REVIEW
5. **Recipient Velocity**: >20 different senders in 1 hour → BLOCKED

---

## Double-Entry Ledger

Every money movement creates paired ledger entries. The sum of credits minus debits for any transaction must equal zero.

```sql
SELECT SUM(CASE WHEN entry_type = 'credit' THEN amount ELSE -amount END)
FROM ledger_entries
WHERE transaction_id = ?
-- Must always equal 0
```