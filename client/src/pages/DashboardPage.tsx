import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  Legend,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts'
import {
  Ticket,
  AlertTriangle,
  UserX,
  CheckCircle2,
  Clock,
  AlertCircle,
  Inbox,
  FileSpreadsheet,
  Download,
  Filter,
  X,
} from 'lucide-react'
import api from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { formatStatusLabel } from '../lib/status'
import { formatRoleLabel } from '../lib/roles'
import TicketExcelSheetModal, { type DashboardReportFilters } from '../components/TicketExcelSheetModal'
import type { TicketCategory } from './CategoryMasterPage'

interface RecentTicket {
  id: string
  ref: string
  subject: string
  status: string
  priority: string
  updatedAt: string
}

interface RoleBreakdownRow {
  role: string
  open: number
  inProgress: number
  resolved: number
  closed: number
  total: number
}

interface DashboardStats {
  totalOpen: number
  totalResolved: number
  urgentTickets: number
  unassignedTickets: number
  ticketsByStatus: Array<{ status: string; count: number }>
  ticketsByPriority: Array<{ priority: string; count: number }>
  roleBreakdown?: RoleBreakdownRow[]
  recentTickets: RecentTicket[]
}

const STATUS_COLORS: Record<string, string> = {
  open:     '#3b82f6', // Blue
  pending:  '#f59e0b', // Amber
  resolved: '#10b981', // Green
  closed:   '#64748b', // Slate
}

const PRIORITY_COLORS: Record<string, string> = {
  urgent: '#ef4444', // Red
  high:   '#f97316', // Orange
  normal: '#3b82f6', // Blue
  low:    '#94a3b8', // Slate
}

const STATUS_BADGE: Record<string, string> = {
  open:     'bg-blue-50 text-blue-700 border-blue-200',
  pending:  'bg-amber-50 text-amber-700 border-amber-200',
  resolved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  closed:   'bg-slate-100 text-slate-600 border-slate-200',
}

function cap(s: string) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''
}

