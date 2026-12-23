import { query } from '../../db.js';
import { PERMISSIONS, ROLES } from '../../shared/constants.js';

const ROLE_ORDER = [...ROLES, 'unassigned'];

/**
 * Map a raw role-count row to camelCase.
 */
function buildRoleRow(role, row) {
  return {
    role,
    open:       Number(row?.open_count ?? 0),
    inProgress: Number(row?.in_progress_count ?? 0),
    resolved:   Number(row?.resolved_count ?? 0),
    closed:     Number(row?.closed_count ?? 0),
    total:      Number(row?.total_count ?? 0),
  };
}

/**
 * Fetch scoped dashboard KPI counts, status/priority breakdowns, role report, and 5 most recently updated tickets.
 * @param {{ id: string, roles?: string[], permissions: Set<string> }} actor
 */
export async function fetchDashboardStats(actor) {
  const hasReadAll = actor.permissions.has(PERMISSIONS.TICKET_READ_ALL);
  const params = [];
  let where = '';
  let ticketWhere = '';

  if (!hasReadAll) {
    params.push(actor.id);
    where = 'WHERE assignee_id = $1';
    ticketWhere = 'WHERE t.assignee_id = $1';
  }

  const countsSql = `
    SELECT
      COUNT(*) FILTER (WHERE status IN ('open', 'pending'))::int       AS total_open,
      COUNT(*) FILTER (WHERE status IN ('resolved', 'closed'))::int    AS total_resolved,
      COUNT(*) FILTER (WHERE priority = 'urgent' AND status = 'open')::int AS urgent_tickets,
      COUNT(*) FILTER (WHERE assignee_id IS NULL)::int                 AS unassigned_tickets
    FROM tickets
    ${where}
  `;

  const statusSql = `
    SELECT status, COUNT(*)::int AS count
    FROM tickets
    ${where}
    GROUP BY status
  `;

  const prioritySql = `
    SELECT priority, COUNT(*)::int AS count
    FROM tickets
    ${where}
    GROUP BY priority
  `;

  const roleSql = `
    SELECT
      COALESCE(ur.role_name, 'unassigned') AS role,
      COUNT(*) FILTER (WHERE t.status = 'open')::int     AS open_count,
      COUNT(*) FILTER (WHERE t.status = 'pending')::int  AS in_progress_count,
      COUNT(*) FILTER (WHERE t.status = 'resolved')::int AS resolved_count,
      COUNT(*) FILTER (WHERE t.status = 'closed')::int   AS closed_count,
      COUNT(*)::int                                      AS total_count
    FROM tickets t
    LEFT JOIN LATERAL (
      SELECT r.name AS role_name
      FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = t.assignee_id
      ORDER BY r.created_at ASC
      LIMIT 1
    ) ur ON true
    ${ticketWhere}
    GROUP BY COALESCE(ur.role_name, 'unassigned')
  `;

  const recentSql = `
    SELECT id, public_ref, subject, status, priority, updated_at, last_message_at
    FROM tickets
    ${where}
    ORDER BY updated_at DESC, created_at DESC
    LIMIT 5
  `;

  const [countsRes, statusRes, priorityRes, roleRes, recentRes] = await Promise.all([
    query(countsSql, params),
    query(statusSql, params),
    query(prioritySql, params),
    query(roleSql, params),
    query(recentSql, params),
  ]);

  const counts = countsRes.rows[0] || {};
  const statusMap = new Map(statusRes.rows.map((r) => [r.status, Number(r.count)]));
  const priorityMap = new Map(priorityRes.rows.map((r) => [r.priority, Number(r.count)]));
  const roleMap = new Map(roleRes.rows.map((r) => [r.role, r]));

  const rolesToInclude = hasReadAll
    ? ROLE_ORDER
    : (actor.roles?.length ? actor.roles : [...new Set(roleRes.rows.map((r) => r.role))]);

  const roleBreakdown = rolesToInclude.map((r) => buildRoleRow(r, roleMap.get(r)));

  return {
    totalOpen:         Number(counts.total_open ?? 0),
    totalResolved:     Number(counts.total_resolved ?? 0),
    urgentTickets:     Number(counts.urgent_tickets ?? 0),
    unassignedTickets: Number(counts.unassigned_tickets ?? 0),
    ticketsByStatus: [
      { status: 'open',     count: statusMap.get('open') ?? 0 },
      { status: 'pending',  count: statusMap.get('pending') ?? 0 },
      { status: 'resolved', count: statusMap.get('resolved') ?? 0 },
      { status: 'closed',   count: statusMap.get('closed') ?? 0 },
    ],
    ticketsByPriority: [
      { priority: 'urgent', count: priorityMap.get('urgent') ?? 0 },
      { priority: 'high',   count: priorityMap.get('high') ?? 0 },
      { priority: 'normal', count: priorityMap.get('normal') ?? 0 },
      { priority: 'low',    count: priorityMap.get('low') ?? 0 },
    ],
    roleBreakdown,
    recentTickets: recentRes.rows.map((r) => ({
      id:        r.id,
      ref:       r.public_ref,
      subject:   r.subject,
      status:    r.status,
      priority:  r.priority,
      updatedAt: r.updated_at,
    })),
  };
}

/**
 * Fetch per-user ticket counts for the Role-Wise Excel export (scoped by RBAC).
 * @param {{ id: string, permissions: Set<string> }} actor
 */
export async function fetchRoleReportStaffRows(actor) {
  const hasReadAll = actor.permissions.has(PERMISSIONS.TICKET_READ_ALL);
  const params = [];
  let userWhere = '';

  if (!hasReadAll) {
    params.push(actor.id);
    userWhere = 'WHERE u.id = $1';
  }

  const sql = `
    SELECT
      u.id,
      u.name,
      u.email,
      u.is_active,
      COALESCE(ur.role_name, 'unassigned')               AS role,
      COUNT(t.id) FILTER (WHERE t.status = 'open')::int     AS open_count,
      COUNT(t.id) FILTER (WHERE t.status = 'pending')::int  AS in_progress_count,
      COUNT(t.id) FILTER (WHERE t.status = 'resolved')::int AS resolved_count,
      COUNT(t.id) FILTER (WHERE t.status = 'closed')::int   AS closed_count,
      COUNT(t.id)::int                                      AS total_count
    FROM hr_users u
    LEFT JOIN LATERAL (
      SELECT r.name AS role_name
      FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = u.id
      ORDER BY r.created_at ASC
      LIMIT 1
    ) ur ON true
    LEFT JOIN tickets t ON t.assignee_id = u.id
    ${userWhere}
    GROUP BY u.id, u.name, u.email, u.is_active, ur.role_name
    ORDER BY
      CASE COALESCE(ur.role_name, 'unassigned')
        WHEN 'admin' THEN 1
        WHEN 'hr' THEN 2
        WHEN 'finance' THEN 3
        WHEN 'business_management' THEN 4
        ELSE 5
      END,
      u.name ASC
  `;

  const { rows } = await query(sql, params);
  return rows.map((r) => ({
    id:         r.id,
    name:       r.name,
    email:      r.email,
    isActive:   Boolean(r.is_active),
    role:       r.role,
    open:       Number(r.open_count ?? 0),
    inProgress: Number(r.in_progress_count ?? 0),
    resolved:   Number(r.resolved_count ?? 0),
    closed:     Number(r.closed_count ?? 0),
    total:      Number(r.total_count ?? 0),
  }));
}
