import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useParams, useNavigate } from 'react-router-dom'
import { useState, useRef, useEffect } from 'react'
import api from '../lib/api'
import { useAuth, usePermission } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { PERMISSIONS } from '../lib/permissions'
import { formatStatusLabel } from '../lib/status'
import { formatRoleLabel } from '../lib/roles'
import type { TicketCategory } from './CategoryMasterPage'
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
  Paperclip,
  Download,
  X,
  RotateCcw,
  Check,
  MailX,
} from 'lucide-react'

interface PendingAttachment {
  filename: string
  contentType: string
  sizeBytes: number
  contentBytes: string
}

interface Attachment {
  id: string
  filename: string
  contentType: string
  sizeBytes: number
  isInline: boolean
  createdAt: string
}

interface Message {
  id: string
  direction: string
  authorType: string
  authorName: string | null
  body: string
  createdAt: string
  attachments?: Attachment[]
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
  categoryId: string | null
  categoryName: string | null
  subcategoryId: string | null
  subcategoryName: string | null
  requesterName: string | null
  requesterEmail: string | null
  suppressEmail?: boolean
  createdAt: string
  resolvedAt: string | null
  messages: Message[]
}

const STATUSES = ['open', 'pending', 'resolved', 'closed']
const PRIORITIES = ['low', 'normal', 'high', 'urgent']

