import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

import './DemoModal.css'

type DemoModalProps = {
  open: boolean
  title: string
  subtitle?: string
  titleId: string
  descriptionId?: string
  footerNote?: string
  onClose: () => void
  children: ReactNode
  actions: ReactNode
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = container.querySelectorAll<HTMLElement>(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )
  return Array.from(nodes)
}

function DemoModal({
  open,
  title,
  subtitle,
  titleId,
  descriptionId,
  footerNote,
  onClose,
  children,
  actions,
}: DemoModalProps) {
  const modalRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return

    const previousFocused = document.activeElement as HTMLElement | null
    const container = modalRef.current
    if (container) {
      const focusable = getFocusableElements(container)
      focusable[0]?.focus()
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }

      if (event.key === 'Tab' && container) {
        const focusable = getFocusableElements(container)
        if (focusable.length === 0) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]

        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      previousFocused?.focus?.()
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="demo-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        ref={modalRef}
        className="demo-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      >
        <div className="demo-modal-header">
          <div>
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p id={descriptionId}>{subtitle}</p>}
          </div>

          <button
            type="button"
            className="demo-modal-close"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <X size={17} />
          </button>
        </div>

        <div className="demo-modal-body">{children}</div>

        <div className="demo-modal-footer">
          {footerNote && (
            <span className="demo-modal-footer-note">{footerNote}</span>
          )}
          <div className="demo-modal-actions">{actions}</div>
        </div>
      </div>
    </div>
  )
}

export default DemoModal
