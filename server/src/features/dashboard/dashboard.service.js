import {
  fetchDashboardStats,
  fetchRoleBreakdown,
  fetchRoleReportStaffRows,
  fetchDetailedTicketsForReport,
} from './dashboard.queries.js';
import { buildXlsxBuffer } from '../../lib/xlsx.js';

const ROLE_LABELS = {
  admin: 'Admin',
  hr: 'HR',
  finance: 'Finance',
  business_management: 'Business Management',
  unassigned: 'Unassigned',
};

const STATUS_LABELS = {
  open: 'Open',
  pending: 'In Progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

const PRIORITY_LABELS = {
  urgent: 'Urgent',
  high: 'High',
  normal: 'Normal',
  low: 'Low',
};

function formatRoleLabel(role) {
  return ROLE_LABELS[role] ?? role;
}

function formatStatusLabel(status) {
  return STATUS_LABELS[status] ?? status;
}

function formatPriorityLabel(priority) {
  return PRIORITY_LABELS[priority] ?? priority;
}

function formatTimestamp(ts) {
  if (!ts) return '';
  const d = ts instanceof Date ? ts : new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function cleanSnippet(text, maxLen = 400) {
  if (!text) return '';
  const compact = String(text).replace(/\s+/g, ' ').trim();
  return compact.length > maxLen ? `${compact.slice(0, maxLen - 1)}…` : compact;
}

function buildTicketDetailsSheet(tickets) {
  return {
    name: 'Ticket Details',
    columns: [
      { header: 'Ticket Ref', width: 14 },
      { header: 'Subject', width: 42 },
      { header: 'Status', width: 14 },
      { header: 'Priority', width: 12 },
      { header: 'Category', width: 22 },
      { header: 'Subcategory', width: 22 },
      { header: 'Role', width: 22 },
      { header: 'Assignee', width: 20 },
      { header: 'Requester', width: 24 },
      { header: 'Requester Email', width: 30 },
      { header: 'Latest Message', width: 52 },
      { header: 'Created Date', width: 20 },
      { header: 'Last Activity', width: 20 },
      { header: 'Resolved Date', width: 20 },
    ],
    rows: tickets.map((t) => [
      t.publicRef,
      t.subject,
      formatStatusLabel(t.status),
      formatPriorityLabel(t.priority),
      t.categoryName || '',
      t.subcategoryName || '',
      formatRoleLabel(t.assignedRole),
      t.assigneeName || 'Unassigned',
      t.requesterName || 'Employee',
      t.requesterEmail || '',
      cleanSnippet(t.lastMessageBody),
      formatTimestamp(t.createdAt),
      formatTimestamp(t.lastMessageAt),
      formatTimestamp(t.resolvedAt),
    ]),
  };
}

/**
 * Get structured ticket detail rows for the in-app Dashboard Excel Sheet viewer (RBAC scoped).
 * @param {{ id: string, roles?: string[], permissions: Set<string> }} actor
 * @param {{ kpi?: string, status?: string, priority?: string, role?: string, ticketId?: string }} filters
 */
export async function getDetailedTicketsReport(actor, filters = {}) {
  const rows = await fetchDetailedTicketsForReport(actor, filters);
  return {
    count: rows.length,
    tickets: rows.map((t) => ({
      id:                    t.id,
      publicRef:             t.publicRef,
      subject:               t.subject,
      status:                t.status,
      priority:              t.priority,
      categoryName:          t.categoryName || null,
      subcategoryName:       t.subcategoryName || null,
      assignedRole:          t.assignedRole,
      assigneeName:          t.assigneeName || null,
      requesterName:         t.requesterName || null,
      requesterEmail:        t.requesterEmail || null,
      latestMessage:         cleanSnippet(t.lastMessageBody, 500),
      lastMessageAuthorName: t.lastMessageAuthorName || null,
      lastMessageDirection:  t.lastMessageDirection || null,
      createdAt:             t.createdAt,
      lastMessageAt:         t.lastMessageAt,
      updatedAt:             t.updatedAt,
      resolvedAt:            t.resolvedAt,
    })),
  };
}

/**
 * Get dashboard stats scoped to the authenticated actor's permissions.
 * @param {{ id: string, roles?: string[], permissions: Set<string> }} actor
 */
export async function getDashboardStats(actor) {
  return fetchDashboardStats(actor);
}

/**
 * Get filtered role-wise ticket counts (RBAC scoped).
 */
export async function getRoleBreakdown(actor, filters = {}) {
  const roleBreakdown = await fetchRoleBreakdown(actor, filters);
  return { roleBreakdown };
}

/**
 * Build a multi-sheet .xlsx Buffer containing role summary, staff breakdown, and full ticket details.
 * @param {{ id: string, roles?: string[], permissions: Set<string> }} actor
 * @param {{ categoryId?: string, subcategoryId?: string, priority?: string, fromDate?: string, toDate?: string }} filters
 * @returns {Promise<{ buffer: Buffer, filename: string }>}
 */
export async function exportRoleReportXlsx(actor, filters = {}) {
  const [roleBreakdown, staffRows, detailedTickets] = await Promise.all([
    fetchRoleBreakdown(actor, filters),
    fetchRoleReportStaffRows(actor, filters),
    fetchDetailedTicketsForReport(actor, filters),
  ]);

  const roleRows = roleBreakdown.map((r) => [
    formatRoleLabel(r.role),
    r.open,
    r.inProgress,
    r.resolved,
    r.closed,
    r.total,
  ]);

  const roleTotals = roleBreakdown.reduce(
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
    buildTicketDetailsSheet(detailedTickets),
  ]);

  const today = new Date().toISOString().slice(0, 10);
  return {
    buffer,
    filename: `role-wise-ticket-report-${today}.xlsx`,
  };
}

/**
 * Build a filtered .xlsx drill-down report for any clicked Dashboard metric/chart/role cell.
 * @param {{ id: string, name?: string, email?: string, roles?: string[], permissions: Set<string> }} actor
 * @param {{ kpi?: string, status?: string, priority?: string, role?: string, ticketId?: string }} filters
 */
export async function exportDetailedTicketsReportXlsx(actor, filters = {}) {
  const tickets = await fetchDetailedTicketsForReport(actor, filters);

  const countBy = (items, keyFn) => {
    const map = new Map();
    for (const item of items) {
      const k = keyFn(item);
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    return map;
  };

  const statusCounts = countBy(tickets, (t) => formatStatusLabel(t.status));
  const priorityCounts = countBy(tickets, (t) => formatPriorityLabel(t.priority));
  const roleCounts = countBy(tickets, (t) => formatRoleLabel(t.assignedRole));

  const filterDesc = [
    filters.kpi ? `KPI=${filters.kpi}` : null,
    filters.role ? `Role=${formatRoleLabel(filters.role)}` : null,
    filters.status ? `Status=${formatStatusLabel(filters.status)}` : null,
    filters.priority ? `Priority=${formatPriorityLabel(filters.priority)}` : null,
    filters.categoryId ? `Category=${tickets[0]?.categoryName || filters.categoryId}` : null,
    filters.subcategoryId ? `Subcategory=${tickets[0]?.subcategoryName || filters.subcategoryId}` : null,
    filters.fromDate ? `From=${filters.fromDate}` : null,
    filters.toDate ? `To=${filters.toDate}` : null,
    filters.ticketId ? `Ticket=${tickets[0]?.publicRef || filters.ticketId}` : null,
  ]
    .filter(Boolean)
    .join(', ') || 'All Accessible Tickets';

  const summaryRows = [
    ['Filter Applied', filterDesc, ''],
    ['Exported By', `${actor.name || 'User'} (${actor.email || ''})`, ''],
    ['Exported At', formatTimestamp(new Date()), ''],
    ['Total Matching Tickets', tickets.length, ''],
    ['', '', ''],
    ['Breakdown by Status', 'Count', ''],
    ...['Open', 'In Progress', 'Resolved', 'Closed'].map((label) => [
      label,
      statusCounts.get(label) ?? 0,
      '',
    ]),
    ['', '', ''],
    ['Breakdown by Priority', 'Count', ''],
    ...['Urgent', 'High', 'Normal', 'Low'].map((label) => [
      label,
      priorityCounts.get(label) ?? 0,
      '',
    ]),
    ['', '', ''],
    ['Breakdown by Assigned Role', 'Count', ''],
    ...['Admin', 'HR', 'Finance', 'Business Management', 'Unassigned'].map((label) => [
      label,
      roleCounts.get(label) ?? 0,
      '',
    ]),
  ];

  const slugParts = [
    'tickets',
    filters.kpi,
    filters.role,
    filters.status === 'pending' ? 'in-progress' : filters.status,
    filters.priority,
    tickets.length === 1 && filters.ticketId ? tickets[0].publicRef?.toLowerCase() : null,
    new Date().toISOString().slice(0, 10),
  ]
    .filter(Boolean)
    .map((p) => String(p).replace(/[^a-z0-9_-]/gi, '-'));

  const buffer = buildXlsxBuffer([
    buildTicketDetailsSheet(tickets),
    {
      name: 'State Summary',
      columns: [
        { header: 'Metric / Category', width: 30 },
        { header: 'Value / Count', width: 38 },
        { header: 'Notes', width: 16 },
      ],
      rows: summaryRows,
    },
  ]);

  return {
    buffer,
    filename: `${slugParts.join('-')}.xlsx`,
  };
}
