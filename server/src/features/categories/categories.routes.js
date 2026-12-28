import express from 'express';
import { authenticate, requirePermission } from '../../middleware/authenticate.js';
import { PERMISSIONS } from '../../shared/constants.js';
import {
  createCategorySchema,
  updateCategorySchema,
  createSubcategorySchema,
  updateSubcategorySchema,
} from '../../shared/schemas.js';
import {
  getCategories,
  createCategory,
  updateCategory,
  removeCategory,
  createSubcategory,
  updateSubcategory,
  removeSubcategory,
} from './categories.service.js';

const router = express.Router();

router.use(authenticate);

// GET /categories?includeInactive=true
router.get('/', requirePermission(PERMISSIONS.TICKET_READ_OWN), async (req, res, next) => {
  try {
    const includeInactive = req.query.includeInactive === 'true';
    const data = await getCategories({ includeInactive });
    res.json({ data });
  } catch (err) {
    next(err);
  }
});

// POST /categories (Admin)
router.post('/', requirePermission(PERMISSIONS.USER_MANAGE), async (req, res, next) => {
  try {
    const body = createCategorySchema.parse(req.body);
    const created = await createCategory(body);
    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

// PATCH /categories/:id (Admin)
router.patch('/:id', requirePermission(PERMISSIONS.USER_MANAGE), async (req, res, next) => {
  try {
    const body = updateCategorySchema.parse(req.body);
    const updated = await updateCategory(req.params.id, body);
    res.json({ data: updated });
  } catch (err) {
    next(err);
  }
});

// DELETE /categories/:id (Admin)
router.delete('/:id', requirePermission(PERMISSIONS.USER_MANAGE), async (req, res, next) => {
  try {
    const result = await removeCategory(req.params.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// POST /categories/:categoryId/subcategories (Admin)
router.post('/:categoryId/subcategories', requirePermission(PERMISSIONS.USER_MANAGE), async (req, res, next) => {
  try {
    const body = createSubcategorySchema.parse(req.body);
    const created = await createSubcategory(req.params.categoryId, body);
    res.status(201).json({ data: created });
  } catch (err) {
    next(err);
  }
});

// PATCH /categories/subcategories/:subId (Admin)
router.patch('/subcategories/:subId', requirePermission(PERMISSIONS.USER_MANAGE), async (req, res, next) => {
  try {
    const body = updateSubcategorySchema.parse(req.body);
    const updated = await updateSubcategory(req.params.subId, body);
    res.json({ data: updated });
  } catch (err) {
    next(err);
  }
});

// DELETE /categories/subcategories/:subId (Admin)
router.delete('/subcategories/:subId', requirePermission(PERMISSIONS.USER_MANAGE), async (req, res, next) => {
  try {
    const result = await removeSubcategory(req.params.subId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
