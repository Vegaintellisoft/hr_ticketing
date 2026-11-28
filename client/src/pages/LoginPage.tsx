import { useState, type FormEvent } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

export default function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as any)?.from?.pathname || '/tickets'

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await login(email, password)
      navigate(from, { replace: true })
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={styles.wrapper}>
      <form onSubmit={handleSubmit} style={styles.card}>
        <h1 style={styles.title}>HR Ticketing</h1>
        <p style={styles.subtitle}>Sign in to your account</p>

        {error && <div style={styles.error}>{error}</div>}

        <label style={styles.label}>
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoFocus
            style={styles.input}
          />
        </label>

        <label style={styles.label}>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            style={styles.input}
          />
        </label>

        <button type="submit" disabled={loading} style={styles.button}>
          {loading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  wrapper:  { display:'flex', justifyContent:'center', alignItems:'center', minHeight:'100vh', background:'#f0f2f5' },
  card:     { background:'#fff', borderRadius:8, padding:40, width:360, boxShadow:'0 2px 16px rgba(0,0,0,.12)', display:'flex', flexDirection:'column', gap:16 },
  title:    { margin:0, fontSize:24, fontWeight:700 },
  subtitle: { margin:0, color:'#666', fontSize:14 },
  error:    { background:'#fee', border:'1px solid #fcc', borderRadius:4, padding:'8px 12px', color:'#c00', fontSize:14 },
  label:    { display:'flex', flexDirection:'column', gap:4, fontSize:14, fontWeight:500 },
  input:    { padding:'8px 12px', borderRadius:4, border:'1px solid #ccc', fontSize:14, marginTop:2 },
  button:   { padding:'10px 0', background:'#4f46e5', color:'#fff', border:'none', borderRadius:4, fontWeight:600, cursor:'pointer', fontSize:15 },
}
