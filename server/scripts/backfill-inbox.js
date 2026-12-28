import '../src/env.js';
import pool from '../src/db.js';
import logger from '../src/logger.js';
import { graphFetch, getGraphUserPrefix } from '../src/lib/msGraph.js';
import { handleInboundEmail } from '../src/features/webhooks/webhooks.service.js';
import { messageExistsByMessageId } from '../src/features/webhooks/webhooks.queries.js';
import { extractGraphEmailPayload } from './inbox-worker.js';

const PAGE_SIZE = 50;
const DEFAULT_SINCE = '2026-11-01T00:00:00Z';

function parseArgs(argv = process.argv.slice(2)) {
  let sinceRaw = process.env.BACKFILL_SINCE || DEFAULT_SINCE;
  let unreadOnly = false;
  let dryRun = false;

  for (const arg of argv) {
    if (arg.startsWith('--since=')) {
      sinceRaw = arg.slice('--since='.length).trim();
    } else if (arg === '--unread-only') {
      unreadOnly = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    }
  }

  // Allow YYYY-MM-DD shorthand -> start of day UTC
  const normalizedSince = /^\d{4}-\d{2}-\d{2}$/.test(sinceRaw)
    ? `${sinceRaw}T00:00:00Z`
    : sinceRaw;

  const parsedMs = Date.parse(normalizedSince);
  if (Number.isNaN(parsedMs)) {
    throw new Error(`Invalid --since date: "${sinceRaw}". Use YYYY-MM-DD or an ISO-8601 timestamp.`);
  }

  return {
    sinceIso: new Date(parsedMs).toISOString(),
    unreadOnly,
    dryRun,
  };
}

function buildBackfillUrl(prefix, { sinceIso, unreadOnly, pageSize = PAGE_SIZE }) {
  const select = [
    'id',
    'subject',
    'from',
    'toRecipients',
    'body',
    'internetMessageId',
    'internetMessageHeaders',
    'receivedDateTime',
    'hasAttachments',
    'isRead',
  ].join(',');

  const filterExpr = unreadOnly
    ? `receivedDateTime ge ${sinceIso} and isRead eq false`
    : `receivedDateTime ge ${sinceIso}`;

  const filter = encodeURIComponent(filterExpr);
  const orderby = encodeURIComponent('receivedDateTime asc');
  return `${prefix}/mailFolders/Inbox/messages?$filter=${filter}&$orderby=${orderby}&$top=${pageSize}&$select=${select}`;
}

async function runBackfill() {
  const { sinceIso, unreadOnly, dryRun } = parseArgs();
  const prefix = getGraphUserPrefix();

  logger.info(
    { sinceIso, unreadOnly, dryRun },
    'Starting Inbox email backfill (no outbound emails will be sent; sync watermark untouched)'
  );

  let nextUrl = buildBackfillUrl(prefix, { sinceIso, unreadOnly });
  let found = 0;
  let created = 0;
  let threaded = 0;
  let deduplicated = 0;
  let skipped = 0;
  let errors = 0;
  let wouldImport = 0;

  while (nextUrl) {
    const data = await graphFetch(nextUrl);
    const messages = data?.value || [];
    found += messages.length;

    for (const msg of messages) {
      try {
        const rawMsgId = (msg.internetMessageId || '').trim() || null;
        if (rawMsgId && (await messageExistsByMessageId(pool, rawMsgId))) {
          deduplicated++;
          continue;
        }

        const fromEmail = msg.from?.emailAddress?.address
          ? String(msg.from.emailAddress.address).trim().toLowerCase()
          : '';
        if (!fromEmail) {
          skipped++;
          logger.warn({ graphId: msg.id, subject: msg.subject }, 'Skipping message without sender address');
          continue;
        }

        if (dryRun) {
          wouldImport++;
          logger.info(
            {
              receivedDateTime: msg.receivedDateTime ?? null,
              isRead: Boolean(msg.isRead),
              from: fromEmail,
              subject: msg.subject || '(no subject)',
            },
            '[DRY RUN] Would import email'
          );
          continue;
        }

        let rawAttachments = [];
        if (msg.hasAttachments) {
          const attData = await graphFetch(`${prefix}/messages/${encodeURIComponent(msg.id)}/attachments`);
          rawAttachments = attData?.value || [];
        }

        const payload = extractGraphEmailPayload(msg, rawAttachments);
        const result = await handleInboundEmail(payload);

        if (result.deduplicated) {
          deduplicated++;
        } else if (result.created) {
          created++;
        } else {
          threaded++;
        }

        logger.info(
          {
            receivedDateTime: msg.receivedDateTime ?? null,
            isRead: Boolean(msg.isRead),
            from: payload.from,
            created: Boolean(result.created),
            deduplicated: Boolean(result.deduplicated),
            ticketRef: result.ticket?.publicRef ?? null,
            subject: payload.subject,
          },
          'Backfilled Graph email'
        );
      } catch (err) {
        errors++;
        logger.error(
          { graphId: msg.id, subject: msg.subject, err: err.message },
          'Failed to backfill Graph email'
        );
      }
    }

    nextUrl = data?.['@odata.nextLink'] || null;
  }

  const summary = {
    sinceIso,
    unreadOnly,
    dryRun,
    found,
    created,
    threaded,
    deduplicated,
    skipped,
    errors,
    ...(dryRun ? { wouldImport } : {}),
  };

  logger.info(summary, 'Inbox email backfill complete');
  if (errors > 0) {
    process.exitCode = 1;
  }
}

runBackfill()
  .catch((err) => {
    logger.error({ err: err.message }, 'Backfill failed');
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => {});
  });
