import { useState, type FormEvent } from 'react'
import {
  Bell,
  CheckCircle2,
  KeyRound,
  Laptop,
  LogOut,
  Monitor,
  Moon,
  RotateCcw,
  Save,
  Settings as SettingsIcon,
  ShieldCheck,
  Smartphone,
  Sun,
} from 'lucide-react'

import DemoModal from '../components/DemoModal'
import { useAuth } from '../context/AuthContext'
import { useDataMode } from '../context/DataModeContext'
import { useTheme, type ThemeMode } from '../context/ThemeContext'
import type { DemoDensity, DemoNotificationPrefs } from '../demo/demoDataset'

import './Settings.css'

const THEME_OPTIONS: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
]

const DENSITY_OPTIONS: { value: DemoDensity; label: string }[] = [
  { value: 'comfortable', label: 'Comfortable' },
  { value: 'compact', label: 'Compact' },
]

const NOTIFICATION_ITEMS: {
  key: keyof DemoNotificationPrefs
  title: string
  description: string
}[] = [
  {
    key: 'emailAlerts',
    title: 'Email alerts',
    description: 'Receive account security alerts by email.',
  },
  {
    key: 'highRiskThreatAlerts',
    title: 'High-risk threat alerts',
    description: 'Notify immediately when high-risk impersonation is detected.',
  },
  {
    key: 'weeklySecurityReport',
    title: 'Weekly security report',
    description: 'Send a weekly digest of posture and threat activity.',
  },
  {
    key: 'verificationStatusUpdates',
    title: 'Verification status updates',
    description: 'Notify when identity document review status changes.',
  },
]

