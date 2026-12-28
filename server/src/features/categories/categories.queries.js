import { query } from '../../db.js';

export function mapSubcategory(row) {
  if (!row) return null;
  return {
    id:          row.id,
    categoryId:  row.category_id,
    name:        row.name,
    description: row.description ?? null,
    isActive:    Boolean(row.is_active),
    ticketCount: row.ticket_count !== undefined ? Number(row.ticket_count) : undefined,
    createdAt:   row.created_at,
    updatedAt:   row.updated_at,
  };
}

export function mapCategory(row) {
  if (!row) return null;
  return {
    id:            row.id,
    name:          row.name,
    description:   row.description ?? null,
    isActive:      Boolean(row.is_active),
    ticketCount:   row.ticket_count !== undefined ? Number(row.ticket_count) : undefined,
    createdAt:     row.created_at,
    updatedAt:     row.updated_at,
    subcategories: [],
  };
}

/**
 * List categories along with their nested subcategories.
 * @param {{ includeInactive?: boolean }} opts
 */
export async function listCategoriesWithSubcategories({ includeInactive = false } = {}) {
  const catWhere = includeInactive ? '' : 'WHERE c.is_active = true';
  const subWhere = includeInactive ? '' : 'WHERE s.is_active = true';

  const [{ rows: catRows }, { rows: subRows }] = await Promise.all([
    query(`
      SELECT c.*, COUNT(t.id)::int AS ticket_count
      FROM ticket_categories c
      LEFT JOIN tickets t ON t.category_id = c.id
      ${catWhere}
      GROUP BY c.id
      ORDER BY LOWER(c.name) ASC
    `),
    query(`
      SELECT s.*, COUNT(t.id)::int AS ticket_count
      FROM ticket_subcategories s
      LEFT JOIN tickets t ON t.subcategory_id = s.id
      ${subWhere}
      GROUP BY s.id
      ORDER BY LOWER(s.name) ASC
    `),
  ]);

  const byCategory = new Map();
  for (const s of subRows) {
    const mapped = mapSubcategory(s);
    if (!byCategory.has(mapped.categoryId)) {
      byCategory.set(mapped.categoryId, []);
    }
    byCategory.get(mapped.categoryId).push(mapped);
  }

  return catRows.map((c) => {
    const mapped = mapCategory(c);
    mapped.subcategories = byCategory.get(mapped.id) ?? [];
    return mapped;
  });
}

export async function findCategoryById(id, client = null) {
  const runner = client ? client.query.bind(client) : query;
  const { rows } = await runner(
    `SELECT * FROM ticket_categories WHERE id = $1`,
    [id]
  );
  return mapCategory(rows[0]);
}

export async function findCategoryByNameInsensitive(name, excludeId = null) {
  const params = [name.trim()];
  let sql = `SELECT * FROM ticket_categories WHERE LOWER(name) = LOWER($1)`;
  if (excludeId) {
    params.push(excludeId);
    sql += ` AND id <> $2`;
  }
  const { rows } = await query(sql, params);
  return mapCategory(rows[0]);
}

export async function insertCategory({ name, description = null }) {
  const { rows: [row] } = await query(
    `INSERT INTO ticket_categories (name, description)
     VALUES ($1, $2)
     RETURNING *`,
    [name.trim(), description ?? null]
  );
  return { ...mapCategory(row), subcategories: [] };
}

export async function updateCategoryById(id, updates) {
  const sets = [];
  const params = [];

  if (updates.name !== undefined) {
    params.push(updates.name.trim());
    sets.push(`name = $${params.length}`);
  }
  if (updates.description !== undefined) {
    params.push(updates.description);
    sets.push(`description = $${params.length}`);
  }
  if (updates.isActive !== undefined) {
    params.push(Boolean(updates.isActive));
    sets.push(`is_active = $${params.length}`);
  }
  sets.push('updated_at = now()');
  params.push(id);

  const { rows: [row] } = await query(
    `UPDATE ticket_categories SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
    params
  );
  return mapCategory(row);
}

export async function deleteCategoryById(id) {
  const { rows: [row] } = await query(
    `DELETE FROM ticket_categories WHERE id = $1 RETURNING id`,
    [id]
  );
  return row ?? null;
}

export async function findSubcategoryById(id, client = null) {
  const runner = client ? client.query.bind(client) : query;
  const { rows } = await runner(
    `SELECT * FROM ticket_subcategories WHERE id = $1`,
    [id]
  );
  return mapSubcategory(rows[0]);
}

export async function findSubcategoryByNameInsensitive(categoryId, name, excludeId = null) {
  const params = [categoryId, name.trim()];
  let sql = `SELECT * FROM ticket_subcategories WHERE category_id = $1 AND LOWER(name) = LOWER($2)`;
  if (excludeId) {
    params.push(excludeId);
    sql += ` AND id <> $3`;
  }
  const { rows } = await query(sql, params);
  return mapSubcategory(rows[0]);
}

export async function insertSubcategory({ categoryId, name, description = null }) {
  const { rows: [row] } = await query(
    `INSERT INTO ticket_subcategories (category_id, name, description)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [categoryId, name.trim(), description ?? null]
  );
  return mapSubcategory(row);
}

export async function updateSubcategoryById(id, updates) {
  const sets = [];
  const params = [];

  if (updates.name !== undefined) {
    params.push(updates.name.trim());
    sets.push(`name = $${params.length}`);
  }
  if (updates.description !== undefined) {
    params.push(updates.description);
    sets.push(`description = $${params.length}`);
  }
  if (updates.isActive !== undefined) {
    params.push(Boolean(updates.isActive));
    sets.push(`is_active = $${params.length}`);
  }
  sets.push('updated_at = now()');
  params.push(id);

  const { rows: [row] } = await query(
    `UPDATE ticket_subcategories SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
    params
  );
  return mapSubcategory(row);
}

export async function deleteSubcategoryById(id) {
  const { rows: [row] } = await query(
    `DELETE FROM ticket_subcategories WHERE id = $1 RETURNING id`,
    [id]
  );
  return row ?? null;
}
