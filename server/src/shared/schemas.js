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
  status:        z.enum(STATUSES).optional(),
  priority:      z.enum(PRIORITIES).optional(),
  categoryId:    z.string().uuid().nullable().optional(),
  subcategoryId: z.string().uuid().nullable().optional(),
}).refine(
  (d) =>
    d.status !== undefined ||
    d.priority !== undefined ||
    d.categoryId !== undefined ||
    d.subcategoryId !== undefined,
  { message: 'At least one of status, priority, categoryId, or subcategoryId must be provided' }
);

export const ticketListQuerySchema = z.object({
  status:     z.enum(STATUSES).optional().or(z.literal('')).transform((v) => v || undefined),
  priority:   z.enum(PRIORITIES).optional().or(z.literal('')).transform((v) => v || undefined),
  assignee:   z.string().uuid().optional().or(z.literal('')).transform((v) => v || undefined),
  categoryId: z.string().uuid().optional().or(z.literal('')).transform((v) => v || undefined),
  q:          z.string().max(200).optional().transform((v) => (v?.trim() ? v.trim() : undefined)),
  page:       z.coerce.number().int().min(1).optional().default(1),
  sort:       z.string().optional().default('last_message_at'),
});

// ── Message / Reply ───────────────────────────────────────────
export const replyAttachmentSchema = z.object({
  filename:     z.string().min(1).max(255),
  contentType:  z.string().min(1).max(200).optional().default('application/octet-stream'),
  contentBytes: z.string().min(1),
});

export const replySchema = z.object({
  body:        z.string().min(1),
  internal:    z.boolean().optional().default(false),
  skipEmail:   z.boolean().optional().default(false),
  attachments: z.array(replyAttachmentSchema).max(10).optional().default([]),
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

// ── Employee directory ───────────────────────────────────────────────────────
const nullableTrimmed = (max = 255) =>
  z.string().max(max).optional().nullable().transform((v) => {
    if (v === undefined) return undefined;
    const t = v?.trim();
    return t ? t : null;
  });

const nullableEmail = z
  .union([z.string().email(), z.literal(''), z.null()])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    const t = v?.trim().toLowerCase();
    return t ? t : null;
  });

const employeeMasterFields = {
  department:          nullableTrimmed(100),
  companyMailId:       nullableEmail,
  personalMailId:      nullableEmail,
  clientCompany:       nullableTrimmed(200),
  responsibleHrVp:     nullableTrimmed(200),
  responsibleHrVpMail: nullableEmail,
  dateOfJoining:       nullableTrimmed(30),
  phoneNumber:         nullableTrimmed(50),
  employeeId:          nullableTrimmed(100),
  rmName:              nullableTrimmed(200),
  rmMail:              nullableEmail,
};

export const createEmployeeSchema = z.object({
  email: z.string().email(),
  name:  z.string().min(1).max(200),
  ...employeeMasterFields,
});

export const updateEmployeeSchema = z.object({
  email:      z.string().email().optional(),
  name:       z.string().min(1).max(200).optional(),
  isVerified: z.boolean().optional(),
  ...employeeMasterFields,
}).refine(
  (d) =>
    d.email !== undefined ||
    d.name !== undefined ||
    d.isVerified !== undefined ||
    Object.keys(employeeMasterFields).some((k) => d[k] !== undefined),
  { message: 'At least one field must be provided to update' }
);

export const employeeImportRowSchema = z.record(z.unknown());
export const importEmployeesSchema = z.array(employeeImportRowSchema).min(1).max(5000);

// ── Manual ticket creation ───────────────────────────────────────────────────
export const manualTicketCreateSchema = z.object({
  subject:       z.string().min(1).max(500),
  employeeId:    z.string().uuid(),
  priority:      z.enum(PRIORITIES).optional().default('normal'),
  description:   z.string().min(1),
  assigneeId:    z.string().uuid().nullable().optional(),
  categoryId:    z.string().uuid().nullable().optional(),
  subcategoryId: z.string().uuid().nullable().optional(),
  suppressEmail: z.boolean().optional().default(false),
});

// ── Ticket Categories & Subcategories Master ─────────────────────────────────
export const createCategorySchema = z.object({
  name:        z.string().trim().min(1).max(120),
  description: nullableTrimmed(300),
});

export const updateCategorySchema = z.object({
  name:        z.string().trim().min(1).max(120).optional(),
  description: nullableTrimmed(300),
  isActive:    z.boolean().optional(),
}).refine(
  (d) => d.name !== undefined || d.description !== undefined || d.isActive !== undefined,
  { message: 'At least one of name, description, or isActive must be provided' }
);

export const createSubcategorySchema = z.object({
  name:        z.string().trim().min(1).max(120),
  description: nullableTrimmed(300),
});

export const updateSubcategorySchema = z.object({
  name:        z.string().trim().min(1).max(120).optional(),
  description: nullableTrimmed(300),
  isActive:    z.boolean().optional(),
}).refine(
  (d) => d.name !== undefined || d.description !== undefined || d.isActive !== undefined,
  { message: 'At least one of name, description, or isActive must be provided' }
);

// ── Dashboard drill-down Excel report filters ────────────────────────────────
export const dashboardReportQuerySchema = z.object({
  kpi:           z.enum(['open', 'urgent', 'unassigned', 'resolved', 'all']).optional(),
  status:        z.enum(STATUSES).optional(),
  priority:      z.enum(PRIORITIES).optional(),
  role:          z.enum([...ROLES, 'unassigned']).optional(),
  categoryId:    z.string().uuid().optional().or(z.literal('')).transform((v) => v || undefined),
  subcategoryId: z.string().uuid().optional().or(z.literal('')).transform((v) => v || undefined),
  fromDate:      z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')).transform((v) => v || undefined),
  toDate:        z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')).transform((v) => v || undefined),
  ticketId:      z.string().uuid().optional(),
});

