import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useParams, useNavigate, Link } from 'react-router-dom'
import api from '../lib/api'
import { usePermission } from '../context/AuthContext'
import { PERMISSIONS } from '../lib/permissions'
import { formatStatusLabel } from '../lib/status'
import NewTicketModal from '../components/NewTicketModal'
import {
  ArrowLeft,
  IdCard,
  Mail,
  Building2,
  Inbox,
  AlertCircle,
  ExternalLink,
  Phone,
  Calendar,
  Briefcase,
  UserCheck,
  ShieldCheck,
  ShieldAlert,
  Hash,
  Plus,
} from 'lucide-react'

interface EmployeeTicket {
  id: string
  publicRef: string
  subject: string
  status: string
  priority: string
  assigneeName: string | null
  createdAt: string
}

interface EmployeeDetail {
  id: string
  name: string | null
  email: string
  department: string | null
  companyMailId: string | null
  personalMailId: string | null
  clientCompany: string | null
  responsibleHrVp: string | null
  responsibleHrVpMail: string | null
  dateOfJoining: string | null
  phoneNumber: string | null
  employeeId: string | null
  rmName: string | null
  rmMail: string | null
  isVerified: boolean
  createdAt: string
  tickets: EmployeeTicket[]
}

const statusStyles: Record<string, string> = {
  open:     'bg-blue-50 text-blue-700 border-blue-200',
  pending:  'bg-amber-50 text-amber-700 border-amber-200',
  resolved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  closed:   'bg-slate-100 text-slate-600 border-slate-200',
}

const priorityStyles: Record<string, string> = {
  urgent: 'bg-rose-50 text-rose-700 border-rose-200',
  high:   'bg-orange-50 text-orange-700 border-orange-200',
  normal: 'bg-blue-50 text-blue-700 border-blue-200',
  low:    'bg-slate-100 text-slate-500 border-slate-200',
}

