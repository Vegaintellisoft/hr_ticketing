import { Routes, Route, Navigate } from 'react-router-dom'
import LoginPage from './pages/LoginPage'
import AppShell from './components/AppShell'
import { RequireAuth } from './components/RequireAuth'

// Placeholder pages (built out in Phase 2)
function TicketListPage()   { return <h2>Tickets (coming soon)</h2> }
function TicketDetailPage() { return <h2>Ticket Detail (coming soon)</h2> }
function AdminUsersPage()   { return <h2>Users (coming soon)</h2> }

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      {/* Protected shell */}
      <Route element={<RequireAuth><AppShell /></RequireAuth>}>
        <Route path="/tickets"       element={<TicketListPage />} />
        <Route path="/tickets/:id"   element={<TicketDetailPage />} />
        <Route path="/admin/users"   element={<AdminUsersPage />} />
        <Route path="/"              element={<Navigate to="/tickets" replace />} />
      </Route>

      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  )
}

export default App
