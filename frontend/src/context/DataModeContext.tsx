import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ReactNode } from 'react'

import { useAuth } from './AuthContext'
import {
  buildDemoDataset,
  DEMO_PROVIDERS,
  type DemoAuditEntry,
  type DemoConnectedAccountState,
  type DemoDataset,
  type DemoDensity,
  type DemoNotificationPrefs,
  type DemoProviderId,
  type DemoSession,
} from '../demo/demoDataset'
import type {
  CandidateAnalysisInput,
  InvestigationStatus,
  ProfileInput,
} from '../services/threatApi'
import type { AdminDecisionPayload } from '../services/adminVerificationApi'
import type { UrlScanResult } from '../services/urlScanApi'
import { analyzeDemoUrl } from '../demo/urlScannerDemo'

export type DataMode = 'live' | 'demo'

const DATA_MODE_STORAGE_KEY = 'creatorxdr_data_mode'
const DEMO_STATE_STORAGE_KEY = 'creatorxdr_demo_dataset'

export type DemoToast = {
  id: number
  message: string
}

function readDataMode(): DataMode {
  try {
    const saved = window.sessionStorage.getItem(DATA_MODE_STORAGE_KEY)
    if (saved === 'demo') return 'demo'
    if (saved === 'live') return 'live'
  } catch {
    // Ignore storage errors in restricted contexts.
  }
  return 'live'
}

