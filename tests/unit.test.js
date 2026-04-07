const request = require('supertest');

describe('Unit Tests - No DB Required', () => {
  describe('Fraud Detection Logic', () => {
    const { 
      checkLargeTransaction, 
      DECISION,
      LARGE_TRANSACTION_THRESHOLD 
    } = require('../src/modules/fraud/fraud.middleware');

    describe('checkLargeTransaction', () => {
      it('returns REVIEW for large transaction without OTP', async () => {
        const result = await checkLargeTransaction(15000, false);
        expect(result.decision).toBe(DECISION.REVIEW);
        expect(result.reason).toContain('Large transaction');
      });

      it('returns null for large transaction WITH OTP', async () => {
        const result = await checkLargeTransaction(15000, true);
        expect(result).toBeNull();
      });

      it('returns null for small transaction', async () => {
        const result = await checkLargeTransaction(5000, false);
        expect(result).toBeNull();
      });

      it('returns null for exact threshold', async () => {
        const result = await checkLargeTransaction(10000, false);
        expect(result).toBeNull();
      });
    });
  });

  describe('FX Model Logic', () => {
    const { isLockValid } = require('../src/modules/fx/fx.model');

    describe('isLockValid', () => {
      it('returns false for null lock', () => {
        const result = isLockValid(null);
        expect(result.valid).toBe(false);
        expect(result.reason).toBe('Lock not found');
      });

      it('returns false for expired lock', () => {
        const lock = {
          id: '123',
          status: 'active',
          expires_at: new Date(Date.now() - 1000)
        };
        const result = isLockValid(lock);
        expect(result.valid).toBe(false);
        expect(result.reason).toBe('Lock has expired');
      });

      it('returns false for used lock', () => {
        const lock = {
          id: '123',
          status: 'used',
          expires_at: new Date(Date.now() + 10000)
        };
        const result = isLockValid(lock);
        expect(result.valid).toBe(false);
        expect(result.reason).toBe('Lock is used');
      });

      it('returns true for active non-expired lock', () => {
        const lock = {
          id: '123',
          status: 'active',
          expires_at: new Date(Date.now() + 10000)
        };
        const result = isLockValid(lock);
        expect(result.valid).toBe(true);
      });
    });
  });

  describe('Validation Functions', () => {
    const { validateAccountData } = require('../src/modules/accounts/account.model');

    describe('validateAccountData', () => {
      it('returns error for missing accountNumber', () => {
        const errors = validateAccountData({ accountType: 'checking' });
        expect(errors).toContain('accountNumber is required');
      });

      it('returns error for invalid accountType', () => {
        const errors = validateAccountData({ accountNumber: 'ACC001', accountType: 'invalid' });
        expect(errors.some(e => e.includes('accountType'))).toBe(true);
      });

      it('returns error for invalid currency', () => {
        const errors = validateAccountData({ 
          accountNumber: 'ACC001', 
          accountType: 'checking',
          currency: 'INVALID'
        });
        expect(errors.some(e => e.includes('currency'))).toBe(true);
      });

      it('returns empty array for valid data', () => {
        const errors = validateAccountData({ 
          accountNumber: 'ACC001', 
          accountType: 'checking',
          currency: 'USD'
        });
        expect(errors).toHaveLength(0);
      });
    });
  });
});

describe('API Integration Tests', () => {
  let app;

  beforeAll(() => {
    jest.resetModules();
    app = require('../src/app');
  });

  describe('Health Check', () => {
    it('GET /health returns ok', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'ok' });
    });
  });
});
