import { useState } from 'react'
import {
  CheckCircle2,
  Info,
  Link2,
  RefreshCw,
  ShieldCheck,
  Unlink,
} from 'lucide-react'

import DemoModal from '../components/DemoModal'
import { useDataMode } from '../context/DataModeContext'
import {
  DEMO_PROVIDERS,
  type DemoProviderFixture,
  type DemoProviderId,
} from '../demo/demoDataset'

import './ConnectedAccounts.css'

function formatSyncTime(value: string | null): string {
  if (!value) return 'Never'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function ConnectedAccountsPage() {
  const {
    isDemo,
    connectedAccounts,
    connectProvider,
    syncProvider,
    disconnectProvider,
    showToast,
  } = useDataMode()

  const [consentTarget, setConsentTarget] = useState<DemoProviderFixture | null>(
    null,
  )
  const [connecting, setConnecting] = useState(false)
  const [syncingId, setSyncingId] = useState<DemoProviderId | null>(null)
  const [disconnectTarget, setDisconnectTarget] =
    useState<DemoProviderFixture | null>(null)

  const connectedCount = DEMO_PROVIDERS.filter(
    (provider) => connectedAccounts[provider.id]?.connected,
  ).length

  function handleAllowConnect() {
    if (!consentTarget || connecting) return
    const target = consentTarget
    setConnecting(true)
    window.setTimeout(() => {
      connectProvider(target.id)
      setConnecting(false)
      setConsentTarget(null)
      showToast(`${target.name} connected (${target.demoHandle}).`)
    }, 1200)
  }

  function handleSyncNow(provider: DemoProviderFixture) {
    if (syncingId) return
    setSyncingId(provider.id)
    window.setTimeout(() => {
      syncProvider(provider.id)
      setSyncingId(null)
      showToast(`${provider.name} synced.`)
    }, 650)
  }

  function handleConfirmDisconnect() {
    if (!disconnectTarget) return
    const target = disconnectTarget
    disconnectProvider(target.id)
    setDisconnectTarget(null)
    showToast(`${target.name} disconnected.`)
  }

  return (
    <section className="accounts-page">
      <header className="accounts-header">
        <div>
          <div className="accounts-eyebrow">
            <Link2 size={14} />
            WORKSPACE / INTEGRATIONS
          </div>

          <h1>
            Connected accounts<span>.</span>
          </h1>

          <p>
            Manage external creator platforms linked to your CreatorXDR
            workspace.
          </p>
        </div>
      </header>

      {isDemo ? (
        <div className="accounts-summary-strip" role="status">
          <div className="accounts-summary-left">
            <ShieldCheck size={17} />
            <strong>
              {connectedCount} of {DEMO_PROVIDERS.length} connected
            </strong>
            <span className="demo-tag">Simulated</span>
          </div>
          <span className="accounts-summary-note">
            Simulated client-side connections (session only)
          </span>
        </div>
      ) : (
        <div className="accounts-notice" role="status">
          <Info size={16} />
          <span>Account linking is in development.</span>
        </div>
      )}

      <div className="accounts-grid">
        {DEMO_PROVIDERS.map((provider) => {
          const accountState = connectedAccounts[provider.id]
          const isConnected = isDemo && Boolean(accountState?.connected)
          const isSyncing = syncingId === provider.id

          return (
            <article className="accounts-card" key={provider.id}>
              <div className="accounts-card-top">
                <div className="accounts-provider-info">
                  <div className="accounts-provider-icon" aria-hidden="true">
                    {provider.badge}
                  </div>

                  <div>
                    <h2>{provider.name}</h2>
                    <p>{provider.description}</p>
                  </div>
                </div>

                <span
                  className={`accounts-status-badge ${
                    isConnected ? 'connected' : ''
                  }`}
                >
                  {isConnected ? 'Connected' : 'Not connected'}
                </span>
              </div>

              {isDemo && (
                <>
                  <div className="accounts-meta-grid">
                    <div className="accounts-meta-item">
                      <span>Handle</span>
                      <strong>
                        {isConnected ? accountState.handle : 'Not linked'}
                      </strong>
                    </div>
                    <div className="accounts-meta-item">
                      <span>Last synced</span>
                      <strong>
                        {isConnected
                          ? formatSyncTime(accountState.lastSynced)
                          : 'Not synced'}
                      </strong>
                    </div>
                    {isConnected && (
                      <>
                        <div className="accounts-meta-item">
                          <span>Audience</span>
                          <strong>{accountState.followers}</strong>
                        </div>
                        <div className="accounts-meta-item">
                          <span>Posts scanned</span>
                          <strong>{accountState.postsScanned.toLocaleString()}</strong>
                        </div>
                      </>
                    )}
                  </div>

                  <div className="accounts-permissions">
                    <span className="accounts-permissions-title">
                      Permissions
                    </span>
                    <ul className="accounts-permissions-list">
                      {provider.permissions.map((perm) => (
                        <li key={perm}>{perm}</li>
                      ))}
                    </ul>
                  </div>

                  {isConnected && (
                    <div className="accounts-security-note">
                      <ShieldCheck size={14} />
                      <span>{provider.securityNote}</span>
                    </div>
                  )}
                </>
              )}

              <div className="accounts-card-footer">
                {!isDemo ? (
                  <>
                    <span className="accounts-card-note">
                      OAuth integration not yet enabled
                    </span>
                    <button
                      type="button"
                      className="accounts-connect-button"
                      disabled
                      title="Account linking is in development"
                    >
                      Coming soon
                    </button>
                  </>
                ) : isConnected ? (
                  <>
                    <span className="accounts-card-note">
                      Demo simulation active
                    </span>
                    <div className="accounts-card-actions">
                      <button
                        type="button"
                        className="accounts-secondary-button"
                        onClick={() => handleSyncNow(provider)}
                        disabled={Boolean(syncingId)}
                      >
                        <RefreshCw
                          size={14}
                          className={isSyncing ? 'accounts-spin' : ''}
                        />
                        {isSyncing ? 'Syncing...' : 'Sync now'}
                      </button>

                      <button
                        type="button"
                        className="accounts-danger-button"
                        onClick={() => setDisconnectTarget(provider)}
                        disabled={Boolean(syncingId)}
                      >
                        <Unlink size={14} />
                        Disconnect
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="accounts-card-note">
                      Ready to simulate OAuth connection
                    </span>
                    <button
                      type="button"
                      className="accounts-primary-button"
                      onClick={() => setConsentTarget(provider)}
                    >
                      Connect
                    </button>
                  </>
                )}
              </div>
            </article>
          )
        })}
      </div>

      <DemoModal
        open={Boolean(consentTarget)}
        title={
          consentTarget
            ? `Connect ${consentTarget.name}`
            : 'Connect account'
        }
        subtitle={
          consentTarget
            ? `CreatorXDR is requesting permission to link your ${consentTarget.name} account.`
            : undefined
        }
        titleId="consent-modal-title"
        descriptionId="consent-modal-desc"
        footerNote="Simulated connection"
        onClose={() => {
          if (!connecting) setConsentTarget(null)
        }}
        actions={
          <>
            <button
              type="button"
              className="demo-modal-cancel"
              onClick={() => setConsentTarget(null)}
              disabled={connecting}
            >
              Cancel
            </button>
            <button
              type="button"
              className="demo-modal-confirm"
              onClick={handleAllowConnect}
              disabled={connecting}
            >
              {connecting ? 'Connecting...' : 'Allow'}
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          By allowing access, CreatorXDR will use these read-only scopes:
        </p>
        <ul className="accounts-consent-list">
          {consentTarget?.permissions.map((scope) => (
            <li key={scope}>
              <CheckCircle2 size={15} />
              <span>{scope}</span>
            </li>
          ))}
        </ul>
      </DemoModal>

      <DemoModal
        open={Boolean(disconnectTarget)}
        title={
          disconnectTarget
            ? `Disconnect ${disconnectTarget.name}?`
            : 'Disconnect account'
        }
        subtitle={
          disconnectTarget
            ? `This stops simulated monitoring for ${disconnectTarget.demoHandle} in this browser.`
            : undefined
        }
        titleId="disconnect-modal-title"
        descriptionId="disconnect-modal-desc"
        footerNote="Simulated connection"
        onClose={() => setDisconnectTarget(null)}
        actions={
          <>
            <button
              type="button"
              className="demo-modal-cancel"
              onClick={() => setDisconnectTarget(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="demo-modal-danger"
              onClick={handleConfirmDisconnect}
            >
              Disconnect
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          You can reconnect this provider at any time while demo mode is enabled.
        </p>
      </DemoModal>
    </section>
  )
}

export default ConnectedAccountsPage