function readPersistedDataset(): DemoDataset {
  const fallback = buildDemoDataset()
  try {
    const raw = window.sessionStorage.getItem(DEMO_STATE_STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<DemoDataset>
    return {
      ...fallback,
      ...parsed,
      overview: {
        ...fallback.overview,
        ...(parsed.overview ?? {}),
      },
      connectedAccounts: {
        ...fallback.connectedAccounts,
        ...(parsed.connectedAccounts ?? {}),
      },
      settings: {
        ...fallback.settings,
        ...(parsed.settings ?? {}),
        notificationPrefs: {
          ...fallback.settings.notificationPrefs,
          ...(parsed.settings?.notificationPrefs ?? {}),
        },
        sessions:
          Array.isArray(parsed.settings?.sessions) &&
          parsed.settings.sessions.length > 0
            ? parsed.settings.sessions
            : fallback.settings.sessions,
      },
      threats: {
        profiles: Array.isArray(parsed.threats?.profiles)
          ? parsed.threats.profiles
          : fallback.threats.profiles,
        detections: Array.isArray(parsed.threats?.detections)
          ? parsed.threats.detections
          : fallback.threats.detections,
      },
      reports: {
        recommendations: Array.isArray(parsed.reports?.recommendations)
          ? parsed.reports.recommendations
          : fallback.reports.recommendations,
      },
      auditEvents: Array.isArray(parsed.auditEvents)
        ? parsed.auditEvents
        : fallback.auditEvents,
      urlScans: Array.isArray(parsed.urlScans)
        ? parsed.urlScans
        : fallback.urlScans,
      identitySubmissions: Array.isArray(parsed.identitySubmissions)
        ? parsed.identitySubmissions
        : fallback.identitySubmissions,
      adminVerification: {
        submissions: Array.isArray(parsed.adminVerification?.submissions)
          ? parsed.adminVerification.submissions
          : fallback.adminVerification.submissions,
      },
      adminBlockchain: {
        ...fallback.adminBlockchain,
        ...(parsed.adminBlockchain ?? {}),
        batches: Array.isArray(parsed.adminBlockchain?.batches)
          ? parsed.adminBlockchain.batches
          : fallback.adminBlockchain.batches,
      },
    }
  } catch {
    return fallback
  }
}

function createAuditEntry(
  eventType: string,
  resourceType: string,
  resourceId: string | null,
  metadata: Record<string, string | number | boolean | null>,
): DemoAuditEntry {
  return {
    id: `demo-audit-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    actorId: 'demo-creator',
    actorRole: 'CREATOR',
    eventType,
    resourceType,
    resourceId,
    metadata: { ...metadata, source: 'DEMO' },
    createdAt: new Date().toISOString(),
  }
}

type DataModeContextValue = {
  mode: DataMode
  isDemo: boolean
  setMode: (nextMode: DataMode) => void
  dataset: DemoDataset
  connectedAccounts: Record<DemoProviderId, DemoConnectedAccountState>
  connectProvider: (providerId: DemoProviderId) => void
  syncProvider: (providerId: DemoProviderId) => void
  disconnectProvider: (providerId: DemoProviderId) => void
  density: DemoDensity
  setDensity: (density: DemoDensity) => void
  demoFullName: string | null
  setDemoFullName: (name: string | null) => void
  notificationPrefs: DemoNotificationPrefs
  setNotificationPref: (
    key: keyof DemoNotificationPrefs,
    value: boolean,
  ) => void
  sessions: DemoSession[]
  signOutOtherSessions: () => void
  createDemoReferenceProfile: (input: ProfileInput) => void
  analyzeDemoCandidate: (input: CandidateAnalysisInput) => string
  updateDemoThreatStatus: (
    detectionId: string,
    status: InvestigationStatus,
  ) => void
  submitDemoIdentitySample: (
    documentType: string,
    issuingCountry: string,
  ) => void
  scanDemoUrl: (rawUrl: string) => UrlScanResult
  reviewDemoAdminSubmission: (
    submissionId: string,
    payload: AdminDecisionPayload,
  ) => void
  resetDemoSession: () => void
  toasts: DemoToast[]
  showToast: (message: string) => void
  dismissToast: (id: number) => void
}

const DataModeContext = createContext<DataModeContextValue | undefined>(
  undefined,
)

export function DataModeProvider({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const [mode, setModeState] = useState<DataMode>(readDataMode)
  const [dataset, setDataset] = useState<DemoDataset>(readPersistedDataset)
  const [toasts, setToasts] = useState<DemoToast[]>([])
  const hadUserRef = useRef(false)

  const persistDataset = useCallback((next: DemoDataset) => {
    try {
      window.sessionStorage.setItem(
        DEMO_STATE_STORAGE_KEY,
        JSON.stringify(next),
      )
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  }, [])

  const updateDataset = useCallback(
    (updater: (prev: DemoDataset) => DemoDataset) => {
      setDataset((prev) => {
        const next = updater(prev)
        persistDataset(next)
        return next
      })
    },
    [persistDataset],
  )

  const clearDemoStorage = useCallback(() => {
    try {
      window.sessionStorage.removeItem(DATA_MODE_STORAGE_KEY)
      window.sessionStorage.removeItem(DEMO_STATE_STORAGE_KEY)
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  }, [])

  // Clear demo sessionStorage and revert to Live when user logs out.
  useEffect(() => {
    if (loading) return
    if (user) {
      hadUserRef.current = true
      return
    }
    if (hadUserRef.current) {
      hadUserRef.current = false
      clearDemoStorage()
      setModeState('live')
      setDataset(buildDemoDataset())
    }
  }, [user, loading, clearDemoStorage])

  useEffect(() => {
    const activeDensity = mode === 'demo' ? dataset.settings.density : 'comfortable'
    document.documentElement.setAttribute('data-density', activeDensity)
  }, [mode, dataset.settings.density])

  const showToast = useCallback((message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000)
    setToasts((prev) => [...prev, { id, message }])
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id))
    }, 3200)
  }, [])

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const setMode = useCallback(
    (nextMode: DataMode) => {
      setModeState((prev) => {
        if (prev === nextMode) return prev
        try {
          window.sessionStorage.setItem(DATA_MODE_STORAGE_KEY, nextMode)
        } catch {
          // Ignore storage errors in restricted contexts.
        }
        showToast(
          nextMode === 'demo'
            ? 'Switched to Demo mode (simulated session).'
            : 'Switched to Live mode.',
        )
        return nextMode
      })
    },
    [showToast],
  )

  const connectProvider = useCallback(
    (providerId: DemoProviderId) => {
      const fixture = DEMO_PROVIDERS.find((p) => p.id === providerId)
      if (!fixture) return
      const nowIso = new Date().toISOString()
      updateDataset((prev) => ({
        ...prev,
        connectedAccounts: {
          ...prev.connectedAccounts,
          [providerId]: {
            connected: true,
            handle: fixture.demoHandle,
            followers: fixture.followers,
            postsScanned: fixture.postsScanned,
            lastSynced: nowIso,
            permissions: fixture.permissions,
          },
        },
        auditEvents: [
          createAuditEntry('ACCOUNT_CONNECTED', 'SOCIAL_PROFILE', providerId, {
            platform: fixture.name.toUpperCase(),
            outcome: 'SUCCESS',
          }),
          ...prev.auditEvents,
        ],
      }))
    },
    [updateDataset],
  )

  const syncProvider = useCallback(
    (providerId: DemoProviderId) => {
      const nowIso = new Date().toISOString()
      updateDataset((prev) => ({
        ...prev,
        connectedAccounts: {
          ...prev.connectedAccounts,
          [providerId]: {
            ...prev.connectedAccounts[providerId],
            lastSynced: nowIso,
          },
        },
      }))
    },
    [updateDataset],
  )

  const disconnectProvider = useCallback(
    (providerId: DemoProviderId) => {
      const fixture = DEMO_PROVIDERS.find((p) => p.id === providerId)
      updateDataset((prev) => ({
        ...prev,
        connectedAccounts: {
          ...prev.connectedAccounts,
          [providerId]: {
            ...prev.connectedAccounts[providerId],
            connected: false,
            lastSynced: null,
          },
        },
        auditEvents: [
          createAuditEntry(
            'ACCOUNT_DISCONNECTED',
            'SOCIAL_PROFILE',
            providerId,
            {
              platform: fixture ? fixture.name.toUpperCase() : providerId,
              outcome: 'SUCCESS',
            },
          ),
          ...prev.auditEvents,
        ],
      }))
    },
    [updateDataset],
  )

  const setDensity = useCallback(
    (density: DemoDensity) => {
      updateDataset((prev) => ({
        ...prev,
        settings: { ...prev.settings, density },
      }))
    },
    [updateDataset],
  )

  const setDemoFullName = useCallback(
    (name: string | null) => {
      updateDataset((prev) => ({
        ...prev,
        settings: { ...prev.settings, demoFullName: name },
      }))
    },
    [updateDataset],
  )

  const setNotificationPref = useCallback(
    (key: keyof DemoNotificationPrefs, value: boolean) => {
      updateDataset((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          notificationPrefs: {
            ...prev.settings.notificationPrefs,
            [key]: value,
          },
        },
      }))
    },
    [updateDataset],
  )

  const signOutOtherSessions = useCallback(() => {
    updateDataset((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        sessions: prev.settings.sessions.filter((session) => session.isCurrent),
      },
    }))
  }, [updateDataset])

  const createDemoReferenceProfile = useCallback(
    (input: ProfileInput) => {
      const id = `demo-ref-${Date.now()}`
      const nowIso = new Date().toISOString()
      const cleanUsername = input.username.trim().replace(/^@/, '')
      updateDataset((prev) => ({
        ...prev,
        threats: {
          ...prev.threats,
          profiles: [
            {
              id,
              platform: input.platform,
              username: cleanUsername,
              displayName: input.display_name?.trim() || cleanUsername,
              bio: input.bio?.trim() || '',
              hasProfileImage: false,
              source: 'MANUAL',
              createdAt: nowIso,
            },
            ...prev.threats.profiles,
          ],
        },
        auditEvents: [
          createAuditEntry('REFERENCE_PROFILE_CREATED', 'SOCIAL_PROFILE', id, {
            platform: input.platform,
          }),
          ...prev.auditEvents,
        ],
      }))
    },
    [updateDataset],
  )

  const analyzeDemoCandidate = useCallback(
    (input: CandidateAnalysisInput): string => {
      const detId = `demo-det-${Date.now()}`
      const monId = `demo-mon-${Date.now()}`
      const nowIso = new Date().toISOString()
      const candidateUsername = input.candidate_profile.username
        .trim()
        .replace(/^@/, '')

      updateDataset((prev) => {
        const ref = prev.threats.profiles.find(
          (p) => p.id === input.reference_profile_id,
        )
        const refName = ref?.username ?? 'creator_demo'
        const sameChars = candidateUsername
          .toLowerCase()
          .includes(refName.slice(0, 4).toLowerCase())
        const score = sameChars ? 82 : 44
        const riskLevel = sameChars ? 'HIGH' : 'MEDIUM'

        return {
          ...prev,
          threats: {
            ...prev.threats,
            detections: [
              {
                id: detId,
                referenceProfileId: input.reference_profile_id,
                monitoredProfileId: monId,
                riskScore: score,
                riskLevel,
                featureScores: {
                  username_similarity: sameChars ? 0.88 : 0.49,
                  display_name_similarity: input.candidate_profile.display_name
                    ? 0.76
                    : 0.41,
                  bio_similarity: input.candidate_profile.bio ? 0.68 : 0.3,
                  image_similarity: null,
                },
                evidence: [
                  `Simulated comparison of @${candidateUsername} against @${refName}.`,
                  'Generated locally in demo mode without calling the backend.',
                ],
                availableSignals: [
                  'username_similarity',
                  'display_name_similarity',
                  'bio_similarity',
                ],
                missingSignals: ['image_similarity'],
                scoringNote: 'Simulated candidate analysis in demo session.',
                status: 'NEW',
                createdAt: nowIso,
                candidate: {
                  id: monId,
                  platform: input.candidate_profile.platform,
                  username: candidateUsername,
                  displayName:
                    input.candidate_profile.display_name?.trim() ||
                    candidateUsername,
                  bio: input.candidate_profile.bio?.trim() || '',
                  hasProfileImage: false,
                  source: 'DEMO',
                  createdAt: nowIso,
                },
                referenceUsername: refName,
              },
              ...prev.threats.detections,
            ],
          },
          auditEvents: [
            createAuditEntry('THREAT_ANALYSIS_RUN', 'THREAT_DETECTION', detId, {
              platform: input.candidate_profile.platform,
              risk_level: riskLevel,
            }),
            ...prev.auditEvents,
          ],
        }
      })

      return detId
    },
    [updateDataset],
  )

  const updateDemoThreatStatus = useCallback(
    (detectionId: string, status: InvestigationStatus) => {
      updateDataset((prev) => ({
        ...prev,
        threats: {
          ...prev.threats,
          detections: prev.threats.detections.map((det) =>
            det.id === detectionId ? { ...det, status } : det,
          ),
        },
        auditEvents: [
          createAuditEntry(
            'THREAT_STATUS_UPDATED',
            'THREAT_DETECTION',
            detectionId,
            {
              investigation_status: status,
            },
          ),
          ...prev.auditEvents,
        ],
      }))
    },
    [updateDataset],
  )

  const submitDemoIdentitySample = useCallback(
    (documentType: string, issuingCountry: string) => {
      const id = `demo-sub-${Date.now()}`
      const nowIso = new Date().toISOString()
      updateDataset((prev) => ({
        ...prev,
        identitySubmissions: [
          {
            id,
            documentType,
            issuingCountry,
            status: 'PENDING_REVIEW',
            ocrStatus: 'COMPLETED',
            ocrConfidence: 0.96,
            submittedAt: nowIso,
            reviewedAt: null,
          },
          ...prev.identitySubmissions,
        ],
        auditEvents: [
          createAuditEntry('DOCUMENT_UPLOADED', 'VERIFICATION_SUBMISSION', id, {
            document_type: documentType,
            status: 'PENDING_REVIEW',
          }),
          ...prev.auditEvents,
        ],
      }))
    },
    [updateDataset],
  )

  const scanDemoUrl = useCallback((rawUrl: string): UrlScanResult => {
    const result = analyzeDemoUrl(rawUrl)
    setDataset((prev) => ({
      ...prev,
      urlScans: [result, ...prev.urlScans].slice(0, 50),
    }))
    return result
  }, [])

  const reviewDemoAdminSubmission = useCallback(
    (submissionId: string, payload: AdminDecisionPayload) => {
      const nowIso = new Date().toISOString()
      updateDataset((prev) => ({
        ...prev,
        adminVerification: {
          submissions: prev.adminVerification.submissions.map((item) =>
            item.id === submissionId
              ? {
                  ...item,
                  status: payload.decision,
                  reviews: [
                    {
                      id: `demo-rev-${Date.now()}`,
                      decision: payload.decision,
                      reasonCode: payload.reason_code ?? null,
                      reviewerNotes: payload.reviewer_notes ?? null,
                      reviewerEmail: 'admin.demo@creatorxdr.test',
                      createdAt: nowIso,
                    },
                    ...item.reviews,
                  ],
                }
              : item,
          ),
        },
        auditEvents: [
          createAuditEntry(
            `REVIEW_${payload.decision}`,
            'VERIFICATION_SUBMISSION',
            submissionId,
            {
              decision: payload.decision,
            },
          ),
          ...prev.auditEvents,
        ],
      }))
    },
    [updateDataset],
  )

  const resetDemoSession = useCallback(() => {
    const fresh = buildDemoDataset()
    setDataset(fresh)
    try {
      window.sessionStorage.removeItem(DEMO_STATE_STORAGE_KEY)
    } catch {
      // Ignore storage errors in restricted contexts.
    }
    showToast('Demo session reset to defaults.')
  }, [showToast])

  const value = useMemo(
    () => ({
      mode,
      isDemo: mode === 'demo',
      setMode,
      dataset,
      connectedAccounts: dataset.connectedAccounts,
      connectProvider,
      syncProvider,
      disconnectProvider,
      density: dataset.settings.density,
      setDensity,
      demoFullName: dataset.settings.demoFullName,
      setDemoFullName,
      notificationPrefs: dataset.settings.notificationPrefs,
      setNotificationPref,
      sessions: dataset.settings.sessions,
      signOutOtherSessions,
      createDemoReferenceProfile,
      analyzeDemoCandidate,
      updateDemoThreatStatus,
      submitDemoIdentitySample,
      scanDemoUrl,
      reviewDemoAdminSubmission,
      resetDemoSession,
      toasts,
      showToast,
      dismissToast,
    }),
    [
      mode,
      setMode,
      dataset,
      connectProvider,
      syncProvider,
      disconnectProvider,
      setDensity,
      setDemoFullName,
      setNotificationPref,
      signOutOtherSessions,
      createDemoReferenceProfile,
      analyzeDemoCandidate,
      updateDemoThreatStatus,
      submitDemoIdentitySample,
      scanDemoUrl,
      reviewDemoAdminSubmission,
      resetDemoSession,
      toasts,
      showToast,
      dismissToast,
    ],
  )

  return (
    <DataModeContext.Provider value={value}>
      {children}
    </DataModeContext.Provider>
  )
}

export function useDataMode(): DataModeContextValue {
  const context = useContext(DataModeContext)
  if (!context) {
    throw new Error('useDataMode must be used inside DataModeProvider')
  }
  return context
}
