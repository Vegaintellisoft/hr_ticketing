import bcrypt from 'bcryptjs';
import { withTransaction } from '../../db.js';
import {
  listHrUsers,
  findHrUserWithRolesById,
  findRoleByName,
  insertHrUser,
  replaceUserRole,
  updateHrUserActive,
  bumpUserTokenVersion,
} from './users.queries.js';
import { AppError, NotFoundError } from '../../errors.js';

/**
 * List all HR users.
 */
export async function getAllUsers() {
  return listHrUsers();
}

/**
 * Create a new HR user and attach the given role inside a transaction.
 */
export async function createHrUser({ email, name, password, role }) {
  const passwordHash = await bcrypt.hash(password, 12);

  return withTransaction(async (client) => {
    const roleRow = await findRoleByName(client, role);
    if (!roleRow) {
      throw new AppError(`Invalid role: ${role}`, 400);
    }

    const userId = await insertHrUser(client, { email, name, passwordHash });
    await replaceUserRole(client, userId, roleRow.id);
    return findHrUserWithRolesById(client, userId);
  });
}

/**
 * Update an HR user's role and/or active status.
 * Deactivating increments token_version to revoke existing JWTs.
 */
export async function updateHrUser(userId, { role, isActive }, actorId = null) {
  if (actorId && actorId === userId && isActive === false) {
    throw new AppError('You cannot deactivate your own account', 400);
  }

  return withTransaction(async (client) => {
    const existing = await findHrUserWithRolesById(client, userId);
    if (!existing) {
      throw new NotFoundError('HR user not found');
    }

    if (role !== undefined) {
      const roleRow = await findRoleByName(client, role);
      if (!roleRow) {
        throw new AppError(`Invalid role: ${role}`, 400);
      }
      await replaceUserRole(client, userId, roleRow.id);
      await bumpUserTokenVersion(client, userId);
    }

    if (isActive !== undefined) {
      await updateHrUserActive(client, userId, isActive);
    }

    return findHrUserWithRolesById(client, userId);
  });
}
