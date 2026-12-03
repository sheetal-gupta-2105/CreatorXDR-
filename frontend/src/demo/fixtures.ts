export type DemoProviderId = 'google' | 'youtube' | 'instagram' | 'x'

export type DemoProviderFixture = {
  id: DemoProviderId
  name: string
  badge: string
  description: string
  demoHandle: string
  securityNote: string
  permissions: string[]
}

export type DemoConnectedAccountState = {
  connected: boolean
  handle: string
  lastSynced: string | null
  permissions: string[]
}

export type DemoDensity = 'comfortable' | 'compact'

export type DemoNotificationPrefs = {
  emailAlerts: boolean
  highRiskThreatAlerts: boolean
  weeklySecurityReport: boolean
  verificationStatusUpdates: boolean
}

export type DemoSession = {
  id: string
  device: string
  browser: string
  city: string
  lastActive: string
  isCurrent: boolean
}

export const DEMO_PROVIDERS: DemoProviderFixture[] = [
  {
    id: 'google',
    name: 'Google',
    badge: 'G',
    description: 'Protect your Google account and creator workspace access.',
    demoHandle: 'creator.demo@gmail.com',
    securityNote: 'Sign-in & recovery monitoring active',
    permissions: [
      'Read profile',
      'Read account recovery status',
      'Monitor impersonation',
    ],
  },
  {
    id: 'youtube',
    name: 'YouTube',
    badge: 'YT',
    description: 'Monitor channel identity and impersonation signals.',
    demoHandle: '@creator_demo',
    securityNote: 'Impersonation monitoring active',
    permissions: [
      'Read profile',
      'Read posts & channel metadata',
      'Monitor impersonation',
    ],
  },
  {
    id: 'instagram',
    name: 'Instagram',
    badge: 'IG',
    description: 'Link your creator handle for profile verification.',
    demoHandle: '@creator.demo',
    securityNote: 'Impersonation monitoring active',
    permissions: [
      'Read profile',
      'Read posts',
      'Monitor impersonation',
    ],
  },
  {
    id: 'x',
    name: 'X',
    badge: 'X',
    description: 'Connect your X account for handle monitoring.',
    demoHandle: '@creator_demo_x',
    securityNote: 'Handle spoofing alerts active',
    permissions: [
      'Read profile',
      'Read posts',
      'Monitor impersonation',
    ],
  },
]

export function createInitialConnectedAccounts(): Record<
  DemoProviderId,
  DemoConnectedAccountState
> {
  return {
    google: {
      connected: false,
      handle: DEMO_PROVIDERS[0].demoHandle,
      lastSynced: null,
      permissions: DEMO_PROVIDERS[0].permissions,
    },
    youtube: {
      connected: false,
      handle: DEMO_PROVIDERS[1].demoHandle,
      lastSynced: null,
      permissions: DEMO_PROVIDERS[1].permissions,
    },
    instagram: {
      connected: false,
      handle: DEMO_PROVIDERS[2].demoHandle,
      lastSynced: null,
      permissions: DEMO_PROVIDERS[2].permissions,
    },
    x: {
      connected: false,
      handle: DEMO_PROVIDERS[3].demoHandle,
      lastSynced: null,
      permissions: DEMO_PROVIDERS[3].permissions,
    },
  }
}

export const INITIAL_DEMO_NOTIFICATION_PREFS: DemoNotificationPrefs = {
  emailAlerts: true,
  highRiskThreatAlerts: true,
  weeklySecurityReport: false,
  verificationStatusUpdates: true,
}

export function createInitialDemoSessions(): DemoSession[] {
  return [
    {
      id: 'session-current',
      device: 'This device (Windows Desktop)',
      browser: 'Chrome 131',
      city: 'Bengaluru, IN',
      lastActive: 'Active now',
      isCurrent: true,
    },
    {
      id: 'session-mobile',
      device: 'iPhone 15 Pro',
      browser: 'Safari Mobile',
      city: 'Mumbai, IN',
      lastActive: '2 hours ago',
      isCurrent: false,
    },
    {
      id: 'session-laptop',
      device: 'MacBook Pro',
      browser: 'Firefox 133',
      city: 'Delhi, IN',
      lastActive: 'Yesterday at 6:40 PM',
      isCurrent: false,
    },
  ]
}
