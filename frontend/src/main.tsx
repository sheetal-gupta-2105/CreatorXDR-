
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'

import App from './App'
import { AuthProvider, useAuth } from './context/AuthContext'
import { DataModeProvider } from './context/DataModeContext'
import { ThemeProvider } from './context/ThemeContext'
import ToastContainer from './components/Toast'
import AuthPage from './pages/AuthPage'
import ForgotPasswordPage from './pages/ForgotPasswordPage'
import ResetPasswordPage from './pages/ResetPasswordPage'

import './index.css'

function AuthGate() {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <main className="auth-loading-screen">
        <div className="auth-loading-indicator">
          <span className="auth-spinner" />
          Restoring your secure session...
        </div>
      </main>
    )
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="*" element={<AuthPage />} />
      </Routes>
    )
  }

  return <App />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <DataModeProvider>
            <AuthGate />
            <ToastContainer />
          </DataModeProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  </StrictMode>,
)
