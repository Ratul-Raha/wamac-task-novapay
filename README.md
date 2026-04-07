# NovaPay Backend API

A high-concurrency fintech backend built with Express and PostgreSQL, implementing double-entry accounting, idempotency, real-time fraud detection, FX rate locking, loans, payroll processing, and event sourcing.

## Table of Contents

- [Quick Start with Docker](#quick-start-with-docker)
- [Manual Setup](#manual-setup)
- [API Summary with Examples](#api-summary-with-examples)
- [Idempotency Strategy](#idempotency-strategy)
- [Double-Entry Invariant](#double-entry-invariant)
- [Atomicity Strategy](#atomicity-strategy)
- [FX Rate Locking](#fx-rate-locking)
- [Fraud Engine](#fraud-engine)
- [Outbox Pattern](#outbox-pattern)
- [Environment Variables](#environment-variables)
- [Tradeoffs Made](#tradeoffs-made)
- [Production Readiness](#production-readiness)

---

## Quick Start with Docker

```bash
# Clone the repository
git clone <repository-url>
cd wamac-task-novapay

# Start everything with Docker Compose
docker-compose up -d

# Verify it's running
curl http://localhost:3000/health
# Response: {"status":"ok"}
```

Docker Compose starts:
- PostgreSQL 15 database on port 5432
- NovaPay API on port 3000
- Automatic schema initialization
- Sample test accounts seeded

**Default Admin Credentials:**
- Email: `admin@novapay.com`
- Password: `admin123`

---

## Manual Setup

```bash
# Install dependencies
npm install

# Copy environment file
cp .env.example .env
# Edit .env with your database credentials

# Create database
psql -U postgres -c "CREATE DATABASE novapay;"

# Run schema
psql -U postgres -d novapay -f schema.sql

# Seed test data (optional)
node seed.js test-transfer
node seed.js users 5

# Start server
npm start
```

---

## API Summary with Examples

### Authentication

#### Register User
```bash
curl -X POST http://localhost:3000/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"user@example.com","password":"password123","role":"user"}'
```
**Response:**
```json
{
  "user": {"id":"uuid","email":"user@example.com","role":"user"},
  "token":"eyJhbGciOiJIUzI1NiJ9..."
}
```

#### Login
```bash
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@novapay.com","password":"admin123"}'
```
**Response:**
```json
{
  "user": {"id":"uuid","email":"admin@novapay.com","role":"admin"},
  "token":"eyJhbGciOiJIUzI1NiJ9..."
}
```

#### Generate OTP
```bash
curl -X POST http://localhost:3000/auth/otp/generate \
  -H "Content-Type: application/json" \
  -d '{"userId":"user-uuid"}'
```
**Response:**
```json
{"message":"OTP sent successfully","otp":"123456","expiresIn":300}
```

#### Verify OTP
```bash
curl -X POST http://localhost:3000/auth/otp/verify \
  -H "Content-Type: application/json" \
  -d '{"userId":"user-uuid","otp":"123456"}'
```
**Response:**
```json
{"message":"OTP verified successfully","verified":true}
```

---

### Accounts

#### Create Account
```bash
curl -X POST http://localhost:3000/accounts \
  -H "Content-Type: application/json" \
  -d '{"accountNumber":"ACC001","accountType":"checking","currency":"USD"}'
```
**Response:**
```json
{
  "id":"uuid",
  "account_number":"ACC001",
  "account_type":"checking",
  "balance":"0.0000",
  "currency":"USD",
  "status":"active"
}
```

#### Get Balance
```bash
curl http://localhost:3000/accounts/{accountId}/balance
```
**Response:**
```json
{"accountId":"uuid","balance":1000.00}
```

#### Get Statement
```bash
curl "http://localhost:3000/accounts/{accountId}/statement?limit=50"
```
**Response:**
```json
{
  "accountId":"uuid",
  "accountNumber":"ACC001",
  "currentBalance":1000.00,
  "entries":[
    {"id":"uuid","entryType":"credit","amount":500.00,"description":"Deposit"},
    {"id":"uuid","entryType":"debit","amount":200.00,"description":"Withdrawal"}
  ]
}
```

---

### Transactions

#### Transfer Funds
```bash
curl -X POST http://localhost:3000/transactions/transfer \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer {token}" \
  -H "Idempotency-Key: unique-key-123" \
  -d '{
    "fromAccountId":"uuid-sender",
    "toAccountId":"uuid-receiver",
    "amount":100.00,
    "description":"Payment for services"
  }'
```
**Response:**
```json
{
  "transactionId":"uuid",
  "fromAccountId":"uuid-sender",
  "toAccountId":"uuid-receiver",
  "amount":100.00,
  "status":"pending",
  "message":"Transfer queued for processing"
}
```

#### Deposit Funds
```bash
curl -X POST http://localhost:3000/transactions/deposit \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer {token}" \
  -d '{"accountId":"uuid","amount":500.00}'
```
**Response:**
```json
{
  "transactionId":"uuid",
  "accountId":"uuid",
  "amount":500.00,
  "status":"pending",
  "message":"Deposit queued for processing"
}
```

#### Withdraw Funds
```bash
curl -X POST http://localhost:3000/transactions/withdraw \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer {token}" \
  -d '{"accountId":"uuid","amount":50.00}'
```
**Response:**
```json
{
  "transactionId":"uuid",
  "accountId":"uuid",
  "amount":50.00,
  "status":"pending",
  "message":"Withdrawal queued for processing"
}
```

#### Get Transaction Status
```bash
curl http://localhost:3000/transactions/{transactionId}
```
**Response:**
```json
{
  "transactionId":"uuid",
  "accountId":"uuid",
  "amount":100.00,
  "type":"transfer",
  "status":"completed",
  "ledgerEntries":[...]
}
```

#### Reverse Transaction
```bash
curl -X POST http://localhost:3000/transactions/{transactionId}/reverse \
  -H "Content-Type: application/json" \
  -d '{"reason":"Customer dispute"}'
```
**Response:**
```json
{
  "transactionId":"uuid",
  "status":"reversed",
  "reason":"Customer dispute",
  "message":"Transaction reversed successfully"
}
```

---

### Foreign Exchange

#### Lock FX Rate
```bash
curl -X POST http://localhost:3000/fx/lock-rate \
  -H "Content-Type: application/json" \
  -d '{
    "fromCurrency":"USD",
    "toCurrency":"EUR",
    "rate":0.92,
    "amount":1000.00
  }'
```
**Response:**
```json
{
  "id":"uuid",
  "fromCurrency":"USD",
  "toCurrency":"EUR",
  "rate":0.92,
  "amount":1000.00,
  "expiresAt":"2024-01-01T00:01:00Z",
  "message":"Rate locked for 60 seconds"
}
```

#### Get Lock Status
```bash
curl http://localhost:3000/fx/lock/{lockId}
```
**Response:**
```json
{
  "id":"uuid",
  "fromCurrency":"USD",
  "toCurrency":"EUR",
  "rate":0.92,
  "status":"active",
  "isValid":true,
  "expiresAt":"2024-01-01T00:01:00Z"
}
```

#### International Transfer
```bash
curl -X POST http://localhost:3000/fx/international \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer {token}" \
  -d '{
    "fromAccountId":"uuid-sender",
    "toAccountId":"uuid-receiver",
    "lockId":"uuid-lock",
    "amount":100.00
  }'
```
**Response:**
```json
{
  "transactionId":"uuid",
  "status":"pending",
  "fxLock":{
    "id":"uuid",
    "rate":0.92,
    "originalAmount":100.00,
    "convertedAmount":92.00
  }
}
```

---

### Loans

#### Apply for Loan
```bash
curl -X POST http://localhost:3000/loans/apply \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer {token}" \
  -d '{
    "accountId":"uuid",
    "amount":5000.00,
    "termMonths":12,
    "purpose":"personal"
  }'
```
**Response:**
```json
{
  "id":"uuid",
  "accountId":"uuid",
  "amount":5000.00,
  "interestRate":5.00,
  "termMonths":12,
  "purpose":"personal",
  "status":"pending"
}
```

#### Get Loan Details
```bash
curl http://localhost:3000/loans/{loanId}
```
**Response:**
```json
{
  "id":"uuid",
  "accountId":"uuid",
  "amount":5000.00,
  "interestRate":5.00,
  "termMonths":12,
  "status":"active"
}
```

#### Repay Loan
```bash
curl -X POST http://localhost:3000/loans/{loanId}/repay \
  -H "Content-Type: application/json" \
  -d '{"accountId":"uuid","amount":500.00}'
```
**Response:**
```json
{
  "message":"Payment received",
  "status":"partial_payment",
  "amountPaid":500.00,
  "remainingAmount":4750.00
}
```

---

### Payroll

#### Upload Payroll
```bash
curl -X POST http://localhost:3000/payroll/upload \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer {token}" \
  -d '{
    "employerId":"uuid",
    "csvContent":"aW1wbG95ZWVfaWQsdXNiZXJfYWNjb3VudF9pZCxhbW91bnQK...",
    "fileName":"january_payroll.csv"
  }'
```
**Response:**
```json
{
  "jobId":"uuid",
  "status":"pending",
  "totalAmount":50000.00,
  "employeeCount":50,
  "message":"Payroll uploaded. Processing started."
}
```

#### Get Payroll Status
```bash
curl http://localhost:3000/payroll/{jobId}/status
```
**Response:**
```json
{
  "jobId":"uuid",
  "status":"completed",
  "summary":{
    "total":50,
    "completed":48,
    "failed":2
  }
}
```

#### Get Payroll Report
```bash
curl http://localhost:3000/payroll/{jobId}/report
```
**Response:**
```json
{
  "jobId":"uuid",
  "status":"completed",
  "totalAmount":50000.00,
  "employeeCount":50,
  "employees":[
    {"employeeId":"EMP001","amount":1000.00,"status":"completed"},
    {"employeeId":"EMP002","amount":1000.00,"status":"failed"}
  ]
}
```

---

### Admin

#### Freeze Account
```bash
curl -X POST http://localhost:3000/admin/accounts/{accountId}/freeze \
  -H "Authorization: Bearer {admin-token}"
```
**Response:**
```json
{"message":"Account frozen successfully","accountId":"uuid","status":"frozen"}
```

#### Unfreeze Account
```bash
curl -X POST http://localhost:3000/admin/accounts/{accountId}/unfreeze \
  -H "Authorization: Bearer {admin-token}"
```
**Response:**
```json
{"message":"Account unfrozen successfully","accountId":"uuid","status":"active"}
```

#### Get Fraud Queue
```bash
curl http://localhost:3000/admin/fraud/queue \
  -H "Authorization: Bearer {admin-token}"
```
**Response:**
```json
{
  "count":3,
  "transactions":[
    {"id":"uuid","amount":15000.00,"decision":"HOLD","reason":"Large transaction","status":"pending"}
  ]
}
```

#### Approve Fraud Hold
```bash
curl -X POST http://localhost:3000/admin/fraud/{fraudId}/approve \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer {admin-token}" \
  -d '{"notes":"Verified with customer"}'
```
**Response:**
```json
{"message":"Transaction approved","status":"approved","transactionId":"uuid"}
```

#### Reject Fraud Hold
```bash
curl -X POST http://localhost:3000/admin/fraud/{fraudId}/reject \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer {admin-token}" \
  -d '{"reason":"Confirmed fraudulent"}'
```
**Response:**
```json
{"message":"Transaction rejected","status":"rejected","transactionId":"uuid"}
```

#### Suspicious Activity Report
```bash
curl "http://localhost:3000/admin/reports/suspicious-activity?startDate=2024-01-01&endDate=2024-01-31" \
  -H "Authorization: Bearer {admin-token}"
```
**Response:**
```json
{
  "count":5,
  "data":[
    {"accountId":"uuid","accountNumber":"ACC001","flagCount":3,"transactionCount":150}
  ]
}
```

---

### Webhooks

#### Create Webhook
```bash
curl -X POST http://localhost:3000/webhooks \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer {token}" \
  -d '{
    "url":"https://your-app.com/webhook",
    "events":["transaction.completed","transaction.failed"]
  }'
```
**Response:**
```json
{
  "id":"uuid",
  "url":"https://your-app.com/webhook",
  "events":["transaction.completed","transaction.failed"],
  "isActive":true
}
```

---

### Health & Monitoring

#### Health Check
```bash
curl http://localhost:3000/health
```
**Response:**
```json
{"status":"ok"}
```

#### Metrics
```bash
curl http://localhost:3000/metrics
```
**Response:**
```json
{
  "uptime":3600,
  "memory":{"heapUsed":50000000,"heapTotal":100000000},
  "timestamp":"2024-01-01T00:00:00Z"
}
```

---

## Idempotency Strategy

### Key Format
- **Format:** Custom string, max 100 characters
- **Header:** `Idempotency-Key`
- **Examples:**
  - `transfer-12345-abc`
  - `deposit-2024-01-01-user123`

### Key Scope
- **Scope:** Per-endpoint (not global)
- Each endpoint maintains its own idempotency namespace
- Same key with different payload = conflict

### Key Expiry
- **Duration:** 24 hours
- Automatic cleanup via `expires_at` column
- Expired keys can be reused

### All 6 Idempotency Scenarios

| Scenario | Description | Behavior |
|----------|-------------|----------|
| **A** | First request to new key | ✅ Process normally, store response |
| **B** | Retry with same key and same payload | ✅ Return cached response (200) |
| **C** | Retry with same key but different payload | ❌ Reject with conflict (409) |
| **D** | Request with expired key | ✅ Process as new request |
| **E** | In-flight request (same key, still processing) | ⚠️ Return "in progress" (409) |
| **F** | Request without idempotency key | ✅ Process normally (no caching) |

### Implementation
```javascript
// idempotency_keys table
{
  key: VARCHAR(100) PRIMARY KEY,
  payload: JSONB,           // Sorted/normalized payload
  response_status: VARCHAR(20),
  response_body: JSONB,
  created_at: TIMESTAMP,
  expires_at: TIMESTAMP    // 24 hours from creation
}
```

---

## Double-Entry Invariant

### What It Is
Every financial transaction must create balanced entries where:
- **Debits** = **Credits** (for the same transaction)
- **Formula:** `SUM(CASE WHEN entry_type='CREDIT' THEN amount ELSE -amount END) = 0`

### Example: $100 Transfer
```
Transaction TX001:
  Account A (Sender):
    DEBIT  $100.00  (money going out)
    
  Account B (Receiver):
    CREDIT $100.00  (money coming in)
    
Net: $100 - $100 = $0 ✓
```

### How You Enforce It

1. **Atomic Ledger Creation:** Both entries created in single transaction
```javascript
await client.query('BEGIN');
await createLedgerEntry(client, { entryType: 'debit', ... });
await createLedgerEntry(client, { entryType: 'credit', ... });
await client.query('COMMIT');
```

2. **Balance Tracking:** Each entry records balance_before and balance_after
```sql
INSERT INTO ledger_entries (
  transaction_id, account_id, entry_type, amount,
  balance_before, balance_after
) VALUES (...)
```

### How You Verify It
```javascript
async function verifyDoubleEntryInvariant(transactionId) {
  const result = await pool.query(`
    SELECT SUM(
      CASE WHEN entry_type = 'CREDIT' THEN amount 
           ELSE -amount END
    ) as net
    FROM ledger_entries WHERE transaction_id = $1
  `, [transactionId]);
  
  const net = parseFloat(result.rows[0].net) || 0;
  if (Math.abs(net) > 0.0001) {
    throw new Error(`Invariant violated: net = ${net}`);
  }
}
```

### Reconciliation
```javascript
const result = await reconcileAccount(accountId);
// { cachedBalance, ledgerBalance, variance, isReconciled }
```

---

## Atomicity Strategy

### What It Is
Transactions must be **all-or-nothing**: either fully completed or fully rolled back.

### Crash-After-Debit-Before-Credit Recovery

When a transfer is interrupted between debit and credit:

1. **Prevention:** Both operations in single database transaction
```javascript
await client.query('BEGIN');
await debitAccount(client, fromAccountId, amount);  // Step 1
await creditAccount(client, toAccountId, amount);   // Step 2
await client.query('COMMIT');
```

2. **Async Processing:** Queue-based to handle high concurrency
```javascript
// Request immediately creates pending transaction
// Actual processing happens asynchronously
transferQueue.push({ fromAccountId, toAccountId, amount });
```

3. **Failure Recovery:** `incomplete_transactions` table tracks partial operations
```sql
CREATE TABLE incomplete_transactions (
  id UUID PRIMARY KEY,
  transaction_id UUID,
  step VARCHAR(20),      -- 'debit_sent', 'credit_pending'
  created_at TIMESTAMP
);
```

4. **Startup Recovery:** On server restart, complete any incomplete transactions
```javascript
// On startup
const incomplete = await pool.query(
  "SELECT * FROM incomplete_transactions WHERE step != 'completed'"
);
for (const tx of incomplete.rows) {
  await completePendingStep(tx);
}
```

### Concurrency Control
- **Row-level locking:** `SELECT ... FOR UPDATE` prevents race conditions
- **Balance check atomic:** Balance check and update are in same transaction
- **Async queue:** Processes transfers sequentially to prevent double-spend

---

## FX Rate Locking

### Why 60 Seconds?
- **Market volatility:** FX rates change rapidly; 60s balances speed vs. accuracy
- **User experience:** Sufficient time for user to complete international transfer flow
- **Fraud prevention:** Prevents rate manipulation by locking in a specific rate
- **Business rule:** Industry standard for retail FX operations

### What Happens on Expiry?

1. **Lock Status Changes:** Lock transitions from `active` to `expired`
```sql
UPDATE fx_locks SET status = 'expired' 
WHERE expires_at < CURRENT_TIMESTAMP;
```

2. **Validation Fails:** International transfers check lock validity
```javascript
if (new Date(lock.expires_at) < new Date()) {
  throw { error: 'FX lock has expired' };
}
```

3. **User Must Re-lock:** New lock with current rate required
```bash
# User must call /fx/lock-rate again
POST /fx/lock-rate { fromCurrency, toCurrency, rate, amount }
```

### Lock Lifecycle
```
[LOCK CREATED] → [ACTIVE - 60s window] → [EXPIRED or USED]
     ↓                    ↓                      ↓
  rate stored        can be used           cannot be used
```

---

## Fraud Engine

### Decision: Fail-Closed (Default to REVIEW/HOLD)

**Justification:**
1. **Financial risk asymmetry:** False positives (review delay) cost time; false negatives (fraud loss) cost money
2. **Regulatory compliance:** Fintechs must demonstrate fraud prevention controls
3. **Customer protection:** Better to delay legitimate transaction than lose funds
4. **Manual review capacity:** Review queue is manageable; losses are not

### The 5 Fraud Rules

| Rule | Trigger Condition | Action | Rationale |
|------|-------------------|--------|-----------|
| **1. Velocity** | >5 transactions in 60s | BLOCK | Bot/automated attack pattern |
| **2. Large Transaction** | Amount >$10,000 | OTP_REQUIRED | High-value target for fraud |
| **3. New Device + Large** | New device + amount >$500 | REVIEW | Device fingerprint mismatch |
| **4. Unusual Hour** | 2am-5am local time + >$200 | REVIEW | Outside normal patterns |
| **5. Recipient Velocity** | >20 different senders to same recipient in 1hr | BLOCK | Money mule pattern |

### Implementation
```javascript
async function evaluateTransaction(tx) {
  const rules = [
    checkVelocity(tx),
    checkLargeTransaction(tx),
    checkNewDevice(tx),
    checkUnusualHour(tx),
    checkRecipientVelocity(tx)
  ];
  
  const results = await Promise.all(rules);
  const decision = results
    .filter(r => r.action !== null)
    .sort((a, b) => PRIORITY[a.action] - PRIORITY[b.action])[0];
  
  return decision || { action: 'APPROVED' };
}
```

### Fail-Closed Behavior
```javascript
// If ANY rule throws an error, default to REVIEW (fail-closed)
try {
  const result = await evaluateTransaction(tx);
} catch (error) {
  return { action: 'REVIEW', reason: 'Engine error - safe default' };
}
```

---

## Outbox Pattern

### What It Is
Instead of sending events directly (which can fail or be lost), we write them to an `outbox_events` table in the same transaction as the business operation.

### Transaction Boundary Explained

```
WITHOUT Outbox (Can Lose Events):
┌─────────────────┐
│ 1. Update DB   │ ──→ SUCCESS
│ 2. Send Event  │ ──→ FAILS → Event lost, DB inconsistent!
└─────────────────┘

WITH Outbox (Guaranteed Delivery):
┌─────────────────────────────────┐
│ 1. BEGIN TRANSACTION            │
│ 2. Update DB                    │ ──→ SUCCESS
│ 3. Write to outbox_events       │ ──→ Same transaction
│ 4. COMMIT                       │
└─────────────────────────────────┘
        │
        ▼ Polling worker reads outbox_events
        │ 5. Send event to external system
        │ 6. Mark event as processed
```

### Multi-Instance Handling

```javascript
// outbox.worker.js - Safe for multiple instances

async function processOutbox() {
  const events = await pool.query(`
    SELECT * FROM outbox_events 
    WHERE status = 'pending' 
    AND retry_count < max_retries
    ORDER BY created_at ASC
    LIMIT 10
    FOR UPDATE SKIP LOCKED  -- Key for multi-instance!
  `);
  
  for (const event of events.rows) {
    try {
      await sendEvent(event);
      await markProcessed(event.id);
    } catch (error) {
      await incrementRetry(event.id, error.message);
    }
  }
}

// Run every second
setInterval(processOutbox, 1000);
```

### Key Features
- **`FOR UPDATE SKIP LOCKED`:** Multiple workers can run without conflicts
- **Retry logic:** Failed events retry up to `max_retries` times
- **Idempotent delivery:** External systems handle duplicate events
- **At-least-once delivery:** Events may be delivered multiple times but never lost

---

## Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `PORT` | Yes | 3000 | Server port |
| `DB_HOST` | Yes | localhost | PostgreSQL host |
| `DB_PORT` | Yes | 5432 | PostgreSQL port |
| `DB_NAME` | Yes | novapay | Database name |
| `DB_USER` | Yes | postgres | Database user |
| `DB_PASSWORD` | Yes | - | Database password |
| `JWT_SECRET` | Yes | - | JWT signing secret (min 32 chars) |
| `JWT_EXPIRES_IN` | No | 24h | JWT token expiration |

### Optional Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `OTP_EXPIRY_SECONDS` | 300 | OTP code validity |
| `FX_LOCK_EXPIRY_SECONDS` | 60 | FX rate lock duration |
| `IDEMPOTENCY_EXPIRY_HOURS` | 24 | Idempotency key TTL |
| `OUTBOX_POLL_INTERVAL_MS` | 1000 | Outbox worker poll rate |
| `FRAUD_VELOCITY_THRESHOLD` | 5 | Max tx per window |

---

## Tradeoffs Made

### 1. No Redis (Memory vs. Persistence)
**Chosen:** PostgreSQL for idempotency keys and caching  
**Rationale:** Simpler operations; data survives restarts  
**Would add for 10x traffic:** Redis for sub-millisecond operations

### 2. Polling Outbox (1s delay vs. Real-time)
**Chosen:** Database polling every 1 second  
**Rationale:** Simple setup; acceptable delay for most use cases  
**Would add for production:** Apache Kafka or AWS SQS for real-time

### 3. Single Database (No Distributed Transactions)
**Chosen:** All operations on single PostgreSQL instance  
**Rationale:** Simpler consistency; ACID guarantees  
**Would add for microservices:** Saga pattern with compensating transactions

### 4. Simple In-Memory Queue (vs. BullMQ)
**Chosen:** JavaScript array-based queue with setInterval  
**Rationale:** Zero infrastructure; sufficient for single-server  
**Would add for production:** BullMQ with Redis for job persistence and retry logic

### 5. In-Memory OTP Store (vs. Redis)
**Chosen:** JavaScript Map for OTP storage  
**Rationale:** Simpler; OTPs are short-lived (5 min)  
**Would add for production:** Redis with TTL for multi-instance support

### 6. Synchronous Fraud Engine
**Chosen:** All 5 rules run synchronously, blocks transaction  
**Rationale:** Simpler; <200ms acceptable for real-time  
**Would add for high-volume:** Async evaluation with pre-authz hold

---

## Production Readiness

### What Would Be Added

#### 1. Distributed Tracing
- **Add:** OpenTelemetry with correlation IDs
- **Why:** Trace requests across services, debug latency issues

#### 2. Circuit Breakers
- **Add:** Resilience4j or opossum for FX provider calls
- **Why:** Prevent cascade failures when external services fail

#### 3. Database Read Replicas
- **Add:** PgBouncer + read replicas for reporting queries
- **Why:** Separate read/write workloads; better performance

#### 4. Backup & Recovery
- **Add:** Automated pg_dump + point-in-time recovery
- **Why:** Data protection; regulatory compliance

#### 5. Immutable Audit Logs
- **Add:** Append-only audit_logs table + write-once storage
- **Why:** Regulatory requirements; forensic analysis

#### 6. Encryption
- **Add:** TLS 1.3 in transit; pgcrypto at rest
- **Why:** Protect sensitive financial data

#### 7. Multi-Region Deployment
- **Add:** Active-active setup in multiple regions
- **Why:** Disaster recovery; lower latency globally

#### 8. CI/CD Pipeline
- **Add:** GitHub Actions with automated testing, security scans
- **Why:** Faster, safer deployments

#### 9. Feature Flags
- **Add:** LaunchDarkly or Unleash
- **Why:** Safe rollouts, A/B testing

#### 10. Monitoring & Alerting
- **Add:** Prometheus + Grafana + PagerDuty
- **Why:** Proactive issue detection; on-call escalation

---

## Architecture

```
src/
├── app.js              # Express app setup
├── db.js               # PostgreSQL connection pool
├── server.js           # Server entry point
├── modules/
│   ├── accounts/       # Account CRUD + statement
│   ├── transactions/   # Transfer, deposit, withdraw, reverse, ledger
│   ├── fx/            # FX lock system + international transfers
│   ├── auth/           # Authentication + OTP
│   ├── fraud/          # Real-time fraud detection (5 rules)
│   ├── idempotency/    # Request deduplication
│   ├── loans/          # Loan management
│   ├── payroll/        # Payroll processing
│   ├── admin/          # Admin operations + fraud queue
│   ├── webhooks/       # Webhook management
│   ├── outbox/         # Event outbox + worker
│   └── rate-limiter/   # API rate limiting
```

---

## License

MIT
