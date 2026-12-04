
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Download,
  FileText,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react'

import {
  getReferenceProfiles,
  getThreatDetections,
} from '../services/threatApi'

import type {
  InvestigationStatus,
  RiskLevel,
  SocialProfile,
  ThreatDetection,
} from '../services/threatApi'

import { useDataMode } from '../context/DataModeContext'
import { mapDemoDetection, mapDemoProfile } from '../demo/demoMappers'
import './SecurityReports.css'

type DateRange = 'ALL' | '7D' | '30D' | '90D'

const RISK_LEVELS: RiskLevel[] = [
  'CRITICAL',
  'HIGH',
  'MEDIUM',
  'LOW',
]

const STATUSES: InvestigationStatus[] = [
  'NEW',
  'REVIEWING',
  'CONFIRMED',
  'SAFE',
  'DISMISSED',
]

function formatDate(value: string): string {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return 'Unavailable'

  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function label(value: string): string {
  return value.charAt(0) + value.slice(1).toLowerCase()
}

function escapeCsv(value: unknown): string {
  const text = String(value ?? '')
  return `"${text.replace(/"/g, '""')}"`
}

function downloadCsv(detections: ThreatDetection[]) {
  const headers = [
    'Detection ID',
    'Reference Username',
    'Candidate Username',
    'Risk Score',
    'Risk Level',
    'Investigation Status',
    'Created At',
    'Evidence',
  ]

  const rows = detections.map((detection) => [
    detection.id,
    detection.reference_username ??
      detection.reference_profile?.username ??
      '',
    detection.candidate_username ??
      detection.candidate_profile?.username ??
      '',
    detection.risk_score,
    detection.risk_level,
    detection.investigation_status,
    detection.created_at,
    detection.evidence.join('; '),
  ])

  const csv = [
    headers.map(escapeCsv).join(','),
    ...rows.map((row) => row.map(escapeCsv).join(',')),
  ].join('\r\n')

  const blob = new Blob(['\uFEFF', csv], {
    type: 'text/csv;charset=utf-8;',
  })

  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')

  anchor.href = url
  anchor.download = `creatorxdr-security-report-${new Date()
    .toISOString()
    .slice(0, 10)}.csv`

  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()

  URL.revokeObjectURL(url)
}

function SecurityReportsPage() {
  const { isDemo, dataset } = useDataMode()
  const [liveProfiles, setLiveProfiles] = useState<SocialProfile[]>([])
  const [liveDetections, setLiveDetections] = useState<ThreatDetection[]>([])
  const [dateRange, setDateRange] = useState<DateRange>('ALL')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const profiles = useMemo(
    () =>
      isDemo
        ? dataset.threats.profiles.map(mapDemoProfile)
        : liveProfiles,
    [isDemo, dataset.threats.profiles, liveProfiles],
  )

  const detections = useMemo(
    () =>
      isDemo
        ? dataset.threats.detections.map((d) =>
            mapDemoDetection(d, dataset.threats.profiles),
          )
        : liveDetections,
    [isDemo, dataset.threats.detections, dataset.threats.profiles, liveDetections],
  )

  const loadReportData = useCallback(async () => {
    if (isDemo) {
      setLoading(false)
      setError(null)
      return
    }

    setLoading(true)
    setError(null)

    try {
      const [profileData, detectionData] = await Promise.all([
        getReferenceProfiles(),
        getThreatDetections(),
      ])

      setLiveProfiles(profileData)
      setLiveDetections(detectionData.detections)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load security report data.',
      )
    } finally {
      setLoading(false)
    }
  }, [isDemo])

  useEffect(() => {
    void loadReportData()
  }, [loadReportData])

  const filteredDetections = useMemo(() => {
    if (dateRange === 'ALL') return detections

    const days = Number(dateRange.replace('D', ''))
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000

    return detections.filter((detection) => {
      const timestamp = new Date(detection.created_at).getTime()

      return Number.isFinite(timestamp) && timestamp >= cutoff
    })
  }, [detections, dateRange])

  const metrics = useMemo(() => {
    const critical = filteredDetections.filter(
      (item) => item.risk_level === 'CRITICAL',
    ).length

    const high = filteredDetections.filter(
      (item) => item.risk_level === 'HIGH',
    ).length

    const unresolved = filteredDetections.filter(
      (item) =>
        !['SAFE', 'DISMISSED'].includes(item.investigation_status),
    ).length

    const averageRisk = filteredDetections.length
      ? Math.round(
          filteredDetections.reduce(
            (sum, item) => sum + item.risk_score,
            0,
          ) / filteredDetections.length,
        )
      : 0

    return {
      total: filteredDetections.length,
      critical,
      high,
      unresolved,
      averageRisk,
    }
  }, [filteredDetections])

  const riskCounts = useMemo(() => {
    return RISK_LEVELS.map((level) => ({
      level,
      count: filteredDetections.filter(
        (item) => item.risk_level === level,
      ).length,
    }))
  }, [filteredDetections])

  const statusCounts = useMemo(() => {
    return STATUSES.map((status) => ({
      status,
      count: filteredDetections.filter(
        (item) => item.investigation_status === status,
      ).length,
    }))
  }, [filteredDetections])

  const recentDetections = useMemo(() => {
    return [...filteredDetections]
      .sort(
        (a, b) =>
          new Date(b.created_at).getTime() -
          new Date(a.created_at).getTime(),
      )
      .slice(0, 10)
  }, [filteredDetections])

  function exportReport() {
    downloadCsv(filteredDetections)
  }

  if (loading) {
    return (
      <section className="reports-page">
        <div className="reports-state">
          <RefreshCw className="reports-spin" size={22} />
          <span>Preparing your security report...</span>
        </div>
      </section>
    )
  }

  if (error) {
    return (
      <section className="reports-page">
        <div className="reports-error">
          <AlertTriangle size={24} />
          <h2>Unable to generate report</h2>
          <p>{error}</p>
          <button onClick={() => void loadReportData()}>
            Try again
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="reports-page">
      <header className="reports-header">
        <div>
          <div className="reports-eyebrow">
            <FileText size={14} />
            SECURITY / ANALYTICS
          </div>

          <h1>
            Security reports<span>.</span>
          </h1>

          <p>
            An overview of detected threats, profile exposure,
            and investigation activity.
          </p>
        </div>

        <div className="reports-header-actions">
          {isDemo && <span className="demo-tag">Simulated</span>}
          <button
            className="reports-refresh"
            onClick={() => void loadReportData()}
          >
            <RefreshCw size={15} />
            Refresh
          </button>

          <button
            className="reports-export"
            onClick={exportReport}
            disabled={filteredDetections.length === 0}
          >
            <Download size={15} />
            Export CSV
          </button>
        </div>
      </header>

      <div className="reports-toolbar">
        <span>
          <CalendarDays size={15} />
          Reporting period
        </span>

        <select
          value={dateRange}
          onChange={(event) =>
            setDateRange(event.target.value as DateRange)
          }
        >
          <option value="ALL">All available time</option>
          <option value="7D">Last 7 days</option>
          <option value="30D">Last 30 days</option>
          <option value="90D">Last 90 days</option>
        </select>
      </div>

      <div className="reports-metrics">
        <article className="reports-metric">
          <span className="reports-metric-icon">
            <BarChart3 size={19} />
          </span>
          <span className="reports-metric-label">
            Total detections
          </span>
          <strong>{metrics.total}</strong>
          <small>Within selected period</small>
        </article>

        <article className="reports-metric">
          <span className="reports-metric-icon">
            <ShieldAlert size={19} />
          </span>
          <span className="reports-metric-label">
            Critical threats
          </span>
          <strong>{metrics.critical}</strong>
          <small>Critical risk classification</small>
        </article>

        <article className="reports-metric">
          <span className="reports-metric-icon">
            <AlertTriangle size={19} />
          </span>
          <span className="reports-metric-label">
            High-risk threats
          </span>
          <strong>{metrics.high}</strong>
          <small>High risk classification</small>
        </article>

        <article className="reports-metric">
          <span className="reports-metric-icon">
            <Users size={19} />
          </span>
          <span className="reports-metric-label">
            Registered profiles
          </span>
          <strong>{profiles.length}</strong>
          <small>Available reference profiles</small>
        </article>

        <article className="reports-metric">
          <span className="reports-metric-icon">
            <ShieldCheck size={19} />
          </span>
          <span className="reports-metric-label">
            Unresolved detections
          </span>
          <strong>{metrics.unresolved}</strong>
          <small>Excludes safe and dismissed</small>
        </article>

        <article className="reports-metric">
          <span className="reports-metric-icon">
            <ActivityIcon />
          </span>
          <span className="reports-metric-label">
            Average risk score
          </span>
          <strong>{metrics.averageRisk}/100</strong>
          <small>Average detection score</small>
        </article>
      </div>

      <div className="reports-analysis-grid">
        <article className="reports-panel">
          <div className="reports-panel-heading">
            <div>
              <h2>Risk distribution</h2>
              <p>Detection count by assigned risk level.</p>
            </div>
          </div>

          <div className="reports-bars">
            {riskCounts.map(({ level, count }) => {
              const percentage = metrics.total
                ? (count / metrics.total) * 100
                : 0

              return (
                <div className="reports-bar-row" key={level}>
                  <div className="reports-bar-label">
                    <span className={`reports-dot risk-${level.toLowerCase()}`} />
                    <span>{level}</span>
                    <strong>{count}</strong>
                  </div>

                  <div className="reports-bar-track">
                    <div
                      className={`reports-bar-fill risk-${level.toLowerCase()}`}
                      style={{ width: `${percentage}%` }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </article>

        <article className="reports-panel">
          <div className="reports-panel-heading">
            <div>
              <h2>Investigation status</h2>
              <p>Current workflow state of detections.</p>
            </div>
          </div>

          <div className="reports-status-list">
            {statusCounts.map(({ status, count }) => (
              <div className="reports-status-row" key={status}>
                <span>{label(status)}</span>
                <strong>{count}</strong>
              </div>
            ))}
          </div>
        </article>
      </div>

      <article className="reports-panel reports-recent-panel">
        <div className="reports-panel-heading">
          <div>
            <h2>Recent detections</h2>
            <p>Latest detected profiles in the selected period.</p>
          </div>

          <span className="reports-count">
            {recentDetections.length} records
          </span>
        </div>

        {recentDetections.length === 0 ? (
          <div className="reports-empty">
            <CheckCircle2 size={23} />
            <strong>No detections in this period</strong>
            <span>
              Try selecting a wider reporting period.
            </span>
          </div>
        ) : (
          <div className="reports-table-wrap">
            <table className="reports-table">
              <thead>
                <tr>
                  <th>Candidate profile</th>
                  <th>Reference profile</th>
                  <th>Risk score</th>
                  <th>Risk level</th>
                  <th>Investigation</th>
                  <th>Detected at</th>
                </tr>
              </thead>

              <tbody>
                {recentDetections.map((detection) => (
                  <tr key={detection.id}>
                    <td>
                      {detection.candidate_username ??
                        detection.candidate_profile?.username ??
                        'Unavailable'}
                    </td>

                    <td>
                      {detection.reference_username ??
                        detection.reference_profile?.username ??
                        'Unavailable'}
                    </td>

                    <td>
                      <strong>{detection.risk_score}/100</strong>
                    </td>

                    <td>
                      <span
                        className={`reports-risk-pill risk-${detection.risk_level.toLowerCase()}`}
                      >
                        {detection.risk_level}
                      </span>
                    </td>

                    <td>{label(detection.investigation_status)}</td>
                    <td>{formatDate(detection.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </article>

      {isDemo && (
        <div className="reports-analysis-grid" style={{ marginTop: '18px' }}>
          <article className="reports-panel">
            <div className="reports-panel-heading">
              <div>
                <h2>Top detection signals</h2>
                <p>Most frequent signals across simulated detections.</p>
              </div>
              <span className="demo-tag">Simulated</span>
            </div>

            <div className="reports-status-list">
              {[
                'Username lexical similarity',
                'Display name overlap',
                'Bio & external link phrasing',
                'Profile avatar perceptual hash',
              ].map((signal, idx) => (
                <div className="reports-status-row" key={signal}>
                  <span>{signal}</span>
                  <span className="reports-count">{Math.max(1, filteredDetections.length - idx)}</span>
                </div>
              ))}
            </div>
          </article>

          <article className="reports-panel">
            <div className="reports-panel-heading">
              <div>
                <h2>Recommendations</h2>
                <p>Suggested next actions for this simulated report.</p>
              </div>
              <span className="demo-tag">Simulated</span>
            </div>

            <div className="reports-status-list">
              {dataset.reports.recommendations.map((rec) => (
                <div
                  className="reports-status-row"
                  key={rec}
                  style={{ height: 'auto', padding: '10px 0' }}
                >
                  <span>{rec}</span>
                </div>
              ))}
            </div>
          </article>
        </div>
      )}

      <footer className="reports-footer">
        Report generated from CreatorXDR threat detection records.
        Risk scores are heuristic indicators, not proof of identity theft.
      </footer>
    </section>
  )
}

function ActivityIcon() {
  return <BarChart3 size={19} />
}

export default SecurityReportsPage
