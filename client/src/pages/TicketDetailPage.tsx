import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useParams, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import api from '../lib/api'
import { useAuth, usePermission } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { PERMISSIONS } from '../lib/permissions'

interface Message {
  id: string; direction: string; authorType: string; authorName: string | null; body: string; createdAt: string
}
interface TicketEvent {
  id: string; eventType: string; actorType: string; actorName: string | null; payload: Record<string, any>; createdAt: string
}
interface Ticket {
  id: string; publicRef: string; subject: string; status: string; priority: string
  assigneeId: string | null; assigneeName: string | null; requesterName: string | null; requesterEmail: string | null
  createdAt: string; resolvedAt: string | null; messages: Message[]
}

const STATUSES = ['open', 'pending', 'resolved', 'closed']

export default function TicketDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  const { showApiError, showToast } = useToast()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const canReply       = usePermission(PERMISSIONS.TICKET_REPLY)
  const canNote        = usePermission(PERMISSIONS.NOTE_INTERNAL)
  const canStatus      = usePermission(PERMISSIONS.TICKET_STATUS)
  const canResolve     = usePermission(PERMISSIONS.TICKET_RESOLVE)
  const canAssignSelf  = usePermission(PERMISSIONS.ASSIGN_SELF)
  const canAssignOther = usePermission(PERMISSIONS.ASSIGN_OTHER)
  const canViewEvents  = usePermission(PERMISSIONS.TICKET_EVENTS_READ)

  const [replyBody, setReplyBody]   = useState('')
  const [isInternal, setIsInternal] = useState(false)
  const [replyError, setReplyError] = useState('')

  const { data: ticket, isLoading, isError } = useQuery<Ticket>({
    queryKey: ['ticket', id],
    queryFn: () => api.get(`/tickets/${id}`).then(r => r.data),
    retry: false,
  })

  const { data: events } = useQuery<TicketEvent[]>({
    queryKey: ['ticket-events', id],
    queryFn: () => api.get(`/tickets/${id}/events`).then(r => r.data.data ?? []),
    enabled: !!ticket && canViewEvents,
  })

  const { data: hrUsers } = useQuery({
    queryKey: ['hr-users'],
    queryFn: () => api.get('/hr-users').then(r => r.data.data ?? []),
    enabled: canAssignOther,
  })

  const statusMutation = useMutation({
    mutationFn: (status: string) => api.patch(`/tickets/${id}`, { status }),
    onMutate: async (newStatus) => {
      await qc.cancelQueries({ queryKey: ['ticket', id] })
      const prev = qc.getQueryData<Ticket>(['ticket', id])
      if (prev) qc.setQueryData<Ticket>(['ticket', id], { ...prev, status: newStatus })
      return { prev }
    },
    onError: (err, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(['ticket', id], ctx.prev)
      showApiError(err, 'Failed to update status')
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['ticket', id] })
      qc.invalidateQueries({ queryKey: ['ticket-events', id] })
    },
  })

  const assignMutation = useMutation({
    mutationFn: (assigneeId: string | null) => api.post(`/tickets/${id}/assign`, { assigneeId }),
    onMutate: async (assigneeId) => {
      await qc.cancelQueries({ queryKey: ['ticket', id] })
      const prev = qc.getQueryData<Ticket>(['ticket', id])
      if (prev) qc.setQueryData<Ticket>(['ticket', id], { ...prev, assigneeId })
      return { prev }
    },
    onError: (err, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(['ticket', id], ctx.prev)
      showApiError(err, 'Failed to assign ticket')
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['ticket', id] })
      qc.invalidateQueries({ queryKey: ['ticket-events', id] })
    },
  })

  const replyMutation = useMutation({
    mutationFn: () => api.post(`/tickets/${id}/messages`, { body: replyBody, internal: isInternal }),
    onSuccess: () => {
      setReplyBody(''); setReplyError('')
      showToast(isInternal ? 'Internal note added' : 'Reply sent', 'success')
      qc.invalidateQueries({ queryKey: ['ticket', id] })
      qc.invalidateQueries({ queryKey: ['ticket-events', id] })
    },
    onError: (e: any) => {
      setReplyError(e?.response?.data?.error || 'Failed to send')
      showApiError(e, 'Failed to send')
    },
  })

  if (isLoading) return <div style={skeleton}>Loading ticket…</div>
  if (isError)   return <div style={errBox}>Ticket not found or access denied. <button onClick={() => navigate('/tickets')} style={linkBtn}>← Back</button></div>

  const dirColor: Record<string, string> = { inbound: '#eff6ff', outbound: '#f0fdf4', internal: '#fffbeb' }
  const dirBorder: Record<string, string> = { inbound: '#93c5fd', outbound: '#6ee7b7', internal: '#fcd34d' }

  return (
    <div style={{ display: 'flex', gap: 24 }}>
      {/* Main conversation */}
      <div style={{ flex: 1 }}>
        <button onClick={() => navigate('/tickets')} style={{ ...linkBtn, marginBottom: 12 }}>← All Tickets</button>
        <h2 style={{ marginTop: 0 }}>[{ticket!.publicRef}] {ticket!.subject}</h2>

        {/* Messages */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {ticket!.messages.length === 0 && <div style={{ color: '#9ca3af' }}>No messages yet.</div>}
          {ticket!.messages.map((m) => (
            <div key={m.id} style={{ background: dirColor[m.direction], border: `1px solid ${dirBorder[m.direction]}`, borderRadius: 8, padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <strong style={{ fontSize: 13 }}>
                  {m.authorName ?? (m.authorType === 'employee' ? 'Employee' : 'HR')}
                  {m.direction === 'internal' && <span style={{ marginLeft: 6, background: '#fcd34d', borderRadius: 4, padding: '1px 6px', fontSize: 11 }}>Internal Note</span>}
                  {m.direction === 'inbound' && <span style={{ marginLeft: 6, background: '#dbeafe', borderRadius: 4, padding: '1px 6px', fontSize: 11 }}>Inbound</span>}
                  {m.direction === 'outbound' && <span style={{ marginLeft: 6, background: '#d1fae5', borderRadius: 4, padding: '1px 6px', fontSize: 11 }}>Outbound</span>}
                </strong>
                <span style={{ fontSize: 12, color: '#6b7280' }}>{new Date(m.createdAt).toLocaleString()}</span>
              </div>
              <p style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: 14 }}>{m.body}</p>
            </div>
          ))}
        </div>

        {/* Reply box */}
        {canReply && (
          <div style={{ marginTop: 20, background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16 }}>
            {replyError && <div style={{ color: '#c00', marginBottom: 8, fontSize: 13 }}>{replyError}</div>}
            <textarea
              value={replyBody}
              onChange={e => setReplyBody(e.target.value)}
              placeholder={isInternal ? 'Write an internal note (not emailed to requester)…' : 'Write a reply…'}
              rows={4}
              style={{ width: '100%', border: '1px solid #d1d5db', borderRadius: 4, padding: 10, fontSize: 14, resize: 'vertical', boxSizing: 'border-box' }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 8 }}>
              {canNote && (
                <label style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
                  <input type="checkbox" checked={isInternal} onChange={e => setIsInternal(e.target.checked)} />
                  Internal note
                </label>
              )}
              <button
                disabled={!replyBody.trim() || replyMutation.isPending}
                onClick={() => replyMutation.mutate()}
                style={{ ...actionBtn, marginLeft: 'auto' }}
              >
                {replyMutation.isPending ? 'Sending…' : isInternal ? 'Add Note' : 'Send Reply'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Sidebar */}
      <div style={{ width: 260, flexShrink: 0 }}>
        <div style={sideCard}>
          <h4 style={sideTitle}>Ticket Info</h4>
          <div style={sideRow}><span>Ref:</span><strong>{ticket!.publicRef}</strong></div>
          <div style={sideRow}><span>Requester:</span><span>{ticket!.requesterName ?? '—'} {ticket!.requesterEmail ? `<${ticket!.requesterEmail}>` : ''}</span></div>
          <div style={sideRow}><span>Created:</span><span>{new Date(ticket!.createdAt).toLocaleDateString()}</span></div>
          {ticket!.resolvedAt && <div style={sideRow}><span>Resolved:</span><span>{new Date(ticket!.resolvedAt).toLocaleDateString()}</span></div>}
        </div>

        {/* Status */}
        {(canStatus || canResolve) && (
          <div style={sideCard}>
            <h4 style={sideTitle}>Status</h4>
            <select
              value={ticket!.status}
              onChange={e => statusMutation.mutate(e.target.value)}
              style={{ width: '100%', padding: '7px 10px', borderRadius: 4, border: '1px solid #d1d5db', fontSize: 14 }}
            >
              {STATUSES.filter(s => s !== 'resolved' || canResolve).map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        )}

        {/* Assign */}
        {(canAssignSelf || canAssignOther) && (
          <div style={sideCard}>
            <h4 style={sideTitle}>Assignee</h4>
            {canAssignOther ? (
              <select
                value={ticket!.assigneeId ?? ''}
                onChange={e => assignMutation.mutate(e.target.value || null)}
                style={{ width: '100%', padding: '7px 10px', borderRadius: 4, border: '1px solid #d1d5db', fontSize: 14 }}
              >
                <option value="">Unassigned</option>
                {(hrUsers ?? []).map((u: any) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            ) : (
              <button
                onClick={() => assignMutation.mutate(user!.id)}
                disabled={ticket!.assigneeId === user!.id}
                style={actionBtn}
              >
                {ticket!.assigneeId === user!.id ? '✓ Assigned to me' : 'Assign to me'}
              </button>
            )}
          </div>
        )}

        {/* Audit Trail (Task 37) */}
        {canViewEvents && (
          <div style={sideCard}>
            <h4 style={sideTitle}>Audit Trail</h4>
            {!events?.length ? (
              <div style={{ fontSize: 12, color: '#9ca3af' }}>No events recorded yet.</div>
            ) : (
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {events.map((ev) => (
                  <li key={ev.id} style={{ fontSize: 12, borderLeft: '2px solid #e5e7eb', paddingLeft: 8 }}>
                    <div style={{ fontWeight: 600, color: '#374151' }}>{ev.eventType.replace(/_/g, ' ')}</div>
                    <div style={{ color: '#6b7280' }}>by {ev.actorName ?? ev.actorType}</div>
                    <div style={{ color: '#9ca3af', fontSize: 11 }}>{new Date(ev.createdAt).toLocaleString()}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

const skeleton: React.CSSProperties = { padding: 60, textAlign: 'center', color: '#9ca3af' }
const errBox: React.CSSProperties = { padding: 40, textAlign: 'center', color: '#c00' }
const linkBtn: React.CSSProperties = { background: 'none', border: 'none', color: '#4f46e5', cursor: 'pointer', fontSize: 14, padding: 0 }
const actionBtn: React.CSSProperties = { padding: '8px 16px', background: '#4f46e5', color: '#fff', border: 'none', borderRadius: 4, fontWeight: 600, cursor: 'pointer', fontSize: 14 }
const sideCard: React.CSSProperties = { background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 16, marginBottom: 12 }
const sideTitle: React.CSSProperties = { margin: '0 0 10px', fontSize: 13, fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: .5 }
const sideRow: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 2, marginBottom: 8, fontSize: 13 }
