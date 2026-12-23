import { fetchDashboardStats, fetchRoleReportStaffRows } from './dashboard.queries.js';
import { buildXlsxBuffer } from '../../lib/xlsx.js';

const ROLE_LABELS = {
  admin: 'Admin',
  hr: 'HR',
  finance: 'Finance',
  business_management: 'Business Management',
  unassigned: 'Unassigned',
};

function formatRoleLabel(role) {
  return ROLE_LABELS[role] ?? role;
}

/**
 * Get dashboard stats scoped to the authenticated actor's permissions.
 * @param {{ id: string, roles?: string[], permissions: Set<string> }} actor
 */
export async function getDashboardStats(actor) {
  return fetchDashboardStats(actor);
}

/**
 * Build a multi-sheet .xlsx Buffer containing role-wise and staff-wise ticket reports.
 * @param {{ id: string, roles?: string[], permissions: Set<string> }} actor
 * @returns {Promise<{ buffer: Buffer, filename: string }>}
 */
export async function exportRoleReportXlsx(actor) {
  const [stats, staffRows] = await Promise.all([
    fetchDashboardStats(actor),
    fetchRoleReportStaffRows(actor),
  ]);

  const roleRows = stats.roleBreakdown.map((r) => [
    formatRoleLabel(r.role),
    r.open,
    r.inProgress,
    r.resolved,
    r.closed,
    r.total,
  ]);

  const roleTotals = stats.roleBreakdown.reduce(
    (acc, r) => ({
      open: acc.open + r.open,
      inProgress: acc.inProgress + r.inProgress,
      resolved: acc.resolved + r.resolved,
      closed: acc.closed + r.closed,
      total: acc.total + r.total,
    }),
    { open: 0, inProgress: 0, resolved: 0, closed: 0, total: 0 }
  );

  roleRows.push([
    'Total',
    roleTotals.open,
    roleTotals.inProgress,
    roleTotals.resolved,
    roleTotals.closed,
    roleTotals.total,
  ]);

  const staffSheetRows = staffRows.map((s) => [
    s.name,
    s.email,
    formatRoleLabel(s.role),
    s.isActive ? 'Active' : 'Inactive',
    s.open,
    s.inProgress,
    s.resolved,
    s.closed,
    s.total,
  ]);

  const staffTotals = staffRows.reduce(
    (acc, s) => ({
      open: acc.open + s.open,
      inProgress: acc.inProgress + s.inProgress,
      resolved: acc.resolved + s.resolved,
      closed: acc.closed + s.closed,
      total: acc.total + s.total,
    }),
    { open: 0, inProgress: 0, resolved: 0, closed: 0, total: 0 }
  );

  staffSheetRows.push([
    'Total Assigned',
    '',
    '',
    '',
    staffTotals.open,
    staffTotals.inProgress,
    staffTotals.resolved,
    staffTotals.closed,
    staffTotals.total,
  ]);

  const buffer = buildXlsxBuffer([
    {
      name: 'Role Summary',
      columns: [
        { header: 'Role', width: 24 },
        { header: 'Open', width: 14 },
        { header: 'In Progress', width: 14 },
        { header: 'Resolved', width: 14 },
        { header: 'Closed', width: 14 },
        { header: 'Total', width: 14 },
      ],
      rows: roleRows,
      boldLastRow: true,
    },
    {
      name: 'Staff Breakdown',
      columns: [
        { header: 'Name', width: 22 },
        { header: 'Email', width: 32 },
        { header: 'Role', width: 24 },
        { header: 'Account Status', width: 16 },
        { header: 'Open', width: 12 },
        { header: 'In Progress', width: 14 },
        { header: 'Resolved', width: 12 },
        { header: 'Closed', width: 12 },
        { header: 'Total', width: 12 },
      ],
      rows: staffSheetRows,
      boldLastRow: true,
    },
  ]);

  const today = new Date().toISOString().slice(0, 10);
  return {
    buffer,
    filename: `role-wise-ticket-report-${today}.xlsx`,
  };
}
