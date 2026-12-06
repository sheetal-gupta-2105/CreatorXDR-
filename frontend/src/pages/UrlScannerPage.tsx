import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  Globe,
  Info,
  LoaderCircle,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'

import { useAuth } from '../context/AuthContext'
import { useDataMode } from '../context/DataModeContext'
import { DemoUrlValidationError } from '../demo/urlScannerDemo'
import {
  listUrlScans,
  scanUrl,
  UrlScanApiError,
} from '../services/urlScanApi'
import type { UrlRiskLevel, UrlScanResult } from '../services/urlScanApi'
import './UrlScanner.css'

const PAGE_LIMIT = 10

function formatScanTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return iso
  }
  return date.toLocaleString()
}

function RiskBadge({ level }: { level: UrlRiskLevel }) {
  if (level === 'HIGH') {
    return (
      <span className="urlscan-risk-badge urlscan-risk-high">
        <ShieldAlert size={14} aria-hidden="true" />
        <span>HIGH — Review strongly recommended</span>
      </span>
    )
  }

  if (level === 'MEDIUM') {
    return (
      <span className="urlscan-risk-badge urlscan-risk-medium">
        <AlertTriangle size={14} aria-hidden="true" />
        <span>MEDIUM — Review recommended</span>
      </span>
    )
  }

  return (
    <span className="urlscan-risk-badge urlscan-risk-low">
      <Info size={14} aria-hidden="true" />
      <span>LOW — Fewer structural indicators</span>
    </span>
  )
}

