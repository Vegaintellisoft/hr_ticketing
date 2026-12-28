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
 * Append RBAC scope condition for non-admin users:
 * assigned to actor OR requester's HR BP email (employees.responsible_hr_vp_mail) matches actor.email.
 */
function appendActorScope(actor, params, conditions) {
  if (actor.permissions.has(PERMISSIONS.TICKET_READ_ALL)) return;
  params.push(actor.id);
  const idParam = `$${params.length}`;
  const actorEmail = (actor.email || '').trim().toLowerCase();
  if (actorEmail) {
    params.push(actorEmail);
    const emailParam = `$${params.length}`;
    conditions.push(`(t.assignee_id = ${idParam} OR LOWER(TRIM(e.responsible_hr_vp_mail)) = ${emailParam})`);
  } else {
    conditions.push(`t.assignee_id = ${idParam}`);
  }
}

/**
 * Fetch scoped dashboard KPI counts, status/priority breakdowns, role report, and 5 most recently updated tickets.
 * @param {{ id: string, email?: string, roles?: string[], permissions: Set<string> }} actor
 */
export async function fetchDashboardStats(actor) {
  const hasReadAll = actor.permissions.has(PERMISSIONS.TICKET_READ_ALL);
  const params = [];
  const conditions = [];
  appendActorScope(actor, params, conditions);
  const ticketWhere = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const empJoin = hasReadAll ? '' : 'LEFT JOIN employees e ON e.id = t.requester_id';

  const countsSql = `
    SELECT
      COUNT(*) FILTER (WHERE t.status IN ('open', 'pending'))::int          AS total_open,
      COUNT(*) FILTER (WHERE t.status IN ('resolved', 'closed'))::int       AS total_resolved,
      COUNT(*) FILTER (WHERE t.priority = 'urgent' AND t.status = 'open')::int AS urgent_tickets,
      COUNT(*) FILTER (WHERE t.assignee_id IS NULL)::int                    AS unassigned_tickets
    FROM tickets t
    ${empJoin}
    ${ticketWhere}
  `;

  const statusSql = `
    SELECT t.status, COUNT(*)::int AS count
    FROM tickets t
    ${empJoin}
    ${ticketWhere}
    GROUP BY t.status
  `;

  const prioritySql = `
    SELECT t.priority, COUNT(*)::int AS count
    FROM tickets t
    ${empJoin}
    ${ticketWhere}
    GROUP BY t.priority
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
    ${empJoin}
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
    SELECT t.id, t.public_ref, t.subject, t.status, t.priority, t.updated_at, t.last_message_at
    FROM tickets t
    ${empJoin}
    ${ticketWhere}
    ORDER BY t.updated_at DESC, t.created_at DESC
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
 * Append optional dashboard report filters (category, subcategory, priority, date range) to SQL conditions.
 */
function appendReportFilters(params, conditions, filters = {}) {
  if (filters.priority) {
    params.push(filters.priority);
    conditions.push(`t.priority = $${params.length}`);
  }
  if (filters.categoryId) {
    params.push(filters.categoryId);
    conditions.push(`t.category_id = $${params.length}`);
  }
  if (filters.subcategoryId) {
    params.push(filters.subcategoryId);
    conditions.push(`t.subcategory_id = $${params.length}`);
  }
  if (filters.fromDate) {
    params.push(filters.fromDate);
    conditions.push(`t.created_at::date >= $${params.length}::date`);
  }
  if (filters.toDate) {
    params.push(filters.toDate);
    conditions.push(`t.created_at::date <= $${params.length}::date`);
  }
}

/**
 * Fetch filtered role-wise ticket counts (scoped by RBAC).
 * @param {{ id: string, roles?: string[], permissions: Set<string> }} actor
 * @param {{ categoryId?: string, subcategoryId?: string, priority?: string, fromDate?: string, toDate?: string }} filters
 */
export async function fetchRoleBreakdown(actor, filters = {}) {
  const hasReadAll = actor.permissions.has(PERMISSIONS.TICKET_READ_ALL);
  const params = [];
  const conditions = [];

  appendActorScope(actor, params, conditions);
  const empJoin = hasReadAll ? '' : 'LEFT JOIN employees e ON e.id = t.requester_id';

  appendReportFilters(params, conditions, filters);
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const sql = `
    SELECT
      COALESCE(ur.role_name, 'unassigned') AS role,
      COUNT(*) FILTER (WHERE t.status = 'open')::int     AS open_count,
      COUNT(*) FILTER (WHERE t.status = 'pending')::int  AS in_progress_count,
      COUNT(*) FILTER (WHERE t.status = 'resolved')::int AS resolved_count,
      COUNT(*) FILTER (WHERE t.status = 'closed')::int   AS closed_count,
      COUNT(*)::int                                      AS total_count
    FROM tickets t
    ${empJoin}
    LEFT JOIN LATERAL (
      SELECT r.name AS role_name
      FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = t.assignee_id
      ORDER BY r.created_at ASC
      LIMIT 1
    ) ur ON true
    ${where}
    GROUP BY COALESCE(ur.role_name, 'unassigned')
  `;

  const { rows } = await query(sql, params);
  const roleMap = new Map(rows.map((r) => [r.role, r]));
  const rolesToInclude = hasReadAll
    ? ROLE_ORDER
    : (actor.roles?.length ? actor.roles : [...new Set(rows.map((r) => r.role))]);

  return rolesToInclude.map((r) => buildRoleRow(r, roleMap.get(r)));
}

/**
 * Fetch per-user ticket counts for the Role-Wise Excel export (scoped by RBAC and optional filters).
 * @param {{ id: string, permissions: Set<string> }} actor
 * @param {{ categoryId?: string, subcategoryId?: string, priority?: string, fromDate?: string, toDate?: string }} filters
 */
export async function fetchRoleReportStaffRows(actor, filters = {}) {
  const hasReadAll = actor.permissions.has(PERMISSIONS.TICKET_READ_ALL);
  const params = [];
  let userWhere = '';
  const joinConditions = ['t.assignee_id = u.id'];

  if (!hasReadAll) {
    params.push(actor.id);
    userWhere = 'WHERE u.id = $1';
  }

  appendReportFilters(params, joinConditions, filters);

  const sql = `
    SELECT
      u.id,
      u.name,
      u.email,
      u.is_active,
      COALESCE(ur.role_name, 'unassigned')                  AS role,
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
    LEFT JOIN tickets t ON ${joinConditions.join(' AND ')}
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

/**
 * Fetch detailed ticket state rows for Excel drill-down exports, scoped by RBAC.
 * @param {{ id: string, permissions: Set<string> }} actor
 * @param {{ kpi?: string, status?: string, priority?: string, role?: string, ticketId?: string }} filters
 */
export async function fetchDetailedTicketsForReport(actor, filters = {}) {
  const params = [];
  const conditions = [];

  appendActorScope(actor, params, conditions);

  if (filters.ticketId) {
    params.push(filters.ticketId);
    conditions.push(`t.id = $${params.length}`);
  }

  if (filters.kpi === 'open') {
    conditions.push(`t.status IN ('open', 'pending')`);
  } else if (filters.kpi === 'urgent') {
    conditions.push(`t.priority = 'urgent' AND t.status = 'open'`);
  } else if (filters.kpi === 'unassigned') {
    conditions.push(`t.assignee_id IS NULL`);
  } else if (filters.kpi === 'resolved') {
    conditions.push(`t.status IN ('resolved', 'closed')`);
  }

  if (filters.status) {
    params.push(filters.status);
    conditions.push(`t.status = $${params.length}`);
  }

  appendReportFilters(params, conditions, filters);

  if (filters.role === 'unassigned') {
    conditions.push(`t.assignee_id IS NULL`);
  } else if (filters.role) {
    params.push(filters.role);
    conditions.push(`ur.role_name = $${params.length}`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const sql = `
    SELECT
      t.id,
      t.public_ref,
      t.subject,
      t.status,
      t.priority,
      c.name                    AS category_name,
      sc.name                   AS subcategory_name,
      t.suppress_email,
      t.created_at,
      t.updated_at,
      t.last_message_at,
      t.resolved_at,
      e.name                    AS requester_name,
      e.email                   AS requester_email,
      e.employee_id             AS employee_code,
      e.client_company          AS client_company,
      e.department              AS department,
      e.responsible_hr_vp       AS responsible_hr_bp,
      e.rm_name                 AS rm_name,
      u.name                    AS assignee_name,
      u.email                   AS assignee_email,
      COALESCE(ur.role_name, 'unassigned') AS assigned_role,
      COALESCE(ms.total_messages, 0)::int  AS total_messages,
      COALESCE(ms.inbound_count, 0)::int   AS inbound_count,
      COALESCE(ms.outbound_count, 0)::int  AS outbound_count,
      COALESCE(ms.internal_count, 0)::int  AS internal_count,
      lm.body                   AS last_message_body,
      lm.direction              AS last_message_direction,
      lm.author_type            AS last_message_author_type,
      lm.author_name            AS last_message_author_name,
      ev.last_event_type        AS last_event_type,
      ev.last_event_at          AS last_event_at
    FROM tickets t
    LEFT JOIN employees e             ON e.id = t.requester_id
    LEFT JOIN hr_users  u             ON u.id = t.assignee_id
    LEFT JOIN ticket_categories c     ON c.id = t.category_id
    LEFT JOIN ticket_subcategories sc ON sc.id = t.subcategory_id
    LEFT JOIN LATERAL (
      SELECT r.name AS role_name
      FROM user_roles ur2
      JOIN roles r ON r.id = ur2.role_id
      WHERE ur2.user_id = t.assignee_id
      ORDER BY r.created_at ASC
      LIMIT 1
    ) ur ON true
    LEFT JOIN LATERAL (
      SELECT
        COUNT(*)                                          AS total_messages,
        COUNT(*) FILTER (WHERE m.direction = 'inbound')   AS inbound_count,
        COUNT(*) FILTER (WHERE m.direction = 'outbound')  AS outbound_count,
        COUNT(*) FILTER (WHERE m.direction = 'internal')  AS internal_count
      FROM messages m
      WHERE m.ticket_id = t.id
    ) ms ON true
    LEFT JOIN LATERAL (
      SELECT
        m.body,
        m.direction,
        m.author_type,
        COALESCE(hu.name, emp.name, m.author_type) AS author_name
      FROM messages m
      LEFT JOIN hr_users  hu  ON hu.id = m.author_id  AND m.author_type = 'hr'
      LEFT JOIN employees emp ON emp.id = m.author_id AND m.author_type = 'employee'
      WHERE m.ticket_id = t.id
      ORDER BY m.created_at DESC
      LIMIT 1
    ) lm ON true
    LEFT JOIN LATERAL (
      SELECT te.event_type AS last_event_type, te.created_at AS last_event_at
      FROM ticket_events te
      WHERE te.ticket_id = t.id
      ORDER BY te.created_at DESC
      LIMIT 1
    ) ev ON true
    ${where}
    ORDER BY t.updated_at DESC, t.created_at DESC
  `;

  const { rows } = await query(sql, params);
  return rows.map((r) => ({
    id:                    r.id,
    publicRef:             r.public_ref,
    subject:               r.subject,
    status:                r.status,
    priority:              r.priority,
    categoryName:          r.category_name ?? null,
    subcategoryName:       r.subcategory_name ?? null,
    suppressEmail:         Boolean(r.suppress_email),
    createdAt:             r.created_at,
    updatedAt:             r.updated_at,
    lastMessageAt:         r.last_message_at,
    resolvedAt:            r.resolved_at ?? null,
    requesterName:         r.requester_name ?? null,
    requesterEmail:        r.requester_email ?? null,
    employeeCode:          r.employee_code ?? null,
    clientCompany:         r.client_company ?? null,
    department:            r.department ?? null,
    responsibleHrBp:       r.responsible_hr_bp ?? null,
    rmName:                r.rm_name ?? null,
    assigneeName:          r.assignee_name ?? null,
    assigneeEmail:         r.assignee_email ?? null,
    assignedRole:          r.assigned_role ?? 'unassigned',
    totalMessages:         Number(r.total_messages ?? 0),
    inboundCount:          Number(r.inbound_count ?? 0),
    outboundCount:         Number(r.outbound_count ?? 0),
    internalCount:         Number(r.internal_count ?? 0),
    lastMessageBody:       r.last_message_body ?? null,
    lastMessageDirection:  r.last_message_direction ?? null,
    lastMessageAuthorType: r.last_message_author_type ?? null,
    lastMessageAuthorName: r.last_message_author_name ?? null,
    lastEventType:         r.last_event_type ?? null,
    lastEventAt:           r.last_event_at ?? null,
  }));
}
