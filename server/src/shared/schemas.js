import { z } from 'zod';
import { STATUSES, PRIORITIES, ROLES } from './constants.js';

// ── Auth ──────────────────────────────────────────────────────
export const loginSchema = z.object({
  email:    z.string().email(),
  password: z.string().min(1),
});

// ── Ticket ────────────────────────────────────────────────────
export const ticketCreateSchema = z.object({
  subject:  z.string().min(1).max(500),
  body:     z.string().min(1),
  priority: z.enum(PRIORITIES).optional().default('normal'),
});

export const ticketUpdateSchema = z.object({
  status:   z.enum(STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
}).refine((d) => d.status !== undefined || d.priority !== undefined, {
  message: 'At least one of status or priority must be provided',
});

// ── Message / Reply ───────────────────────────────────────────
export const replySchema = z.object({
  body:     z.string().min(1),
  internal: z.boolean().optional().default(false),
});

// ── Assign ────────────────────────────────────────────────────
export const assignSchema = z.object({
  assigneeId: z.string().uuid().nullable(),
});

// ── User management ───────────────────────────────────────────
export const createUserSchema = z.object({
  email:    z.string().email(),
  name:     z.string().min(1),
  password: z.string().min(8),
  role:     z.enum(ROLES),
});

export const updateUserSchema = z.object({
  role:     z.enum(ROLES).optional(),
  isActive: z.boolean().optional(),
}).refine((d) => d.role !== undefined || d.isActive !== undefined, {
  message: 'At least one of role or isActive must be provided',
});
