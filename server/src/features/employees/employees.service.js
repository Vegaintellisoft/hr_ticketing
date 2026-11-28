import {
  listEmployees,
  findEmployeeById,
  findEmployeeByEmail,
  findTicketsByEmployeeId,
  insertEmployee,
  updateEmployee as updateEmployeeQuery,
} from './employees.queries.js';
import { NotFoundError, ConflictError } from '../../errors.js';

/**
 * Get all employees with optional search.
 */
export async function getAllEmployees(filters = {}) {
  return listEmployees(filters);
}

/**
 * Get single employee by ID — includes their ticket history.
 */
export async function getEmployee(id) {
  const employee = await findEmployeeById(id);
  if (!employee) {
    throw new NotFoundError('Employee not found');
  }
  const tickets = await findTicketsByEmployeeId(id);
  return { ...employee, tickets };
}

/**
 * Create a new employee manually.
 */
export async function createEmployee({ email, name, department = null }) {
  const normalizedEmail = email.toLowerCase().trim();
  const existing = await findEmployeeByEmail(normalizedEmail);
  if (existing) {
    throw new ConflictError(`An employee with email ${normalizedEmail} already exists`);
  }
  return insertEmployee({
    email: normalizedEmail,
    name: name.trim(),
    department: department ? department.trim() : null,
  });
}

/**
 * Update employee details.
 */
export async function updateEmployee(id, updates) {
  const employee = await findEmployeeById(id);
  if (!employee) {
    throw new NotFoundError('Employee not found');
  }

  const payload = {};
  if (updates.email !== undefined) {
    const normalized = updates.email.toLowerCase().trim();
    if (normalized !== employee.email) {
      const existing = await findEmployeeByEmail(normalized);
      if (existing && existing.id !== id) {
        throw new ConflictError(`Email ${normalized} is already used by another employee`);
      }
      payload.email = normalized;
    }
  }
  if (updates.name !== undefined) {
    payload.name = updates.name.trim();
  }
  if (updates.department !== undefined) {
    payload.department = updates.department ? updates.department.trim() : null;
  }

  return updateEmployeeQuery(id, payload);
}
