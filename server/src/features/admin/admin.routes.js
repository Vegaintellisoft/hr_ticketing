import express from 'express';
import { authenticate, requirePermission } from '../../middleware/authenticate.js';
import { PERMISSIONS } from '../../shared/constants.js';
import { findFailedOutbox } from '../outbox/outbox.queries.js';

const router = express.Router();

router.use(authenticate);

// GET /admin/outbox-failed
router.get('/outbox-failed', requirePermission(PERMISSIONS.OUTBOX_VIEW), async (_req, res, next) => {
  try {
    const data = await findFailedOutbox();
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

export default router;
