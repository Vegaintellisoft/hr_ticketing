import express from 'express';
import { authenticate, requirePermission } from '../../middleware/authenticate.js';
import { PERMISSIONS } from '../../shared/constants.js';

const router = express.Router();

// Stub — full implementation in Phase 4 (Task 35)
// All routes here require user.manage permission
router.use(authenticate, requirePermission(PERMISSIONS.USER_MANAGE));

// GET /hr-users
router.get('/', (_req, res) => res.json({ data: [], page: 1, total: 0 }));

// POST /hr-users (stub — full impl in Task 35)
router.post('/', (_req, res) => res.status(201).json({ message: 'stub' }));

// PATCH /hr-users/:id (stub)
router.patch('/:id', (_req, res) => res.json({ message: 'stub' }));

export default router;
