import { useState, useEffect, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import api from '../lib/api'
import { useAuth, usePermission } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { PERMISSIONS } from '../lib/permissions'
import { formatRoleLabel } from '../lib/roles'
import type { TicketCategory } from '../pages/CategoryMasterPage'
import { X, PlusCircle, Search, MailX, AlertCircle } from 'lucide-react'

interface EmployeeOption {
  id: string
  name: string | null
  email: string
  employeeId?: string | null
  isVerified?: boolean
}

interface NewTicketModalProps {
  isOpen: boolean
  onClose: () => void
  defaultEmployeeId?: string
}

export default function NewTicketModal({
  isOpen,
  onClose,
  defaultEmployeeId,
}: NewTicketModalProps) {
  const { user } = useAuth()
  const { showApiError, showToast } = useToast()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const canAssignOther = usePermission(PERMISSIONS.ASSIGN_OTHER)

  const [employeeSearch, setEmployeeSearch] = useState('')
  const [employeeId, setEmployeeId] = useState(defaultEmployeeId ?? '')
  const [subject, setSubject] = useState('')
  const [priority, setPriority] = useState('normal')
  const [assigneeId, setAssigneeId] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [subcategoryId, setSubcategoryId] = useState('')
  const [description, setDescription] = useState('')
  const [suppressEmail, setSuppressEmail] = useState(true)
  const [formError, setFormError] = useState('')

  useEffect(() => {
    if (isOpen) {
      setEmployeeId(defaultEmployeeId ?? '')
      setEmployeeSearch('')
      setSubject('')
      setPriority('normal')
      setAssigneeId('')
      setCategoryId('')
      setSubcategoryId('')
      setDescription('')
      setSuppressEmail(true)
      setFormError('')
    }
  }, [isOpen, defaultEmployeeId])

  const { data: employees = [], isLoading: loadingEmployees } = useQuery<EmployeeOption[]>({
    queryKey: ['employees', 'modal-list', user?.id],
    queryFn: () => api.get('/employees').then((r) => r.data.data ?? []),
    enabled: isOpen,
  })

  const { data: hrUsers = [] } = useQuery<
    Array<{ id: string; name: string; email: string; isActive?: boolean; roles?: string[] }>
  >({
    queryKey: ['hr-users', user?.id],
    queryFn: () => api.get('/hr-users').then((r) => r.data.data ?? []),
    enabled: isOpen && canAssignOther,
  })

  const { data: categories = [] } = useQuery<TicketCategory[]>({
    queryKey: ['categories', user?.id],
    queryFn: () => api.get('/categories').then((r) => r.data.data ?? []),
    enabled: isOpen,
  })

  const selectedCategory = categories.find((c) => c.id === categoryId)
  const availableSubcategories = selectedCategory?.subcategories ?? []

  const filteredEmployees = useMemo(() => {
    const term = employeeSearch.trim().toLowerCase()
    if (!term) return employees
    return employees.filter(
      (e) =>
        (e.name ?? '').toLowerCase().includes(term) ||
        e.email.toLowerCase().includes(term) ||
        (e.employeeId ?? '').toLowerCase().includes(term)
    )
  }, [employees, employeeSearch])

  useEffect(() => {
    if (!defaultEmployeeId && employeeSearch && filteredEmployees.length === 1) {
      setEmployeeId(filteredEmployees[0].id)
    }
  }, [defaultEmployeeId, employeeSearch, filteredEmployees])

  const createMutation = useMutation({
    mutationFn: () =>
      api
        .post('/tickets', {
          employeeId,
          subject: subject.trim(),
          priority,
          description: description.trim(),
          suppressEmail,
          ...(categoryId ? { categoryId } : {}),
          ...(categoryId && subcategoryId ? { subcategoryId } : {}),
          ...(canAssignOther ? { assigneeId: assigneeId || null } : {}),
        })
        .then((r) => r.data.data),
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ['tickets'] })
      qc.invalidateQueries({ queryKey: ['dashboard-stats'] })
      qc.invalidateQueries({ queryKey: ['employee'] })
      qc.invalidateQueries({ queryKey: ['employees'] })
      showToast(
        suppressEmail
          ? `Created ${created.publicRef} (Test mode • no email)`
          : `Created ${created.publicRef}`,
        'success'
      )
      onClose()
      if (created?.id) {
        navigate(`/tickets/${created.id}`)
      }
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.error || 'Failed to create ticket'
      setFormError(msg)
      showApiError(err, 'Failed to create ticket')
    },
  })

  if (!isOpen) return null

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setFormError('')
    if (!employeeId) {
      setFormError('Please select a requester employee.')
      return
    }
    if (!subject.trim()) {
      setFormError('Please enter a ticket subject.')
      return
    }
    if (!description.trim()) {
      setFormError('Please enter a description.')
      return
    }
    createMutation.mutate()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center">
              <PlusCircle className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Create Manual Ticket</h3>
              <p className="text-xs text-slate-500">Log a ticket internally without sending a creation email</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* Requester Employee */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              Requester (Employee) <span className="text-rose-500">*</span>
            </label>
            {!defaultEmployeeId && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Filter employees by name, email, or ID..."
                  value={employeeSearch}
                  onChange={(e) => setEmployeeSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            )}
            <select
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              disabled={loadingEmployees}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-800"
            >
              <option value="">
                {loadingEmployees
                  ? 'Loading employees...'
                  : filteredEmployees.length === 0
                  ? 'No matching employees found'
                  : 'Select an employee...'}
              </option>
              {filteredEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name ? `${emp.name} (${emp.email})` : emp.email}
                  {emp.employeeId ? ` · ${emp.employeeId}` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Subject */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              Subject <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              placeholder="e.g. Payroll discrepancy for November"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              maxLength={500}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 placeholder:text-slate-400"
            />
          </div>

          {/* Priority + Optional Assignee */}
          <div className={`grid gap-4 ${canAssignOther ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 capitalize text-slate-800"
              >
                {['low', 'normal', 'high', 'urgent'].map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            {canAssignOther && (
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">Assign To</label>
                <select
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-800"
                >
                  <option value="">Unassigned</option>
                  {hrUsers
                    .filter((u) => u.isActive !== false)
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                        {u.roles?.[0] ? ` (${formatRoleLabel(u.roles[0])})` : ''}
                      </option>
                    ))}
                </select>
              </div>
            )}
          </div>

          {/* Optional Category & Subcategory */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">Category</label>
              <select
                value={categoryId}
                onChange={(e) => {
                  setCategoryId(e.target.value)
                  setSubcategoryId('')
                }}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-800"
              >
                <option value="">Uncategorized</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">Subcategory</label>
              <select
                value={subcategoryId}
                onChange={(e) => setSubcategoryId(e.target.value)}
                disabled={!categoryId}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-800 disabled:bg-slate-50 disabled:text-slate-400"
              >
                <option value="">
                  {!categoryId
                    ? 'Select category first'
                    : availableSubcategories.length === 0
                    ? 'No subcategories'
                    : 'None'}
                </option>
                {availableSubcategories.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              Description / Initial Message <span className="text-rose-500">*</span>
            </label>
            <textarea
              rows={4}
              placeholder="Enter details of the HR inquiry or test scenario..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 placeholder:text-slate-400 resize-y"
            />
          </div>

          {/* Testing / No-Email Mode */}
          <label
            className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
              suppressEmail
                ? 'bg-amber-50/80 border-amber-200'
                : 'bg-slate-50 border-slate-200'
            }`}
          >
            <input
              type="checkbox"
              checked={suppressEmail}
              onChange={(e) => setSuppressEmail(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded text-amber-600 focus:ring-amber-500 border-slate-300"
            />
            <div className="text-xs leading-relaxed">
              <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                <MailX className={`w-3.5 h-3.5 ${suppressEmail ? 'text-amber-600' : 'text-slate-400'}`} />
                <span>Testing Mode — Do not send any emails</span>
              </div>
              <p className="text-slate-500 mt-0.5">
                {suppressEmail
                  ? 'No email will be sent on creation, replies, or when resolving this ticket.'
                  : 'Creation stays silent, but future replies and resolution updates will email the requester.'}
              </p>
            </div>
          </label>

          {formError && (
            <div className="flex items-center gap-1.5 text-xs text-rose-600 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm disabled:opacity-50 transition-colors"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>{createMutation.isPending ? 'Creating...' : 'Create Ticket'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
