import { useState, useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  FileSpreadsheet,
  Download,
  X,
  Search,
  ExternalLink,
  AlertCircle,
  Inbox,
} from 'lucide-react'
import api from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { formatStatusLabel } from '../lib/status'
import { formatRoleLabel } from '../lib/roles'

export interface DashboardReportFilters {
  kpi?: string
  status?: string
  priority?: string
  role?: string
  categoryId?: string
  subcategoryId?: string
  fromDate?: string
  toDate?: string
  ticketId?: string
}

export interface SheetTicketRow {
  id: string
  publicRef: string
  subject: string
  status: string
  priority: string
  categoryName?: string | null
  subcategoryName?: string | null
  assignedRole: string
  assigneeName: string | null
  requesterName: string | null
  requesterEmail: string | null
  latestMessage: string
  lastMessageAuthorName: string | null
  lastMessageDirection: string | null
  createdAt: string
  lastMessageAt: string
  updatedAt: string
  resolvedAt: string | null
}

interface TicketExcelSheetModalProps {
  isOpen: boolean
  title: string
  filters: DashboardReportFilters | null
  downloadingXlsx: boolean
  onDownloadXlsx: () => void
  onClose: () => void
}

const STATUS_BADGE: Record<string, string> = {
  open:     'bg-blue-50 text-blue-700 border-blue-200',
  pending:  'bg-amber-50 text-amber-700 border-amber-200',
  resolved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  closed:   'bg-slate-100 text-slate-600 border-slate-200',
}

const PRIORITY_BADGE: Record<string, string> = {
  urgent: 'bg-rose-50 text-rose-700 border-rose-200',
  high:   'bg-orange-50 text-orange-700 border-orange-200',
  normal: 'bg-blue-50 text-blue-700 border-blue-200',
  low:    'bg-slate-100 text-slate-600 border-slate-200',
}

function cap(s: string) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''
}

