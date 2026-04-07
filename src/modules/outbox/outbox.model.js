const { pool } = require('../../db');

async function createOutboxEvent(data) {
  const { aggregateType, aggregateId, eventType, payload, scheduledAt } = data;

  const result = await pool.query(
    `INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, payload, scheduled_at, status)
     VALUES ($1, $2, $3, $4, $5, 'pending')
     RETURNING *`,
    [aggregateType, aggregateId, eventType, JSON.stringify(payload), scheduledAt || new Date()]
  );

  return result.rows[0];
}

async function getPendingEvents(limit = 100) {
  const result = await pool.query(
    `SELECT * FROM outbox_events 
     WHERE status = 'pending' AND scheduled_at <= CURRENT_TIMESTAMP
     ORDER BY created_at ASC
     LIMIT $1`,
    [limit]
  );
  return result.rows[0];
}

async function markEventProcessing(id) {
  const result = await pool.query(
    `UPDATE outbox_events 
     SET status = 'processing', processed_at = CURRENT_TIMESTAMP
     WHERE id = $1
     RETURNING *`,
    [id]
  );
  return result.rows[0];
}

async function markEventCompleted(id) {
  const result = await pool.query(
    `UPDATE outbox_events 
     SET status = 'completed'
     WHERE id = $1
     RETURNING *`,
    [id]
  );
  return result.rows[0];
}

async function markEventFailed(id, errorMessage) {
  const result = await pool.query(
    `UPDATE outbox_events 
     SET status = 'failed', error_message = $1, retry_count = retry_count + 1
     WHERE id = $2
     RETURNING *`,
    [errorMessage, id]
  );
  return result.rows[0];
}

module.exports = {
  createOutboxEvent,
  getPendingEvents,
  markEventProcessing,
  markEventCompleted,
  markEventFailed
};
