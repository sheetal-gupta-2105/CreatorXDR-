
import { Fragment, useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Activity,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Filter,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react'

import {
  getAuditEvents,
  type AuditEvent,
  type AuditFilters,
} from '../auditApi'
import { useDataMode } from '../context/DataModeContext'
import { filterDemoAuditEvents } from '../demo/demoMappers'

import './AuditTrail.css'

const PAGE_SIZE = 25

type FilterDraft = {
  eventType: string
  resourceType: string
  actorId: string
  from: string
  to: string
}

const initialFilters: FilterDraft = {
  eventType: '',
  resourceType: '',
  actorId: '',
  from: '',
  to: '',
}

function formatDate(value: string): string {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return value
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function formatEventName(value: string): string {
  return value
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function formatResource(value: string | null): string {
  if (!value) return 'General'

  return value
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (character) => character.toUpperCase())
}

function getDateFilter(value: string): string | undefined {
  if (!value) return undefined

  const date = new Date(value)

  return Number.isNaN(date.getTime())
    ? undefined
    : date.toISOString()
}

function AuditTrailPage() {
  const { isDemo, dataset } = useDataMode()
  const [liveEvents, setLiveEvents] = useState<AuditEvent[]>([])
  const [liveTotal, setLiveTotal] = useState(0)
  const [offset, setOffset] = useState(0)

  const [draft, setDraft] = useState<FilterDraft>(initialFilters)
  const [filters, setFilters] = useState<AuditFilters>({})

  const [expandedId, setExpandedId] = useState<string | null>(null)

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadEvents = useCallback(async () => {
    if (isDemo) {
      setLoading(false)
      setRefreshing(false)
      setError(null)
      return
    }

    setLoading(true)
    setError(null)

    try {
      const response = await getAuditEvents({
        ...filters,
        limit: PAGE_SIZE,
        offset,
      })

      setLiveEvents(response.audit_events)
      setLiveTotal(response.total)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load audit events.',
      )
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [isDemo, filters, offset])

  useEffect(() => {
    void loadEvents()
  }, [loadEvents])

  const demoResult = isDemo
    ? filterDemoAuditEvents(dataset.auditEvents, {
        ...filters,
        limit: PAGE_SIZE,
        offset,
      })
    : null

  const events = demoResult ? demoResult.events : liveEvents
  const total = demoResult ? demoResult.total : liveTotal

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const nextFilters: AuditFilters = {
      eventType: draft.eventType.trim() || undefined,
      resourceType: draft.resourceType.trim() || undefined,
      actorId: draft.actorId.trim() || undefined,
      from: getDateFilter(draft.from),
      to: getDateFilter(draft.to),
    }

    setOffset(0)
    setExpandedId(null)
    setFilters(nextFilters)
  }

  function clearFilters() {
    setDraft(initialFilters)
    setFilters({})
    setOffset(0)
    setExpandedId(null)
  }

  function refreshEvents() {
    setRefreshing(true)
    void loadEvents()
  }

  const activeFilterCount = Object.values(filters).filter(Boolean).length

  const pageNumber = Math.floor(offset / PAGE_SIZE) + 1
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const firstRecord = total === 0 ? 0 : offset + 1
  const lastRecord = Math.min(offset + events.length, total)

  return (
    <section className="audit-page">
      {/* Page header */}
      <header className="audit-header">
        <div>
          <div className="audit-eyebrow">
            <Activity size={14} />
            SECURITY / ACCOUNTABILITY
          </div>

          <h1>
            Audit trail<span>.</span>
          </h1>

          <p>
            A chronological record of security and account activity
            across your CreatorXDR workspace.
          </p>
        </div>

        <button
          type="button"
          className="audit-refresh-button"
          onClick={refreshEvents}
          disabled={loading}
        >
          <RefreshCw
            size={15}
            className={refreshing ? 'audit-spinning' : ''}
          />
          Refresh
        </button>
      </header>

      {/* Summary cards */}
      <div className="audit-summary">
        <div className="audit-summary-card">
          <span className="audit-summary-icon">
            <Activity size={18} />
          </span>

          <div>
            <span className="audit-summary-label">
              Total events
            </span>
            <strong>{total.toLocaleString()}</strong>
          </div>
        </div>

        <div className="audit-summary-card">
          <span className="audit-summary-icon">
            <ShieldCheck size={18} />
          </span>

          <div>
            <span className="audit-summary-label">
              Events on this page
            </span>
            <strong>{events.length}</strong>
          </div>
        </div>

        <div className="audit-summary-card">
          <span className="audit-summary-icon">
            <Filter size={18} />
          </span>

          <div>
            <span className="audit-summary-label">
              Active filters
            </span>
            <strong>{activeFilterCount}</strong>
          </div>
        </div>
      </div>

      {/* Event history panel */}
      <div className="audit-panel">
        <div className="audit-panel-heading">
          <div>
            <h2>Event history</h2>
            <p>
              Review recorded actions and their integrity metadata.
            </p>
          </div>

          <span className="audit-live-label">
            <span />
            {isDemo ? 'Demo session (simulated)' : 'API connected'}
          </span>
        </div>

        {/* Filters */}
        <form
          className="audit-filters"
          onSubmit={applyFilters}
        >
          <div className="audit-filter-field">
            <label htmlFor="audit-event-type">
              Event type
            </label>

            <input
              id="audit-event-type"
              value={draft.eventType}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  eventType: event.target.value,
                })
              }
              placeholder="e.g. THREAT_ANALYSIS_RUN"
            />
          </div>

          <div className="audit-filter-field">
            <label htmlFor="audit-resource-type">
              Resource type
            </label>

            <input
              id="audit-resource-type"
              value={draft.resourceType}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  resourceType: event.target.value,
                })
              }
              placeholder="e.g. SOCIAL_PROFILE"
            />
          </div>

          <div className="audit-filter-field">
            <label htmlFor="audit-actor-id">
              Actor ID
            </label>

            <input
              id="audit-actor-id"
              value={draft.actorId}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  actorId: event.target.value,
                })
              }
              placeholder="Filter by actor"
            />
          </div>

          <div className="audit-filter-field">
            <label htmlFor="audit-from">
              <CalendarDays size={13} />
              From
            </label>

            <input
              id="audit-from"
              type="datetime-local"
              value={draft.from}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  from: event.target.value,
                })
              }
            />
          </div>

          <div className="audit-filter-field">
            <label htmlFor="audit-to">
              <CalendarDays size={13} />
              To
            </label>

            <input
              id="audit-to"
              type="datetime-local"
              value={draft.to}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  to: event.target.value,
                })
              }
            />
          </div>

          <div className="audit-filter-actions">
            <button
              type="submit"
              className="audit-apply-button"
            >
              <Filter size={14} />
              Apply filters
            </button>

            <button
              type="button"
              className="audit-clear-button"
              onClick={clearFilters}
              disabled={activeFilterCount === 0}
            >
              <X size={14} />
              Clear
            </button>
          </div>
        </form>

        {/* Error state */}
        {error && (
          <div className="audit-error" role="alert">
            <strong>Unable to load audit events</strong>
            <span>{error}</span>

            <button
              type="button"
              onClick={refreshEvents}
            >
              Try again
            </button>
          </div>
        )}

        {/* Loading state */}
        {!error && loading && (
          <div className="audit-state">
            <RefreshCw
              size={20}
              className="audit-spinning"
            />
            <span>Loading audit events...</span>
          </div>
        )}

        {/* Empty state */}
        {!error && !loading && events.length === 0 && (
          <div className="audit-state">
            <Activity size={25} />

            <strong>No audit events found</strong>

            <span>
              No records match the current filters.
            </span>
          </div>
        )}

        {/* Events table */}
        {!error && !loading && events.length > 0 && (
          <>
            <div className="audit-table-wrap">
              <table className="audit-table">
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Actor</th>
                    <th>Resource</th>
                    <th>Timestamp</th>
                    <th>Integrity</th>
                    <th aria-label="Details" />
                  </tr>
                </thead>

                <tbody>
                  {events.map((event) => {
                    const isExpanded = expandedId === event.id

                    return (
                      <Fragment key={event.id}>
                        <tr className="audit-event-row">
                          <td>
                            <div className="audit-event-name">
                              {formatEventName(event.event_type)}
                            </div>

                            <span className="audit-event-id">
                              #{event.id}
                            </span>
                          </td>

                          <td>
                            {event.actor_role === 'SYSTEM' ? (
                              <>
                                <span className="audit-actor-badge audit-actor-system">
                                  System
                                </span>
                                <span className="audit-secondary">
                                  Automated job
                                </span>
                              </>
                            ) : event.actor_role === 'ANONYMOUS' ? (
                              <>
                                <span className="audit-actor-badge audit-actor-anonymous">
                                  Anonymous
                                </span>
                                <span className="audit-secondary">
                                  Unauthenticated
                                </span>
                              </>
                            ) : (
                              <>
                                <span className="audit-role">
                                  {event.actor_role || 'Unknown'}
                                </span>

                                <span className="audit-secondary">
                                  {event.actor_id || 'System'}
                                </span>
                              </>
                            )}
                          </td>

                          <td>
                            <span className="audit-resource">
                              {formatResource(event.resource_type)}
                            </span>

                            <span className="audit-secondary">
                              {event.resource_id || 'No resource ID'}
                            </span>
                          </td>

                          <td>
                            <span className="audit-timestamp">
                              <Clock3 size={13} />
                              {formatDate(event.created_at)}
                            </span>
                          </td>

                          <td>
                            {isDemo || event.hash_version === 'simulated-demo' ? (
                              <span className="demo-tag">Simulated</span>
                            ) : event.event_hash ? (
                              <span className="audit-hash-status">
                                <ShieldCheck size={14} />
                                Hashed
                              </span>
                            ) : (
                              <span className="audit-no-hash">
                                No hash
                              </span>
                            )}

                            <span className="audit-secondary">
                              {isDemo || event.hash_version === 'simulated-demo'
                                ? 'Not anchored (demo)'
                                : event.hash_version || 'Legacy / unavailable'}
                            </span>
                          </td>

                          <td>
                            <button
                              type="button"
                              className="audit-expand-button"
                              aria-label={
                                isExpanded
                                  ? 'Hide event details'
                                  : 'Show event details'
                              }
                              aria-expanded={isExpanded}
                              onClick={() =>
                                setExpandedId(
                                  isExpanded ? null : event.id,
                                )
                              }
                            >
                              <ChevronDown
                                size={17}
                                className={
                                  isExpanded
                                    ? 'audit-chevron-open'
                                    : ''
                                }
                              />
                            </button>
                          </td>
                        </tr>

                        {/* Expanded event details */}
                        {isExpanded && (
                          <tr className="audit-detail-row">
                            <td colSpan={6}>
                              <div className="audit-detail-content">
                                <div>
                                  <span>Event ID</span>
                                  <code>{event.id}</code>
                                </div>

                                <div>
                                  <span>Actor ID</span>
                                  <code>
                                    {event.actor_id || 'Unavailable'}
                                  </code>
                                </div>

                                <div>
                                  <span>Admin ID</span>
                                  <code>
                                    {event.admin_id || 'Not applicable'}
                                  </code>
                                </div>

                                <div>
                                  <span>Submission ID</span>
                                  <code>
                                    {event.submission_id || 'Not applicable'}
                                  </code>
                                </div>

                                <div>
                                  <span>Hash version</span>
                                  <code>
                                    {event.hash_version || 'Unavailable'}
                                  </code>
                                </div>

                                <div className="audit-full-hash">
                                  <span>Event hash</span>
                                  <code>
                                    {event.event_hash ||
                                      'No event hash recorded'}
                                  </code>
                                </div>

                                <div className="audit-metadata">
                                  <span>Event metadata</span>

                                  <pre>
                                    {JSON.stringify(
                                      event.metadata ?? {},
                                      null,
                                      2,
                                    )}
                                  </pre>
                                </div>

                                <p className="audit-integrity-note">
                                  Hash presence indicates that a hash is
                                  recorded. It does not independently confirm
                                  blockchain anchoring or successful integrity
                                  verification.
                                </p>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="audit-pagination">
              <span>
                Showing {firstRecord}-{lastRecord} of {total} events
              </span>

              <div>
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={offset === 0}
                  onClick={() => {
                    setOffset(Math.max(0, offset - PAGE_SIZE))
                    setExpandedId(null)
                  }}
                >
                  <ChevronLeft size={17} />
                </button>

                <span>
                  Page {pageNumber} of {totalPages}
                </span>

                <button
                  type="button"
                  aria-label="Next page"
                  disabled={offset + PAGE_SIZE >= total}
                  onClick={() => {
                    setOffset(offset + PAGE_SIZE)
                    setExpandedId(null)
                  }}
                >
                  <ChevronRight size={17} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

export default AuditTrailPage
