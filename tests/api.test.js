const request = require('supertest');
const app = require('../src/app');

describe('Health Check', () => {
  it('GET /health returns ok', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});

describe('Accounts API', () => {
  let accountId;
  const uniqueNum = Date.now();

  it('POST /accounts creates account', async () => {
    const res = await request(app)
      .post('/accounts')
      .send({ accountNumber: `TEST${uniqueNum}`, accountType: 'checking', currency: 'USD' });
    
    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
    expect(res.body.account_number).toBe(`TEST${uniqueNum}`);
    accountId = res.body.id;
  });

  it('POST /accounts validates input', async () => {
    const res = await request(app)
      .post('/accounts')
      .send({ accountNumber: 'TEST002' });
    
    expect(res.status).toBe(400);
    expect(res.body.errors).toBeDefined();
  });

  it('GET /accounts/:id/balance returns balance', async () => {
    const res = await request(app).get(`/accounts/${accountId}/balance`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('balance');
  });

  it('GET /accounts/:id/balance returns 404 for invalid id', async () => {
    const res = await request(app).get('/accounts/00000000-0000-0000-0000-000000000000/balance');
    expect(res.status).toBe(404);
  });
});

describe('FX Locks API', () => {
  let lockId;

  it('POST /fx/lock-rate creates lock', async () => {
    const res = await request(app)
      .post('/fx/lock-rate')
      .send({ fromCurrency: 'USD', toCurrency: 'EUR', rate: 0.92, amount: 1000 });
    
    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('id');
    expect(res.body.rate).toBe(0.92);
    lockId = res.body.id;
  });

  it('POST /fx/lock-rate validates input', async () => {
    const res = await request(app)
      .post('/fx/lock-rate')
      .send({ fromCurrency: 'INVALID', rate: 0.92, amount: 1000 });
    
    expect(res.status).toBe(400);
  });

  it('GET /fx/lock/:id returns lock', async () => {
    const res = await request(app).get(`/fx/lock/${lockId}`);
    expect(res.status).toBe(200);
    expect(res.body.isValid).toBe(true);
  });

  it('GET /fx/lock/:id returns 404 for invalid id', async () => {
    const res = await request(app).get('/fx/lock/00000000-0000-0000-0000-000000000000');
    expect(res.status).toBe(404);
  });
});

describe('Idempotency', () => {
  it('returns same response for duplicate key', async () => {
    const now = Date.now();
    const key = `idem-same-${now}`;
    const accountNum = `IDEM${now}`;

    const res1 = await request(app)
      .post('/accounts')
      .set('Idempotency-Key', key)
      .send({ accountNumber: accountNum, accountType: 'checking' });

    await new Promise(r => setTimeout(r, 500));

    const res2 = await request(app)
      .post('/accounts')
      .set('Idempotency-Key', key)
      .send({ accountNumber: accountNum, accountType: 'checking' });
    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);
  });

  it('returns 409 for different payload with same key', async () => {
    const now = Date.now();
    const key = `idem-diff-${now}`;
    const res1 = await request(app)
      .post('/accounts')
      .set('Idempotency-Key', key)
      .send({ accountNumber: `IDEM${now}A`, accountType: 'checking' });

    const res2 = await request(app)
      .post('/accounts')
      .set('Idempotency-Key', key)
      .send({ accountNumber: `IDEM${now}B`, accountType: 'checking' });

    expect(res1.status).toBe(201);
    expect(res2.status).toBe(409);
  });
});
