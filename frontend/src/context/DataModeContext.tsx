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
  createInitialConnectedAccounts,
  createInitialDemoSessions,
  DEMO_PROVIDERS,
  INITIAL_DEMO_NOTIFICATION_PREFS,
  type DemoConnectedAccountState,
  type DemoDensity,
  type DemoNotificationPrefs,
  type DemoProviderId,
  type DemoSession,
} from '../demo/fixtures'

export type DataMode = 'live' | 'demo'

const DATA_MODE_STORAGE_KEY = 'creatorxdr_data_mode'
const DEMO_STATE_STORAGE_KEY = 'creatorxdr_demo_session'

export type DemoToast = {
  id: number
  message: string
}

type PersistedDemoState = {
  connectedAccounts: Record<DemoProviderId, DemoConnectedAccountState>
  density: DemoDensity
  demoFullName: string | null
  notificationPrefs: DemoNotificationPrefs
  sessions: DemoSession[]
}

function createDefaultDemoState(): PersistedDemoState {
  return {
    connectedAccounts: createInitialConnectedAccounts(),
    density: 'comfortable',
    demoFullName: null,
    notificationPrefs: { ...INITIAL_DEMO_NOTIFICATION_PREFS },
    sessions: createInitialDemoSessions(),
  }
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

function readPersistedDemoState(): PersistedDemoState {
  const fallback = createDefaultDemoState()
  try {
    const raw = window.sessionStorage.getItem(DEMO_STATE_STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<PersistedDemoState>
    return {
      connectedAccounts: {
        ...fallback.connectedAccounts,
        ...(parsed.connectedAccounts ?? {}),
      },
      density: parsed.density === 'compact' ? 'compact' : 'comfortable',
      demoFullName:
        typeof parsed.demoFullName === 'string' ? parsed.demoFullName : null,
      notificationPrefs: {
        ...fallback.notificationPrefs,
        ...(parsed.notificationPrefs ?? {}),
      },
      sessions:
        Array.isArray(parsed.sessions) && parsed.sessions.length > 0
          ? parsed.sessions
          : fallback.sessions,
    }
  } catch {
    return fallback
  }
}

type DataModeContextValue = {
  mode: DataMode
  isDemo: boolean
  setMode: (nextMode: DataMode) => void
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
  const [state, setState] = useState<PersistedDemoState>(readPersistedDemoState)
  const [toasts, setToasts] = useState<DemoToast[]>([])
  const hadUserRef = useRef(false)

  const persistState = useCallback((next: PersistedDemoState) => {
    try {
      window.sessionStorage.setItem(
        DEMO_STATE_STORAGE_KEY,
        JSON.stringify(next),
      )
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  }, [])

  const updateState = useCallback(
    (updater: (prev: PersistedDemoState) => PersistedDemoState) => {
      setState((prev) => {
        const next = updater(prev)
        persistState(next)
        return next
      })
    },
    [persistState],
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
      setState(createDefaultDemoState())
    }
  }, [user, loading, clearDemoStorage])

  useEffect(() => {
    const activeDensity = mode === 'demo' ? state.density : 'comfortable'
    document.documentElement.setAttribute('data-density', activeDensity)
  }, [mode, state.density])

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
      updateState((prev) => ({
        ...prev,
        connectedAccounts: {
          ...prev.connectedAccounts,
          [providerId]: {
            connected: true,
            handle: fixture.demoHandle,
            lastSynced: nowIso,
            permissions: fixture.permissions,
          },
        },
      }))
    },
    [updateState],
  )

  const syncProvider = useCallback(
    (providerId: DemoProviderId) => {
      const nowIso = new Date().toISOString()
      updateState((prev) => ({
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
    [updateState],
  )

  const disconnectProvider = useCallback(
    (providerId: DemoProviderId) => {
      updateState((prev) => ({
        ...prev,
        connectedAccounts: {
          ...prev.connectedAccounts,
          [providerId]: {
            ...prev.connectedAccounts[providerId],
            connected: false,
            lastSynced: null,
          },
        },
      }))
    },
    [updateState],
  )

  const setDensity = useCallback(
    (density: DemoDensity) => {
      updateState((prev) => ({ ...prev, density }))
    },
    [updateState],
  )

  const setDemoFullName = useCallback(
    (name: string | null) => {
      updateState((prev) => ({ ...prev, demoFullName: name }))
    },
    [updateState],
  )

  const setNotificationPref = useCallback(
    (key: keyof DemoNotificationPrefs, value: boolean) => {
      updateState((prev) => ({
        ...prev,
        notificationPrefs: {
          ...prev.notificationPrefs,
          [key]: value,
        },
      }))
    },
    [updateState],
  )

  const signOutOtherSessions = useCallback(() => {
    updateState((prev) => ({
      ...prev,
      sessions: prev.sessions.filter((session) => session.isCurrent),
    }))
  }, [updateState])

  const resetDemoSession = useCallback(() => {
    const fresh = createDefaultDemoState()
    setState(fresh)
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
      connectedAccounts: state.connectedAccounts,
      connectProvider,
      syncProvider,
      disconnectProvider,
      density: state.density,
      setDensity,
      demoFullName: state.demoFullName,
      setDemoFullName,
      notificationPrefs: state.notificationPrefs,
      setNotificationPref,
      sessions: state.sessions,
      signOutOtherSessions,
      resetDemoSession,
      toasts,
      showToast,
      dismissToast,
    }),
    [
      mode,
      setMode,
      state,
      connectProvider,
      syncProvider,
      disconnectProvider,
      setDensity,
      setDemoFullName,
      setNotificationPref,
      signOutOtherSessions,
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
