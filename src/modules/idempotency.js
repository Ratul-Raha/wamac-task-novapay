const { pool } = require('../db');

const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';
const IDEMPOTENCY_KEY_EXPIRY_HOURS = 24;

async function getIdempotencyResponse(key) {
  const result = await pool.query(
    'SELECT * FROM idempotency_keys WHERE key = $1',
    [key]
  );
  return result.rows[0];
}

async function storeIdempotencyKey(key, payload, status, responseBody, expiresAt) {
  const result = await pool.query(
    `INSERT INTO idempotency_keys (key, payload, response_status, response_body, expires_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (key) DO UPDATE SET
       payload = EXCLUDED.payload,
       response_status = EXCLUDED.response_status,
       response_body = EXCLUDED.response_body,
       expires_at = EXCLUDED.expires_at
     RETURNING *`,
    [key, JSON.stringify(payload), status, JSON.stringify(responseBody), expiresAt]
  );
  return result.rows[0];
}

async function updateIdempotencyKey(key, status, responseBody) {
  const result = await pool.query(
    `UPDATE idempotency_keys 
     SET response_status = $1, response_body = $2, expires_at = expires_at
     WHERE key = $3
     RETURNING *`,
    [status, JSON.stringify(responseBody), key]
  );
  return result.rows[0];
}

function getIdempotencyKey(req) {
  return req.headers[IDEMPOTENCY_KEY_HEADER.toLowerCase()];
}

function isSamePayload(stored, current) {
  if (!stored || !current) return false;
  const storedObj = typeof stored === 'string' ? JSON.parse(stored) : stored;
  const currentObj = typeof current === 'string' ? JSON.parse(current) : current;
  
  const sortedStored = JSON.stringify(sortObjectKeys(storedObj));
  const sortedCurrent = JSON.stringify(sortObjectKeys(currentObj));
  return sortedStored === sortedCurrent;
}

function sortObjectKeys(obj) {
  if (Array.isArray(obj)) {
    return obj.map(sortObjectKeys);
  }
  if (obj !== null && typeof obj === 'object') {
    return Object.keys(obj).sort().reduce((result, key) => {
      result[key] = sortObjectKeys(obj[key]);
      return result;
    }, {});
  }
  return obj;
}

function parseResponseBody(body) {
  if (!body) return {};
  return typeof body === 'string' ? JSON.parse(body) : body;
}

function calculateExpiry() {
  const date = new Date();
  date.setHours(date.getHours() + IDEMPOTENCY_KEY_EXPIRY_HOURS);
  return date;
}

function createIdempotencyMiddleware() {
  return async (req, res, next) => {
    const key = getIdempotencyKey(req);

    if (!key) {
      return next();
    }

    if (key.length > 100) {
      return res.status(400).json({ error: 'Idempotency key too long (max 100 chars)' });
    }

    try {
      const expiresAt = calculateExpiry();
      const payload = req.body;
      
      const existing = await getIdempotencyResponse(key);
      
      if (existing) {
        if (existing.expires_at < new Date()) {
          await pool.query('DELETE FROM idempotency_keys WHERE key = $1', [key]);
        } else if (existing.response_status === 'processing') {
          return res.status(409).json({
            error: 'Transaction is being processed. Please check your balance before retrying.'
          });
        } else if (existing.response_status === 'completed') {
          const storedPayload = existing.payload ? parseResponseBody(existing.payload) : null;
          if (!isSamePayload(storedPayload, payload)) {
            return res.status(409).json({
              error: 'Idempotency key already exists with different payload'
            });
          }
          const cachedBody = parseResponseBody(existing.response_body);
          return res.status(201).json(cachedBody);
        } else if (existing.response_status === 'failed') {
          await pool.query('DELETE FROM idempotency_keys WHERE key = $1', [key]);
        }
      }

      await storeIdempotencyKey(key, payload, 'processing', {}, expiresAt);

      const originalSend = res.send;
      res.send = function (body) {
        const status = res.statusCode;
        const parsedBody = parseResponseBody(body);
        if (status >= 200 && status < 300) {
          updateIdempotencyKey(key, 'completed', parsedBody);
        } else {
          updateIdempotencyKey(key, 'failed', parsedBody);
        }
        return originalSend.call(this, body);
      };

      next();
    } catch (err) {
      console.error('Idempotency error:', err);
      next();
    }
  };
}

module.exports = {
  createIdempotencyMiddleware,
  getIdempotencyKey,
  IDEMPOTENCY_KEY_HEADER
};
