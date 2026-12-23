import '../src/env.js';
import { withTransaction } from '../src/db.js';
import logger from '../src/logger.js';
import { sendEmail } from '../src/lib/email.js';
import {
  claimDueOutboxRows,
  markOutboxSent,
  markOutboxFailure,
} from '../src/features/outbox/outbox.queries.js';
import {
  updateMessageExternalId,
  findAttachmentsWithContentByMessageId,
} from '../src/features/tickets/tickets.queries.js';

const POLL_INTERVAL_MS = 5000;
let running = false;

/**
 * Process one batch of due outbox rows.
 * Exported for testing.
 */
export async function processOutboxBatch(sender = sendEmail) {
  return withTransaction(async (client) => {
    const rows = await claimDueOutboxRows(client, 10);
    let sent = 0;
    let failed = 0;

    for (const row of rows) {
      try {
        const attachments = row.payload?.messageDbId
          ? await findAttachmentsWithContentByMessageId(client, row.payload.messageDbId)
          : [];
        const res = await sender({ ...row.payload, attachments });
        if (res?.providerMessageId && row.payload?.messageDbId) {
          await updateMessageExternalId(client, row.payload.messageDbId, res.providerMessageId);
        }
        await markOutboxSent(client, row.id);
        sent++;
      } catch (err) {
        const res = await markOutboxFailure(client, row.id, row.attempts, err.message);
        logger.error(
          { outboxId: row.id, attempts: res.attempts, status: res.status, err: err.message },
          'Outbox email send failed'
        );
        failed++;
      }
    }

    return { picked: rows.length, sent, failed };
  });
}

async function tick() {
  if (running) return;
  running = true;
  try {
    const stats = await processOutboxBatch();
    if (stats.picked > 0) {
      logger.info(stats, 'Outbox batch processed');
    }
  } catch (err) {
    logger.error({ err }, 'Outbox worker tick error');
  } finally {
    running = false;
  }
}

// Start loop when executed directly or under PM2 (skip when imported by Vitest)
const isMain =
  !process.env.VITEST &&
  (process.argv[1]?.endsWith('outbox-worker.js') ||
    process.env.pm_exec_path?.endsWith('outbox-worker.js'));
if (isMain) {
  logger.info('Outbox worker started (5s interval)');
  tick();
  setInterval(tick, POLL_INTERVAL_MS);
}