export default function TicketDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  const { showApiError, showToast } = useToast()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const canReply       = usePermission(PERMISSIONS.TICKET_REPLY)
  const canNote        = usePermission(PERMISSIONS.NOTE_INTERNAL)
  const canStatus      = usePermission(PERMISSIONS.TICKET_STATUS)
  const canPriority    = usePermission(PERMISSIONS.TICKET_PRIORITY) || canStatus
  const canCategorize  = canStatus || canPriority || canReply
  const canResolve     = usePermission(PERMISSIONS.TICKET_RESOLVE)
  const canAssignSelf  = usePermission(PERMISSIONS.ASSIGN_SELF)
  const canAssignOther = usePermission(PERMISSIONS.ASSIGN_OTHER)
  const canViewEvents  = usePermission(PERMISSIONS.TICKET_EVENTS_READ)

  const [replyBody, setReplyBody]   = useState('')
  const [isInternal, setIsInternal] = useState(false)
  const [replyError, setReplyError] = useState('')
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [selectedFiles, setSelectedFiles] = useState<PendingAttachment[]>([])
  const [pendingStatus, setPendingStatus] = useState('')
  const [pendingPriority, setPendingPriority] = useState('')
  const [pendingAssigneeId, setPendingAssigneeId] = useState('')
  const [pendingCategoryId, setPendingCategoryId] = useState('')
  const [pendingSubcategoryId, setPendingSubcategoryId] = useState('')
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const formatFileSize = (bytes: number) => {
    if (!bytes) return '0 B'
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  const readFileAsBase64 = (file: File): Promise<PendingAttachment> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        const result = String(reader.result || '')
        const base64 = result.includes(',') ? result.split(',')[1] : result
        resolve({
          filename: file.name,
          contentType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
          contentBytes: base64,
        })
      }
      reader.onerror = () => reject(new Error(`Failed to read ${file.name}`))
      reader.readAsDataURL(file)
    })

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (!files.length) return

    const maxBytes = 10 * 1024 * 1024 // 10 MB per file
    const oversized = files.find((f) => f.size > maxBytes)
    if (oversized) {
      showToast(`"${oversized.name}" exceeds the 10 MB per-file limit`, 'error')
      return
    }
    if (selectedFiles.length + files.length > 10) {
      showToast('Maximum 10 attachments per reply', 'error')
      return
    }

    try {
      const loaded = await Promise.all(files.map(readFileAsBase64))
      setSelectedFiles((prev) => [...prev, ...loaded])
    } catch (err: any) {
      showToast(err?.message || 'Failed to read selected file', 'error')
    }
  }

  const renderAttachments = (attachments?: Attachment[], variant: 'inbound' | 'outbound' | 'internal' = 'inbound') => {
    if (!attachments?.length) return null
    const borderCls =
      variant === 'outbound'
        ? 'border-indigo-200/70'
        : variant === 'internal'
        ? 'border-yellow-200'
        : 'border-slate-100'
    return (
      <div className={`pt-3 mt-3 border-t ${borderCls} flex flex-wrap gap-2`}>
        {attachments.map((att) => (
          <button
            key={att.id}
            type="button"
            disabled={downloadingId === att.id}
            onClick={() => handleDownloadAttachment(att)}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-indigo-50 hover:border-indigo-200 text-xs text-slate-700 hover:text-indigo-700 transition-colors disabled:opacity-50"
            title={`Download ${att.filename}`}
          >
            <Paperclip className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="font-medium truncate max-w-[200px]">{att.filename}</span>
            <span className="text-[11px] text-slate-400">{formatFileSize(att.sizeBytes)}</span>
            <Download className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
          </button>
        ))}
      </div>
    )
  }

  const handleDownloadAttachment = async (att: Attachment) => {
    if (!id) return
    setDownloadingId(att.id)
    try {
      const res = await api.get(`/tickets/${id}/attachments/${att.id}`, { responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const link = document.createElement('a')
      link.href = url
      link.download = att.filename || 'attachment'
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      showApiError(err, 'Failed to download attachment')
    } finally {
      setDownloadingId(null)
    }
  }

  const { data: ticket, isLoading, isError } = useQuery<Ticket>({
    queryKey: ['ticket', user?.id, id],
    queryFn: () => api.get(`/tickets/${id}`).then((r) => r.data),
    retry: false,
  })

  useEffect(() => {
    if (ticket?.status) {
      setPendingStatus(ticket.status)
    }
    if (ticket?.priority) {
      setPendingPriority(ticket.priority)
    }
    if (ticket) {
      setPendingAssigneeId(ticket.assigneeId ?? '')
      setPendingCategoryId(ticket.categoryId ?? '')
      setPendingSubcategoryId(ticket.subcategoryId ?? '')
    }
  }, [ticket?.status, ticket?.priority, ticket?.assigneeId, ticket?.categoryId, ticket?.subcategoryId, ticket])

  const { data: categories = [] } = useQuery<TicketCategory[]>({
    queryKey: ['categories', user?.id],
    queryFn: () => api.get('/categories').then((r) => r.data.data ?? []),
  })

  const { data: events } = useQuery<TicketEvent[]>({
    queryKey: ['ticket-events', user?.id, id],
    queryFn: () => api.get(`/tickets/${id}/events`).then((r) => r.data.data ?? []),
    enabled: !!ticket && canViewEvents,
  })

  const { data: hrUsers } = useQuery({
    queryKey: ['hr-users', user?.id],
    queryFn: () => api.get('/hr-users').then((r) => r.data.data ?? []),
    enabled: canAssignOther,
  })

  const statusMutation = useMutation({
    mutationFn: (newStatus: string) => api.patch(`/tickets/${id}`, { status: newStatus }),
    onMutate: async (newStatus) => {
      await qc.cancelQueries({ queryKey: ['ticket', user?.id, id] })
      const prev = qc.getQueryData<Ticket>(['ticket', user?.id, id])
      if (prev) qc.setQueryData<Ticket>(['ticket', user?.id, id], { ...prev, status: newStatus })
      return { prev }
    },
    onSuccess: (_data, newStatus) => {
      showToast(
        newStatus === 'open' && ticket?.status === 'closed'
          ? 'Ticket reopened'
          : `Ticket status updated to ${formatStatusLabel(newStatus)}`,
        'success'
      )
    },
    onError: (err, _v, ctx) => {
      if (ctx?.prev) {
        qc.setQueryData(['ticket', user?.id, id], ctx.prev)
        setPendingStatus(ctx.prev.status)
      }
      showApiError(err, 'Failed to update status')
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['ticket', user?.id, id] })
      qc.invalidateQueries({ queryKey: ['ticket-events', user?.id, id] })
      qc.invalidateQueries({ queryKey: ['tickets'] })
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
    },
  })

  const priorityMutation = useMutation({
    mutationFn: (newPriority: string) => api.patch(`/tickets/${id}`, { priority: newPriority }),
    onMutate: async (newPriority) => {
      await qc.cancelQueries({ queryKey: ['ticket', user?.id, id] })
      const prev = qc.getQueryData<Ticket>(['ticket', user?.id, id])
      if (prev) qc.setQueryData<Ticket>(['ticket', user?.id, id], { ...prev, priority: newPriority })
      return { prev }
    },
    onSuccess: (_data, newPriority) => {
      showToast(`Ticket priority updated to ${newPriority}`, 'success')
    },
    onError: (err, _v, ctx) => {
      if (ctx?.prev) {
        qc.setQueryData(['ticket', user?.id, id], ctx.prev)
        setPendingPriority(ctx.prev.priority)
      }
      showApiError(err, 'Failed to update priority')
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['ticket', user?.id, id] })
      qc.invalidateQueries({ queryKey: ['ticket-events', user?.id, id] })
      qc.invalidateQueries({ queryKey: ['tickets'] })
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
    },
  })

  const categoryMutation = useMutation({
    mutationFn: ({ categoryId, subcategoryId }: { categoryId: string | null; subcategoryId: string | null }) =>
      api.patch(`/tickets/${id}`, { categoryId, subcategoryId }),
    onSuccess: () => {
      showToast('Ticket category updated', 'success')
    },
    onError: (err) => {
      if (ticket) {
        setPendingCategoryId(ticket.categoryId ?? '')
        setPendingSubcategoryId(ticket.subcategoryId ?? '')
      }
      showApiError(err, 'Failed to update category')
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['ticket', user?.id, id] })
      qc.invalidateQueries({ queryKey: ['ticket-events', user?.id, id] })
      qc.invalidateQueries({ queryKey: ['tickets'] })
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
      qc.invalidateQueries({ queryKey: ['categories'] })
    },
  })

  const assignMutation = useMutation({
    mutationFn: (assigneeId: string | null) => api.post(`/tickets/${id}/assign`, { assigneeId }),
    onMutate: async (assigneeId) => {
      await qc.cancelQueries({ queryKey: ['ticket', user?.id, id] })
      const prev = qc.getQueryData<Ticket>(['ticket', user?.id, id])
      if (prev) qc.setQueryData<Ticket>(['ticket', user?.id, id], { ...prev, assigneeId })
      return { prev }
    },
    onSuccess: (_data, assigneeId) => {
      showToast(assigneeId ? 'Ticket assignee updated' : 'Ticket unassigned', 'success')
    },
    onError: (err, _v, ctx) => {
      if (ctx?.prev) {
        qc.setQueryData(['ticket', user?.id, id], ctx.prev)
        setPendingAssigneeId(ctx.prev.assigneeId ?? '')
      }
      showApiError(err, 'Failed to assign ticket')
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['ticket', user?.id, id] })
      qc.invalidateQueries({ queryKey: ['ticket-events', user?.id, id] })
      qc.invalidateQueries({ queryKey: ['tickets'] })
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
    },
  })

  const replyMutation = useMutation({
    mutationFn: () =>
      api.post(`/tickets/${id}/messages`, {
        body: replyBody.trim() || 'Please see attached file(s).',
        internal: isInternal,
        attachments: selectedFiles.map(({ filename, contentType, contentBytes }) => ({
          filename,
          contentType,
          contentBytes,
        })),
      }),
    onSuccess: () => {
      setReplyBody('')
      setSelectedFiles([])
      setReplyError('')
      showToast(
        isInternal
          ? 'Internal note added'
          : ticket?.suppressEmail
          ? 'Reply logged (no email sent)'
          : 'Reply sent to requester',
        'success'
      )
      qc.invalidateQueries({ queryKey: ['ticket', user?.id, id] })
      qc.invalidateQueries({ queryKey: ['ticket-events', user?.id, id] })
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
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                {ticket.publicRef}
              </span>
              <span className="text-xs font-medium text-slate-500">
                Opened {new Date(ticket.createdAt).toLocaleDateString()}
              </span>
              {ticket.suppressEmail && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                  <MailX className="w-3 h-3 text-amber-600" />
                  Test Mode • No Emails
                </span>
              )}
              {ticket.categoryName && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full">
                  {ticket.categoryName}
                  {ticket.subcategoryName ? ` / ${ticket.subcategoryName}` : ''}
                </span>
              )}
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
                    {renderAttachments(msg.attachments, 'internal')}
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
                    {renderAttachments(msg.attachments, 'outbound')}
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
                  {renderAttachments(msg.attachments, 'inbound')}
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
                <span className={`text-xs ${!isInternal && ticket.suppressEmail ? 'text-amber-600 font-medium' : 'text-slate-400'}`}>
                  {isInternal
                    ? 'Visible only to HR agents'
                    : ticket.suppressEmail
                    ? 'Test mode: no email will be sent'
                    : 'Will be emailed to ' + (ticket.requesterEmail || 'requester')}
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

              {!!selectedFiles.length && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {selectedFiles.map((file, idx) => (
                    <div
                      key={`${file.filename}-${idx}`}
                      className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-xs text-indigo-800"
                    >
                      <Paperclip className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                      <span className="font-medium truncate max-w-[180px]">{file.filename}</span>
                      <span className="text-[11px] text-indigo-500">{formatFileSize(file.sizeBytes)}</span>
                      <button
                        type="button"
                        onClick={() => setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-indigo-400 hover:text-rose-600 transition-colors"
                        title="Remove attachment"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {replyError && (
                <p className="text-xs text-red-600 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>{replyError}</span>
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-4">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    onChange={handleFilePick}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 hover:border-slate-400 transition-colors"
                  >
                    <Paperclip className="w-3.5 h-3.5 text-slate-500" />
                    <span>Attach file</span>
                  </button>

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
                </div>

                <button
                  type="button"
                  disabled={(!replyBody.trim() && selectedFiles.length === 0) || replyMutation.isPending}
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
                      : ticket.suppressEmail
                      ? 'Log Reply (No Email)'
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

            {/* Status Dropdown + Explicit Update / Close / Reopen Buttons */}
            {(canStatus || canResolve) && (
              <div className="space-y-2.5">
                <label className="block text-xs font-medium text-slate-600">Status</label>
                <div className="flex items-center gap-2">
                  <select
                    value={pendingStatus || ticket.status}
                    onChange={(e) => setPendingStatus(e.target.value)}
                    disabled={statusMutation.isPending}
                    className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg shadow-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none capitalize transition-colors text-slate-800"
                  >
                    {STATUSES.filter((s) => s !== 'resolved' || canResolve).map((s) => (
                      <option key={s} value={s}>
                        {formatStatusLabel(s)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!pendingStatus || pendingStatus === ticket.status || statusMutation.isPending}
                    onClick={() => statusMutation.mutate(pendingStatus)}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{statusMutation.isPending ? 'Saving…' : 'Update'}</span>
                  </button>
                </div>

                {/* Reopen Action Button when closed or resolved */}
                {canStatus && (ticket.status === 'closed' || ticket.status === 'resolved') && (
                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={statusMutation.isPending}
                      onClick={() => {
                        setPendingStatus('open')
                        statusMutation.mutate('open')
                      }}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reopen Ticket</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Assignee Control (Admin assigns to others; non-admins view read-only) */}
            {canAssignOther ? (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">Assignee</label>
                <div className="flex items-center gap-2">
                  <select
                    value={pendingAssigneeId}
                    onChange={(e) => setPendingAssigneeId(e.target.value)}
                    disabled={assignMutation.isPending}
                    className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg shadow-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none transition-colors text-slate-800"
                  >
                    <option value="">Unassigned</option>
                    {(hrUsers ?? [])
                      .filter((u: any) => u.isActive !== false || u.id === ticket.assigneeId)
                      .map((u: any) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                          {u.roles?.[0] ? ` (${formatRoleLabel(u.roles[0])})` : ''}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    disabled={pendingAssigneeId === (ticket.assigneeId ?? '') || assignMutation.isPending}
                    onClick={() => assignMutation.mutate(pendingAssigneeId || null)}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{assignMutation.isPending ? 'Saving…' : 'Update'}</span>
                  </button>
                </div>
              </div>
            ) : canAssignSelf ? (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">Assignee</label>
                <button
                  onClick={() => assignMutation.mutate(user!.id)}
                  disabled={ticket.assigneeId === user?.id || assignMutation.isPending}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 shadow-sm transition-colors disabled:opacity-60"
                >
                  <User className="w-3.5 h-3.5 text-slate-400" />
                  <span>{isAssignedToMe ? '✓ Assigned to you' : 'Claim (Assign to me)'}</span>
                </button>
              </div>
            ) : (
              <div className="pt-3 border-t border-slate-100 text-xs">
                <span className="text-slate-400 block font-medium">Assignee</span>
                <span className="text-slate-800 font-semibold block">
                  {ticket.assigneeName || 'Unassigned'}
                </span>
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

            {/* Priority Control */}
            {canPriority ? (
              <div className="pt-3 border-t border-slate-100 space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">Priority</label>
                <div className="flex items-center gap-2">
                  <select
                    value={pendingPriority || ticket.priority}
                    onChange={(e) => setPendingPriority(e.target.value)}
                    disabled={priorityMutation.isPending}
                    className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg shadow-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none capitalize transition-colors text-slate-800"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!pendingPriority || pendingPriority === ticket.priority || priorityMutation.isPending}
                    onClick={() => priorityMutation.mutate(pendingPriority)}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{priorityMutation.isPending ? 'Saving…' : 'Update'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500 font-medium">Priority</span>
                <span className="capitalize font-semibold text-slate-800 px-2 py-0.5 rounded bg-slate-100">
                  {ticket.priority}
                </span>
              </div>
            )}

            {/* Category & Subcategory Control */}
            {(() => {
              const selectedCat = categories.find((c) => c.id === pendingCategoryId)
              const availableSubs = selectedCat?.subcategories ?? []
              const categoryChanged =
                pendingCategoryId !== (ticket.categoryId ?? '') ||
                pendingSubcategoryId !== (ticket.subcategoryId ?? '')

              if (!canCategorize) {
                return (
                  <div className="pt-3 border-t border-slate-100 text-xs space-y-1">
                    <span className="text-slate-500 font-medium block">Category</span>
                    <span className="font-semibold text-slate-800 block">
                      {ticket.categoryName || 'Uncategorized'}
                      {ticket.subcategoryName ? ` / ${ticket.subcategoryName}` : ''}
                    </span>
                  </div>
                )
              }

              return (
                <div className="pt-3 border-t border-slate-100 space-y-2.5">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-600">Category</label>
                    <select
                      value={pendingCategoryId}
                      onChange={(e) => {
                        setPendingCategoryId(e.target.value)
                        setPendingSubcategoryId('')
                      }}
                      disabled={categoryMutation.isPending}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg shadow-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none transition-colors text-slate-800"
                    >
                      <option value="">Uncategorized</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                      {ticket.categoryId && !categories.some((c) => c.id === ticket.categoryId) && (
                        <option value={ticket.categoryId}>{ticket.categoryName || 'Inactive Category'}</option>
                      )}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-slate-600">Subcategory</label>
                    <select
                      value={pendingSubcategoryId}
                      onChange={(e) => setPendingSubcategoryId(e.target.value)}
                      disabled={!pendingCategoryId || categoryMutation.isPending}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg shadow-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none transition-colors text-slate-800 disabled:bg-slate-50 disabled:text-slate-400"
                    >
                      <option value="">
                        {!pendingCategoryId
                          ? 'Select a category first'
                          : availableSubs.length === 0
                          ? 'No subcategories'
                          : 'None'}
                      </option>
                      {availableSubs.map((sc) => (
                        <option key={sc.id} value={sc.id}>
                          {sc.name}
                        </option>
                      ))}
                      {ticket.subcategoryId &&
                        pendingCategoryId === ticket.categoryId &&
                        !availableSubs.some((sc) => sc.id === ticket.subcategoryId) && (
                          <option value={ticket.subcategoryId}>
                            {ticket.subcategoryName || 'Inactive Subcategory'}
                          </option>
                        )}
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={!categoryChanged || categoryMutation.isPending}
                    onClick={() =>
                      categoryMutation.mutate({
                        categoryId: pendingCategoryId || null,
                        subcategoryId: pendingCategoryId ? pendingSubcategoryId || null : null,
                      })
                    }
                    className="w-full inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{categoryMutation.isPending ? 'Saving…' : 'Update Category'}</span>
                  </button>
                </div>
              )
            })()}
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
