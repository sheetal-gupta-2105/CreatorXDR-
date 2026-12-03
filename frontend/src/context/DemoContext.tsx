import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import type { ReactNode } from 'react'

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

const DEMO_MODE_STORAGE_KEY = 'creatorxdr_demo_mode'
const DEMO_STATE_STORAGE_KEY = 'creatorxdr_demo_state'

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

function readDemoMode(): boolean {
  try {
    const saved = window.localStorage.getItem(DEMO_MODE_STORAGE_KEY)
    if (saved === 'false') return false
    if (saved === 'true') return true
  } catch {
    // Ignore storage errors in restricted contexts.
  }
  return true
}

function readPersistedDemoState(): PersistedDemoState {
  const fallback = createDefaultDemoState()
  try {
    const raw = window.localStorage.getItem(DEMO_STATE_STORAGE_KEY)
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

type DemoContextValue = {
  demoMode: boolean
  setDemoMode: (enabled: boolean) => void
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
  resetDemoData: () => void
  toasts: DemoToast[]
  showToast: (message: string) => void
  dismissToast: (id: number) => void
}

const DemoContext = createContext<DemoContextValue | undefined>(undefined)

export function DemoProvider({ children }: { children: ReactNode }) {
  const [demoMode, setDemoModeState] = useState<boolean>(readDemoMode)
  const [state, setState] = useState<PersistedDemoState>(readPersistedDemoState)
  const [toasts, setToasts] = useState<DemoToast[]>([])

  const persistState = useCallback((next: PersistedDemoState) => {
    try {
      window.localStorage.setItem(DEMO_STATE_STORAGE_KEY, JSON.stringify(next))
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

  useEffect(() => {
    const activeDensity = demoMode ? state.density : 'comfortable'
    document.documentElement.setAttribute('data-density', activeDensity)
  }, [demoMode, state.density])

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

  const setDemoMode = useCallback((enabled: boolean) => {
    setDemoModeState(enabled)
    try {
      window.localStorage.setItem(DEMO_MODE_STORAGE_KEY, String(enabled))
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  }, [])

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

  const resetDemoData = useCallback(() => {
    const fresh = createDefaultDemoState()
    setState(fresh)
    try {
      window.localStorage.removeItem(DEMO_STATE_STORAGE_KEY)
    } catch {
      // Ignore storage errors in restricted contexts.
    }
    showToast('Demo data reset to defaults.')
  }, [showToast])

  const value = useMemo(
    () => ({
      demoMode,
      setDemoMode,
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
      resetDemoData,
      toasts,
      showToast,
      dismissToast,
    }),
    [
      demoMode,
      setDemoMode,
      state,
      connectProvider,
      syncProvider,
      disconnectProvider,
      setDensity,
      setDemoFullName,
      setNotificationPref,
      signOutOtherSessions,
      resetDemoData,
      toasts,
      showToast,
      dismissToast,
    ],
  )

  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>
}

export function useDemo(): DemoContextValue {
  const context = useContext(DemoContext)
  if (!context) {
    throw new Error('useDemo must be used inside DemoProvider')
  }
  return context
}