export default function DashboardPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { showApiError, showToast } = useToast()
  const [downloadingExcel, setDownloadingExcel] = useState(false)
  const [roleCategoryId, setRoleCategoryId] = useState('')
  const [roleSubcategoryId, setRoleSubcategoryId] = useState('')
  const [rolePriority, setRolePriority] = useState('')
  const [roleFromDate, setRoleFromDate] = useState('')
  const [roleToDate, setRoleToDate] = useState('')
  const [sheetState, setSheetState] = useState<{
    isOpen: boolean
    title: string
    filters: DashboardReportFilters | null
  }>({
    isOpen: false,
    title: '',
    filters: null,
  })

  const activeRoleFilters: DashboardReportFilters = {
    ...(roleCategoryId ? { categoryId: roleCategoryId } : {}),
    ...(roleCategoryId && roleSubcategoryId ? { subcategoryId: roleSubcategoryId } : {}),
    ...(rolePriority ? { priority: rolePriority } : {}),
    ...(roleFromDate ? { fromDate: roleFromDate } : {}),
    ...(roleToDate ? { toDate: roleToDate } : {}),
  }
  const hasRoleFilters = Object.keys(activeRoleFilters).length > 0

  const { data, isLoading, isError } = useQuery<DashboardStats>({
    queryKey: ['dashboard-stats', user?.id],
    queryFn: () => api.get('/dashboard/stats').then((r) => r.data),
  })

  const { data: categories = [] } = useQuery<TicketCategory[]>({
    queryKey: ['categories', user?.id],
    queryFn: () => api.get('/categories').then((r) => r.data.data ?? []),
  })

  const { data: filteredRoleData, isFetching: fetchingRoleBreakdown } = useQuery<{
    roleBreakdown: RoleBreakdownRow[]
  }>({
    queryKey: ['dashboard-role-breakdown', user?.id, activeRoleFilters],
    queryFn: () =>
      api.get('/dashboard/role-breakdown', { params: activeRoleFilters }).then((r) => r.data),
    enabled: hasRoleFilters,
  })

  const selectedRoleCategory = categories.find((c) => c.id === roleCategoryId)
  const roleSubcategories = selectedRoleCategory?.subcategories ?? []

  const clearRoleFilters = () => {
    setRoleCategoryId('')
    setRoleSubcategoryId('')
    setRolePriority('')
    setRoleFromDate('')
    setRoleToDate('')
  }

  const downloadXlsxReport = async (
    urlPath: string,
    params: DashboardReportFilters | undefined,
    fallbackName: string,
    toastLabel: string
  ) => {
    setDownloadingExcel(true)
    try {
      const res = await api.get(urlPath, {
        params,
        responseType: 'blob',
      })
      const disposition = String(res.headers?.['content-disposition'] || '')
      const match = disposition.match(/filename="?([^";]+)"?/i)
      const filename = match?.[1] || fallbackName

      const url = URL.createObjectURL(res.data)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      showToast(`Downloaded Excel: ${toastLabel}`, 'success')
    } catch (err) {
      showApiError(err, 'Failed to download Excel report')
    } finally {
      setDownloadingExcel(false)
    }
  }

  const handleDownloadRoleReport = () => {
    downloadXlsxReport(
      '/dashboard/role-report.xlsx',
      hasRoleFilters ? activeRoleFilters : undefined,
      `role-wise-ticket-report-${new Date().toISOString().slice(0, 10)}.xlsx`,
      hasRoleFilters ? 'Filtered Role-Wise Report' : 'Role-Wise Report + Ticket Details'
    )
  }

  const openTicketSheet = (filters: DashboardReportFilters, title: string) => {
    setSheetState({ isOpen: true, title, filters })
  }

  const handleDownloadCurrentSheet = () => {
    if (!sheetState.filters) return
    const today = new Date().toISOString().slice(0, 10)
    downloadXlsxReport(
      '/dashboard/tickets-report.xlsx',
      sheetState.filters,
      `tickets-report-${today}.xlsx`,
      sheetState.title
    )
  }

  const isAdminOrViewer =
    user?.roles?.includes('admin') ||
    user?.permissions?.includes('ticket.read.all')

  if (isLoading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 w-56 bg-slate-200 rounded-lg" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-slate-200 rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-80 bg-slate-200 rounded-xl" />
          <div className="h-80 bg-slate-200 rounded-xl" />
        </div>
      </div>
    )
  }

  if (isError || !data) {
    return (
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-12 text-center">
        <AlertCircle className="w-8 h-8 text-rose-500 mx-auto mb-3" />
        <p className="text-sm font-medium text-slate-800">Failed to load dashboard statistics</p>
        <p className="text-xs text-slate-500 mt-1">Please refresh the page to retry.</p>
      </div>
    )
  }

  const statusChartData = data.ticketsByStatus
    .filter((s) => s.status !== 'closed' || s.count > 0)
    .map((s) => ({
      name: formatStatusLabel(s.status),
      status: s.status,
      value: s.count,
    }))

  const hasStatusData = statusChartData.some((s) => s.value > 0)

  const priorityChartData = data.ticketsByPriority.map((p) => ({
    name: cap(p.priority),
    priority: p.priority,
    count: p.count,
  }))

  const kpiCards = [
    {
      kpi: 'open',
      label: 'Open Tickets',
      value: data.totalOpen,
      icon: Ticket,
      valueColor: 'text-blue-600',
      iconBg: 'bg-blue-50 border-blue-100',
      iconColor: 'text-blue-600',
      sub: 'Open & in progress',
    },
    {
      kpi: 'urgent',
      label: 'Urgent Issues',
      value: data.urgentTickets,
      icon: AlertTriangle,
      valueColor: 'text-rose-600',
      iconBg: 'bg-rose-50 border-rose-100',
      iconColor: 'text-rose-600',
      sub: 'Open urgent priority',
    },
    {
      kpi: 'unassigned',
      label: 'Unassigned',
      value: data.unassignedTickets,
      icon: UserX,
      valueColor: 'text-amber-600',
      iconBg: 'bg-amber-50 border-amber-100',
      iconColor: 'text-amber-600',
      sub: isAdminOrViewer ? 'Awaiting assignment' : 'Scoped to your queue',
    },
    {
      kpi: 'resolved',
      label: 'Resolved (All Time)',
      value: data.totalResolved,
      icon: CheckCircle2,
      valueColor: 'text-emerald-600',
      iconBg: 'bg-emerald-50 border-emerald-100',
      iconColor: 'text-emerald-600',
      sub: 'Resolved & closed',
    },
  ]

  const roleBreakdown = (hasRoleFilters ? filteredRoleData?.roleBreakdown : data.roleBreakdown) ?? data.roleBreakdown ?? []
  const roleTotals = roleBreakdown.reduce(
    (acc, r) => ({
      open: acc.open + r.open,
      inProgress: acc.inProgress + r.inProgress,
      resolved: acc.resolved + r.resolved,
      closed: acc.closed + r.closed,
      total: acc.total + r.total,
    }),
    { open: 0, inProgress: 0, resolved: 0, closed: 0, total: 0 }
  )

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Dashboard</h2>
          <p className="mt-1 text-sm text-slate-500">
            {isAdminOrViewer
              ? 'Global HR service desk overview — click any card, chart, or count to open its Excel Sheet view.'
              : `Your assigned ticket queue overview (${user?.name}) — click any metric to open its Excel Sheet view.`}
          </p>
        </div>
      </div>

      {/* Top Row: 4 KPI Cards (click to open Excel Sheet) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {kpiCards.map((card) => {
          const Icon = card.icon
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => openTicketSheet({ kpi: card.kpi }, card.label)}
              title={`Open ${card.label} Excel Sheet`}
              className="text-left bg-white rounded-xl shadow-sm border border-slate-200 hover:border-emerald-400 hover:shadow-md p-5 flex items-start justify-between transition-all cursor-pointer group"
            >
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {card.label}
                </p>
                <p className={`mt-2 text-3xl font-bold tracking-tight ${card.valueColor}`}>
                  {card.value}
                </p>
                <p className="mt-1 text-xs text-slate-400 flex items-center gap-1">
                  <span>{card.sub}</span>
                  <span className="text-emerald-600 opacity-0 group-hover:opacity-100 transition-opacity font-medium inline-flex items-center gap-0.5">
                    · <FileSpreadsheet className="w-3 h-3" /> Open Sheet
                  </span>
                </p>
              </div>
              <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${card.iconBg}`}>
                <Icon className={`w-5 h-5 ${card.iconColor}`} />
              </div>
            </button>
          )
        })}
      </div>

      {/* Middle Row: 2 Charts (50% / 50%) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Donut Chart - Tickets by Status */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
          <div className="mb-4 flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Tickets by Status</h3>
              <p className="text-xs text-slate-500">Click any slice or legend item to open Excel Sheet</p>
            </div>
            <button
              type="button"
              onClick={() => openTicketSheet({}, 'All Tickets by Status')}
              className="text-xs font-medium text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-emerald-50 transition-colors shrink-0 cursor-pointer"
              title="Open all tickets in Excel Sheet"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Sheet</span>
            </button>
          </div>
          {!hasStatusData ? (
            <div className="h-64 flex flex-col items-center justify-center text-slate-400 text-sm">
              <Inbox className="w-8 h-8 mb-2 text-slate-300" />
              No ticket data to display
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusChartData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={58}
                    outerRadius={90}
                    paddingAngle={3}
                    className="cursor-pointer"
                    onClick={(entry: any) => {
                      const status = entry?.status ?? entry?.payload?.status
                      if (status) {
                        openTicketSheet({ status }, `Status: ${formatStatusLabel(status)}`)
                      }
                    }}
                  >
                    {statusChartData.map((entry) => (
                      <Cell
                        key={entry.status}
                        fill={STATUS_COLORS[entry.status] || '#64748b'}
                        className="cursor-pointer"
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      borderRadius: '0.5rem',
                      borderColor: '#e2e8f0',
                      fontSize: '12px',
                    }}
                  />
                  <Legend
                    verticalAlign="bottom"
                    height={32}
                    iconType="circle"
                    wrapperStyle={{ cursor: 'pointer' }}
                    onClick={(entry: any) => {
                      const status = entry?.payload?.status
                      if (status) {
                        openTicketSheet({ status }, `Status: ${formatStatusLabel(status)}`)
                      }
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Right: Bar Chart - Tickets by Priority */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
          <div className="mb-4 flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Tickets by Priority</h3>
              <p className="text-xs text-slate-500">Click any bar to open Excel Sheet</p>
            </div>
            <button
              type="button"
              onClick={() => openTicketSheet({}, 'All Tickets by Priority')}
              className="text-xs font-medium text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-emerald-50 transition-colors shrink-0 cursor-pointer"
              title="Open all tickets in Excel Sheet"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Sheet</span>
            </button>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={priorityChartData} margin={{ top: 10, right: 16, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 12, fill: '#64748b' }}
                  axisLine={{ stroke: '#e2e8f0' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 12, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#f8fafc' }}
                  contentStyle={{
                    borderRadius: '0.5rem',
                    borderColor: '#e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Bar
                  dataKey="count"
                  name="Tickets"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={56}
                  className="cursor-pointer"
                  onClick={(entry: any) => {
                    const priority = entry?.priority ?? entry?.payload?.priority
                    if (priority) {
                      openTicketSheet({ priority }, `Priority: ${cap(priority)}`)
                    }
                  }}
                >
                  {priorityChartData.map((entry) => (
                    <Cell
                      key={entry.priority}
                      fill={PRIORITY_COLORS[entry.priority] || '#3b82f6'}
                      className="cursor-pointer"
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Role-Wise Report + Click-to-Open Excel Sheet */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600 shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">Role-Wise Ticket Report</h3>
              <p className="text-xs text-slate-500">
                Click any role or count to open its full ticket details in the Excel Sheet
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                openTicketSheet(
                  { ...activeRoleFilters },
                  hasRoleFilters ? 'Filtered Role Report — Excel Sheet' : 'All Tickets — Excel Sheet'
                )
              }
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Open Sheet</span>
            </button>
            <button
              type="button"
              disabled={downloadingExcel}
              onClick={handleDownloadRoleReport}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloadingExcel ? 'Exporting…' : 'Download Full Excel (.xlsx)'}</span>
            </button>
          </div>
        </div>

        {/* Role-Wise Report Filter Toolbar */}
        <div className="px-6 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 mr-1">
            <Filter className="w-3.5 h-3.5" />
            <span>Filters:</span>
          </span>

          <select
            value={roleCategoryId}
            onChange={(e) => {
              setRoleCategoryId(e.target.value)
              setRoleSubcategoryId('')
            }}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={roleSubcategoryId}
            onChange={(e) => setRoleSubcategoryId(e.target.value)}
            disabled={!roleCategoryId}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-100 disabled:text-slate-400"
          >
            <option value="">
              {!roleCategoryId
                ? 'All Subcategories'
                : roleSubcategories.length === 0
                ? 'No subcategories'
                : 'All Subcategories'}
            </option>
            {roleSubcategories.map((sc) => (
              <option key={sc.id} value={sc.id}>
                {sc.name}
              </option>
            ))}
          </select>

          <select
            value={rolePriority}
            onChange={(e) => setRolePriority(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-700 capitalize focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="">All Priorities</option>
            {['urgent', 'high', 'normal', 'low'].map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5">
            <label className="text-[11px] font-medium text-slate-500">From</label>
            <input
              type="date"
              value={roleFromDate}
              onChange={(e) => setRoleFromDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <label className="text-[11px] font-medium text-slate-500">To</label>
            <input
              type="date"
              value={roleToDate}
              onChange={(e) => setRoleToDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {hasRoleFilters && (
            <button
              type="button"
              onClick={clearRoleFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          )}

          {fetchingRoleBreakdown && (
            <span className="text-[11px] text-slate-400 ml-auto">Updating…</span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70">
                <th className="px-6 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Role</th>
                <th className="px-6 py-3 text-xs font-semibold text-blue-600 uppercase tracking-wider text-right">Open</th>
                <th className="px-6 py-3 text-xs font-semibold text-amber-600 uppercase tracking-wider text-right">In Progress</th>
                <th className="px-6 py-3 text-xs font-semibold text-emerald-600 uppercase tracking-wider text-right">Resolved</th>
                <th className="px-6 py-3 text-xs font-semibold text-slate-600 uppercase tracking-wider text-right">Closed</th>
                <th className="px-6 py-3 text-xs font-semibold text-slate-700 uppercase tracking-wider text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {roleBreakdown.map((row) => (
                <tr key={row.role} className="hover:bg-slate-50/80 transition-colors">
                  <td className="px-6 py-3.5 text-sm font-semibold text-slate-800 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() =>
                        openTicketSheet({ ...activeRoleFilters, role: row.role }, `Role: ${formatRoleLabel(row.role)}`)
                      }
                      title={`Open all ${formatRoleLabel(row.role)} tickets in Excel Sheet`}
                      className="hover:text-indigo-600 hover:underline transition-colors cursor-pointer"
                    >
                      {formatRoleLabel(row.role)}
                    </button>
                  </td>
                  <td className="px-6 py-3.5 text-sm text-right font-mono text-blue-700 font-medium">
                    <button
                      type="button"
                      onClick={() =>
                        openTicketSheet(
                          { ...activeRoleFilters, role: row.role, status: 'open' },
                          `${formatRoleLabel(row.role)} · Open`
                        )
                      }
                      title={`Open ${formatRoleLabel(row.role)} Open tickets in Excel Sheet`}
                      className="px-2 py-0.5 rounded hover:bg-blue-50 hover:underline cursor-pointer"
                    >
                      {row.open}
                    </button>
                  </td>
                  <td className="px-6 py-3.5 text-sm text-right font-mono text-amber-700 font-medium">
                    <button
                      type="button"
                      onClick={() =>
                        openTicketSheet(
                          { ...activeRoleFilters, role: row.role, status: 'pending' },
                          `${formatRoleLabel(row.role)} · In Progress`
                        )
                      }
                      title={`Open ${formatRoleLabel(row.role)} In Progress tickets in Excel Sheet`}
                      className="px-2 py-0.5 rounded hover:bg-amber-50 hover:underline cursor-pointer"
                    >
                      {row.inProgress}
                    </button>
                  </td>
                  <td className="px-6 py-3.5 text-sm text-right font-mono text-emerald-700 font-medium">
                    <button
                      type="button"
                      onClick={() =>
                        openTicketSheet(
                          { ...activeRoleFilters, role: row.role, status: 'resolved' },
                          `${formatRoleLabel(row.role)} · Resolved`
                        )
                      }
                      title={`Open ${formatRoleLabel(row.role)} Resolved tickets in Excel Sheet`}
                      className="px-2 py-0.5 rounded hover:bg-emerald-50 hover:underline cursor-pointer"
                    >
                      {row.resolved}
                    </button>
                  </td>
                  <td className="px-6 py-3.5 text-sm text-right font-mono text-slate-700 font-medium">
                    <button
                      type="button"
                      onClick={() =>
                        openTicketSheet(
                          { ...activeRoleFilters, role: row.role, status: 'closed' },
                          `${formatRoleLabel(row.role)} · Closed`
                        )
                      }
                      title={`Open ${formatRoleLabel(row.role)} Closed tickets in Excel Sheet`}
                      className="px-2 py-0.5 rounded hover:bg-slate-100 hover:underline cursor-pointer"
                    >
                      {row.closed}
                    </button>
                  </td>
                  <td className="px-6 py-3.5 text-sm text-right font-mono font-bold text-slate-900">
                    <button
                      type="button"
                      onClick={() =>
                        openTicketSheet({ ...activeRoleFilters, role: row.role }, `${formatRoleLabel(row.role)} · All`)
                      }
                      title={`Open all ${formatRoleLabel(row.role)} tickets in Excel Sheet`}
                      className="px-2 py-0.5 rounded hover:bg-indigo-50 hover:text-indigo-700 hover:underline cursor-pointer"
                    >
                      {row.total}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            {roleBreakdown.length > 1 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50/90 font-bold">
                  <td className="px-6 py-3 text-xs uppercase tracking-wider text-slate-700">Total</td>
                  <td className="px-6 py-3 text-sm text-right font-mono text-blue-700">
                    <button
                      type="button"
                      onClick={() => openTicketSheet({ ...activeRoleFilters, status: 'open' }, 'All Open Tickets')}
                      className="px-2 py-0.5 rounded hover:bg-blue-100/70 hover:underline cursor-pointer"
                    >
                      {roleTotals.open}
                    </button>
                  </td>
                  <td className="px-6 py-3 text-sm text-right font-mono text-amber-700">
                    <button
                      type="button"
                      onClick={() => openTicketSheet({ ...activeRoleFilters, status: 'pending' }, 'All In Progress Tickets')}
                      className="px-2 py-0.5 rounded hover:bg-amber-100/70 hover:underline cursor-pointer"
                    >
                      {roleTotals.inProgress}
                    </button>
                  </td>
                  <td className="px-6 py-3 text-sm text-right font-mono text-emerald-700">
                    <button
                      type="button"
                      onClick={() => openTicketSheet({ ...activeRoleFilters, status: 'resolved' }, 'All Resolved Tickets')}
                      className="px-2 py-0.5 rounded hover:bg-emerald-100/70 hover:underline cursor-pointer"
                    >
                      {roleTotals.resolved}
                    </button>
                  </td>
                  <td className="px-6 py-3 text-sm text-right font-mono text-slate-700">
                    <button
                      type="button"
                      onClick={() => openTicketSheet({ ...activeRoleFilters, status: 'closed' }, 'All Closed Tickets')}
                      className="px-2 py-0.5 rounded hover:bg-slate-200/70 hover:underline cursor-pointer"
                    >
                      {roleTotals.closed}
                    </button>
                  </td>
                  <td className="px-6 py-3 text-sm text-right font-mono text-slate-900">
                    <button
                      type="button"
                      onClick={() => openTicketSheet({ ...activeRoleFilters }, 'All Tickets')}
                      className="px-2 py-0.5 rounded hover:bg-indigo-100/70 hover:text-indigo-700 hover:underline cursor-pointer"
                    >
                      {roleTotals.total}
                    </button>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Bottom Row: Recently Updated Tickets */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-indigo-600" />
            <h3 className="text-base font-semibold text-slate-900">Recently Updated Tickets</h3>
          </div>
          <button
            type="button"
            onClick={() => navigate('/tickets')}
            className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
          >
            View all →
          </button>
        </div>

        {data.recentTickets.length === 0 ? (
          <div className="p-12 text-center">
            <Inbox className="w-7 h-7 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-700">No tickets yet</p>
            <p className="text-xs text-slate-400 mt-0.5">
              {isAdminOrViewer
                ? 'Tickets will appear here once created or received via email.'
                : 'Tickets assigned to you will appear here.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70">
                  <th className="px-6 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Ref</th>
                  <th className="px-6 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Subject</th>
                  <th className="px-6 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Status</th>
                  <th className="px-6 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right">Date</th>
                  <th className="px-6 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right">Sheet</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recentTickets.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => navigate(`/tickets/${t.id}`)}
                    className="hover:bg-slate-50/90 cursor-pointer transition-colors group"
                  >
                    <td className="px-6 py-3.5 text-sm font-mono font-semibold text-indigo-600 whitespace-nowrap">
                      {t.ref}
                    </td>
                    <td className="px-6 py-3.5 text-sm font-medium text-slate-900 group-hover:text-indigo-600 transition-colors">
                      <span className="line-clamp-1 max-w-lg">{t.subject}</span>
                    </td>
                    <td className="px-6 py-3.5 text-sm whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                          STATUS_BADGE[t.status] ?? STATUS_BADGE.closed
                        }`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-current opacity-70" />
                        {formatStatusLabel(t.status)}
                      </span>
                    </td>
                    <td className="px-6 py-3.5 text-xs text-slate-500 text-right whitespace-nowrap">
                      {new Date(t.updatedAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="px-6 py-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          openTicketSheet({ ticketId: t.id }, `Ticket ${t.ref}`)
                        }}
                        title={`Open ${t.ref} in Excel Sheet view`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md transition-colors cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3 h-3" />
                        <span>Sheet</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Full-Screen In-App Excel Sheet Viewer */}
      <TicketExcelSheetModal
        isOpen={sheetState.isOpen}
        title={sheetState.title}
        filters={sheetState.filters}
        downloadingXlsx={downloadingExcel}
        onDownloadXlsx={handleDownloadCurrentSheet}
        onClose={() => setSheetState((prev) => ({ ...prev, isOpen: false }))}
      />
    </div>
  )
}
