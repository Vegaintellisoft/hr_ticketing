import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import Papa from 'papaparse'
import api from '../lib/api'
import { useToast } from '../context/ToastContext'
import {
  Search,
  UserPlus,
  Upload,
  IdCard,
  Inbox,
  AlertCircle,
  X,
  ShieldCheck,
  ShieldAlert,
  CheckCircle2,
  FileSpreadsheet,
  Download,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'

interface Employee {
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
  ticketCount?: number
  createdAt: string
}

interface CsvImportRow {
  company_mail_id: string
  personal_mail_id: string
  employee_name: string
  client_company: string
  responsible_hr_bp: string
  responsible_hr_bp_mail: string
  date_of_joining: string
  phone_number: string
  employee_id: string
  RM_name: string
  RM_mail: string
}

const EMPTY_MASTER_FORM = {
  name: '',
  employeeId: '',
  companyMailId: '',
  personalMailId: '',
  clientCompany: '',
  department: '',
  phoneNumber: '',
  dateOfJoining: '',
  responsibleHrVp: '',
  responsibleHrVpMail: '',
  rmName: '',
  rmMail: '',
}

type MasterFormState = typeof EMPTY_MASTER_FORM

function EmployeeMasterFields({
  form,
  onChange,
  requireCompanyMail = false,
}: {
  form: MasterFormState
  onChange: (updater: (prev: MasterFormState) => MasterFormState) => void
  requireCompanyMail?: boolean
}) {
  const fields: Array<{
    key: keyof MasterFormState
    label: string
    type?: string
    placeholder?: string
    required?: boolean
  }> = [
    { key: 'name', label: 'Employee Name', placeholder: 'Jane Doe', required: true },
    { key: 'employeeId', label: 'Employee ID', placeholder: 'EMP-001' },
    { key: 'companyMailId', label: 'Company Mail ID', type: 'email', placeholder: 'jane.doe@company.com', required: requireCompanyMail },
    { key: 'personalMailId', label: 'Personal Mail ID', type: 'email', placeholder: 'jane.doe@gmail.com' },
    { key: 'clientCompany', label: 'Client Company', placeholder: 'Acme Corp' },
    { key: 'phoneNumber', label: 'Phone Number', placeholder: '+91 9876543210' },
    { key: 'dateOfJoining', label: 'Date of Joining', type: 'date' },
    { key: 'department', label: 'Department', placeholder: 'Engineering' },
    { key: 'responsibleHrVp', label: 'Responsible HR BP', placeholder: 'Priya HR' },
    { key: 'responsibleHrVpMail', label: 'Responsible HR BP Mail', type: 'email', placeholder: 'priya@company.com' },
    { key: 'rmName', label: 'RM Name', placeholder: 'Vikram RM' },
    { key: 'rmMail', label: 'RM Mail', type: 'email', placeholder: 'vikram@company.com' },
  ]

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {fields.map(({ key, label, type = 'text', placeholder, required }) => (
        <div key={key}>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {label} {required && <span className="text-rose-500">*</span>}
          </label>
          <input
            type={type}
            placeholder={placeholder}
            value={form[key]}
            onChange={(e) => onChange((p) => ({ ...p, [key]: e.target.value }))}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      ))}
    </div>
  )
}

const PAGE_SIZE = 25