function formatDateTime(ts: string | null) {
  if (!ts) return '—'
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ts
  return d.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const EXCEL_COLUMNS = [
  { letter: 'A', label: 'Ref', width: 'min-w-[110px]' },
  { letter: 'B', label: 'Subject', width: 'min-w-[260px] max-w-[340px]' },
  { letter: 'C', label: 'Status', width: 'min-w-[120px]' },
  { letter: 'D', label: 'Priority', width: 'min-w-[105px]' },
  { letter: 'E', label: 'Category', width: 'min-w-[180px]' },
  { letter: 'F', label: 'Role', width: 'min-w-[155px]' },
  { letter: 'G', label: 'Assignee', width: 'min-w-[140px]' },
  { letter: 'H', label: 'Requester', width: 'min-w-[210px]' },
  { letter: 'I', label: 'Latest Message', width: 'min-w-[320px] max-w-[420px]' },
  { letter: 'J', label: 'Created Date', width: 'min-w-[165px]' },
  { letter: 'K', label: 'Last Activity', width: 'min-w-[165px]' },
  { letter: 'L', label: 'Resolved Date', width: 'min-w-[165px]' },
]

export default function TicketExcelSheetModal({
  isOpen,
  title,
  filters,
  downloadingXlsx,
  onDownloadXlsx,
  onClose,
}: TicketExcelSheetModalProps) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')

  useEffect(() => {
    if (isOpen) {
      setSearch('')
    }
  }, [isOpen, title, filters])

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onClose])

  const { data, isLoading, isError } = useQuery<{ count: number; tickets: SheetTicketRow[] }>({
    queryKey: ['dashboard-tickets-sheet', user?.id, filters],
    queryFn: () =>
      api.get('/dashboard/tickets-report', { params: filters ?? {} }).then((r) => r.data),
    enabled: isOpen && Boolean(filters),
  })

  const filteredTickets = useMemo(() => {
    const list = data?.tickets ?? []
    const q = search.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (t) =>
        t.publicRef.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        (t.requesterName ?? '').toLowerCase().includes(q) ||
        (t.requesterEmail ?? '').toLowerCase().includes(q) ||
        (t.assigneeName ?? '').toLowerCase().includes(q) ||
        (t.categoryName ?? '').toLowerCase().includes(q) ||
        (t.subcategoryName ?? '').toLowerCase().includes(q) ||
        formatRoleLabel(t.assignedRole).toLowerCase().includes(q) ||
        (t.latestMessage ?? '').toLowerCase().includes(q)
    )
  }, [data?.tickets, search])

  if (!isOpen || !filters) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-2 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[96vw] h-[90vh] bg-white rounded-xl shadow-2xl border border-slate-300 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Excel Green Title Bar */}
        <div className="bg-emerald-700 text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold tracking-tight truncate">{title}</h3>
                {!isLoading && data && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-white/20 text-white">
                    {data.count} ticket{data.count !== 1 ? 's' : ''}
                  </span>
                )}
              </div>
              <p className="text-xs text-emerald-100 truncate">
                Spreadsheet Sheet View • Click any row to open the full ticket conversation
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Search inside sheet */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-emerald-100 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search in sheet..."
                className="pl-8 pr-3 py-1.5 text-xs bg-emerald-800/70 border border-emerald-500/60 rounded-lg text-white placeholder:text-emerald-200 focus:outline-none focus:bg-emerald-800 focus:border-white w-48 sm:w-60"
              />
            </div>

            <button
              type="button"
              disabled={downloadingXlsx}
              onClick={onDownloadXlsx}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-white hover:bg-emerald-50 rounded-lg shadow-xs disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloadingXlsx ? 'Exporting…' : 'Download .xlsx'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-emerald-100 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
              title="Close sheet (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Formula / Grid Status Ribbon */}
        <div className="bg-slate-100 border-b border-slate-300 px-4 py-1.5 flex items-center justify-between text-xs text-slate-600 shrink-0">
          <div className="flex items-center gap-2 font-mono">
            <span className="px-2 py-0.5 bg-white border border-slate-300 rounded text-[11px] font-semibold text-slate-700">
              fx
            </span>
            <span className="text-slate-700 truncate">
              Sheet: <strong>Ticket Details</strong> ({filteredTickets.length} row
              {filteredTickets.length !== 1 ? 's' : ''})
            </span>
          </div>
          <span className="hidden sm:inline text-[11px] text-slate-500">
            Click any ticket row to view full messages &amp; take action
          </span>
        </div>

        {/* Spreadsheet Grid Body */}
        <div className="flex-1 overflow-auto bg-white">
          {isLoading ? (
            <div className="p-8 space-y-3">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="h-9 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          ) : isError ? (
            <div className="p-12 text-center">
              <AlertCircle className="w-8 h-8 text-rose-500 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-800">Failed to load ticket sheet</p>
              <p className="text-xs text-slate-500 mt-1">Please try again or close and reopen.</p>
            </div>
          ) : filteredTickets.length === 0 ? (
            <div className="p-16 text-center">
              <Inbox className="w-9 h-9 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-700">No matching tickets</p>
              <p className="text-xs text-slate-400 mt-1">
                {search
                  ? 'Try clearing the search box inside the sheet.'
                  : 'There are currently 0 tickets in this selection.'}
              </p>
            </div>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10 shadow-xs">
                {/* Excel Column Letters Row (A, B, C...) */}
                <tr className="bg-slate-200/90 border-b border-slate-300">
                  <th className="w-11 px-2 py-1 text-[11px] font-mono font-semibold text-slate-500 text-center border-r border-slate-300 bg-slate-200">
                    #
                  </th>
                  {EXCEL_COLUMNS.map((col) => (
                    <th
                      key={col.letter}
                      className="px-3 py-1 text-[11px] font-mono font-semibold text-slate-500 text-center border-r border-slate-300"
                    >
                      {col.letter}
                    </th>
                  ))}
                  <th className="w-14 px-2 py-1 text-[11px] font-mono font-semibold text-slate-500 text-center bg-slate-200">
                    Open
                  </th>
                </tr>
                {/* Column Header Names Row */}
                <tr className="bg-slate-100 border-b-2 border-slate-300">
                  <th className="w-11 px-2 py-2 text-[11px] font-semibold text-slate-500 text-center border-r border-slate-300">
                    Row
                  </th>
                  {EXCEL_COLUMNS.map((col) => (
                    <th
                      key={col.label}
                      className={`px-3 py-2 text-xs font-bold text-slate-700 uppercase tracking-wider border-r border-slate-300 whitespace-nowrap ${col.width}`}
                    >
                      {col.label}
                    </th>
                  ))}
                  <th className="w-14 px-2 py-2 text-[11px] font-bold text-slate-600 uppercase text-center whitespace-nowrap">
                    Link
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredTickets.map((t, idx) => (
                  <tr
                    key={t.id}
                    onClick={() => {
                      onClose()
                      navigate(`/tickets/${t.id}`)
                    }}
                    className="even:bg-slate-50/70 hover:bg-emerald-50/70 cursor-pointer transition-colors group"
                    title={`Open ${t.publicRef} ticket details`}
                  >
                    {/* Excel Row Number */}
                    <td className="px-2 py-2 text-xs font-mono text-slate-500 text-center bg-slate-100/80 border-r border-b border-slate-300 select-none">
                      {idx + 1}
                    </td>

                    {/* A: Ticket Ref */}
                    <td className="px-3 py-2 text-xs font-mono font-semibold text-indigo-700 border-r border-b border-slate-200 whitespace-nowrap">
                      {t.publicRef}
                    </td>

                    {/* B: Subject */}
                    <td className="px-3 py-2 text-xs font-medium text-slate-900 border-r border-b border-slate-200 max-w-[340px]">
                      <div className="line-clamp-2">{t.subject}</div>
                    </td>

                    {/* C: Status */}
                    <td className="px-3 py-2 text-xs border-r border-b border-slate-200 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                          STATUS_BADGE[t.status] ?? STATUS_BADGE.closed
                        }`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-current opacity-75" />
                        {formatStatusLabel(t.status)}
                      </span>
                    </td>

                    {/* D: Priority */}
                    <td className="px-3 py-2 text-xs border-r border-b border-slate-200 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                          PRIORITY_BADGE[t.priority] ?? PRIORITY_BADGE.normal
                        }`}
                      >
                        {cap(t.priority)}
                      </span>
                    </td>

                    {/* E: Category / Subcategory */}
                    <td className="px-3 py-2 text-xs text-slate-700 border-r border-b border-slate-200 whitespace-nowrap">
                      {t.categoryName ? (
                        <span>
                          <span className="font-medium text-slate-800">{t.categoryName}</span>
                          {t.subcategoryName && (
                            <span className="text-slate-500"> / {t.subcategoryName}</span>
                          )}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    {/* F: Role */}
                    <td className="px-3 py-2 text-xs font-medium text-slate-700 border-r border-b border-slate-200 whitespace-nowrap">
                      {formatRoleLabel(t.assignedRole)}
                    </td>

                    {/* F: Assignee */}
                    <td className="px-3 py-2 text-xs text-slate-700 border-r border-b border-slate-200 whitespace-nowrap">
                      {t.assigneeName || <span className="text-slate-400">Unassigned</span>}
                    </td>

                    {/* G: Requester */}
                    <td className="px-3 py-2 text-xs text-slate-700 border-r border-b border-slate-200">
                      <div className="font-medium text-slate-900 truncate max-w-[200px]">
                        {t.requesterName || 'Employee'}
                      </div>
                      {t.requesterEmail && (
                        <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                          {t.requesterEmail}
                        </div>
                      )}
                    </td>

                    {/* H: Latest Message */}
                    <td className="px-3 py-2 text-xs text-slate-600 border-r border-b border-slate-200 max-w-[420px]">
                      {t.latestMessage ? (
                        <div className="line-clamp-2" title={t.latestMessage}>
                          {t.lastMessageAuthorName && (
                            <span className="font-semibold text-slate-700">
                              {t.lastMessageAuthorName}:{' '}
                            </span>
                          )}
                          {t.latestMessage}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    {/* I: Created Date */}
                    <td className="px-3 py-2 text-xs text-slate-600 border-r border-b border-slate-200 whitespace-nowrap">
                      {formatDateTime(t.createdAt)}
                    </td>

                    {/* J: Last Activity */}
                    <td className="px-3 py-2 text-xs text-slate-600 border-r border-b border-slate-200 whitespace-nowrap">
                      {formatDateTime(t.lastMessageAt)}
                    </td>

                    {/* K: Resolved Date */}
                    <td className="px-3 py-2 text-xs text-slate-600 border-r border-b border-slate-200 whitespace-nowrap">
                      {formatDateTime(t.resolvedAt)}
                    </td>

                    {/* Open Link */}
                    <td className="px-2 py-2 text-xs text-center border-b border-slate-200 whitespace-nowrap">
                      <span className="inline-flex items-center justify-center p-1 rounded text-indigo-600 group-hover:bg-indigo-100 transition-colors">
                        <ExternalLink className="w-3.5 h-3.5" />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Bottom Excel Sheet Tab Bar */}
        <div className="bg-slate-100 border-t border-slate-300 px-4 py-1.5 flex items-center justify-between text-xs text-slate-600 shrink-0">
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 bg-white border border-slate-300 border-b-2 border-b-emerald-600 rounded-t text-xs font-semibold text-emerald-700">
              Ticket Details
            </span>
          </div>
          <span className="text-[11px] text-slate-500 font-medium">
            Showing {filteredTickets.length} of {data?.count ?? 0} tickets
          </span>
        </div>
      </div>
    </div>
  )
}
