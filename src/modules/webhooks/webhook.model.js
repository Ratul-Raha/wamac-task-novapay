const { pool } = require('../../db');
const crypto = require('crypto');

async function createWebhook(data) {
  const { url, events, secret } = data;
  
  const webhookSecret = secret || crypto.randomBytes(32).toString('hex');

  const result = await pool.query(
    `INSERT INTO webhooks (url, events, secret, is_active)
     VALUES ($1, $2, $3, true)
     RETURNING *`,
    [url, events, webhookSecret]
  );

  return result.rows[0];
}

async function getWebhooks() {
  const result = await pool.query(
    'SELECT * FROM webhooks WHERE is_active = true'
  );
  return result.rows;
}

async function getWebhooksByEvent(event) {
  const result = await pool.query(
    'SELECT * FROM webhooks WHERE is_active = true AND $1 = ANY(events)',
    [event]
  );
  return result.rows;
}

async function deleteWebhook(id) {
  await pool.query('DELETE FROM webhooks WHERE id = $1', [id]);
}

function generateSignature(payload, secret) {
  return crypto
    .createHmac('sha256', secret)
    .update(JSON.stringify(payload))
    .digest('hex');
}

async function triggerWebhook(webhook, event, data) {
  const payload = {
    event,
    timestamp: new Date().toISOString(),
    data
  };
  
  const signature = generateSignature(payload, webhook.secret);

  try {
    const response = await fetch(webhook.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Signature': signature,
        'X-Webhook-Event': event
      },
      body: JSON.stringify(payload)
    });
    
    return { success: response.ok, status: response.status };
  } catch (err) {
    console.error('Webhook trigger error:', err.message);
    return { success: false, error: err.message };
  }
}

async function triggerEvent(event, data) {
  const webhooks = await getWebhooksByEvent(event);
  
  const results = await Promise.all(
    webhooks.map(webhook => triggerWebhook(webhook, event, data))
  );
  
  return results;
}

module.exports = {
  createWebhook,
  getWebhooks,
  getWebhooksByEvent,
  deleteWebhook,
  generateSignature,
  triggerWebhook,
  triggerEvent
};
