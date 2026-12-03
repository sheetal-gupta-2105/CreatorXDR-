import {
  CheckCircle2,
  KeyRound,
  LogOut,
  Monitor,
  Moon,
  RotateCcw,
  Settings as SettingsIcon,
  ShieldCheck,
  Smartphone,
  Sun,
} from 'lucide-react'

import { useAuth } from '../context/AuthContext'
import { useDemo } from '../context/DemoContext'
import { useTheme, type ThemeMode } from '../context/ThemeContext'

import './Settings.css'

const THEME_OPTIONS: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
]

function SettingsPage() {
  const { user, logout } = useAuth()
  const { demoMode, setDemoMode, resetDemoData, showToast } = useDemo()
  const { themeMode, resolvedTheme, setThemeMode, toggleTheme } = useTheme()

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
        </section>

        <section className="settings-panel">
          <div className="settings-panel-heading">
            <div>
              <h2>Profile</h2>
              <p>Read-only details from your authenticated CreatorXDR account.</p>
            </div>
          </div>

          <div className="settings-profile-list">
            <div className="settings-profile-item">
              <span>Full name</span>
              <strong>{user?.full_name?.trim() || 'Not set'}</strong>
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
    </section>
  )
}

export default SettingsPage
