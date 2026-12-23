import { describe, it, expect } from 'vitest';
import { buildListQuery } from '../features/tickets/tickets.queries.js';
import { PERMISSIONS } from '../shared/constants.js';

describe('buildListQuery (Task 17 unit test)', () => {
  const adminActor = {
    id: 'admin-1',
    permissions: new Set([PERMISSIONS.TICKET_READ_ALL, PERMISSIONS.TICKET_READ_OWN]),
  };

  const agentActor = {
    id: 'agent-1',
    permissions: new Set([PERMISSIONS.TICKET_READ_OWN]),
  };

  it('admin query has no assignee scope filter', () => {
    const { sql, params } = buildListQuery(adminActor, {});
    expect(sql).not.toContain('t.assignee_id = $1');
    expect(params).toEqual([25, 0]);
  });

  it('agent query filters strictly to assignee_id = $1 (hides unassigned)', () => {
    const { sql, params, countSql, countParams } = buildListQuery(agentActor, {});
    expect(sql).toContain('t.assignee_id = $1');
    expect(sql).not.toContain('t.assignee_id IS NULL');
    expect(countSql).toContain('t.assignee_id = $1');
    expect(countSql).not.toContain('t.assignee_id IS NULL');
    expect(params).toEqual(['agent-1', 25, 0]);
    expect(countParams).toEqual(['agent-1']);
  });

  it('rejects invalid sort column with 400 error', () => {
    expect(() => buildListQuery(adminActor, { sort: 'drop_table' })).toThrow(/Invalid sort column/);
  });

  it('applies status, priority, and search filters safely with params', () => {
    const { sql, params } = buildListQuery(agentActor, {
      status: 'open',
      priority: 'high',
      q: 'payroll',
      page: 2,
    });
    expect(sql).toContain('t.status = $2');
    expect(sql).toContain('t.priority = $3');
    expect(sql).toContain('ILIKE $4');
    expect(params).toEqual(['agent-1', 'open', 'high', '%payroll%', 25, 25]);
  });
});