export default function EmployeeProfilePage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [isNewModalOpen, setIsNewModalOpen] = useState(false)

  const canCreateTicket =
    usePermission(PERMISSIONS.TICKET_CREATE) ||
    usePermission(PERMISSIONS.TICKET_REPLY) ||
    usePermission(PERMISSIONS.USER_MANAGE)

  const { data, isLoading, isError } = useQuery({
    queryKey: ['employee', id],
    queryFn: () =>
      api.get(`/employees/${id}`).then((r) => r.data.data as EmployeeDetail),
    enabled: !!id,
  })

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-48 bg-slate-100 rounded-lg animate-pulse" />
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-10 bg-slate-100 rounded-lg animate-pulse" />
          ))}
        </div>
      </div>
    )
  }

  if (isError || !data) {
    return (
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-12 text-center">
        <AlertCircle className="w-8 h-8 text-rose-500 mx-auto mb-3" />
        <p className="text-sm font-medium text-slate-800">Failed to load employee</p>
        <button
          onClick={() => navigate('/employees')}
          className="mt-4 text-sm text-indigo-600 hover:underline"
        >
          Back to Employees
        </button>
      </div>
    )
  }

  const tickets: EmployeeTicket[] = data.tickets ?? []

  return (
    <div className="space-y-6">
      {/* Back nav */}
      <button
        onClick={() => navigate('/employees')}
        className="inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-800 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Employees
      </button>

      {/* Employee Header Card */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start gap-4">
          <div className="w-14 h-14 rounded-2xl bg-indigo-100 flex items-center justify-center shrink-0">
            <IdCard className="w-7 h-7 text-indigo-600" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl font-bold text-slate-900 truncate">
                {data.name ?? <span className="text-slate-400 italic">No name provided</span>}
              </h2>
              {data.isVerified ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Verified
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Unknown Sender
                </span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-slate-500">
              <span className="flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-slate-400" />
                {data.email}
              </span>
              {data.department && (
                <span className="flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-slate-400" />
                  {data.department}
                </span>
              )}
            </div>
          </div>
          <div className="shrink-0 flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700">
              {tickets.length} ticket{tickets.length !== 1 ? 's' : ''}
            </span>
            {canCreateTicket && (
              <button
                type="button"
                onClick={() => setIsNewModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Ticket</span>
              </button>
            )}
          </div>
        </div>

        {/* Master HR Details Grid */}
        <div className="pt-5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="p-3.5 rounded-lg bg-slate-50/70 border border-slate-100">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1">
              <Hash className="w-3.5 h-3.5" />
              Employee ID
            </div>
            <div className="text-sm font-semibold text-slate-800 font-mono">
              {data.employeeId ?? <span className="text-slate-400 font-sans font-normal">—</span>}
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50/70 border border-slate-100">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1">
              <Briefcase className="w-3.5 h-3.5" />
              Client Company
            </div>
            <div className="text-sm font-semibold text-slate-800">
              {data.clientCompany ?? <span className="text-slate-400 font-normal">—</span>}
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50/70 border border-slate-100">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1">
              <Phone className="w-3.5 h-3.5" />
              Phone Number
            </div>
            <div className="text-sm font-semibold text-slate-800">
              {data.phoneNumber ?? <span className="text-slate-400 font-normal">—</span>}
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50/70 border border-slate-100">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1">
              <Mail className="w-3.5 h-3.5" />
              Company Mail ID
            </div>
            <div className="text-sm font-medium text-slate-800 truncate">
              {data.companyMailId ?? <span className="text-slate-400 font-normal">—</span>}
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50/70 border border-slate-100">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1">
              <Mail className="w-3.5 h-3.5" />
              Personal Mail ID
            </div>
            <div className="text-sm font-medium text-slate-800 truncate">
              {data.personalMailId ?? <span className="text-slate-400 font-normal">—</span>}
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50/70 border border-slate-100">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1">
              <Calendar className="w-3.5 h-3.5" />
              Date of Joining
            </div>
            <div className="text-sm font-semibold text-slate-800">
              {data.dateOfJoining
                ? new Date(`${data.dateOfJoining}T00:00:00`).toLocaleDateString([], {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })
                : <span className="text-slate-400 font-normal">—</span>}
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50/70 border border-slate-100">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1">
              <UserCheck className="w-3.5 h-3.5" />
              Reporting Manager (RM)
            </div>
            <div className="text-sm font-semibold text-slate-800">
              {data.rmName ?? <span className="text-slate-400 font-normal">—</span>}
            </div>
            {data.rmMail && <div className="text-xs text-slate-500 truncate mt-0.5">{data.rmMail}</div>}
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50/70 border border-slate-100">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1">
              <UserCheck className="w-3.5 h-3.5" />
              Responsible HR BP
            </div>
            <div className="text-sm font-semibold text-slate-800">
              {data.responsibleHrVp ?? <span className="text-slate-400 font-normal">—</span>}
            </div>
            {data.responsibleHrVpMail && (
              <div className="text-xs text-slate-500 truncate mt-0.5">{data.responsibleHrVpMail}</div>
            )}
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50/70 border border-slate-100">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400 mb-1">
              <Calendar className="w-3.5 h-3.5" />
              First Seen
            </div>
            <div className="text-sm font-medium text-slate-800">
              {new Date(data.createdAt).toLocaleDateString([], {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Tickets Table */}
      <div>
        <h3 className="text-base font-semibold text-slate-900 mb-3">Ticket History</h3>
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
          {tickets.length === 0 ? (
            <div className="p-14 text-center">
              <div className="w-10 h-10 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 mx-auto mb-3">
                <Inbox className="w-5 h-5" />
              </div>
              <h4 className="text-sm font-semibold text-slate-800">No tickets yet</h4>
              <p className="text-xs text-slate-500 mt-1">
                This employee has not submitted any tickets.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70">
                    <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">Ref</th>
                    <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">Subject</th>
                    <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">Status</th>
                    <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">Priority</th>
                    <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">Assignee</th>
                    <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right">Date</th>
                    <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tickets.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-6 py-4 text-sm font-mono font-semibold text-indigo-600 whitespace-nowrap">
                        {t.publicRef}
                      </td>
                      <td className="px-6 py-4 text-sm font-medium text-slate-900 max-w-xs">
                        <span className="line-clamp-1">{t.subject}</span>
                      </td>
                      <td className="px-6 py-4 text-sm whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                            statusStyles[t.status] ?? statusStyles.closed
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-current opacity-70" />
                          {formatStatusLabel(t.status)}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-sm whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                            priorityStyles[t.priority] ?? priorityStyles.low
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-current opacity-70" />
                          {t.priority.charAt(0).toUpperCase() + t.priority.slice(1)}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-sm text-slate-600 whitespace-nowrap">
                        {t.assigneeName ?? (
                          <span className="text-xs text-slate-400 bg-slate-100 px-2 py-0.5 rounded">
                            Unassigned
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4 text-xs text-slate-500 text-right whitespace-nowrap">
                        {new Date(t.createdAt).toLocaleDateString([], {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </td>
                      <td className="px-6 py-4 text-sm whitespace-nowrap">
                        <Link
                          to={`/tickets/${t.id}`}
                          className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-800 text-xs font-medium"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <NewTicketModal
        isOpen={isNewModalOpen}
        onClose={() => setIsNewModalOpen(false)}
        defaultEmployeeId={id}
      />
    </div>
  )
}