export default function EmployeesPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { showToast, showApiError } = useToast()

  const [activeTab, setActiveTab] = useState<'verified' | 'unknown'>('verified')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)

  // Add Employee Modal
  const [addModalOpen, setAddModalOpen] = useState(false)
  const [addForm, setAddForm] = useState<MasterFormState>(EMPTY_MASTER_FORM)
  const [addFormError, setAddFormError] = useState<string | null>(null)

  // Import CSV Modal
  const [importModalOpen, setImportModalOpen] = useState(false)
  const [csvFileName, setCsvFileName] = useState<string>('')
  const [parsedRows, setParsedRows] = useState<CsvImportRow[]>([])
  const [importError, setImportError] = useState<string | null>(null)

  // Verify Unknown Employee Modal
  const [verifyingEmp, setVerifyingEmp] = useState<Employee | null>(null)
  const [verifyForm, setVerifyForm] = useState<MasterFormState>(EMPTY_MASTER_FORM)
  const [verifyError, setVerifyError] = useState<string | null>(null)

  const { data, isLoading, isError } = useQuery({
    queryKey: ['employees', activeTab, q],
    queryFn: () =>
      api
        .get('/employees', {
          params: {
            status: activeTab,
            ...(q.trim() ? { q: q.trim() } : {}),
          },
        })
        .then((r) => (r.data.data ?? []) as Employee[]),
  })

  const createMutation = useMutation({
    mutationFn: (body: Record<string, string>) =>
      api.post('/employees', body).then((r) => r.data.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] })
      setAddModalOpen(false)
      setAddForm(EMPTY_MASTER_FORM)
      setAddFormError(null)
      showToast('Employee added successfully.', 'success')
    },
    onError: (err: any) => {
      setAddFormError(err?.response?.data?.error ?? 'Failed to create employee')
    },
  })

  const importMutation = useMutation({
    mutationFn: (rows: CsvImportRow[]) =>
      api.post('/employees/import', rows).then((r) => r.data.data),
    onSuccess: (res) => {
      const count = res?.importedCount ?? parsedRows.length
      queryClient.invalidateQueries({ queryKey: ['employees'] })
      setImportModalOpen(false)
      setCsvFileName('')
      setParsedRows([])
      setImportError(null)
      setActiveTab('verified')
      showToast(`${count} employees imported successfully.`, 'success')
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.error ?? 'Failed to import CSV'
      setImportError(msg)
      showApiError(err, 'Failed to import CSV')
    },
  })

  const verifyMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, any> }) =>
      api.patch(`/employees/${id}`, body).then((r) => r.data.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employees'] })
      setVerifyingEmp(null)
      setVerifyForm(EMPTY_MASTER_FORM)
      setVerifyError(null)
      showToast('Employee verified successfully.', 'success')
    },
    onError: (err: any) => {
      setVerifyError(err?.response?.data?.error ?? 'Failed to verify employee')
    },
  })

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault()
    setAddFormError(null)
    const primaryEmail = addForm.companyMailId.trim() || addForm.personalMailId.trim()
    if (!addForm.name.trim() || !primaryEmail) {
      setAddFormError('Employee Name and Company (or Personal) Mail ID are required')
      return
    }
    createMutation.mutate({
      name: addForm.name.trim(),
      email: primaryEmail,
      ...(addForm.companyMailId.trim() ? { companyMailId: addForm.companyMailId.trim() } : {}),
      ...(addForm.personalMailId.trim() ? { personalMailId: addForm.personalMailId.trim() } : {}),
      ...(addForm.clientCompany.trim() ? { clientCompany: addForm.clientCompany.trim() } : {}),
      ...(addForm.department.trim() ? { department: addForm.department.trim() } : {}),
      ...(addForm.responsibleHrVp.trim() ? { responsibleHrVp: addForm.responsibleHrVp.trim() } : {}),
      ...(addForm.responsibleHrVpMail.trim() ? { responsibleHrVpMail: addForm.responsibleHrVpMail.trim() } : {}),
      ...(addForm.dateOfJoining.trim() ? { dateOfJoining: addForm.dateOfJoining.trim() } : {}),
      ...(addForm.phoneNumber.trim() ? { phoneNumber: addForm.phoneNumber.trim() } : {}),
      ...(addForm.employeeId.trim() ? { employeeId: addForm.employeeId.trim() } : {}),
      ...(addForm.rmName.trim() ? { rmName: addForm.rmName.trim() } : {}),
      ...(addForm.rmMail.trim() ? { rmMail: addForm.rmMail.trim() } : {}),
    })
  }

  const handleCsvFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError(null)
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setCsvFileName(file.name)
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim(),
      complete: (results) => {
        if (results.errors.length > 0 && results.data.length === 0) {
          setImportError(results.errors[0].message || 'Could not parse CSV file')
          setParsedRows([])
          return
        }

        const pick = (row: Record<string, string>, keys: string[]) => {
          for (const key of keys) {
            if (row[key] !== undefined && String(row[key]).trim() !== '') {
              return String(row[key]).trim()
            }
          }
          // Case-insensitive fallback
          const lowerMap = new Map(Object.entries(row).map(([k, v]) => [k.toLowerCase(), v]))
          for (const key of keys) {
            const val = lowerMap.get(key.toLowerCase())
            if (val !== undefined && String(val).trim() !== '') {
              return String(val).trim()
            }
          }
          return ''
        }

        const mapped: CsvImportRow[] = results.data.map((row) => ({
          company_mail_id: pick(row, ['EMP_OFFCIAL_MAILID', 'EMP_OFFICIAL_MAILID', 'company_mail_id']),
          personal_mail_id: pick(row, ['EMP_PERSONAL_MAILID', 'personal_mail_id']),
          employee_name: pick(row, ['EMPNAME', 'employee_name']),
          client_company: pick(row, ['CLIENTNAME', 'client_company']),
          responsible_hr_bp: pick(row, ['HRPBNAME', 'HRBPNAME', 'responsible_hr_bp', 'responsible_hr_vp']),
          responsible_hr_bp_mail: pick(row, ['HRBPEMAILID', 'HRBPMAILID', 'responsible_hr_bp_mail', 'responsible_hr_vp_mail']),
          date_of_joining: pick(row, ['EMPDOJ', 'date_of_joining']),
          phone_number: pick(row, ['EMPCONTACTNO', 'phone_number']),
          employee_id: pick(row, ['EMPID', 'employee_id']),
          RM_name: pick(row, ['RMNAME', 'RM_name', 'rm_name']),
          RM_mail: pick(row, ['RMMAILID', 'RM_mail', 'rm_mail']),
        }))

        const valid = mapped.filter((r) => r.company_mail_id || r.personal_mail_id)
        if (valid.length === 0) {
          setImportError(
            'No valid rows found. Ensure each row has an official or personal email and headers match: EMPID, EMPNAME, EMPDOJ, EMP_OFFCIAL_MAILID, EMP_PERSONAL_MAILID, EMPCONTACTNO, CLIENTNAME, RMEMPID, RMNAME, RMMAILID, HRBPID, HRPBNAME, HRBPEMAILID'
          )
          setParsedRows([])
          return
        }
        setParsedRows(valid)
      },
      error: (err) => {
        setImportError(err.message || 'Failed to read CSV file')
        setParsedRows([])
      },
    })
  }

  const handleDownloadTemplate = () => {
    const headers = [
      'EMPID',
      'EMPNAME',
      'EMPDOJ',
      'EMP_OFFCIAL_MAILID',
      'EMP_PERSONAL_MAILID',
      'EMPCONTACTNO',
      'CLIENTNAME',
      'RMEMPID',
      'RMNAME',
      'RMMAILID',
      'HRBPID',
      'HRPBNAME',
      'HRBPEMAILID',
    ]
    const sampleRow = [
      'EMP-001',
      'Jane Doe',
      '2025-04-01',
      'jane.doe@vegaintellisoft.com',
      'jane.doe@gmail.com',
      '9876543210',
      'Acme Corp',
      'RM-001',
      'Vikram RM',
      'vikram@vegaintellisoft.com',
      'HRBP-001',
      'Priya HR',
      'priya@vegaintellisoft.com',
    ]
    const csvContent = `${headers.join(',')}\n${sampleRow.join(',')}\n`
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'employee_import_template.csv'
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  const openVerifyModal = (emp: Employee) => {
    setVerifyingEmp(emp)
    setVerifyError(null)
    setVerifyForm({
      name: emp.name ?? '',
      employeeId: emp.employeeId ?? '',
      companyMailId: emp.companyMailId ?? emp.email ?? '',
      personalMailId: emp.personalMailId ?? '',
      clientCompany: emp.clientCompany ?? '',
      department: emp.department ?? '',
      phoneNumber: emp.phoneNumber ?? '',
      dateOfJoining: emp.dateOfJoining ?? '',
      responsibleHrVp: emp.responsibleHrVp ?? '',
      responsibleHrVpMail: emp.responsibleHrVpMail ?? '',
      rmName: emp.rmName ?? '',
      rmMail: emp.rmMail ?? '',
    })
  }

  const handleVerifySubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!verifyingEmp) return
    setVerifyError(null)
    if (!verifyForm.name.trim()) {
      setVerifyError('Employee name is required')
      return
    }
    verifyMutation.mutate({
      id: verifyingEmp.id,
      body: {
        isVerified: true,
        name: verifyForm.name.trim(),
        employeeId: verifyForm.employeeId.trim() || null,
        companyMailId: verifyForm.companyMailId.trim() || null,
        personalMailId: verifyForm.personalMailId.trim() || null,
        clientCompany: verifyForm.clientCompany.trim() || null,
        department: verifyForm.department.trim() || null,
        phoneNumber: verifyForm.phoneNumber.trim() || null,
        dateOfJoining: verifyForm.dateOfJoining.trim() || null,
        responsibleHrVp: verifyForm.responsibleHrVp.trim() || null,
        responsibleHrVpMail: verifyForm.responsibleHrVpMail.trim() || null,
        rmName: verifyForm.rmName.trim() || null,
        rmMail: verifyForm.rmMail.trim() || null,
      },
    })
  }

  const employees: Employee[] = data ?? []
  const totalPages = Math.max(1, Math.ceil(employees.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const startIdx = (currentPage - 1) * PAGE_SIZE
  const paginatedEmployees = employees.slice(startIdx, startIdx + PAGE_SIZE)

  return (
    <div className="space-y-6">
      {/* Title & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Employees</h2>
          <p className="mt-1 text-sm text-slate-500">
            Master HR employee directory and unverified inbound email senders.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              setImportError(null)
              setImportModalOpen(true)
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors shadow-sm active:scale-95"
          >
            <Upload className="w-4 h-4 text-indigo-600" />
            Import CSV
          </button>
          <button
            onClick={() => setAddModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors shadow-sm active:scale-95"
          >
            <UserPlus className="w-4 h-4" />
            Add Employee
          </button>
        </div>
      </div>

      {/* Tabs + Search Toolbar */}
      <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        {/* Verified vs Unknown Tabs */}
        <div className="inline-flex p-1 rounded-lg bg-slate-100 border border-slate-200 self-start">
          <button
            type="button"
            onClick={() => {
              setActiveTab('verified')
              setPage(1)
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-all ${
              activeTab === 'verified'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            Verified Employees
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('unknown')
              setPage(1)
            }}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-all ${
              activeTab === 'unknown'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
            Unknown Senders
          </button>
        </div>

        {/* Search */}
        <div className="relative w-full sm:max-w-xs">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
            <Search className="w-4 h-4" />
          </div>
          <input
            type="text"
            placeholder="Search name, email, client, ID…"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setPage(1)
            }}
            className="w-full pl-9 pr-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        {isError ? (
          <div className="p-12 text-center">
            <AlertCircle className="w-8 h-8 text-rose-500 mx-auto mb-3" />
            <p className="text-sm font-medium text-slate-800">Failed to load employees</p>
            <p className="text-xs text-slate-500 mt-1">Please refresh to retry.</p>
          </div>
        ) : isLoading ? (
          <div className="p-6 space-y-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : employees.length === 0 ? (
          <div className="p-16 text-center">
            <div className="w-12 h-12 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 mx-auto mb-3">
              <Inbox className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-semibold text-slate-800">
              {activeTab === 'verified' ? 'No verified employees found' : 'No unknown senders'}
            </h4>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              {q
                ? 'No records match your search. Try a different name or email.'
                : activeTab === 'verified'
                ? 'Import your master employee CSV or add an employee manually.'
                : 'Inbound emails from addresses not in your Master HR Database will appear here.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            {activeTab === 'verified' ? (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70">
                    <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Name</th>
                    <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Email</th>
                    <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Client Company</th>
                    <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Phone</th>
                    <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedEmployees.map((emp) => (
                    <tr key={emp.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-4 py-3.5 text-sm font-medium text-slate-900">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-full bg-emerald-100 flex items-center justify-center shrink-0">
                            <IdCard className="w-3.5 h-3.5 text-emerald-700" />
                          </div>
                          <div>
                            <div>{emp.name ?? <span className="text-slate-400 italic">No name</span>}</div>
                            {emp.employeeId && (
                              <span className="text-[11px] font-mono text-slate-400">{emp.employeeId}</span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-sm text-slate-600">{emp.companyMailId || emp.email}</td>
                      <td className="px-4 py-3.5 text-sm text-slate-600">
                        {emp.clientCompany ?? <span className="text-slate-300">—</span>}
                      </td>
                      <td className="px-4 py-3.5 text-sm text-slate-600 whitespace-nowrap">
                        {emp.phoneNumber ?? <span className="text-slate-300">—</span>}
                      </td>
                      <td className="px-4 py-3.5 text-sm text-right whitespace-nowrap">
                        <button
                          onClick={() => navigate(`/employees/${emp.id}`)}
                          className="text-indigo-600 hover:text-indigo-800 font-medium text-xs px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 transition-colors whitespace-nowrap"
                        >
                          View Profile
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70">
                    <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Name</th>
                    <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">Email</th>
                    <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider whitespace-nowrap">Date First Seen</th>
                    <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedEmployees.map((emp) => (
                    <tr key={emp.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-4 py-3.5 text-sm font-medium text-slate-900">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-full bg-amber-100 flex items-center justify-center shrink-0">
                            <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
                          </div>
                          <span>{emp.name ?? <span className="text-slate-400 italic">Unknown Name</span>}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-sm text-slate-600">{emp.email}</td>
                      <td className="px-4 py-3.5 text-sm text-slate-500 whitespace-nowrap">
                        {new Date(emp.createdAt).toLocaleDateString([], {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </td>
                      <td className="px-4 py-3.5 text-sm whitespace-nowrap">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => openVerifyModal(emp)}
                            className="inline-flex items-center gap-1.5 text-emerald-700 hover:text-emerald-900 font-semibold text-xs px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 transition-colors whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Verify Employee
                          </button>
                          <button
                            onClick={() => navigate(`/employees/${emp.id}`)}
                            className="text-indigo-600 hover:text-indigo-800 font-medium text-xs px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 transition-colors whitespace-nowrap"
                          >
                            View Profile
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Pagination Toolbar */}
        {!isLoading && !isError && employees.length > 0 && (
          <div className="px-4 py-3.5 border-t border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <span className="text-xs text-slate-500">
              Showing <strong className="text-slate-800">{startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, employees.length)}</strong> of{' '}
              <strong className="text-slate-800">{employees.length}</strong> employees (page{' '}
              <strong className="text-slate-800">{currentPage}</strong> of{' '}
              <strong className="text-slate-800">{totalPages}</strong>)
            </span>

            {totalPages > 1 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setPage(currentPage - 1)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm transition-colors"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>

                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage(currentPage + 1)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shadow-sm transition-colors"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Add Employee Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl border border-slate-200 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
              <h3 className="text-base font-semibold text-slate-900">Add Verified Employee</h3>
              <button
                onClick={() => {
                  setAddModalOpen(false)
                  setAddFormError(null)
                }}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="px-6 py-5 space-y-4 overflow-y-auto">
              {addFormError && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{addFormError}</span>
                </div>
              )}
              <EmployeeMasterFields form={addForm} onChange={setAddForm} requireCompanyMail />
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setAddModalOpen(false)
                    setAddFormError(null)
                  }}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="px-4 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-60"
                >
                  {createMutation.isPending ? 'Adding…' : 'Add Employee'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Import CSV Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg border border-slate-200">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-indigo-600" />
                <h3 className="text-base font-semibold text-slate-900">Import Employees CSV</h3>
              </div>
              <button
                onClick={() => {
                  setImportModalOpen(false)
                  setCsvFileName('')
                  setParsedRows([])
                  setImportError(null)
                }}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="px-6 py-5 space-y-4">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-slate-800">Expected CSV Headers:</p>
                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-md hover:bg-indigo-100 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Template CSV
                  </button>
                </div>
                <p className="font-mono text-[11px] leading-relaxed text-slate-500 break-all">
                  EMPID, EMPNAME, EMPDOJ, EMP_OFFCIAL_MAILID, EMP_PERSONAL_MAILID, EMPCONTACTNO,
                  CLIENTNAME, RMEMPID, RMNAME, RMMAILID, HRBPID, HRPBNAME, HRBPEMAILID
                </p>
                <p className="text-[10px] text-slate-400">
                  Legacy snake_case headers are also accepted. RMEMPID and HRBPID are ignored if present.
                </p>
              </div>

              <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 rounded-xl p-6 cursor-pointer hover:border-indigo-400 hover:bg-indigo-50/30 transition-colors">
                <Upload className="w-7 h-7 text-indigo-500 mb-2" />
                <span className="text-sm font-medium text-slate-700">
                  {csvFileName ? csvFileName : 'Click to choose a .csv file'}
                </span>
                <span className="text-xs text-slate-400 mt-1">
                  Matching unknown senders will automatically upgrade to Verified
                </span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleCsvFileChange}
                  className="hidden"
                />
              </label>

              {parsedRows.length > 0 && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Ready to import {parsedRows.length} employee record(s).</span>
                </div>
              )}

              {importError && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{importError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setImportModalOpen(false)
                    setCsvFileName('')
                    setParsedRows([])
                    setImportError(null)
                  }}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={parsedRows.length === 0 || importMutation.isPending}
                  onClick={() => importMutation.mutate(parsedRows)}
                  className="px-4 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-50"
                >
                  {importMutation.isPending ? 'Importing…' : `Import ${parsedRows.length || ''} Employees`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Verify Unknown Sender Modal */}
      {verifyingEmp && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl border border-slate-200 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Verify Employee</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Complete official HR details for <span className="font-medium text-slate-700">{verifyingEmp.email}</span>
                </p>
              </div>
              <button
                onClick={() => setVerifyingEmp(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleVerifySubmit} className="px-6 py-5 space-y-4 overflow-y-auto">
              {verifyError && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{verifyError}</span>
                </div>
              )}

              <EmployeeMasterFields form={verifyForm} onChange={setVerifyForm} />

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setVerifyingEmp(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={verifyMutation.isPending}
                  className="px-4 py-2 text-sm font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-60"
                >
                  {verifyMutation.isPending ? 'Verifying…' : 'Confirm & Verify'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
