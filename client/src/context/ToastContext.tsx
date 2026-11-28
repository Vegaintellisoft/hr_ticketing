import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

interface Toast {
  id: number
  type: 'error' | 'success'
  message: string
}

interface ToastContextValue {
  showToast: (message: string, type?: 'error' | 'success') => void
  showApiError: (err: any, fallback?: string) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])

  const showToast = useCallback((message: string, type: 'error' | 'success' = 'error') => {
    const id = Date.now() + Math.random()
    setToasts((prev) => [...prev, { id, type, message }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 4500)
  }, [])

  const showApiError = useCallback(
    (err: any, fallback = 'Something went wrong') => {
      const data = err?.response?.data
      if (Array.isArray(data?.details) && data.details.length > 0) {
        const summary = data.details.map((d: any) => `${d.field}: ${d.message}`).join(', ')
        showToast(summary, 'error')
        return
      }
      showToast(data?.error || fallback, 'error')
    },
    [showToast]
  )

  return (
    <ToastContext.Provider value={{ showToast, showApiError }}>
      {children}
      <div style={containerStyle}>
        {toasts.map((t) => (
          <div
            key={t.id}
            style={{
              ...toastStyle,
              background: t.type === 'error' ? '#fef2f2' : '#ecfdf5',
              borderColor: t.type === 'error' ? '#fca5a5' : '#6ee7b7',
              color: t.type === 'error' ? '#991b1b' : '#065f46',
            }}
          >
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used within ToastProvider')
  return ctx
}

const containerStyle: React.CSSProperties = {
  position: 'fixed',
  top: 16,
  right: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  zIndex: 9999,
  maxWidth: 380,
}

const toastStyle: React.CSSProperties = {
  padding: '10px 14px',
  borderRadius: 6,
  border: '1px solid',
  boxShadow: '0 4px 12px rgba(0,0,0,.1)',
  fontSize: 13,
  fontWeight: 500,
}
