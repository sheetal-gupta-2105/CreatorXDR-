import { useEffect, useState, type FormEvent } from 'react'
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
import { useDemo } from '../context/DemoContext'
import { useTheme, type ThemeMode } from '../context/ThemeContext'
import type { DemoDensity, DemoNotificationPrefs } from '../demo/fixtures'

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
    demoMode,
    setDemoMode,
    density,
    setDensity,
    demoFullName,
    setDemoFullName,
    notificationPrefs,
    setNotificationPref,
    sessions,
    signOutOtherSessions,
    resetDemoData,
    showToast,
  } = useDemo()
  const { themeMode, resolvedTheme, setThemeMode, toggleTheme } = useTheme()

  const activeName =
    (demoMode && demoFullName ? demoFullName : user?.full_name) || ''
  const [nameInput, setNameInput] = useState(activeName)
  const [confirmOtherSessionsOpen, setConfirmOtherSessionsOpen] =
    useState(false)

  useEffect(() => {
    setNameInput(activeName)
  }, [activeName])

  const otherSessionsCount = sessions.filter((s) => !s.isCurrent).length

  function handleSaveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!demoMode) return
    const trimmed = nameInput.trim()
    if (!trimmed) {
      showToast('Enter a display name before saving.')
      return
    }
    setDemoFullName(trimmed)
    showToast('Profile name saved locally (demo mode).')
  }

  function handleConfirmSignOutOthers() {
    signOutOtherSessions()
    setConfirmOtherSessionsOpen(false)
    showToast('Signed out of other demo sessions.')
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
                  Adjust padding across cards and navigation ({demoMode ? 'saved locally' : 'demo mode off'}).
                </span>
              </div>

              <div
                className="settings-theme-options"
                role="radiogroup"
                aria-label="Layout density"
              >
                {DENSITY_OPTIONS.map((option) => {
                  const isActive = (demoMode ? density : 'comfortable') === option.value
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      disabled={!demoMode}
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
            </div>
          </div>
        </section>

        <section className="settings-panel">
          <div className="settings-panel-heading">
            <div>
              <h2>Profile</h2>
              <p>
                {demoMode
                  ? 'Name edits are stored locally in demo mode; account fields below are read-only.'
                  : 'Read-only details from your authenticated CreatorXDR account.'}
              </p>
            </div>
          </div>

          {demoMode && (
            <form className="settings-name-form" onSubmit={handleSaveName}>
              <label htmlFor="settings-display-name" className="sr-only">
                Display name
              </label>
              <input
                id="settings-display-name"
                type="text"
                value={nameInput}
                onChange={(event) => setNameInput(event.target.value)}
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
                {demoMode
                  ? 'Local alert preferences for this browser (demo mode).'
                  : 'Enable demo mode to preview notification preferences.'}
              </p>
            </div>
            <Bell size={18} style={{ color: 'var(--cx-text-secondary)' }} />
          </div>

          <div className="settings-security-list">
            {NOTIFICATION_ITEMS.map((item) => {
              const checked = notificationPrefs[item.key]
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
                    disabled={!demoMode}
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

          {demoMode && (
            <div style={{ marginTop: '20px' }}>
              <div className="settings-panel-heading" style={{ marginBottom: '10px' }}>
                <div>
                  <h2>Active sessions (Demo)</h2>
                  <p>Simulated device sessions stored locally in this browser.</p>
                </div>

                <button
                  type="button"
                  className="settings-quick-toggle"
                  disabled={otherSessionsCount === 0}
                  onClick={() => setConfirmOtherSessionsOpen(true)}
                >
                  Sign out of other devices
                </button>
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
                          {session.browser} · {session.city} · {session.lastActive}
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
              <h2>Demo</h2>
              <p>
                Control client-side demo simulations. Demo data stays in your
                browser and is never sent to the backend.
              </p>
            </div>
          </div>

          <div className="settings-security-list">
            <div className="settings-security-row">
              <div>
                <strong>Demo mode</strong>
                <p>
                  Enable interactive client-side simulations for Connected
                  accounts, local profile/notification settings, and sample
                  sessions.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={demoMode}
                aria-label="Toggle demo mode"
                className={`settings-switch ${demoMode ? 'on' : ''}`}
                onClick={() => {
                  const next = !demoMode
                  setDemoMode(next)
                  showToast(next ? 'Demo mode enabled.' : 'Demo mode disabled.')
                }}
              >
                <span className="settings-switch-thumb" />
              </button>
            </div>

            <div className="settings-security-row">
              <div>
                <strong>Reset demo data</strong>
                <p>
                  Restore connected accounts, local profile overrides,
                  notification toggles, and demo sessions to their defaults.
                </p>
              </div>

              <button
                type="button"
                className="settings-quick-toggle"
                onClick={resetDemoData}
              >
                <RotateCcw size={14} />
                Reset demo data
              </button>
            </div>
          </div>
        </section>
      </div>

      <DemoModal
        open={confirmOtherSessionsOpen}
        title="Sign out of other devices?"
        subtitle={`This removes ${otherSessionsCount} simulated session${otherSessionsCount === 1 ? '' : 's'} from your local demo list.`}
        titleId="sessions-modal-title"
        descriptionId="sessions-modal-desc"
        footerNote="Simulated action for demo"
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
    </section>
  )
}

export default SettingsPage
