import { Info, Link2 } from 'lucide-react'

import './ConnectedAccounts.css'

type ProviderItem = {
  id: string
  name: string
  badge: string
  description: string
}

const PROVIDERS: ProviderItem[] = [
  {
    id: 'google',
    name: 'Google',
    badge: 'G',
    description: 'Protect your Google account and creator workspace access.',
  },
  {
    id: 'youtube',
    name: 'YouTube',
    badge: 'YT',
    description: 'Monitor channel identity and impersonation signals.',
  },
  {
    id: 'instagram',
    name: 'Instagram',
    badge: 'IG',
    description: 'Link your creator handle for profile verification.',
  },
  {
    id: 'x',
    name: 'X',
    badge: 'X',
    description: 'Connect your X account for handle monitoring.',
  },
]

function ConnectedAccountsPage() {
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

      <div className="accounts-notice" role="status">
        <Info size={16} />
        <span>Account linking is in development.</span>
      </div>

      <div className="accounts-grid">
        {PROVIDERS.map((provider) => (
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

              <span className="accounts-status-badge">Not connected</span>
            </div>

            <div className="accounts-card-footer">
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
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}

export default ConnectedAccountsPage
