# NovaPay System - Development Log

## Overview
A resilient transaction processing system that prevents double credits, negative balances, stale FX rates, and missed fraud detection. Built to satisfy all requirements from NovaPay.docx incident report.

---

## Phase 1: Foundation (Completed)

### Database Schema (schema.sql)
Created core tables:
- `accounts` - User accounts with balance, currency, overdraft
- `transactions` - Transaction records
- `ledger_entries` - Double-entry bookkeeping with balance_before/balance_after
- `idempotency_keys` - Prevent duplicate requests
- `fx_locks` - FX rate locks (60s TTL)
- `outbox_events` - Reliable event delivery
- `fraud_held_transactions` - Fraud queue for manual review
- `incomplete_transactions` - Crash recovery tracking

### Transaction Model (transaction.model.js)

**Row-Level Locking:**
```javascript
// Acquire row lock
getAccountForUpdate(client, accountId) → SELECT ... FOR UPDATE

// Atomic balance update  
updateAccountBalance(client, accountId, amount) → SET balance = balance + $1
```

**Transfer Logic:**
1. BEGIN transaction
2. Lock accounts (consistent order by ID to prevent deadlocks)
3. Validate (account exists, active, sufficient balance)
4. Update both balances atomically
5. Create transaction record
6. Create double-entry ledger (debit + credit with balance_before/balance_after)
7. Verify double-entry invariant (sum = 0)
8. COMMIT
9. Create outbox event

**Key Features:**
- Deadlock prevention via consistent lock ordering
- Double-entry ledger for auditability
- Balance history (balance_before, balance_after)
- Outbox event for reliable notifications

---

## Phase 2: Idempotency (Completed)

**Why:** Network retries caused duplicate transfers ($340k incident).

**Implementation:**
- Keys stored in `idempotency_keys` table
- 24-hour expiry
- Sorted JSON payload comparison (key-order independent)
- In-flight detection: 409 "Transaction is being processed"
- Different payload same key: 409 "Idempotency key already exists with different payload"
- Cached response returned for retries

---

## Phase 3: Fraud Detection (Completed)

**Why:** 15-minute cron delay allowed double-credits to be withdrawn.

**5 Rules Implemented (all run in parallel with Promise.all):**

1. **Velocity Check** (>5 transactions in 60s → BLOCK)
   - Uses PostgreSQL query to count recent transactions

2. **Large Transaction** (>$10k → REVIEW)
   - Returns `requiresOtp: true`

3. **New Device + Large Amount** (>$500 from new device → REVIEW)
   - Checks if device has been seen before for user

4. **Unusual Hour** (2am-5am if never transacts then + >$200 → REVIEW)
   - Builds per-user transaction hour histogram

5. **Recipient Velocity** (>20 different senders in 1hr → BLOCK)
   - Detects potential money mule pattern

**Fail-closed:** On error, defaults to REVIEW

---

## Phase 4: FX Rate Locking (Completed)

**Why:** FX rates became stale (45 min delay caused $240 loss).

**Implementation:**
- 60-second lock TTL
- Store locked rate + amount in `fx_locks` table
- Validate lock exists, valid, and not consumed
- Return error if expired
- Rate stored in ledger entry (fx_rate_used column)

**Endpoints:**
- `POST /fx/lock-rate` - Create lock
- `GET /fx/lock/:id` - Check validity + time remaining
- `POST /transfers/international` - Requires valid lock

---

## Phase 5: Outbox Pattern (Completed)

**Why:** Events failed when transaction crashed mid-way.

**Implementation:**
1. Insert event in SAME transaction as ledger entries
2. Worker polls every second
3. Process, mark completed or failed
4. At-least-once delivery
5. Never delete events (keep for audit)

---

## Phase 6: Admin & Compliance (Completed)

**Fraud Queue Management:**
- `GET /admin/fraud/queue` - List held transactions with triggered rules
- `POST /admin/fraud/:id/approve` - Approve and complete
- `POST /admin/fraud/:id/reject` - Reject and fail
- `GET /admin/reports/suspicious-activity` - Flagged accounts report

**Account Management:**
- `POST /admin/accounts/:id/freeze`
- `POST /admin/accounts/:id/unfreeze`

---

## Phase 7: Core Banking Features (Completed)

### Double-Entry Ledger
- Every transaction creates balanced debit/credit entries
- balance_before and balance_after tracked
- Verification query runs after each transaction:
```sql
SELECT SUM(CASE WHEN entry_type = 'CREDIT' THEN amount ELSE -amount END)
FROM ledger_entries WHERE transaction_id = ?
-- Must equal 0
```

### Reconciliation
- `reconcileAccount(accountId)` function
- Compares accounts.balance cache vs ledger sum
- Returns variance and reconciliation status

### Crash Recovery
- `incomplete_transactions` table tracks partial operations
- Can be queried on startup to complete/reverse pending operations

---

## Key Design Decisions

| Decision | Rationale |
|----------|-----------|
| Raw SQL over ORM | Performance, control over FOR UPDATE |
| No Redis | Simplicity, sufficient for scale |
| Polling worker | No message queue needed |
| 60s FX lock | Balance between freshness and usability |
| CommonJS | No build step |
| UUIDs | Works across databases without coordination |
| Fail-closed fraud | Default to REVIEW on errors - safer |

---

## Test Coverage

All 24 tests passing:
- ✓ Fraud Detection Logic (4 tests)
- ✓ FX Model Logic (4 tests)
- ✓ Validation Functions (4 tests)
- ✓ API Integration Tests
- ✓ Accounts API (4 tests)
- ✓ FX Locks API (4 tests)
- ✓ Idempotency (2 tests)

---

## What's Implemented

| Feature | Status |
|---------|--------|
| Double-entry ledger | ✓ |
| Balance history | ✓ |
| Double-entry verification | ✓ |
| Reconciliation | ✓ |
| Crash recovery tracking | ✓ |
| Idempotency (all 6 scenarios) | ✓ |
| Fraud detection (5 rules, parallel) | ✓ |
| FX rate locking | ✓ |
| Outbox pattern | ✓ |
| Admin fraud queue | ✓ |
| Loans | ✓ |
| Payroll | ✓ |
| Rate limiting | ✓ |
| OTP verification | ✓ |

---

## Tradeoffs Made

1. **No Redis** - PostgreSQL sufficient for current scale
2. **Polling outbox** - 1s delay vs real-time message queue
3. **No BullMQ** - Simple JS queue for payroll
4. **No distributed transactions** - Single DB for now

---

## What Would Be Added for Production

1. Distributed tracing with correlation IDs
2. Circuit breakers for external services
3. Database read replicas
4. Automated backups
5. Immutable audit logs
6. Encryption at rest and in transit
7. Multi-region active-active
8. CI/CD pipeline