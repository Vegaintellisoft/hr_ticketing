import { ZodError } from 'zod';
import logger from '../logger.js';

/**
 * Central error handler.
 * Maps: ZodError → 400, PG 23505 → 409, PG 23503 → 400,
 *       AppError → its statusCode, else → 500.
 */
export default function errorHandler(err, req, res, _next) {
  // Zod validation errors
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Validation error',
      details: err.errors.map((e) => ({ field: e.path.join('.'), message: e.message })),
    });
  }

  // PostgreSQL constraint violations
  if (err.code === '23505') {
    return res.status(409).json({ error: 'Conflict: duplicate value' });
  }
  if (err.code === '23503') {
    return res.status(400).json({ error: 'Bad request: referenced record does not exist' });
  }

  // Known app errors (NotFoundError, ForbiddenError, etc.)
  if (err.statusCode) {
    return res.status(err.statusCode).json({ error: err.message });
  }

  // Unknown errors
  logger.error({ err }, 'Unhandled error');
  return res.status(500).json({ error: 'Internal server error' });
}
