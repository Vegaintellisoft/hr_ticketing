import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '../lib/api'
import { usePermission, useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { PERMISSIONS } from '../lib/permissions'

interface HrUser {
  id: string
  email: string
  name: string
  isActive: boolean
  roles: string[]
  createdAt: string
}

const ROLES = ['admin', 'agent', 'viewer'] as const

export default function AdminUsersPage() {
  const { user: currentUser } = useAuth()
  const canManageUsers = usePermission(PERMISSIONS.USER_MANAGE)
  const { showToast, showApiError } = useToast()
  const qc = useQueryClient()

  const [email, setEmail]       = useState('')
  const [name, setName]         = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole]         = useState<string>('agent')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const { data: users, isLoading } = useQuery<HrUser[]>({
    queryKey: ['hr-users'],
    queryFn: () => api.get('/hr-users').then((r) => r.data.data ?? []),
    enabled: canManageUsers,
  })

  const createMutation = useMutation({
    mutationFn: () => api.post('/hr-users', { email, name, password, role }),
    onSuccess: () => {
      setEmail(''); setName(''); setPassword(''); setRole('agent'); setFieldErrors({})
      showToast('User created', 'success')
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <h2 style={{ margin: 0 }}>HR Users</h2>

      {/* Create user form */}
      <form onSubmit={handleCreate} style={cardStyle}>
        <h3 style={{ margin: '0 0 12px', fontSize: 16 }}>Create HR User</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
          <div>
            <input
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              style={inputStyle}
            />
            {fieldErrors.email && <div style={fieldErrStyle}>{fieldErrors.email}</div>}
          </div>
          <div>
            <input
              type="text"
              placeholder="Full name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              style={inputStyle}
            />
            {fieldErrors.name && <div style={fieldErrStyle}>{fieldErrors.name}</div>}
          </div>
          <div>
            <input
              type="password"
              placeholder="Password (min 8 chars)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              style={inputStyle}
            />
            {fieldErrors.password && <div style={fieldErrStyle}>{fieldErrors.password}</div>}
          </div>
          <div>
            <select value={role} onChange={(e) => setRole(e.target.value)} style={inputStyle}>
              {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            {fieldErrors.role && <div style={fieldErrStyle}>{fieldErrors.role}</div>}
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          <button type="submit" disabled={createMutation.isPending} style={primaryBtn}>
            {createMutation.isPending ? 'Creating…' : 'Create User'}
          </button>
        </div>
      </form>

      {/* Users table */}
      {isLoading ? (
        <div style={{ color: '#9ca3af' }}>Loading users…</div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff', borderRadius: 8, overflow: 'hidden' }}>
          <thead>
            <tr style={{ background: '#f3f4f6', textAlign: 'left' }}>
              <th style={th}>Name</th>
              <th style={th}>Email</th>
              <th style={th}>Role</th>
              <th style={th}>Status</th>
              <th style={th}>Action</th>
            </tr>
          </thead>
          <tbody>
            {(users ?? []).map((u) => (
              <tr key={u.id} style={{ borderBottom: '1px solid #e5e7eb' }}>
                <td style={td}>{u.name}</td>
                <td style={td}>{u.email}</td>
                <td style={td}>
                  <select
                    value={u.roles[0] || 'agent'}
                    onChange={(e) => updateMutation.mutate({ id: u.id, payload: { role: e.target.value } })}
                    style={{ padding: '4px 8px', borderRadius: 4, border: '1px solid #d1d5db', fontSize: 13 }}
                  >
                    {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </td>
                <td style={td}>
                  <span style={{
                    padding: '2px 8px',
                    borderRadius: 4,
                    fontSize: 12,
                    fontWeight: 600,
                    color: '#fff',
                    background: u.isActive ? '#10b981' : '#ef4444',
                  }}>
                    {u.isActive ? 'Active' : 'Inactive'}
                  </span>
                </td>
                <td style={td}>
                  <button
                    disabled={u.id === currentUser?.id && u.isActive}
                    title={u.id === currentUser?.id ? 'You cannot deactivate your own account' : undefined}
                    onClick={() => updateMutation.mutate({ id: u.id, payload: { isActive: !u.isActive } })}
                    style={{
                      ...toggleBtn,
                      opacity: u.id === currentUser?.id && u.isActive ? 0.5 : 1,
                      cursor: u.id === currentUser?.id && u.isActive ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {u.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

const cardStyle: React.CSSProperties = { background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8, padding: 20 }
const inputStyle: React.CSSProperties = { width: '100%', padding: '8px 10px', borderRadius: 4, border: '1px solid #d1d5db', fontSize: 14, boxSizing: 'border-box' }
const fieldErrStyle: React.CSSProperties = { color: '#dc2626', fontSize: 12, marginTop: 4 }
const primaryBtn: React.CSSProperties = { padding: '8px 16px', background: '#4f46e5', color: '#fff', border: 'none', borderRadius: 4, fontWeight: 600, cursor: 'pointer', fontSize: 14 }
const toggleBtn: React.CSSProperties = { padding: '5px 10px', background: '#fff', border: '1px solid #d1d5db', borderRadius: 4, cursor: 'pointer', fontSize: 13 }
const th: React.CSSProperties = { padding: '10px 14px', fontSize: 12, fontWeight: 600, color: '#374151', textTransform: 'uppercase' }
const td: React.CSSProperties = { padding: '10px 14px', fontSize: 14, color: '#374151' }
