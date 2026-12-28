import { useAuth, usePermission } from '../context/AuthContext'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { PERMISSIONS } from '../lib/permissions'
import { formatRoleLabel } from '../lib/roles'
import { Ticket, Users, LogOut, ShieldCheck, Sparkles, IdCard, LayoutDashboard, FolderTree } from 'lucide-react'

export default function AppShell() {
  const { user, logout } = useAuth()
  const canManageUsers = usePermission(PERMISSIONS.USER_MANAGE)
  const navigate = useNavigate()

  const handleLogout = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="flex min-h-screen bg-slate-50 font-sans">
      {/* Sidebar: Fixed width (64), dark slate background, white text */}
      <aside className="w-64 bg-slate-900 text-slate-300 flex flex-col shrink-0 min-h-screen border-r border-slate-800">
        {/* Brand / Logo Area */}
        <div className="h-16 flex items-center gap-3 px-6 border-b border-slate-800/80">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center text-white shadow-md shadow-indigo-600/30">
            <Sparkles className="w-5 h-5 text-indigo-100" />
          </div>
          <div className="flex flex-col">
            <span className="font-bold text-white text-base tracking-tight leading-tight">HR Tickets</span>
            <span className="text-[11px] text-slate-400 font-medium tracking-wide uppercase">Helpdesk</span>
          </div>
        </div>

        {/* Sidebar Nav Links */}
        <div className="flex-1 px-3 py-6 space-y-1.5">
          <div className="px-3 pb-2 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            Workspace
          </div>

          <NavLink
            to="/dashboard"
            className={({ isActive }) =>
              `flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-all ${
                isActive
                  ? 'bg-slate-800 text-white font-semibold shadow-sm border border-slate-700/60'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`
            }
          >
            <LayoutDashboard className="w-4 h-4 text-violet-400" />
            <span>Dashboard</span>
          </NavLink>

          <NavLink
            to="/tickets"
            className={({ isActive }) =>
              `flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-all ${
                isActive
                  ? 'bg-slate-800 text-white font-semibold shadow-sm border border-slate-700/60'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`
            }
          >
            <Ticket className="w-4 h-4 text-indigo-400" />
            <span>Tickets</span>
          </NavLink>

          <NavLink
            to="/employees"
            className={({ isActive }) =>
              `flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-all ${
                isActive
                  ? 'bg-slate-800 text-white font-semibold shadow-sm border border-slate-700/60'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
              }`
            }
          >
            <IdCard className="w-4 h-4 text-sky-400" />
            <span>Employees</span>
          </NavLink>

          {canManageUsers && (
            <>
              <NavLink
                to="/categories"
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-all ${
                    isActive
                      ? 'bg-slate-800 text-white font-semibold shadow-sm border border-slate-700/60'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                  }`
                }
              >
                <FolderTree className="w-4 h-4 text-amber-400" />
                <span>Category Master</span>
              </NavLink>

              <NavLink
                to="/admin/users"
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-all ${
                    isActive
                      ? 'bg-slate-800 text-white font-semibold shadow-sm border border-slate-700/60'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                  }`
                }
              >
                <Users className="w-4 h-4 text-emerald-400" />
                <span>Users</span>
              </NavLink>
            </>
          )}
        </div>

        {/* Role badge / Session info in footer */}
        <div className="p-4 border-t border-slate-800/80 bg-slate-900/60">
          <div className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-slate-800/70 border border-slate-700/50">
            <ShieldCheck className="w-4 h-4 text-indigo-400 shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-slate-200 truncate">{user?.name}</p>
              <p className="text-[11px] text-slate-400 truncate">
                {user?.roles?.length ? user.roles.map(formatRoleLabel).join(', ') : 'Staff'}
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Main View Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        {/* Top Header */}
        <header className="h-16 bg-white border-b border-slate-200 px-8 flex items-center justify-between sticky top-0 z-20 shadow-sm/50">
          <div>
            <h1 className="text-sm font-medium text-slate-500">
              Internal HR Service Desk
            </h1>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right hidden sm:block">
              <span className="text-sm font-semibold text-slate-800 block leading-tight">{user?.name}</span>
              <span className="text-xs text-slate-500 block leading-tight">{user?.email}</span>
            </div>

            <div className="h-5 w-px bg-slate-200 hidden sm:block" />

            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 hover:text-slate-900 hover:border-slate-400 transition-all shadow-sm active:scale-95"
            >
              <LogOut className="w-4 h-4 text-slate-500" />
              <span>Sign out</span>
            </button>
          </div>
        </header>

        {/* Main Scrollable Content */}
        <main className="flex-1 p-8 overflow-y-auto">
          <div className="max-w-7xl mx-auto w-full">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}

export { AppShell as AppLayout }
