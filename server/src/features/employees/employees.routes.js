import express from 'express';
import { authenticate, requireAnyPermission } from '../../middleware/authenticate.js';
import { PERMISSIONS } from '../../shared/constants.js';
import {
  createEmployeeSchema,
  updateEmployeeSchema,
  importEmployeesSchema,
} from '../../shared/schemas.js';
import {
  getAllEmployees,
  getEmployee,
  createEmployee,
  updateEmployee,
  importEmployees,
} from './employees.service.js';

const router = express.Router();

// All employee routes require authentication
router.use(authenticate);

// Requires access to tickets or user management
router.use(
  requireAnyPermission(
    PERMISSIONS.USER_MANAGE,
    PERMISSIONS.TICKET_READ_ALL,
    PERMISSIONS.TICKET_READ_OWN
  )
);

// GET /employees?status=verified|unknown&q=...
router.get('/', async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined;
    const status = rawStatus === 'verified' || rawStatus === 'unknown' ? rawStatus : undefined;
    const employees = await getAllEmployees({ q, status });
    res.json({ data: employees });
  } catch (err) {
    next(err);
  }
});

// POST /employees/import (CSV / JSON bulk import)
router.post('/import', async (req, res, next) => {
  try {
    const rawRows = Array.isArray(req.body) ? req.body : req.body?.employees;
    const rows = importEmployeesSchema.parse(rawRows);
    const result = await importEmployees(rows);
    res.status(200).json({ data: result });
  } catch (err) {
    next(err);
  }
});

// GET /employees/:id
router.get('/:id', async (req, res, next) => {
  try {
    const employee = await getEmployee(req.params.id, req.user);
    res.json({ data: employee });
  } catch (err) {
    next(err);
  }
});

// POST /employees
router.post('/', async (req, res, next) => {
  try {
    const body = createEmployeeSchema.parse(req.body);
    const employee = await createEmployee(body);
    res.status(201).json({ data: employee });
  } catch (err) {
    next(err);
  }
});

// PATCH /employees/:id
router.patch('/:id', async (req, res, next) => {
  try {
    const body = updateEmployeeSchema.parse(req.body);
    const employee = await updateEmployee(req.params.id, body);
    res.json({ data: employee });
  } catch (err) {
    next(err);
  }
});

export default router;
