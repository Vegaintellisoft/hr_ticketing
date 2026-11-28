import express from 'express';
import { verifyInboundSignature } from '../../lib/webhookAuth.js';
import { handleInboundEmail } from './webhooks.service.js';

const router = express.Router();

// POST /webhooks/inbound-email (no JWT auth; verified by provider signature)
router.post('/inbound-email', async (req, res, next) => {
  try {
    verifyInboundSignature(req);
    const result = await handleInboundEmail(req.body || {});
    res.status(result.deduplicated ? 200 : result.created ? 201 : 200).json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
