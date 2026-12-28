import { useState, useMemo, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import api from '../lib/api'
import { useAuth, usePermission } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { PERMISSIONS } from '../lib/permissions'
import {
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  CheckCircle2,
  XCircle,
  Inbox,
  Search,
  ChevronUp,
} from 'lucide-react'

export interface TicketSubcategory {
  id: string
  categoryId: string
  name: string
  description: string | null
  isActive: boolean
  ticketCount?: number
}

export interface TicketCategory {
  id: string
  name: string
  description: string | null
  isActive: boolean
  ticketCount?: number
  subcategories: TicketSubcategory[]
}

export default function CategoryMasterPage() {
  const { user } = useAuth()
  const canManageUsers = usePermission(PERMISSIONS.USER_MANAGE)
  const { showToast, showApiError } = useToast()
  const qc = useQueryClient()

  const [showAddForm, setShowAddForm] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all')

  const [newCatName, setNewCatName] = useState('')
  const [newCatDesc, setNewCatDesc] = useState('')
  const [subInputs, setSubInputs] = useState<Record<string, string>>({})
  const [openAddSubId, setOpenAddSubId] = useState<string | null>(null)

  const [editingCatId, setEditingCatId] = useState<string | null>(null)
  const [editingCatName, setEditingCatName] = useState('')
  const [editingCatDesc, setEditingCatDesc] = useState('')

  const [editingSubId, setEditingSubId] = useState<string | null>(null)
  const [editingSubName, setEditingSubName] = useState('')

  const { data: categories = [], isLoading } = useQuery<TicketCategory[]>({
    queryKey: ['categories', 'master', user?.id],
    queryFn: () =>
      api.get('/categories', { params: { includeInactive: true } }).then((r) => r.data.data ?? []),
    enabled: canManageUsers,
  })

  const invalidateCategories = () => {
    qc.invalidateQueries({ queryKey: ['categories'] })
    qc.invalidateQueries({ queryKey: ['tickets'] })
    qc.invalidateQueries({ queryKey: ['ticket'] })
  }

  const createCatMutation = useMutation({
    mutationFn: () =>
      api.post('/categories', {
        name: newCatName.trim(),
        description: newCatDesc.trim() || null,
      }),
    onSuccess: () => {
      setNewCatName('')
      setNewCatDesc('')
      setShowAddForm(false)
      invalidateCategories()
      showToast('Category created', 'success')
    },
    onError: (err) => showApiError(err, 'Failed to create category'),
  })

  const updateCatMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: { name?: string; description?: string | null; isActive?: boolean } }) =>
      api.patch(`/categories/${id}`, payload),
    onSuccess: () => {
      setEditingCatId(null)
      invalidateCategories()
      showToast('Category updated', 'success')
    },
    onError: (err) => showApiError(err, 'Failed to update category'),
  })

  const deleteCatMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/categories/${id}`),
    onSuccess: () => {
      invalidateCategories()
      showToast('Category deleted', 'success')
    },
    onError: (err) => showApiError(err, 'Failed to delete category'),
  })

  const createSubMutation = useMutation({
    mutationFn: ({ categoryId, name }: { categoryId: string; name: string }) =>
      api.post(`/categories/${categoryId}/subcategories`, { name }),
    onSuccess: (_res, vars) => {
      setSubInputs((prev) => ({ ...prev, [vars.categoryId]: '' }))
      setOpenAddSubId(null)
      invalidateCategories()
      showToast('Subcategory added', 'success')
    },
    onError: (err) => showApiError(err, 'Failed to add subcategory'),
  })

  const updateSubMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: { name?: string; isActive?: boolean } }) =>
      api.patch(`/categories/subcategories/${id}`, payload),
    onSuccess: () => {
      setEditingSubId(null)
      invalidateCategories()
      showToast('Subcategory updated', 'success')
    },
    onError: (err) => showApiError(err, 'Failed to update subcategory'),
  })

  const deleteSubMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/categories/subcategories/${id}`),
    onSuccess: () => {
      invalidateCategories()
      showToast('Subcategory deleted', 'success')
    },
    onError: (err) => showApiError(err, 'Failed to delete subcategory'),
  })

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase()
    return categories.filter((c) => {
      if (statusFilter === 'active' && !c.isActive) return false
      if (statusFilter === 'inactive' && c.isActive) return false
      if (!q) return true
      const catMatch =
        c.name.toLowerCase().includes(q) || (c.description ?? '').toLowerCase().includes(q)
      const subMatch = c.subcategories.some((s) => s.name.toLowerCase().includes(q))
      return catMatch || subMatch
    })
  }, [categories, search, statusFilter])

  if (!canManageUsers) {
    return <Navigate to="/dashboard" replace />
  }

  const handleCreateCategory = (e: FormEvent) => {
    e.preventDefault()
    if (!newCatName.trim()) return
    createCatMutation.mutate()
  }

  const totalSubcategories = categories.reduce((sum, c) => sum + c.subcategories.length, 0)

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Category Master</h2>
          <p className="mt-1 text-sm text-slate-500">
            Manage ticket categories and incident types (subcategories).
          </p>
        </div>
        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <span className="text-xs font-medium text-slate-500 bg-white border border-slate-200 px-3 py-1.5 rounded-lg shadow-sm">
            <strong className="text-slate-800 font-semibold">{categories.length}</strong> categories ·{' '}
            <strong className="text-slate-800 font-semibold">{totalSubcategories}</strong> subcategories
          </span>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition-colors cursor-pointer"
          >
            {showAddForm ? <ChevronUp className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>{showAddForm ? 'Close' : 'New Category'}</span>
          </button>
        </div>
      </div>

      {/* Collapsible New Category Form */}
      {showAddForm && (
        <div className="bg-white rounded-xl shadow-sm border border-indigo-200 p-4">
          <form onSubmit={handleCreateCategory} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-4">
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Category Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                placeholder="e.g. Payroll, Exit / LWD, Leave"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                required
                autoFocus
                maxLength={120}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="sm:col-span-6">
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Description (optional)
              </label>
              <input
                type="text"
                placeholder="Brief scope or note"
                value={newCatDesc}
                onChange={(e) => setNewCatDesc(e.target.value)}
                maxLength={300}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={!newCatName.trim() || createCatMutation.isPending}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{createCatMutation.isPending ? 'Saving…' : 'Save'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Search & Status Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search categories or incident types..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="inline-flex items-center rounded-lg bg-slate-100 p-1 text-xs font-medium">
          {(['all', 'active', 'inactive'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-1 rounded-md capitalize transition-all cursor-pointer ${
                statusFilter === tab
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {/* Clean List Table */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        {isLoading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredCategories.length === 0 ? (
          <div className="p-14 text-center">
            <div className="w-11 h-11 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 mx-auto mb-3">
              <Inbox className="w-5 h-5" />
            </div>
            <h4 className="text-sm font-semibold text-slate-800">
              {categories.length === 0 ? 'No categories created yet' : 'No matching categories'}
            </h4>
            <p className="text-xs text-slate-500 mt-1">
              {categories.length === 0
                ? 'Click "New Category" to create your first category.'
                : 'Try adjusting your search or filter.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80">
                  <th className="px-5 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider w-[220px]">
                    Category
                  </th>
                  <th className="px-5 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                    Incident Type (Subcategories)
                  </th>
                  <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right w-[90px]">
                    Tickets
                  </th>
                  <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider w-[105px]">
                    Status
                  </th>
                  <th className="px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right w-[115px]">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCategories.map((cat) => {
                  const isEditing = editingCatId === cat.id
                  const isAddingSub = openAddSubId === cat.id
                  const subDraft = subInputs[cat.id] ?? ''

                  return (
                    <tr
                      key={cat.id}
                      className={`hover:bg-slate-50/80 transition-colors align-top ${
                        cat.isActive ? '' : 'bg-slate-50/50 opacity-75'
                      }`}
                    >
                      {/* Category Column */}
                      <td className="px-5 py-3.5 text-sm">
                        {isEditing ? (
                          <div className="space-y-1.5 min-w-[180px]">
                            <input
                              type="text"
                              value={editingCatName}
                              onChange={(e) => setEditingCatName(e.target.value)}
                              className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-semibold"
                              placeholder="Category name"
                            />
                            <input
                              type="text"
                              value={editingCatDesc}
                              onChange={(e) => setEditingCatDesc(e.target.value)}
                              className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              placeholder="Description (optional)"
                            />
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={!editingCatName.trim() || updateCatMutation.isPending}
                                onClick={() =>
                                  updateCatMutation.mutate({
                                    id: cat.id,
                                    payload: {
                                      name: editingCatName.trim(),
                                      description: editingCatDesc.trim() || null,
                                    },
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded cursor-pointer"
                              >
                                <Check className="w-3 h-3" />
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingCatId(null)}
                                className="px-2 py-0.5 text-[11px] font-medium text-slate-600 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div className="font-semibold text-slate-900">{cat.name}</div>
                            {cat.description && (
                              <div className="text-xs text-slate-500 mt-0.5">{cat.description}</div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Subcategories List Column */}
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {cat.subcategories.map((sub) =>
                            editingSubId === sub.id ? (
                              <div
                                key={sub.id}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200"
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  value={editingSubName}
                                  onChange={(e) => setEditingSubName(e.target.value)}
                                  className="px-1.5 py-0.5 text-xs border border-indigo-300 rounded bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500 w-36"
                                />
                                <button
                                  type="button"
                                  disabled={!editingSubName.trim() || updateSubMutation.isPending}
                                  onClick={() =>
                                    updateSubMutation.mutate({
                                      id: sub.id,
                                      payload: { name: editingSubName.trim() },
                                    })
                                  }
                                  className="text-indigo-700 hover:text-indigo-900 cursor-pointer"
                                  title="Save"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingSubId(null)}
                                  className="text-slate-500 hover:text-slate-700 cursor-pointer"
                                  title="Cancel"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <span
                                key={sub.id}
                                className={`group/chip inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border text-xs transition-colors ${
                                  sub.isActive
                                    ? 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white hover:border-indigo-300'
                                    : 'bg-slate-100 border-slate-200 text-slate-400 line-through'
                                }`}
                              >
                                <span>{sub.name}</span>
                                <span className="inline-flex items-center gap-0.5 max-w-0 overflow-hidden opacity-0 group-hover/chip:max-w-[54px] group-hover/chip:opacity-100 transition-all duration-150">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingSubId(sub.id)
                                      setEditingSubName(sub.name)
                                    }}
                                    className="p-0.5 text-slate-400 hover:text-indigo-600 cursor-pointer"
                                    title="Rename"
                                  >
                                    <Pencil className="w-2.5 h-2.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateSubMutation.mutate({
                                        id: sub.id,
                                        payload: { isActive: !sub.isActive },
                                      })
                                    }
                                    className="p-0.5 text-slate-400 hover:text-amber-600 cursor-pointer"
                                    title={sub.isActive ? 'Disable' : 'Enable'}
                                  >
                                    {sub.isActive ? (
                                      <XCircle className="w-2.5 h-2.5" />
                                    ) : (
                                      <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => deleteSubMutation.mutate(sub.id)}
                                    className="p-0.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                                    title="Delete"
                                  >
                                    <Trash2 className="w-2.5 h-2.5" />
                                  </button>
                                </span>
                              </span>
                            )
                          )}

                          {isAddingSub ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault()
                                const val = subDraft.trim()
                                if (!val) return
                                createSubMutation.mutate({ categoryId: cat.id, name: val })
                              }}
                              className="inline-flex items-center gap-1"
                            >
                              <input
                                type="text"
                                autoFocus
                                placeholder="Add incident type..."
                                value={subDraft}
                                onChange={(e) =>
                                  setSubInputs((prev) => ({ ...prev, [cat.id]: e.target.value }))
                                }
                                maxLength={120}
                                className="px-2 py-0.5 text-xs bg-white border border-indigo-300 rounded-md focus:outline-none focus:ring-1 focus:ring-indigo-500 w-40"
                              />
                              <button
                                type="submit"
                                disabled={!subDraft.trim() || createSubMutation.isPending}
                                className="px-2 py-0.5 text-[11px] font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded cursor-pointer disabled:opacity-40"
                              >
                                Add
                              </button>
                              <button
                                type="button"
                                onClick={() => setOpenAddSubId(null)}
                                className="p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setOpenAddSubId(cat.id)}
                              className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md border border-dashed border-slate-300 text-[11px] font-medium text-indigo-600 hover:border-indigo-400 hover:bg-indigo-50/50 transition-colors cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Add</span>
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Tickets Count */}
                      <td className="px-4 py-3.5 text-sm text-right font-mono font-medium text-slate-600 whitespace-nowrap">
                        {cat.ticketCount ?? 0}
                      </td>

                      {/* Status */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border ${
                            cat.isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border-slate-200'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              cat.isActive ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                          {cat.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>

                      {/* Actions */}
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCatId(cat.id)
                              setEditingCatName(cat.name)
                              setEditingCatDesc(cat.description ?? '')
                            }}
                            className="p-1.5 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                            title="Edit category"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateCatMutation.mutate({
                                id: cat.id,
                                payload: { isActive: !cat.isActive },
                              })
                            }
                            className="p-1.5 rounded-md text-slate-400 hover:text-amber-600 hover:bg-amber-50 transition-colors cursor-pointer"
                            title={cat.isActive ? 'Disable category' : 'Enable category'}
                          >
                            {cat.isActive ? (
                              <XCircle className="w-3.5 h-3.5" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Delete category "${cat.name}" and its subcategories? Existing tickets will stay intact with Category cleared.`
                                )
                              ) {
                                deleteCatMutation.mutate(cat.id)
                              }
                            }}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Delete category"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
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
