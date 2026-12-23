import express from 'express';
import { authenticate, requirePermission } from '../../middleware/authenticate.js';
import { PERMISSIONS } from '../../shared/constants.js';
import { getDashboardStats, exportRoleReportXlsx } from './dashboard.service.js';

const router = express.Router();

router.use(authenticate);

// GET /dashboard/stats
router.get('/stats', requirePermission(PERMISSIONS.TICKET_READ_OWN), async (req, res, next) => {
  try {
    const stats = await getDashboardStats(req.user);
    res.json(stats);
  } catch (err) {
    next(err);
  }
});

// GET /dashboard/role-report.xlsx
router.get('/role-report.xlsx', requirePermission(PERMISSIONS.TICKET_READ_OWN), async (req, res, next) => {
  try {
    const { buffer, filename } = await exportRoleReportXlsx(req.user);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

export default router;
