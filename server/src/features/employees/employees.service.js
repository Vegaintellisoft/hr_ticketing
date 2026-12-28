import { withTransaction } from '../../db.js';
import {
  listEmployees,
  findEmployeeById,
  findEmployeeByEmail,
  findTicketsByEmployeeId,
  insertEmployee,
  updateEmployee as updateEmployeeQuery,
  upgradeUnknownPersonalEmail,
  upsertImportedEmployee,
} from './employees.queries.js';
import { AppError, NotFoundError, ConflictError } from '../../errors.js';

function normEmail(val) {
  if (val === undefined) return undefined;
  const trimmed = typeof val === 'string' ? val.trim().toLowerCase() : '';
  return trimmed || null;
}

function normText(val) {
  if (val === undefined) return undefined;
  const trimmed = typeof val === 'string' ? val.trim() : val == null ? '' : String(val).trim();
  return trimmed || null;
}

/**
 * Parse YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, or return null when empty/invalid.
 */
export function parseOptionalDate(raw) {
  const str = normText(raw);
  if (!str) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const [, dd, mm, yyyy] = dmy;
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  throw new AppError(`Invalid date_of_joining value: "${str}"`, 400);
}

/**
 * Get all employees with optional search & verification status filter.
 */
export async function getAllEmployees(filters = {}) {
  return listEmployees(filters);
}

/**
 * Get single employee by ID — includes their accessible ticket history.
 */
export async function getEmployee(id, actor = null) {
  const employee = await findEmployeeById(id);
  if (!employee) {
    throw new NotFoundError('Employee not found');
  }
  const tickets = await findTicketsByEmployeeId(id, actor);
  return { ...employee, tickets };
}

/**
 * Create a new verified employee manually.
 */
export async function createEmployee(input) {
  const normalizedEmail = input.email.toLowerCase().trim();
  const existing = await findEmployeeByEmail(normalizedEmail);
  if (existing) {
    throw new ConflictError(`An employee with email ${normalizedEmail} already exists`);
  }

  return insertEmployee({
    email:               normalizedEmail,
    name:                input.name.trim(),
    department:          normText(input.department) ?? null,
    companyMailId:       normEmail(input.companyMailId) ?? normalizedEmail,
    personalMailId:      normEmail(input.personalMailId) ?? null,
    clientCompany:       normText(input.clientCompany) ?? null,
    responsibleHrVp:     normText(input.responsibleHrVp) ?? null,
    responsibleHrVpMail: normEmail(input.responsibleHrVpMail) ?? null,
    dateOfJoining:       parseOptionalDate(input.dateOfJoining),
    phoneNumber:         normText(input.phoneNumber) ?? null,
    employeeId:          normText(input.employeeId) ?? null,
    rmName:              normText(input.rmName) ?? null,
    rmMail:              normEmail(input.rmMail) ?? null,
    isVerified:          true,
  });
}

/**
 * Update employee details (also supports verifying an Unknown sender).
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
  if (updates.name !== undefined) payload.name = updates.name.trim();
  if (updates.department !== undefined) payload.department = normText(updates.department);
  if (updates.companyMailId !== undefined) payload.companyMailId = normEmail(updates.companyMailId);
  if (updates.personalMailId !== undefined) payload.personalMailId = normEmail(updates.personalMailId);
  if (updates.clientCompany !== undefined) payload.clientCompany = normText(updates.clientCompany);
  if (updates.responsibleHrVp !== undefined) payload.responsibleHrVp = normText(updates.responsibleHrVp);
  if (updates.responsibleHrVpMail !== undefined) payload.responsibleHrVpMail = normEmail(updates.responsibleHrVpMail);
  if (updates.dateOfJoining !== undefined) payload.dateOfJoining = parseOptionalDate(updates.dateOfJoining);
  if (updates.phoneNumber !== undefined) payload.phoneNumber = normText(updates.phoneNumber);
  if (updates.employeeId !== undefined) payload.employeeId = normText(updates.employeeId);
  if (updates.rmName !== undefined) payload.rmName = normText(updates.rmName);
  if (updates.rmMail !== undefined) payload.rmMail = normEmail(updates.rmMail);
  if (updates.isVerified !== undefined) payload.isVerified = Boolean(updates.isVerified);

  // Keep primary email aligned when verifying with a companyMailId and email wasn't explicitly changed
  if (updates.email === undefined && payload.companyMailId && !employee.isVerified) {
    const existing = await findEmployeeByEmail(payload.companyMailId);
    if (!existing || existing.id === id) {
      payload.email = payload.companyMailId;
    }
  }

  return updateEmployeeQuery(id, payload);
}

/**
 * Bulk import verified employees from CSV/JSON rows.
 * Maps company_mail_id -> primary email (fallback personal_mail_id), sets is_verified = true,
 * and upgrades any matching "unknown" employee records in place.
 */
export async function importEmployees(rows) {
  return withTransaction(async (client) => {
    const imported = [];

    for (let i = 0; i < rows.length; i++) {
      const raw = rows[i] || {};
      const companyMailId = normEmail(
        raw.company_mail_id ??
          raw.companyMailId ??
          raw.EMP_OFFCIAL_MAILID ??
          raw.EMP_OFFICIAL_MAILID
      );
      const personalMailId = normEmail(
        raw.personal_mail_id ?? raw.personalMailId ?? raw.EMP_PERSONAL_MAILID
      );
      const fallbackEmail = normEmail(raw.email);
      const primaryEmail = companyMailId || personalMailId || fallbackEmail;

      if (!primaryEmail) {
        throw new AppError(
          `Row ${i + 1}: at least one of EMP_OFFCIAL_MAILID / company_mail_id or EMP_PERSONAL_MAILID / personal_mail_id is required`,
          400
        );
      }

      await upgradeUnknownPersonalEmail(client, { primaryEmail, personalMailId });

      const emp = await upsertImportedEmployee(client, {
        email:               primaryEmail,
        name:                normText(raw.employee_name ?? raw.employeeName ?? raw.EMPNAME ?? raw.name),
        department:          normText(raw.department),
        companyMailId:       companyMailId || null,
        personalMailId:      personalMailId || null,
        clientCompany:       normText(raw.client_company ?? raw.clientCompany ?? raw.CLIENTNAME),
        responsibleHrVp:     normText(
          raw.responsible_hr_bp ??
            raw.responsibleHrBp ??
            raw.responsible_hr_vp ??
            raw.responsibleHrVp ??
            raw.HRPBNAME ??
            raw.HRBPNAME
        ),
        responsibleHrVpMail: normEmail(
          raw.responsible_hr_bp_mail ??
            raw.responsibleHrBpMail ??
            raw.responsible_hr_vp_mail ??
            raw.responsibleHrVpMail ??
            raw.HRBPEMAILID ??
            raw.HRBPMAILID
        ),
        dateOfJoining:       parseOptionalDate(raw.date_of_joining ?? raw.dateOfJoining ?? raw.EMPDOJ),
        phoneNumber:         normText(raw.phone_number ?? raw.phoneNumber ?? raw.EMPCONTACTNO),
        employeeId:          normText(raw.employee_id ?? raw.employeeId ?? raw.EMPID),
        rmName:              normText(raw.RM_name ?? raw.rm_name ?? raw.rmName ?? raw.RMNAME),
        rmMail:              normEmail(raw.RM_mail ?? raw.rm_mail ?? raw.rmMail ?? raw.RMMAILID),
      });
      imported.push(emp);
    }

    return { importedCount: imported.length, employees: imported };
  });
}
