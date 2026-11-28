import { useAuth, usePermission } from '../context/AuthContext'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { PERMISSIONS } from '../lib/permissions'

export default function AppShell() {
  const { user, logout } = useAuth()
  const canManageUsers = usePermission(PERMISSIONS.USER_MANAGE)
  const navigate = useNavigate()

  const handleLogout = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <div style={styles.layout}>
      {/* Sidebar */}
      <nav style={styles.sidebar}>
        <div style={styles.brand}>HR Tickets</div>
        <NavLink to="/tickets" style={navStyle}>Tickets</NavLink>
        {canManageUsers && <NavLink to="/admin/users" style={navStyle}>Users</NavLink>}
      </nav>

      {/* Main area */}
      <div style={styles.main}>
        {/* Header */}
        <header style={styles.header}>
          <span style={styles.userInfo}>{user?.name} ({user?.roles?.join(', ')})</span>
          <button onClick={handleLogout} style={styles.logoutBtn}>Logout</button>
        </header>
        <main style={styles.content}>
          <Outlet />
        </main>
      </div>
    </div>
  )
}

const navStyle = ({ isActive }: { isActive: boolean }): React.CSSProperties => ({
  display: 'block',
  padding: '10px 16px',
  color: isActive ? '#fff' : '#c7d2fe',
  textDecoration: 'none',
  borderRadius: 4,
  background: isActive ? '#4338ca' : 'transparent',
  fontWeight: isActive ? 600 : 400,
  marginBottom: 2,
})

const styles: Record<string, React.CSSProperties> = {
  layout:    { display:'flex', minHeight:'100vh' },
  sidebar:   { width:220, background:'#312e81', color:'#fff', display:'flex', flexDirection:'column', padding:16, gap:4 },
  brand:     { fontSize:18, fontWeight:700, color:'#fff', marginBottom:24, padding:'4px 8px' },
  main:      { flex:1, display:'flex', flexDirection:'column', overflow:'hidden' },
  header:    { background:'#fff', borderBottom:'1px solid #e5e7eb', padding:'12px 24px', display:'flex', alignItems:'center', justifyContent:'space-between' },
  userInfo:  { fontSize:14, color:'#374151' },
  logoutBtn: { padding:'6px 14px', border:'1px solid #d1d5db', borderRadius:4, background:'#fff', cursor:'pointer', fontSize:13 },
  content:   { flex:1, padding:24, overflowY:'auto', background:'#f9fafb' },
}
