import express from 'express';
import { authenticate, requirePermission } from '../../middleware/authenticate.js';
import { PERMISSIONS } from '../../shared/constants.js';
import { dashboardReportQuerySchema } from '../../shared/schemas.js';
import {
  getDashboardStats,
  getRoleBreakdown,
  getDetailedTicketsReport,
  exportRoleReportXlsx,
  exportDetailedTicketsReportXlsx,
} from './dashboard.service.js';

const router = express.Router();

router.use(authenticate);

function sendXlsx(res, buffer, filename) {
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', String(buffer.length));
  res.send(buffer);
}

// GET /dashboard/stats
router.get('/stats', requirePermission(PERMISSIONS.TICKET_READ_OWN), async (req, res, next) => {
  try {
    const stats = await getDashboardStats(req.user);
    res.json(stats);
  } catch (err) {
    next(err);
  }
});

// GET /dashboard/tickets-report (JSON rows for in-app Excel Sheet viewer)
router.get('/tickets-report', requirePermission(PERMISSIONS.TICKET_READ_OWN), async (req, res, next) => {
  try {
    const filters = dashboardReportQuerySchema.parse(req.query);
    const result = await getDetailedTicketsReport(req.user, filters);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// GET /dashboard/role-breakdown (filtered role-wise table counts)
router.get('/role-breakdown', requirePermission(PERMISSIONS.TICKET_READ_OWN), async (req, res, next) => {
  try {
    const filters = dashboardReportQuerySchema.parse(req.query);
    const result = await getRoleBreakdown(req.user, filters);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// GET /dashboard/role-report.xlsx
router.get('/role-report.xlsx', requirePermission(PERMISSIONS.TICKET_READ_OWN), async (req, res, next) => {
  try {
    const filters = dashboardReportQuerySchema.parse(req.query);
    const { buffer, filename } = await exportRoleReportXlsx(req.user, filters);
    sendXlsx(res, buffer, filename);
  } catch (err) {
    next(err);
  }
});

// GET /dashboard/tickets-report.xlsx (filtered drill-down detailed ticket state Excel export)
router.get('/tickets-report.xlsx', requirePermission(PERMISSIONS.TICKET_READ_OWN), async (req, res, next) => {
  try {
    const filters = dashboardReportQuerySchema.parse(req.query);
    const { buffer, filename } = await exportDetailedTicketsReportXlsx(req.user, filters);
    sendXlsx(res, buffer, filename);
  } catch (err) {
    next(err);
  }
});

export default router;
