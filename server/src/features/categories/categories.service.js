import {
  listCategoriesWithSubcategories,
  findCategoryById,
  findCategoryByNameInsensitive,
  insertCategory,
  updateCategoryById,
  deleteCategoryById,
  findSubcategoryById,
  findSubcategoryByNameInsensitive,
  insertSubcategory,
  updateSubcategoryById,
  deleteSubcategoryById,
} from './categories.queries.js';
import { ConflictError, NotFoundError } from '../../errors.js';

export async function getCategories({ includeInactive = false } = {}) {
  return listCategoriesWithSubcategories({ includeInactive });
}

export async function createCategory({ name, description = null }) {
  const dup = await findCategoryByNameInsensitive(name);
  if (dup) {
    throw new ConflictError(`Category "${name.trim()}" already exists`);
  }
  return insertCategory({ name, description });
}

export async function updateCategory(id, updates) {
  const existing = await findCategoryById(id);
  if (!existing) throw new NotFoundError('Category not found');

  if (updates.name !== undefined) {
    const dup = await findCategoryByNameInsensitive(updates.name, id);
    if (dup) {
      throw new ConflictError(`Category "${updates.name.trim()}" already exists`);
    }
  }
  return updateCategoryById(id, updates);
}

export async function removeCategory(id) {
  const deleted = await deleteCategoryById(id);
  if (!deleted) throw new NotFoundError('Category not found');
  return { ok: true };
}

export async function createSubcategory(categoryId, { name, description = null }) {
  const parent = await findCategoryById(categoryId);
  if (!parent) throw new NotFoundError('Parent category not found');

  const dup = await findSubcategoryByNameInsensitive(categoryId, name);
  if (dup) {
    throw new ConflictError(`Subcategory "${name.trim()}" already exists under "${parent.name}"`);
  }
  return insertSubcategory({ categoryId, name, description });
}

export async function updateSubcategory(subId, updates) {
  const existing = await findSubcategoryById(subId);
  if (!existing) throw new NotFoundError('Subcategory not found');

  if (updates.name !== undefined) {
    const dup = await findSubcategoryByNameInsensitive(existing.categoryId, updates.name, subId);
    if (dup) {
      throw new ConflictError(`Subcategory "${updates.name.trim()}" already exists in this category`);
    }
  }
  return updateSubcategoryById(subId, updates);
}

export async function removeSubcategory(subId) {
  const deleted = await deleteSubcategoryById(subId);
  if (!deleted) throw new NotFoundError('Subcategory not found');
  return { ok: true };
}
