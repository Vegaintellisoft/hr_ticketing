import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import api from '../lib/api'
import { usePermission } from '../context/AuthContext'
import { PERMISSIONS } from '../lib/permissions'

interface Ticket {
  id: string
  publicRef: string
  subject: string
  status: string
  priority: string
  requesterName: string | null
  assigneeName: string | null
  lastMessageAt: string
}

export default function TicketListPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const page     = Number(searchParams.get('page') || 1)
  const status   = searchParams.get('status') || ''
  const priority = searchParams.get('priority') || ''
  const assignee = searchParams.get('assignee') || ''
  const sort     = searchParams.get('sort') || 'last_message_at'
  const q        = searchParams.get('q') || ''

  const canManageUsers = usePermission(PERMISSIONS.USER_MANAGE)

  const { data: hrUsers } = useQuery({
    queryKey: ['hr-users'],
    queryFn: () => api.get('/hr-users').then((r) => r.data.data ?? []),
    enabled: canManageUsers,
  })

  const { data, isLoading, isError } = useQuery({
    queryKey: ['tickets', { page, status, priority, assignee, sort, q }],
    queryFn: () =>
      api.get('/tickets', {
        params: {
          page,
          sort,
          ...(status ? { status } : {}),
          ...(priority ? { priority } : {}),
          ...(assignee ? { assignee } : {}),
          ...(q ? { q } : {}),
        },
      }).then((r) => r.data),
  })

  const setFilter = (key: string, val: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      if (val) next.set(key, val); else next.delete(key)
      next.set('page', '1')
      return next
    })
  }

  const setPage = (p: number) =>
    setSearchParams((prev) => { const n = new URLSearchParams(prev); n.set('page', String(p)); return n })

  const statusBadge: Record<string, string> = {
    open: '#3b82f6', pending: '#f59e0b', resolved: '#10b981', closed: '#6b7280',
  }
  const priorityBadge: Record<string, string> = {
    low: '#6b7280', normal: '#3b82f6', high: '#f59e0b', urgent: '#ef4444',
  }

  return (
    <div>
      <h2 style={{ marginTop: 0 }}>Tickets</h2>

      {/* Filters */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
        <input
          placeholder="Search subject or ref…"
          value={q}
          onChange={(e) => setFilter('q', e.target.value)}
          style={inputStyle}
        />
        <select value={status} onChange={(e) => setFilter('status', e.target.value)} style={inputStyle}>
          <option value="">All statuses</option>
          {['open','pending','resolved','closed'].map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select value={priority} onChange={(e) => setFilter('priority', e.target.value)} style={inputStyle}>
          <option value="">All priorities</option>
          {['low','normal','high','urgent'].map(p => <option key={p} value={p}>{p}</option>)}
        </select>
        {canManageUsers && (
          <select value={assignee} onChange={(e) => setFilter('assignee', e.target.value)} style={inputStyle}>
            <option value="">All assignees</option>
            {(hrUsers ?? []).map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        )}
        <select value={sort} onChange={(e) => setFilter('sort', e.target.value)} style={inputStyle}>
          <option value="last_message_at">Sort: Last Activity</option>
          <option value="created_at">Sort: Created</option>
          <option value="priority">Sort: Priority</option>
          <option value="status">Sort: Status</option>
        </select>
      </div>

      {/* Table / Skeleton / Empty */}
      {isError ? (
        <div style={emptyState}>Failed to load tickets. Please refresh.</div>
      ) : isLoading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {[1, 2, 3, 4, 5].map((i) => <div key={i} style={skeletonRow} />)}
        </div>
      ) : !data?.data?.length ? (
        <div style={emptyState}>No tickets match your filters.</div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff', borderRadius: 8, overflow: 'hidden' }}>
          <thead>
            <tr style={{ background: '#f3f4f6', textAlign: 'left' }}>
              <th style={th}>Ref</th>
              <th style={th}>Subject</th>
              <th style={th}>Status</th>
              <th style={th}>Priority</th>
              <th style={th}>Requester</th>
              <th style={th}>Assignee</th>
              <th style={th}>Last Activity</th>
            </tr>
          </thead>
          <tbody>
            {data.data.map((t: Ticket) => (
              <tr key={t.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
                <td style={td}><Link to={`/tickets/${t.id}`} style={{ color: '#4f46e5', textDecoration: 'none', fontWeight: 600 }}>{t.publicRef}</Link></td>
                <td style={td}>{t.subject}</td>
                <td style={td}><span style={{ ...badge, background: statusBadge[t.status] }}>{t.status}</span></td>
                <td style={td}><span style={{ ...badge, background: priorityBadge[t.priority] }}>{t.priority}</span></td>
                <td style={td}>{t.requesterName ?? '—'}</td>
                <td style={td}>{t.assigneeName ?? <em style={{ color: '#9ca3af' }}>Unassigned</em>}</td>
                <td style={td}>{new Date(t.lastMessageAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* Pagination */}
      {data && data.total > 25 && (
        <div style={{ display: 'flex', gap: 8, marginTop: 16, alignItems: 'center' }}>
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} style={pageBtn}>← Prev</button>
          <span style={{ fontSize: 14, color: '#6b7280' }}>Page {page} of {Math.ceil(data.total / 25)} ({data.total} total)</span>
          <button disabled={page >= Math.ceil(data.total / 25)} onClick={() => setPage(page + 1)} style={pageBtn}>Next →</button>
        </div>
      )}
    </div>
  )
}

const inputStyle: React.CSSProperties = { padding: '7px 12px', borderRadius: 4, border: '1px solid #d1d5db', fontSize: 14 }
const th: React.CSSProperties = { padding: '10px 14px', fontSize: 12, fontWeight: 600, color: '#374151', textTransform: 'uppercase', letterSpacing: .5 }
const td: React.CSSProperties = { padding: '10px 14px', fontSize: 14, color: '#374151' }
const badge: React.CSSProperties = { color: '#fff', borderRadius: 4, padding: '2px 8px', fontSize: 12, fontWeight: 600 }
const skeletonRow: React.CSSProperties = { background: '#e5e7eb', borderRadius: 6, height: 42 }
const emptyState: React.CSSProperties = { textAlign: 'center', padding: 60, color: '#9ca3af', fontSize: 16, background: '#fff', borderRadius: 8, border: '1px solid #e5e7eb' }
const pageBtn: React.CSSProperties = { padding: '6px 14px', border: '1px solid #d1d5db', borderRadius: 4, background: '#fff', cursor: 'pointer', fontSize: 13 }