export default function UrlScannerPage() {
  const { user } = useAuth()
  const { isDemo, dataset, scanDemoUrl } = useDataMode()

  const [urlInput, setUrlInput] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [loadingHistory, setLoadingHistory] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)

  const [activeResult, setActiveResult] = useState<UrlScanResult | null>(null)
  const [history, setHistory] = useState<UrlScanResult[]>([])
  const [total, setTotal] = useState(0)
  const [offset, setOffset] = useState(0)

  const clearState = useCallback(() => {
    setUrlInput('')
    setActiveResult(null)
    setHistory([])
    setTotal(0)
    setOffset(0)
    setError(null)
    setHistoryError(null)
  }, [])

  // Clear component-only URL scan state on unmount.
  useEffect(() => {
    return () => {
      clearState()
    }
  }, [clearState])

  // Clear component-only URL scan state on logout.
  useEffect(() => {
    if (!user) {
      clearState()
    }
  }, [user, clearState])

  const loadHistory = useCallback(
    async (targetOffset: number) => {
      if (isDemo) {
        const allItems = dataset.urlScans
        const slice = allItems.slice(targetOffset, targetOffset + PAGE_LIMIT)
        setHistory(slice)
        setTotal(allItems.length)
        setOffset(targetOffset)
        setActiveResult((prev) =>
          prev && allItems.some((item) => item.id === prev.id)
            ? prev
            : (slice[0] ?? null),
        )
        setHistoryError(null)
        setLoadingHistory(false)
        return
      }

      if (!user) {
        setLoadingHistory(false)
        return
      }

      setLoadingHistory(true)
      setHistoryError(null)
      try {
        const res = await listUrlScans(PAGE_LIMIT, targetOffset)
        setHistory(res.items ?? [])
        setTotal(res.total ?? 0)
        setOffset(res.offset ?? targetOffset)
        setActiveResult((prev) => prev ?? (res.items?.[0] ?? null))
      } catch (err) {
        if (err instanceof UrlScanApiError) {
          setHistoryError(err.message)
        } else {
          setHistoryError('Could not load URL scan history.')
        }
      } finally {
        setLoadingHistory(false)
      }
    },
    [isDemo, dataset.urlScans, user],
  )

  // Clear active state on mode switch so Live and Simulated rows never mix.
  useEffect(() => {
    setActiveResult(null)
    setHistory([])
    setTotal(0)
    setOffset(0)
    setError(null)
    setHistoryError(null)
  }, [isDemo])

  useEffect(() => {
    void loadHistory(0)
  }, [loadHistory])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) {
      return
    }

    const trimmed = urlInput.trim()
    if (!trimmed) {
      setError('Enter an http or https URL to scan.')
      return
    }

    setSubmitting(true)
    setError(null)

    if (isDemo) {
      try {
        const result = scanDemoUrl(trimmed)
        setActiveResult(result)
        setUrlInput('')
        setOffset(0)
      } catch (err) {
        if (err instanceof DemoUrlValidationError) {
          setError(err.message)
        } else {
          setError('Enter a valid http or https URL (up to 2,048 characters, no whitespace).')
        }
      } finally {
        setSubmitting(false)
      }
      return
    }

    try {
      const result = await scanUrl(trimmed)
      setActiveResult(result)
      setUrlInput('')
      await loadHistory(0)
    } catch (err) {
      if (err instanceof UrlScanApiError) {
        setError(err.message)
      } else {
        setError('Could not scan the URL right now. Please try again.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const hasKeywordSignal = Boolean(
    activeResult?.signals.some((signal) => signal.code === 'SUSPICIOUS_KEYWORD'),
  )
  const hasPrev = offset > 0
  const hasNext = offset + PAGE_LIMIT < total

  return (
    <section className="page-section urlscan-page" aria-labelledby="urlscan-heading">
      <div className="page-header">
        <div>
          <h1 id="urlscan-heading">URL scanner</h1>
          <p className="page-subtitle">
            Inspect sponsorship or account links for structural risk indicators before opening them.
          </p>
        </div>

        <div className="urlscan-header-actions">
          <button
            type="button"
            className="urlscan-secondary-btn"
            onClick={() => void loadHistory(offset)}
            disabled={loadingHistory}
            aria-label="Refresh scan history"
          >
            <RefreshCw
              size={14}
              className={loadingHistory ? 'urlscan-spin' : undefined}
              aria-hidden="true"
            />
            Refresh history
          </button>
        </div>
      </div>

      <div className="urlscan-layout">
        <div className="urlscan-main-col">
          <div className="urlscan-card">
            <div className="urlscan-card-head">
              <h2>Analyze a URL</h2>
            </div>

            <form className="urlscan-form" onSubmit={(e) => void handleSubmit(e)}>
              <div className="urlscan-input-row">
                <input
                  type="text"
                  className="urlscan-input"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://example.com/partner-offer"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="URL to analyze"
                  disabled={submitting}
                />
                <button
                  type="submit"
                  className="urlscan-submit-btn"
                  disabled={submitting}
                >
                  {submitting ? (
                    <LoaderCircle size={15} className="urlscan-spin" aria-hidden="true" />
                  ) : (
                    <Globe size={15} aria-hidden="true" />
                  )}
                  {submitting ? 'Scanning…' : 'Scan'}
                </button>
              </div>
              <p className="urlscan-helper">
                Supports http and https links up to 2,048 characters. Query parameters, fragments, and embedded credentials are stripped before storage.
              </p>
            </form>

            {error && (
              <div className="urlscan-error" role="alert" style={{ marginTop: 12 }}>
                <AlertCircle size={16} aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}
          </div>

          <div className="urlscan-card" aria-live="polite">
            <div className="urlscan-card-head">
              <h2>Latest indicator result</h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {isDemo && activeResult && (
                  <span className="urlscan-sim-tag">Simulated</span>
                )}
                {activeResult && (
                  <span className="urlscan-score-pill">
                    Score: {activeResult.risk_score} / 100
                  </span>
                )}
              </div>
            </div>

            {!activeResult ? (
              <div className="urlscan-empty">
                Submit a URL above or choose a previous scan from history to inspect its structural indicators.
              </div>
            ) : (
              <>
                <div className="urlscan-result-url">{activeResult.normalized_url}</div>

                <div className="urlscan-meta-row">
                  <RiskBadge level={activeResult.risk_level} />
                  <span className="urlscan-helper">
                    Scanned {formatScanTime(activeResult.created_at)}
                  </span>
                </div>

                <div className="urlscan-notice-stack">
                  {activeResult.limited_confidence && (
                    <div className="urlscan-notice">
                      <Info size={15} aria-hidden="true" />
                      <span>
                        Limited-confidence check: structural analysis only, with no live page fetch or external reputation lookup.
                      </span>
                    </div>
                  )}

                  {activeResult.query_ignored && (
                    <div className="urlscan-notice">
                      <Info size={15} aria-hidden="true" />
                      <span>
                        Query parameters were ignored and not stored.
                      </span>
                    </div>
                  )}

                  {activeResult.credentials_ignored && (
                    <div className="urlscan-notice urlscan-notice-warn">
                      <AlertTriangle size={15} aria-hidden="true" />
                      <span>
                        Embedded credentials were detected, discarded, and not stored.
                      </span>
                    </div>
                  )}

                  {hasKeywordSignal && (
                    <div className="urlscan-notice">
                      <Info size={15} aria-hidden="true" />
                      <span>
                        Note: keyword matches (such as login, verify, sponsor, secure, or account) can also appear on legitimate websites.
                      </span>
                    </div>
                  )}
                </div>

                {activeResult.signals.length > 0 ? (
                  <ul className="urlscan-signals-list">
                    {activeResult.signals.map((signal) => (
                      <li key={signal.code} className="urlscan-signal-item">
                        <span className="urlscan-signal-code">{signal.code}</span>
                        <p className="urlscan-signal-desc">{signal.explanation}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="urlscan-helper" style={{ marginTop: 14 }}>
                    No structural risk signals were triggered for this link.
                  </p>
                )}

                <div className="urlscan-disclaimer">
                  {activeResult.disclaimer}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="urlscan-side-col">
          <div className="urlscan-card">
            <div className="urlscan-card-head">
              <h3>Scan history</h3>
              <span className="urlscan-helper">{total} total</span>
            </div>

            {historyError && (
              <div className="urlscan-error" role="alert" style={{ marginBottom: 12 }}>
                <AlertCircle size={16} aria-hidden="true" />
                <span>{historyError}</span>
              </div>
            )}

            {loadingHistory ? (
              <div className="urlscan-empty">Loading scan history…</div>
            ) : history.length === 0 ? (
              <div className="urlscan-empty">
                No URL scans recorded yet.
              </div>
            ) : (
              <>
                <div className="urlscan-history-list">
                  {history.map((item) => {
                    const isSelected = activeResult?.id === item.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`urlscan-history-item${isSelected ? ' is-selected' : ''}`}
                        onClick={() => setActiveResult(item)}
                        aria-pressed={isSelected}
                        aria-label={`Inspect scan for ${item.normalized_url}`}
                      >
                        <span className="urlscan-history-url">{item.normalized_url}</span>
                        <span className="urlscan-history-meta">
                          <span>
                            {item.risk_level} ({item.risk_score}/100)
                          </span>
                          {isDemo && <span className="urlscan-sim-tag">Simulated</span>}
                          <span>{formatScanTime(item.created_at)}</span>
                        </span>
                      </button>
                    )
                  })}
                </div>

                {total > PAGE_LIMIT && (
                  <div className="urlscan-pagination">
                    <span>
                      Showing {offset + 1}–{Math.min(offset + history.length, total)} of {total}
                    </span>
                    <div className="urlscan-pagination-btns">
                      <button
                        type="button"
                        className="urlscan-secondary-btn"
                        disabled={!hasPrev || loadingHistory}
                        onClick={() => void loadHistory(Math.max(0, offset - PAGE_LIMIT))}
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        className="urlscan-secondary-btn"
                        disabled={!hasNext || loadingHistory}
                        onClick={() => void loadHistory(offset + PAGE_LIMIT)}
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="urlscan-card" aria-labelledby="urlscan-how-heading">
            <div className="urlscan-card-head">
              <h3 id="urlscan-how-heading">How it works</h3>
            </div>
            <ul className="urlscan-how-list">
              <li>
                Checks the link&apos;s structure only (scheme, host labels, IP literals, hyphens, digits, keywords, and TLD).
              </li>
              <li>
                Never opens, fetches, or resolves the link on the network.
              </li>
              <li>
                Has no live reputation feed; results are structural indicators for review, not a safety verdict.
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  )
}
