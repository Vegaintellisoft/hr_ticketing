import express from 'express';
import { loginSchema } from '../../shared/schemas.js';
import { login } from './auth.service.js';
import { authenticate } from '../../middleware/authenticate.js';
import { incrementTokenVersion } from './auth.queries.js';

const router = express.Router();

// POST /auth/login
router.post('/login', async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const result = await login(body.email, body.password);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// POST /auth/logout  (requires valid token)
router.post('/logout', authenticate, async (req, res, next) => {
  try {
    await incrementTokenVersion(req.user.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
