import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '../lib/api'
import { usePermission, useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { PERMISSIONS } from '../lib/permissions'
import { ROLES, formatRoleLabel } from '../lib/roles'
import { UserPlus, Users, CheckCircle2, XCircle, Shield, AlertCircle, RefreshCw } from 'lucide-react'

interface HrUser {
  id: string
  email: string
  name: string
  isActive: boolean
  roles: string[]
  createdAt: string
}

export default function AdminUsersPage() {
  const { user: currentUser } = useAuth()
  const canManageUsers = usePermission(PERMISSIONS.USER_MANAGE)
  const { showToast, showApiError } = useToast()
  const qc = useQueryClient()

  const [email, setEmail]             = useState('')
  const [name, setName]               = useState('')
  const [password, setPassword]       = useState('')
  const [role, setRole]               = useState<string>('hr')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const { data: users, isLoading } = useQuery<HrUser[]>({
    queryKey: ['hr-users'],
    queryFn: () => api.get('/hr-users').then((r) => r.data.data ?? []),
    enabled: canManageUsers,
  })

  const createMutation = useMutation({
    mutationFn: () => api.post('/hr-users', { email, name, password, role }),
    onSuccess: () => {
      setEmail(''); setName(''); setPassword(''); setRole('hr'); setFieldErrors({})
      showToast('User created successfully', 'success')
      qc.invalidateQueries({ queryKey: ['hr-users'] })
    },
    onError: (err: any) => {
      const details = err?.response?.data?.details
      if (Array.isArray(details)) {
        const next: Record<string, string> = {}
        for (const d of details) next[d.field] = d.message
        setFieldErrors(next)
      }
      showApiError(err, 'Failed to create user')
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: { role?: string; isActive?: boolean } }) =>
      api.patch(`/hr-users/${id}`, payload),
    onSuccess: () => {
      showToast('User updated', 'success')
      qc.invalidateQueries({ queryKey: ['hr-users'] })
    },
    onError: (err: any) => showApiError(err, 'Failed to update user'),
  })

  if (!canManageUsers) {
    return <Navigate to="/tickets" replace />
  }

  const handleCreate = (e: FormEvent) => {
    e.preventDefault()
    setFieldErrors({})
    createMutation.mutate()
  }

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">User Management</h2>
        <p className="mt-1 text-sm text-slate-500">
          Provision team accounts, assign RBAC roles, and manage system access.
        </p>
      </div>

      {/* Create User Form Card */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
        <div className="flex items-center gap-2 mb-5">
          <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <UserPlus className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900 leading-tight">Create Staff User</h3>
            <p className="text-xs text-slate-500">Provide user credentials and select their department role</p>
          </div>
        </div>

        <form onSubmit={handleCreate}>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Work Email
              </label>
              <input
                type="email"
                placeholder="colleague@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md shadow-sm placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none transition-colors"
              />
              {fieldErrors.email && (
                <p className="text-xs text-red-600 mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" />
                  <span>{fieldErrors.email}</span>
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Full Name
              </label>
              <input
                type="text"
                placeholder="Jane Doe"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md shadow-sm placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none transition-colors"
              />
              {fieldErrors.name && (
                <p className="text-xs text-red-600 mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" />
                  <span>{fieldErrors.name}</span>
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Password
              </label>
              <input
                type="password"
                placeholder="Min 8 chars"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md shadow-sm placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none transition-colors"
              />
              {fieldErrors.password && (
                <p className="text-xs text-red-600 mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" />
                  <span>{fieldErrors.password}</span>
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Access Role
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md shadow-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 focus:outline-none transition-colors"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {formatRoleLabel(r)}
                  </option>
                ))}
              </select>
              {fieldErrors.role && (
                <p className="text-xs text-red-600 mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" />
                  <span>{fieldErrors.role}</span>
                </p>
              )}
            </div>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white text-sm font-medium rounded-md shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:opacity-50"
            >
              {createMutation.isPending && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
              <span>{createMutation.isPending ? 'Provisioning…' : 'Create User'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Users Table Card */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/50">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900">Active Staff Directory</h3>
          </div>
          <span className="text-xs font-medium text-slate-500">
            {users?.length || 0} registered users
          </span>
        </div>

        {isLoading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading directory…</div>
        ) : !users?.length ? (
          <div className="p-8 text-center text-sm text-slate-500">No users found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Name
                  </th>
                  <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Email
                  </th>
                  <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Role
                  </th>
                  <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-6 py-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => {
                  const isCurrent = u.id === currentUser?.id
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-6 py-4 text-sm font-medium text-slate-900 whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-bold text-slate-700">
                            {u.name.charAt(0).toUpperCase()}
                          </div>
                          <span>{u.name}</span>
                          {isCurrent && (
                            <span className="text-[10px] font-semibold bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded border border-indigo-200">
                              You
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-6 py-4 text-sm text-slate-600 whitespace-nowrap">
                        {u.email}
                      </td>

                      <td className="px-6 py-4 text-sm text-slate-600 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Shield className="w-3.5 h-3.5 text-slate-400" />
                          <select
                            value={u.roles[0] || 'hr'}
                            onChange={(e) =>
                              updateMutation.mutate({ id: u.id, payload: { role: e.target.value } })
                            }
                            className="text-xs font-medium rounded-md border border-slate-300 py-1 px-2 bg-white text-slate-700 hover:border-slate-400 focus:ring-1 focus:ring-indigo-500 focus:outline-none transition-colors"
                          >
                            {ROLES.map((r) => (
                              <option key={r} value={r}>
                                {formatRoleLabel(r)}
                              </option>
                            ))}
                          </select>
                        </div>
                      </td>

                      <td className="px-6 py-4 text-sm whitespace-nowrap">
                        {u.isActive ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                            Inactive
                          </span>
                        )}
                      </td>

                      <td className="px-6 py-4 text-sm text-right whitespace-nowrap">
                        <button
                          disabled={isCurrent && u.isActive}
                          title={isCurrent && u.isActive ? 'You cannot deactivate your own account' : undefined}
                          onClick={() =>
                            updateMutation.mutate({ id: u.id, payload: { isActive: !u.isActive } })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          {u.isActive ? (
                            <>
                              <XCircle className="w-3.5 h-3.5 text-slate-500" />
                              <span>Deactivate</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Reactivate</span>
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
