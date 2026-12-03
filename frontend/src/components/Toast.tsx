import { CheckCircle2, X } from 'lucide-react'

import { useDataMode } from '../context/DataModeContext'

import './Toast.css'

function ToastContainer() {
  const { toasts, dismissToast } = useDataMode()

  if (toasts.length === 0) return null

  return (
    <div className="toast-stack" aria-live="polite" aria-atomic="true">
      {toasts.map((toast) => (
        <div className="toast-item" role="status" key={toast.id}>
          <CheckCircle2 size={16} className="toast-item-icon" />
          <span>{toast.message}</span>
          <button
            type="button"
            className="toast-item-close"
            onClick={() => dismissToast(toast.id)}
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

export default ToastContainer
