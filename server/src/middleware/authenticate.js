import jwt from 'jsonwebtoken';
import { findHrUserById, getPermissionsForUser } from '../features/auth/auth.queries.js';
import { UnauthorizedError, ForbiddenError } from '../errors.js';

/**
 * authenticate — verify JWT, check token_version, attach req.user.
 */
export async function authenticate(req, _res, next) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing token');
    }

    const token = header.slice(7);
    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      throw new UnauthorizedError('Invalid or expired token');
    }

    // Reload user to check token_version + is_active
    const user = await findHrUserById(payload.sub);
    if (!user || !user.is_active) {
      throw new UnauthorizedError('User not found or deactivated');
    }
    if (user.token_version !== payload.tv) {
      throw new UnauthorizedError('Token has been revoked');
    }

    // Load fresh permissions from DB
    const { permissions, roles } = await getPermissionsForUser(user.id);

    req.user = {
      id:           user.id,
      name:         user.name,
      email:        user.email,
      roles,
      permissions:  new Set(permissions),
      tokenVersion: user.token_version,
    };

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * requirePermission — factory that returns middleware checking a permission key.
 * @param {string} key
 */
export function requirePermission(key) {
  return (req, _res, next) => {
    if (!req.user?.permissions?.has(key)) {
      return next(new ForbiddenError(`Missing permission: ${key}`));
    }
    next();
  };
}

/**
 * requireAnyPermission — factory that returns middleware checking at least one permission key.
 * @param {string[]} keys
 */
export function requireAnyPermission(...keys) {
  return (req, _res, next) => {
    const hasAny = keys.some((k) => req.user?.permissions?.has(k));
    if (!hasAny) {
      return next(new ForbiddenError(`Missing one of permissions: ${keys.join(', ')}`));
    }
    next();
  };
}

