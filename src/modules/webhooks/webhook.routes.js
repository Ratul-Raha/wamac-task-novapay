const express = require('express');
const { authMiddleware, ROLES } = require('../auth/auth.middleware');
const {
  createWebhook,
  getWebhooks,
  deleteWebhook
} = require('./webhook.model');

const router = express.Router();

const VALID_EVENTS = [
  'transaction.completed',
  'transaction.failed',
  'account.created',
  'transfer.initiated',
  'reversal.completed'
];

router.post('/', authMiddleware([ROLES.ADMIN]), async (req, res) => {
  try {
    const { url, events, secret } = req.body;

    if (!url || !events || !Array.isArray(events)) {
      return res.status(400).json({ error: 'url and events array required' });
    }

    const invalidEvents = events.filter(e => !VALID_EVENTS.includes(e));
    if (invalidEvents.length > 0) {
      return res.status(400).json({ 
        error: `Invalid events: ${invalidEvents.join(', ')}` 
      });
    }

    const webhook = await createWebhook({ url, events, secret });
    
    res.status(201).json(webhook);
  } catch (err) {
    console.error('Webhook create error:', err);
    res.status(500).json({ error: 'Failed to create webhook' });
  }
});

router.get('/', authMiddleware([ROLES.ADMIN]), async (req, res) => {
  try {
    const webhooks = await getWebhooks();
    res.json(webhooks);
  } catch (err) {
    console.error('Webhook list error:', err);
    res.status(500).json({ error: 'Failed to list webhooks' });
  }
});

router.delete('/:id', authMiddleware([ROLES.ADMIN]), async (req, res) => {
  try {
    await deleteWebhook(req.params.id);
    res.json({ message: 'Webhook deleted' });
  } catch (err) {
    console.error('Webhook delete error:', err);
    res.status(500).json({ error: 'Failed to delete webhook' });
  }
});

module.exports = router;
