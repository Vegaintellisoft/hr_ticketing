import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useParams, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import api from '../lib/api'
import { useAuth, usePermission } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { PERMISSIONS } from '../lib/permissions'
import {
  ArrowLeft,
  User,
  Mail,
  Send,
  Lock,
  History,
  AlertCircle,
  CheckCircle2,
  Tag,
} from 'lucide-react'

interface Message {
  id: string
  direction: string
  authorType: string
  authorName: string | null
  body: string
  createdAt: string
}

interface TicketEvent {
  id: string
  eventType: string
  actorType: string
  actorName: string | null
  payload: Record<string, any>
  createdAt: string
}

interface Ticket {
  id: string
  publicRef: string
  subject: string
  status: string
  priority: string
  assigneeId: string | null
  assigneeName: string | null
  requesterName: string | null
  requesterEmail: string | null
  createdAt: string
  resolvedAt: string | null
  messages: Message[]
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
    queryFn: () => api.get(`/tickets/${id}`).then((r) => r.data),
    retry: false,
  })

  const { data: events } = useQuery<TicketEvent[]>({
    queryKey: ['ticket-events', id],
    queryFn: () => api.get(`/tickets/${id}/events`).then((r) => r.data.data ?? []),
    enabled: !!ticket && canViewEvents,
  })

  const { data: hrUsers } = useQuery({
    queryKey: ['hr-users'],
    queryFn: () => api.get('/hr-users').then((r) => r.data.data ?? []),
    enabled: canAssignOther,
  })

  const statusMutation = useMutation({
    mutationFn: (newStatus: string) => api.patch(`/tickets/${id}`, { status: newStatus }),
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
      setReplyBody('')
      setReplyError('')
      showToast(isInternal ? 'Internal note added' : 'Reply sent to requester', 'success')
      qc.invalidateQueries({ queryKey: ['ticket', id] })
      qc.invalidateQueries({ queryKey: ['ticket-events', id] })
    },
    onError: (e: any) => {
      setReplyError(e?.response?.data?.error || 'Failed to send reply')
      showApiError(e, 'Failed to send reply')
    },
  })

  if (isLoading) {
    return (
      <div className="space-y-4 max-w-4xl animate-pulse">
        <div className="h-8 bg-slate-200 rounded w-1/3" />
        <div className="h-64 bg-slate-200 rounded-xl" />
      </div>
    )
  }

  if (isError || !ticket) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-12 text-center max-w-md mx-auto shadow-sm">
        <AlertCircle className="w-10 h-10 text-rose-500 mx-auto mb-3" />
        <h3 className="text-base font-semibold text-slate-800">Ticket Not Accessible</h3>
        <p className="text-xs text-slate-500 mt-1 mb-6">
          This ticket does not exist or you do not have permission to view it.
        </p>
        <button
          onClick={() => navigate('/tickets')}
          className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium rounded-lg shadow-sm transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Return to Tickets</span>
        </button>
      </div>
    )
  }

  const isAssignedToMe = ticket.assigneeId === user?.id
  const canActOnTicket = user?.roles?.includes('admin') || isAssignedToMe

  return (
    <div className="space-y-6">
      {/* Top Navigation & Title Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/tickets')}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 transition-colors"
            title="Back to Tickets"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                {ticket.publicRef}
              </span>
              <span className="text-xs font-medium text-slate-500">
                Opened {new Date(ticket.createdAt).toLocaleDateString()}
              </span>
              {ticket.resolvedAt && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                  Resolved
                </span>
              )}
            </div>
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">{ticket.subject}</h2>
          </div>
        </div>
      </div>

      {/* Two-Column Layout: Main Thread (2/3) + Sidebar (1/3) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
        {/* Main Thread Column (Left 2/3) */}
        <div className="lg:col-span-2 space-y-6">
          {/* Conversation List */}
          <div className="space-y-4">
            {ticket.messages?.map((msg) => {
              const isInternalNote = msg.direction === 'internal'
              const isOutbound     = msg.direction === 'outbound'

              if (isInternalNote) {
                return (
                  <div
                    key={msg.id}
                    className="bg-yellow-50 border border-yellow-200 rounded-xl p-5 shadow-sm space-y-2 transition-all"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1.5 font-semibold text-yellow-800">
                        <Lock className="w-3.5 h-3.5 text-yellow-600" />
                        <span>Internal Note</span>
                        <span className="font-normal text-yellow-700">by {msg.authorName || 'Staff'}</span>
                      </div>
                      <span className="text-yellow-600/80">
                        {new Date(msg.createdAt).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <div className="text-sm text-yellow-950 whitespace-pre-wrap leading-relaxed">
                      {msg.body}
                    </div>
                  </div>
                )
              }

              if (isOutbound) {
                return (
                  <div
                    key={msg.id}
                    className="bg-indigo-50/70 border border-indigo-100 rounded-xl p-5 shadow-sm space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1.5 font-semibold text-indigo-900">
                        <Send className="w-3.5 h-3.5 text-indigo-600" />
                        <span>{msg.authorName || 'HR Team'}</span>
                        <span className="text-[10px] bg-indigo-100 text-indigo-700 px-1.5 py-0.2 rounded font-medium">
                          Staff
                        </span>
                      </div>
                      <span className="text-indigo-400">
                        {new Date(msg.createdAt).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                      {msg.body}
                    </div>
                  </div>
                )
              }

              // Inbound message from employee
              return (
                <div
                  key={msg.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                      <Mail className="w-3.5 h-3.5 text-slate-400" />
                      <span>{msg.authorName || ticket.requesterName || 'Employee'}</span>
                      <span className="text-slate-400 font-normal">
                        {ticket.requesterEmail ? `<${ticket.requesterEmail}>` : ''}
                      </span>
                    </div>
                    <span className="text-slate-400">
                      {new Date(msg.createdAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                    {msg.body}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Reply Box (gated by permissions and agent scope) */}
          {(canReply || canNote) && canActOnTicket && (
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider">
                  {isInternal ? 'New Internal Note' : 'Reply to Requester'}
                </span>
                <span className="text-xs text-slate-400">
                  {isInternal ? 'Visible only to HR agents' : 'Will be emailed to ' + (ticket.requesterEmail || 'requester')}
                </span>
              </div>

              <textarea
                rows={4}
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder={
                  isInternal
                    ? 'Add internal context, investigation notes, or reminders for other HR agents...'
                    : 'Compose reply to employee...'
                }
                className={`w-full p-3.5 text-sm rounded-lg border transition-colors focus:outline-none focus:ring-2 placeholder:text-slate-400 resize-y min-h-[120px] ${
                  isInternal
                    ? 'bg-yellow-50/40 border-yellow-300 focus:bg-white focus:ring-yellow-500 focus:border-yellow-500'
                    : 'bg-slate-50 border-slate-200 focus:bg-white focus:ring-indigo-500 focus:border-indigo-500'
                }`}
              />

              {replyError && (
                <p className="text-xs text-red-600 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>{replyError}</span>
                </p>
              )}

              <div className="flex items-center justify-between pt-2">
                {canNote && (
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={isInternal}
                      onChange={(e) => setIsInternal(e.target.checked)}
                      className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 transition-colors"
                    />
                    <span className="text-xs font-medium text-slate-700">Internal note</span>
                  </label>
                )}

                <button
                  type="button"
                  disabled={!replyBody.trim() || replyMutation.isPending}
                  onClick={() => replyMutation.mutate()}
                  className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg shadow-sm transition-all focus:outline-none focus:ring-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                    isInternal
                      ? 'bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white focus:ring-amber-500'
                      : 'bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white focus:ring-indigo-500'
                  }`}
                >
                  {isInternal ? <Lock className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
                  <span>
                    {replyMutation.isPending
                      ? 'Submitting…'
                      : isInternal
                      ? 'Add Private Note'
                      : 'Send Email Reply'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Sidebar Column (Right 1/3) */}
        <div className="lg:col-span-1 space-y-6">
          {/* Card 1: Ticket Properties */}
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 space-y-5">
            <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-2">
              <Tag className="w-3.5 h-3.5" />
              <span>Properties</span>
            </h4>

            {/* Status Dropdown */}
            {(canStatus || canResolve) && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">Status</label>
                <select
                  value={ticket.status}
                  onChange={(e) => statusMutation.mutate(e.target.value)}
                  disabled={statusMutation.isPending}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg shadow-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none capitalize transition-colors text-slate-800"
                >
                  {STATUSES.filter((s) => s !== 'resolved' || canResolve).map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Assignee Control */}
            {(canAssignSelf || canAssignOther) && (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">Assignee</label>
                {canAssignOther ? (
                  <select
                    value={ticket.assigneeId ?? ''}
                    onChange={(e) => assignMutation.mutate(e.target.value || null)}
                    disabled={assignMutation.isPending}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg shadow-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none transition-colors text-slate-800"
                  >
                    <option value="">Unassigned</option>
                    {(hrUsers ?? []).map((u: any) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <button
                    onClick={() => assignMutation.mutate(user!.id)}
                    disabled={ticket.assigneeId === user?.id || assignMutation.isPending}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 shadow-sm transition-colors disabled:opacity-60"
                  >
                    <User className="w-3.5 h-3.5 text-slate-400" />
                    <span>{isAssignedToMe ? '✓ Assigned to you' : 'Claim (Assign to me)'}</span>
                  </button>
                )}
              </div>
            )}

            {/* Requester Information */}
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="text-xs">
                <span className="text-slate-400 block font-medium">Requester</span>
                <span className="text-slate-800 font-semibold block">{ticket.requesterName || 'Employee'}</span>
                {ticket.requesterEmail && (
                  <span className="text-slate-500 text-[11px] block">{ticket.requesterEmail}</span>
                )}
              </div>
            </div>

            {/* Priority Indicator */}
            <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-slate-500 font-medium">Priority</span>
              <span className="capitalize font-semibold text-slate-800 px-2 py-0.5 rounded bg-slate-100">
                {ticket.priority}
              </span>
            </div>
          </div>

          {/* Card 2: Audit Timeline */}
          {canViewEvents && (
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-2">
                  <History className="w-3.5 h-3.5" />
                  <span>Audit Timeline</span>
                </h4>
                <span className="text-[11px] text-slate-400 font-medium">
                  {events?.length || 0} events
                </span>
              </div>

              {!events?.length ? (
                <div className="text-xs text-slate-400 py-2 text-center">No audit logs recorded yet.</div>
              ) : (
                <div className="relative pl-4 space-y-4 before:absolute before:left-1.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                  {events.map((ev) => (
                    <div key={ev.id} className="relative text-xs">
                      <div className="absolute -left-[19px] top-1 w-2.5 h-2.5 rounded-full bg-slate-400 border-2 border-white ring-1 ring-slate-200" />
                      <div className="font-semibold text-slate-800 capitalize leading-tight">
                        {ev.eventType.replace(/_/g, ' ')}
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        by <span className="font-medium text-slate-700">{ev.actorName || ev.actorType}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
                        {new Date(ev.createdAt).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
