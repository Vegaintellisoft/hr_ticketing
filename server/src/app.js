import express from 'express';
import { query } from './db.js';
import errorHandler from './middleware/errorHandler.js';
import authRoutes from './features/auth/auth.routes.js';
import usersRoutes from './features/users/users.routes.js';
import ticketsRoutes from './features/tickets/tickets.routes.js';
import employeesRoutes from './features/employees/employees.routes.js';
import webhooksRoutes from './features/webhooks/webhooks.routes.js';
import adminRoutes from './features/admin/admin.routes.js';

const app = express();

app.use(express.json({
  verify: (req, _res, buf) => {
    req.rawBody = buf.toString('utf8');
  },
}));
app.use(express.urlencoded({ extended: true }));

// ── Health check ──────────────────────────────────────────────
app.get('/health', async (_req, res, next) => {
  try {
    await query('SELECT 1');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ── Routes ────────────────────────────────────────────────────
app.use('/auth', authRoutes);
app.use('/hr-users', usersRoutes);
app.use('/employees', employeesRoutes);
app.use('/tickets', ticketsRoutes);
app.use('/webhooks', webhooksRoutes);
app.use('/admin', adminRoutes);

// ── Central error handler (must be last) ─────────────────────
app.use(errorHandler);

export default app;
