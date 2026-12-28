import { Routes, Route, Navigate } from 'react-router-dom'
import LoginPage from './pages/LoginPage'
import AppShell from './components/AppShell'
import { RequireAuth } from './components/RequireAuth'
import TicketListPage from './pages/TicketListPage'
import TicketDetailPage from './pages/TicketDetailPage'
import AdminUsersPage from './pages/AdminUsersPage'
import EmployeesPage from './pages/EmployeesPage'
import EmployeeProfilePage from './pages/EmployeeProfilePage'
import DashboardPage from './pages/DashboardPage'
import CategoryMasterPage from './pages/CategoryMasterPage'

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      {/* Protected shell */}
      <Route element={<RequireAuth><AppShell /></RequireAuth>}>
        <Route path="/dashboard"       element={<DashboardPage />} />
        <Route path="/tickets"         element={<TicketListPage />} />
        <Route path="/tickets/:id"     element={<TicketDetailPage />} />
        <Route path="/admin/users"     element={<AdminUsersPage />} />
        <Route path="/employees"       element={<EmployeesPage />} />
        <Route path="/employees/:id"   element={<EmployeeProfilePage />} />
        <Route path="/categories"      element={<CategoryMasterPage />} />
        <Route path="/"                element={<Navigate to="/dashboard" replace />} />
      </Route>

      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  )
}

export default App
