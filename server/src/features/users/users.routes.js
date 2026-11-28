import express from 'express';
import { authenticate, requirePermission } from '../../middleware/authenticate.js';
import { PERMISSIONS } from '../../shared/constants.js';
import { createUserSchema, updateUserSchema } from '../../shared/schemas.js';
import { getAllUsers, createHrUser, updateHrUser } from './users.service.js';

const router = express.Router();

// All routes require authentication + user.manage permission
router.use(authenticate, requirePermission(PERMISSIONS.USER_MANAGE));

// GET /hr-users
router.get('/', async (_req, res, next) => {
  try {
    const data = await getAllUsers();
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

// POST /hr-users
router.post('/', async (req, res, next) => {
  try {
    const body = createUserSchema.parse(req.body);
    const user = await createHrUser(body);
    res.status(201).json(user);
  } catch (err) {
    next(err);
  }
});

// PATCH /hr-users/:id
router.patch('/:id', async (req, res, next) => {
  try {
    const body = updateUserSchema.parse(req.body);
    const user = await updateHrUser(req.params.id, body, req.user.id);
    res.json(user);
  } catch (err) {
    next(err);
  }
});

export default router;
