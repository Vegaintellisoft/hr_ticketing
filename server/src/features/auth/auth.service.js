import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { findHrUserByEmail, getPermissionsForUser } from './auth.queries.js';
import { UnauthorizedError } from '../../errors.js';

const JWT_SECRET     = () => process.env.JWT_SECRET;
const JWT_EXPIRES_IN = () => process.env.JWT_EXPIRES_IN || '8h';

/**
 * Verify credentials, return signed JWT + user info.
 */
export async function login(email, password) {
  const user = await findHrUserByEmail(email);

  // Constant-time comparison even on miss (prevent timing attacks)
  const hash = user?.password_hash ?? '$2a$12$invalidhashpadding000000000000000000000000000000000000000';
  const valid = await bcrypt.compare(password, hash);

  if (!user || !valid || !user.is_active) {
    throw new UnauthorizedError('Invalid email or password');
  }

  const { permissions, roles } = await getPermissionsForUser(user.id);

  const token = jwt.sign(
    { sub: user.id, roles, tv: user.token_version },
    JWT_SECRET(),
    { expiresIn: JWT_EXPIRES_IN() }
  );

  return {
    token,
    user: {
      id:          user.id,
      name:        user.name,
      email:       user.email,
      roles,
      permissions,
    },
  };
}