function SettingsPage() {
  const { user, logout } = useAuth()
  const {
    mode,
    isDemo,
    setMode,
    density,
    setDensity,
    demoFullName,
    setDemoFullName,
    notificationPrefs,
    setNotificationPref,
    sessions,
    signOutOtherSessions,
    resetDemoSession,
    showToast,
  } = useDataMode()
  const { themeMode, resolvedTheme, setThemeMode, toggleTheme } = useTheme()

  const activeName =
    (isDemo && demoFullName ? demoFullName : user?.full_name) || ''
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const nameInput = nameDraft ?? activeName
  const [confirmOtherSessionsOpen, setConfirmOtherSessionsOpen] =
    useState(false)
  const [confirmResetOpen, setConfirmResetOpen] = useState(false)

  const otherSessionsCount = sessions.filter((s) => !s.isCurrent).length

  function handleSaveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isDemo) return
    const trimmed = nameInput.trim()
    if (!trimmed) {
      showToast('Enter a display name before saving.')
      return
    }
    setDemoFullName(trimmed)
    setNameDraft(null)
    showToast('Profile name saved locally (demo session).')
  }

  function handleConfirmSignOutOthers() {
    signOutOtherSessions()
    setConfirmOtherSessionsOpen(false)
    showToast('Signed out of other demo sessions.')
  }

  function handleConfirmResetDemo() {
    resetDemoSession()
    setNameDraft(null)
    setConfirmResetOpen(false)
  }

  return (
    <section className="settings-page">
      <header className="settings-header">
        <div>
          <div className="settings-eyebrow">
            <SettingsIcon size={14} />
            WORKSPACE / PREFERENCES
          </div>

          <h1>
            Settings<span>.</span>
          </h1>

          <p>
            Manage your workspace appearance, review your account details, and
            control your active session.
          </p>
        </div>
      </header>

      <div className="settings-grid">
        <section className="settings-panel settings-panel-wide">
          <div className="settings-panel-heading">
            <div>
              <h2>Appearance</h2>
              <p>
                Choose how CreatorXDR looks on this device. Current theme:{' '}
                {resolvedTheme === 'dark' ? 'Dark' : 'Light'}.
              </p>
            </div>

            <div className="settings-theme-actions">
              <div
                className="settings-theme-options"
                role="radiogroup"
                aria-label="Theme preference"
              >
                {THEME_OPTIONS.map((option) => {
                  const Icon = option.icon
                  const isActive = themeMode === option.value

                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      className={`settings-theme-option ${isActive ? 'active' : ''}`}
                      onClick={() => setThemeMode(option.value)}
                    >
                      <Icon size={14} />
                      {option.label}
                    </button>
                  )
                })}
              </div>

              <button
                type="button"
                className="settings-quick-toggle"
                onClick={toggleTheme}
              >
                {resolvedTheme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
                Toggle theme
              </button>
            </div>
          </div>

          <div className="settings-appearance-rows">
            <div className="settings-appearance-row">
              <div>
                <strong>Layout density</strong>
                <span>
                  {isDemo
                    ? 'Adjust padding across cards and navigation (session only).'
                    : 'Custom layout density is in development.'}
                </span>
              </div>

              <div className="settings-security-actions">
                {isDemo ? (
                  <>
                    <span className="demo-tag">Simulated</span>
                    <div
                      className="settings-theme-options"
                      role="radiogroup"
                      aria-label="Layout density"
                    >
                      {DENSITY_OPTIONS.map((option) => {
                        const isActive = density === option.value
                        return (
                          <button
                            key={option.value}
                            type="button"
                            role="radio"
                            aria-checked={isActive}
                            className={`settings-theme-option ${isActive ? 'active' : ''}`}
                            onClick={() => {
                              setDensity(option.value)
                              showToast(`Density set to ${option.label}.`)
                            }}
                          >
                            {option.label}
                          </button>
                        )
                      })}
                    </div>
                  </>
                ) : (
                  <span className="settings-coming-soon">Coming soon</span>
                )}
              </div>
            </div>
          </div>
        </section>

        <section className="settings-panel">
          <div className="settings-panel-heading">
            <div>
              <h2>Profile</h2>
              <p>
                {isDemo
                  ? 'Name edits are stored in this browser session only; account fields below are read-only.'
                  : 'Read-only details from your authenticated CreatorXDR account.'}
              </p>
            </div>
            {isDemo && <span className="demo-tag">Simulated</span>}
          </div>

          {isDemo && (
            <form className="settings-name-form" onSubmit={handleSaveName}>
              <label htmlFor="settings-display-name" className="sr-only">
                Display name
              </label>
              <input
                id="settings-display-name"
                type="text"
                value={nameInput}
                onChange={(event) => setNameDraft(event.target.value)}
                maxLength={120}
                placeholder="Enter display name"
              />
              <button type="submit" className="settings-save-button">
                <Save size={14} />
                Save
              </button>
            </form>
          )}

          <div className="settings-profile-list">
            <div className="settings-profile-item">
              <span>Full name</span>
              <strong>{activeName.trim() || 'Not set'}</strong>
            </div>

            <div className="settings-profile-item">
              <span>Email address</span>
              <strong>{user?.email || 'Unavailable'}</strong>
            </div>

            <div className="settings-profile-item">
              <span>Role</span>
              <strong>{user?.role || 'Unavailable'}</strong>
            </div>

            <div className="settings-profile-item">
              <span>Email verification</span>
              <div>
                <span
                  className={`settings-status-pill ${
                    user?.email_verified ? 'verified' : 'pending'
                  }`}
                >
                  <CheckCircle2 size={13} />
                  {user?.email_verified ? 'Verified' : 'Pending verification'}
                </span>
              </div>
            </div>

            <div className="settings-profile-item">
              <span>Account status</span>
              <div>
                <span className="settings-status-pill verified">
                  <ShieldCheck size={13} />
                  {user ? 'Active' : 'Unavailable'}
                </span>
              </div>
            </div>
          </div>
        </section>

        <section className="settings-panel">
          <div className="settings-panel-heading">
            <div>
              <h2>Notifications</h2>
              <p>
                {isDemo
                  ? 'Simulated alert preferences stored for this browser session.'
                  : 'Notification preferences are in development.'}
              </p>
            </div>
            <div className="settings-security-actions">
              {isDemo ? (
                <span className="demo-tag">Simulated</span>
              ) : (
                <span className="settings-coming-soon">Coming soon</span>
              )}
              <Bell size={18} style={{ color: 'var(--cx-text-secondary)' }} />
            </div>
          </div>

          <div className="settings-security-list">
            {NOTIFICATION_ITEMS.map((item) => {
              const checked = isDemo ? notificationPrefs[item.key] : false
              return (
                <div className="settings-security-row" key={item.key}>
                  <div>
                    <strong>{item.title}</strong>
                    <p>{item.description}</p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    aria-label={item.title}
                    disabled={!isDemo}
                    className={`settings-switch ${checked ? 'on' : ''}`}
                    onClick={() => {
                      const next = !checked
                      setNotificationPref(item.key, next)
                      showToast(
                        `${item.title} ${next ? 'enabled' : 'disabled'}.`,
                      )
                    }}
                  >
                    <span className="settings-switch-thumb" />
                  </button>
                </div>
              )
            })}
          </div>
        </section>

        <section className="settings-panel settings-panel-wide">
          <div className="settings-panel-heading">
            <div>
              <h2>Security</h2>
              <p>Manage your current session and account protection controls.</p>
            </div>
          </div>

          <div className="settings-security-list">
            <div className="settings-security-row">
              <div>
                <strong>Current session</strong>
                <p>
                  Signed in as {user?.email || 'current user'}. Logging out
                  revokes your active access and refresh tokens.
                </p>
              </div>

              <button
                type="button"
                className="settings-logout-button"
                onClick={() => {
                  void logout()
                }}
              >
                <LogOut size={14} />
                Log out
              </button>
            </div>

            <div className="settings-security-row">
              <div>
                <strong>Change password</strong>
                <p>Update your password from within an active session.</p>
              </div>

              <div className="settings-security-actions">
                <span className="settings-coming-soon">Coming soon</span>
                <button
                  type="button"
                  className="settings-disabled-button"
                  disabled
                >
                  <KeyRound size={14} />
                  Update
                </button>
              </div>
            </div>

            <div className="settings-security-row">
              <div>
                <strong>Two-factor authentication</strong>
                <p>Add an authenticator app for sign-in verification.</p>
              </div>

              <div className="settings-security-actions">
                <span className="settings-coming-soon">Coming soon</span>
                <button
                  type="button"
                  className="settings-disabled-button"
                  disabled
                >
                  <Smartphone size={14} />
                  Configure
                </button>
              </div>
            </div>
          </div>

          {isDemo && (
            <div style={{ marginTop: '20px' }}>
              <div
                className="settings-panel-heading"
                style={{ marginBottom: '10px' }}
              >
                <div>
                  <h2>Active sessions</h2>
                  <p>Simulated device sessions stored in sessionStorage.</p>
                </div>

                <div className="settings-security-actions">
                  <span className="demo-tag">Simulated</span>
                  <button
                    type="button"
                    className="settings-quick-toggle"
                    disabled={otherSessionsCount === 0}
                    onClick={() => setConfirmOtherSessionsOpen(true)}
                  >
                    Sign out other devices
                  </button>
                </div>
              </div>

              <div className="settings-sessions-list">
                {sessions.map((session) => (
                  <div className="settings-session-row" key={session.id}>
                    <div className="settings-session-info">
                      <div className="settings-session-icon">
                        <Laptop size={15} />
                      </div>
                      <div>
                        <strong>{session.device}</strong>
                        <span>
                          {session.browser} · {session.city} ·{' '}
                          {session.lastActive}
                        </span>
                      </div>
                    </div>

                    {session.isCurrent && (
                      <span className="settings-status-pill verified">
                        Current
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="settings-panel settings-panel-wide">
          <div className="settings-panel-heading">
            <div>
              <h2>Data mode</h2>
              <p>
                Switch between Live backend data and a simulated Demo session.
                Demo state is stored in sessionStorage and clears when you close
                the tab or log out.
              </p>
            </div>
          </div>

          <div className="settings-security-list">
            <div className="settings-security-row">
              <div>
                <strong>Active data mode</strong>
                <p>
                  {isDemo
                    ? 'Demo mode is active. Simulated changes stay in this browser session.'
                    : 'Live mode is active. Only real backend data is shown.'}
                </p>
              </div>

              <div
                className="data-mode-toggle"
                role="group"
                aria-label="Data mode"
              >
                <button
                  type="button"
                  className={`data-mode-option ${mode === 'live' ? 'active' : ''}`}
                  aria-pressed={mode === 'live'}
                  onClick={() => setMode('live')}
                >
                  <span
                    className="data-mode-dot data-mode-dot-live"
                    aria-hidden="true"
                  />
                  <span>Live</span>
                </button>
                <button
                  type="button"
                  className={`data-mode-option ${mode === 'demo' ? 'active' : ''}`}
                  aria-pressed={mode === 'demo'}
                  onClick={() => setMode('demo')}
                >
                  <span
                    className="data-mode-dot data-mode-dot-demo"
                    aria-hidden="true"
                  />
                  <span>Demo</span>
                </button>
              </div>
            </div>

            <div className="settings-security-row">
              <div>
                <strong>Reset demo session</strong>
                <p>
                  Restore connected accounts, local profile edits, notification
                  toggles, and demo sessions to their starting state.
                </p>
              </div>

              <button
                type="button"
                className="settings-quick-toggle"
                onClick={() => setConfirmResetOpen(true)}
              >
                <RotateCcw size={14} />
                Reset demo session
              </button>
            </div>
          </div>
        </section>
      </div>

      <DemoModal
        open={confirmOtherSessionsOpen}
        title="Sign out other devices?"
        subtitle={`This removes ${otherSessionsCount} simulated session${otherSessionsCount === 1 ? '' : 's'} from your local demo list.`}
        titleId="sessions-modal-title"
        descriptionId="sessions-modal-desc"
        footerNote="Simulated action"
        onClose={() => setConfirmOtherSessionsOpen(false)}
        actions={
          <>
            <button
              type="button"
              className="demo-modal-cancel"
              onClick={() => setConfirmOtherSessionsOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="demo-modal-danger"
              onClick={handleConfirmSignOutOthers}
            >
              Sign out others
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          Your current session on this device will remain active.
        </p>
      </DemoModal>

      <DemoModal
        open={confirmResetOpen}
        title="Reset demo session?"
        subtitle="This clears all simulated changes stored in sessionStorage for this tab."
        titleId="reset-demo-modal-title"
        descriptionId="reset-demo-modal-desc"
        footerNote="Simulated action"
        onClose={() => setConfirmResetOpen(false)}
        actions={
          <>
            <button
              type="button"
              className="demo-modal-cancel"
              onClick={() => setConfirmResetOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="demo-modal-confirm"
              onClick={handleConfirmResetDemo}
            >
              Reset demo session
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          Your real backend account data and audit trail are never affected.
        </p>
      </DemoModal>
    </section>
  )
}

export default SettingsPage
