const {
  getPendingEvents,
  markEventProcessing,
  markEventCompleted,
  markEventFailed
} = require('./outbox.model');

const POLL_INTERVAL_MS = 1000;
const MAX_BATCH_SIZE = 100;

let isRunning = false;
let intervalId = null;

async function processEvent(event) {
  const handlers = {
    'TransactionCompleted': handleTransactionCompleted,
    'AccountCreated': handleAccountCreated,
    'TransferInitiated': handleTransferInitiated
  };

  const handler = handlers[event.event_type];
  if (handler) {
    return handler(event);
  }
  
  console.log(`No handler for event type: ${event.event_type}`);
  return true;
}

async function handleTransactionCompleted(event) {
  console.log(`Processing TransactionCompleted: ${event.aggregate_id}`);
  return true;
}

async function handleAccountCreated(event) {
  console.log(`Processing AccountCreated: ${event.aggregate_id}`);
  return true;
}

async function handleTransferInitiated(event) {
  console.log(`Processing TransferInitiated: ${event.aggregate_id}`);
  return true;
}

async function processBatch() {
  const events = await getPendingEvents(MAX_BATCH_SIZE);

  if (!events || events.length === 0) {
    return;
  }

  for (const event of events) {
    try {
      await markEventProcessing(event.id);
      
      const success = await processEvent(event);
      
      if (success) {
        await markEventCompleted(event.id);
      } else {
        await markEventFailed(event.id, 'Processing returned false');
      }
    } catch (err) {
      console.error(`Failed to process event ${event.id}:`, err.message);
      await markEventFailed(event.id, err.message);
    }
  }
}

function startWorker() {
  if (isRunning) {
    console.log('Outbox worker already running');
    return;
  }

  isRunning = true;
  console.log('Starting outbox worker...');

  intervalId = setInterval(async () => {
    try {
      await processBatch();
    } catch (err) {
      console.error('Outbox worker error:', err.message);
    }
  }, POLL_INTERVAL_MS);
}

function stopWorker() {
  if (!isRunning) {
    return;
  }

  isRunning = false;
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
  console.log('Outbox worker stopped');
}

module.exports = {
  startWorker,
  stopWorker,
  processBatch,
  processEvent
};
