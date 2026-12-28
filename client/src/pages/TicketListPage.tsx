import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import api from '../lib/api'
import { useAuth, usePermission } from '../context/AuthContext'
import { PERMISSIONS } from '../lib/permissions'
import { formatStatusLabel } from '../lib/status'
import { formatRoleLabel } from '../lib/roles'
import NewTicketModal from '../components/NewTicketModal'
import type { TicketCategory } from './CategoryMasterPage'
import {
  Search,
  ChevronLeft,
  ChevronRight,
  Inbox,
  User,
  AlertCircle,
  Plus,
  MailX,
  ShieldCheck,
  ShieldAlert,
} from 'lucide-react'

interface Ticket {
  id: string
  publicRef: string
  subject: string
  status: string
  priority: string
  categoryId?: string | null
  categoryName?: string | null
  subcategoryId?: string | null
  subcategoryName?: string | null
  suppressEmail?: boolean
  requesterName: string | null
  requesterEmail?: string | null
  requesterIsVerified?: boolean
  assigneeName: string | null
  lastMessageAt: string
}

export default function TicketListPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const page       = Number(searchParams.get('page') || 1)
  const status     = searchParams.get('status') || ''
  const priority   = searchParams.get('priority') || ''
  const assignee   = searchParams.get('assignee') || ''
  const categoryId = searchParams.get('categoryId') || ''
  const sort       = searchParams.get('sort') || 'last_message_at'
  const q          = searchParams.get('q') || ''

  const { user } = useAuth()
  const canManageUsers = usePermission(PERMISSIONS.USER_MANAGE)
  const canCreateTicket =
    usePermission(PERMISSIONS.TICKET_CREATE) ||
    usePermission(PERMISSIONS.TICKET_REPLY) ||
    canManageUsers

  const [isNewModalOpen, setIsNewModalOpen] = useState(false)

  const { data: hrUsers } = useQuery({
    queryKey: ['hr-users', user?.id],
    queryFn: () => api.get('/hr-users').then((r) => r.data.data ?? []),
    enabled: canManageUsers,
  })

  const { data: categories = [] } = useQuery<TicketCategory[]>({
    queryKey: ['categories', user?.id],
    queryFn: () => api.get('/categories').then((r) => r.data.data ?? []),
  })

  const { data, isLoading, isError } = useQuery({
    queryKey: ['tickets', user?.id, { page, status, priority, assignee, categoryId, sort, q }],
    queryFn: () =>
      api.get('/tickets', {
        params: {
          page,
          sort,
          ...(status ? { status } : {}),
          ...(priority ? { priority } : {}),
          ...(assignee ? { assignee } : {}),
          ...(categoryId ? { categoryId } : {}),
          ...(q ? { q } : {}),
        },
      }).then((r) => r.data),
  })

  const setFilter = (key: string, val: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      if (val) next.set(key, val)
      else next.delete(key)
      next.set('page', '1')
      return next
    })
  }

  const setPage = (p: number) =>
    setSearchParams((prev) => {
      const n = new URLSearchParams(prev)
      n.set('page', String(p))
      return n
    })

  // Status pill badge helper
  const renderStatusBadge = (s: string) => {
    switch (s) {
      case 'open':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
            Open
          </span>
        )
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
            {formatStatusLabel('pending')}
          </span>
        )
      case 'resolved':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            Resolved
          </span>
        )
      case 'closed':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
            Closed
          </span>
        )
    }
  }

  // Priority pill badge helper
  const renderPriorityBadge = (p: string) => {
    switch (p) {
      case 'urgent':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
            Urgent
          </span>
        )
      case 'high':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-orange-50 text-orange-700 border border-orange-200">
            <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
            High
          </span>
        )
      case 'normal':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-400" />
            Normal
          </span>
        )
      case 'low':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
            Low
          </span>
        )
    }
  }

  const totalPages = data?.total ? Math.ceil(data.total / 25) : 1

  return (
    <div className="space-y-6">
      {/* Title & Stats */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Tickets</h2>
          <p className="mt-1 text-sm text-slate-500">
            Manage inquiries, assign support requests, and track SLA resolutions.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {data && (
            <span className="text-xs font-medium text-slate-500 bg-white border border-slate-200 px-3 py-1.5 rounded-lg shadow-sm">
              <strong className="text-slate-800 font-semibold">{data.total}</strong> total tickets
            </span>
          )}
          {canCreateTicket && (
            <button
              type="button"
              onClick={() => setIsNewModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>New Ticket</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Toolbar (Flex row above table) */}
      <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 flex flex-wrap items-center gap-3">
        {/* Search */}
        <div className="relative flex-1 min-w-[220px]">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
            <Search className="w-4 h-4" />
          </div>
          <input
            type="text"
            placeholder="Search subject or reference..."
            value={q}
            onChange={(e) => setFilter('q', e.target.value)}
            className="w-full pl-9 pr-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors"
          />
        </div>

        {/* Status */}
        <select
          value={status}
          onChange={(e) => setFilter('status', e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors text-slate-700"
        >
          <option value="">All Statuses</option>
          {['open', 'pending', 'resolved', 'closed'].map((s) => (
            <option key={s} value={s}>
              {formatStatusLabel(s)}
            </option>
          ))}
        </select>

        {/* Priority */}
        <select
          value={priority}
          onChange={(e) => setFilter('priority', e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 capitalize transition-colors text-slate-700"
        >
          <option value="">All Priorities</option>
          {['low', 'normal', 'high', 'urgent'].map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>

        {/* Category */}
        <select
          value={categoryId}
          onChange={(e) => setFilter('categoryId', e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors text-slate-700"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        {/* Assignee (Admin only) */}
        {canManageUsers && (
          <select
            value={assignee}
            onChange={(e) => setFilter('assignee', e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors text-slate-700"
          >
            <option value="">All Assignees</option>
            {(hrUsers ?? []).map((u: any) => (
              <option key={u.id} value={u.id}>
                {u.name}
                {u.roles?.[0] ? ` (${formatRoleLabel(u.roles[0])})` : ''}
              </option>
            ))}
          </select>
        )}

        {/* Sort */}
        <div className="relative">
          <select
            value={sort}
            onChange={(e) => setFilter('sort', e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors text-slate-700"
          >
            <option value="last_message_at">Sort: Last Activity</option>
            <option value="created_at">Sort: Created Date</option>
            <option value="priority">Sort: Priority</option>
            <option value="status">Sort: Status</option>
          </select>
        </div>
      </div>

      {/* Ticket Table / Card Aesthetic */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        {isError ? (
          <div className="p-12 text-center">
            <AlertCircle className="w-8 h-8 text-rose-500 mx-auto mb-3" />
            <p className="text-sm font-medium text-slate-800">Failed to load tickets</p>
            <p className="text-xs text-slate-500 mt-1">Please refresh the page to retry.</p>
          </div>
        ) : isLoading ? (
          <div className="p-6 space-y-4">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : !data?.data?.length ? (
          <div className="p-16 text-center">
            <div className="w-12 h-12 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 mx-auto mb-3">
              <Inbox className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-semibold text-slate-800">No tickets found</h4>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              No tickets found. Create one manually or wait for inbound emails.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70">
                  <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Ref
                  </th>
                  <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Subject
                  </th>
                  <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Requester
                  </th>
                  <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Priority
                  </th>
                  <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Assignee
                  </th>
                  <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right">
                    Last Activity
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.data.map((t: Ticket) => (
                  <tr
                    key={t.id}
                    onClick={() => navigate(`/tickets/${t.id}`)}
                    className="hover:bg-slate-50/90 cursor-pointer transition-colors group"
                  >
                    {/* Ref */}
                    <td className="px-6 py-4 text-sm font-mono font-semibold text-indigo-600 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>{t.publicRef}</span>
                        {t.suppressEmail && (
                          <span
                            title="Testing mode: no emails sent"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-sans font-semibold bg-amber-50 text-amber-700 border border-amber-200"
                          >
                            <MailX className="w-3 h-3" />
                            <span>No Email</span>
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Subject */}
                    <td className="px-6 py-4 text-sm font-medium text-slate-900 group-hover:text-indigo-600 transition-colors">
                      <span className="line-clamp-1 max-w-md">{t.subject}</span>
                      {t.categoryName && (
                        <span className="mt-1 inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-100">
                          {t.categoryName}
                          {t.subcategoryName ? ` / ${t.subcategoryName}` : ''}
                        </span>
                      )}
                    </td>

                    {/* Requester */}
                    <td className="px-6 py-4 text-sm text-slate-600 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        {t.requesterIsVerified ? (
                          <span
                            title={`Verified Employee${t.requesterEmail ? ` (${t.requesterEmail})` : ''}`}
                            className="inline-flex items-center shrink-0 text-emerald-600"
                          >
                            <ShieldCheck className="w-4 h-4" />
                          </span>
                        ) : (
                          <span
                            title={`Unknown Sender — not in Employee Master${t.requesterEmail ? ` (${t.requesterEmail})` : ''}`}
                            className="inline-flex items-center shrink-0 text-amber-500"
                          >
                            <ShieldAlert className="w-4 h-4" />
                          </span>
                        )}
                        <span className="font-medium text-slate-700">
                          {t.requesterName || t.requesterEmail || 'Employee'}
                        </span>
                        {!t.requesterIsVerified && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                            Unknown
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Status Pill Badge */}
                    <td className="px-6 py-4 text-sm whitespace-nowrap">
                      {renderStatusBadge(t.status)}
                    </td>

                    {/* Priority Pill Badge */}
                    <td className="px-6 py-4 text-sm whitespace-nowrap">
                      {renderPriorityBadge(t.priority)}
                    </td>

                    {/* Assignee */}
                    <td className="px-6 py-4 text-sm text-slate-600 whitespace-nowrap">
                      {t.assigneeName ? (
                        <div className="flex items-center gap-1.5 text-slate-800 font-medium">
                          <User className="w-3.5 h-3.5 text-slate-400" />
                          <span>{t.assigneeName}</span>
                        </div>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs text-slate-400 bg-slate-100">
                          Unassigned
                        </span>
                      )}
                    </td>

                    {/* Last Activity */}
                    <td className="px-6 py-4 text-xs text-slate-500 text-right whitespace-nowrap font-sans">
                      {new Date(t.lastMessageAt).toLocaleDateString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Toolbar */}
        {data && data.total > 25 && (
          <div className="px-6 py-4 border-t border-slate-200 bg-slate-50/50 flex items-center justify-between">
            <span className="text-xs text-slate-500">
              Showing page <strong className="text-slate-800">{page}</strong> of{' '}
              <strong className="text-slate-800">{totalPages}</strong> ({data.total} items)
            </span>

            <div className="flex items-center gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Prev</span>
              </button>

              <button
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm transition-colors"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      <NewTicketModal
        isOpen={isNewModalOpen}
        onClose={() => setIsNewModalOpen(false)}
      />
    </div>
  )
}
