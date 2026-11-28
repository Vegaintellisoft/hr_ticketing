import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import api from '../lib/api'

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
  const q        = searchParams.get('q') || ''

  const { data, isLoading } = useQuery({
    queryKey: ['tickets', { page, status, priority, q }],
    queryFn: () =>
      api.get('/tickets', { params: { page, status, priority, q } }).then((r) => r.data),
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
          placeholder="Search subject…"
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
      </div>

      {/* Table */}
      {isLoading ? (
        <div style={skeleton}>Loading…</div>
      ) : !data?.data?.length ? (
        <div style={emptyState}>No tickets found.</div>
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
          <span style={{ fontSize: 14, color: '#6b7280' }}>Page {page} of {Math.ceil(data.total / 25)}</span>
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
const skeleton: React.CSSProperties = { background: '#e5e7eb', borderRadius: 4, height: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#9ca3af' }
const emptyState: React.CSSProperties = { textAlign: 'center', padding: 60, color: '#9ca3af', fontSize: 16 }
const pageBtn: React.CSSProperties = { padding: '6px 14px', border: '1px solid #d1d5db', borderRadius: 4, background: '#fff', cursor: 'pointer', fontSize: 13 }
