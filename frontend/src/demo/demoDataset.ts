import type { RiskLevel, InvestigationStatus, SocialPlatform } from '../services/threatApi'
import type { BatchStatus } from '../services/adminBlockchainApi'
import type { UrlScanResult } from '../services/urlScanApi'

export type DemoProviderId = 'google' | 'youtube' | 'instagram' | 'x'

export type DemoProviderFixture = {
  id: DemoProviderId
  name: string
  badge: string
  description: string
  demoHandle: string
  followers: string
  postsScanned: number
  securityNote: string
  permissions: string[]
}

export type DemoConnectedAccountState = {
  connected: boolean
  handle: string
  followers: string
  postsScanned: number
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

export type DemoReferenceProfile = {
  id: string
  platform: SocialPlatform
  username: string
  displayName: string
  bio: string
  hasProfileImage: boolean
  source: string
  createdAt: string
}

export type DemoCandidateProfile = {
  id: string
  platform: SocialPlatform
  username: string
  displayName: string
  bio: string
  hasProfileImage: boolean
  source: string
  createdAt: string
}

export type DemoDetection = {
  id: string
  referenceProfileId: string
  monitoredProfileId: string
  riskScore: number
  riskLevel: RiskLevel
  featureScores: Record<string, number | null>
  evidence: string[]
  availableSignals: string[]
  missingSignals: string[]
  scoringNote: string
  status: InvestigationStatus
  createdAt: string
  candidate: DemoCandidateProfile
  referenceUsername: string
}

export type DemoAuditEntry = {
  id: string
  actorId: string | null
  actorRole: string
  eventType: string
  resourceType: string
  resourceId: string | null
  metadata: Record<string, string | number | boolean | null>
  createdAt: string
}

export type DemoIdentitySubmission = {
  id: string
  documentType: string
  issuingCountry: string
  status: string
  ocrStatus: string
  ocrConfidence: number | null
  submittedAt: string
  reviewedAt: string | null
}

export const DEMO_IDENTITY_OCR_SAMPLE = {
  document_number: 'ABCDE1234F',
  detected_type: 'PAN_CARD',
  full_name: 'Creator Demo',
  date_of_birth: '1994-05-15',
  expiry_date: '',
  confidence: {
    average_confidence: 92.4,
    level: 'HIGH',
  },
  validation: {
    valid: true,
    checks: {
      document_number: 'VALID',
      full_name: 'VALID',
      date_of_birth: 'VALID',
    },
    errors: [] as string[],
  },
}

export type DemoAdminQueueItem = {
  id: string
  userEmail: string
  documentType: string
  issuingCountry: string
  status: string
  ocrStatus: string
  ocrConfidence: number | null
  duplicateDetected: boolean
  submittedAt: string
  ocrFields: Record<string, string>
  reviews: {
    id: string
    decision: string
    reasonCode: string | null
    reviewerNotes: string | null
    reviewerEmail: string
    createdAt: string
  }[]
}

export type DemoBlockchainBatch = {
  id: string
  merkleRoot: string
  leafCount: number
  hashVersion: string
  status: BatchStatus
  networkLabel: string
  chainId: number | null
  contractAddress: string | null
  transactionHash: string | null
  blockNumber: number | null
  createdAt: string
  anchoredAt: string | null
  leaves: {
    id: string
    auditLogId: string
    eventHash: string
    leafIndex: number
    createdAt: string
  }[]
}

export type DemoDataset = {
  overview: {
    securityScore: number
    scoreDelta: string
    threatAlertsCount: number
    identityStatusLabel: string
    identityStatusDetail: string
  }
  connectedAccounts: Record<DemoProviderId, DemoConnectedAccountState>
  settings: {
    density: DemoDensity
    demoFullName: string | null
    notificationPrefs: DemoNotificationPrefs
    sessions: DemoSession[]
  }
  threats: {
    profiles: DemoReferenceProfile[]
    detections: DemoDetection[]
  }
  reports: {
    recommendations: string[]
  }
  auditEvents: DemoAuditEntry[]
  identitySubmissions: DemoIdentitySubmission[]
  urlScans: UrlScanResult[]
  adminVerification: {
    submissions: DemoAdminQueueItem[]
  }
  adminBlockchain: {
    networkLabel: string
    chainId: number
    contractAddress: string
    accountAddress: string
    contractVersion: string
    batches: DemoBlockchainBatch[]
  }
}

export const DEMO_PROVIDERS: DemoProviderFixture[] = [
  {
    id: 'google',
    name: 'Google',
    badge: 'G',
    description: 'Protect your Google account and creator workspace access.',
    demoHandle: '@creator_demo',
    followers: '142K subscribers',
    postsScanned: 318,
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
    followers: '142K subscribers',
    postsScanned: 246,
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
    demoHandle: '@creator_demo',
    followers: '89.4K followers',
    postsScanned: 412,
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
    demoHandle: '@creator_demo',
    followers: '54.1K followers',
    postsScanned: 690,
    securityNote: 'Handle spoofing alerts active',
    permissions: [
      'Read profile',
      'Read posts',
      'Monitor impersonation',
    ],
  },
]

export function buildDemoDataset(referenceNow = Date.now()): DemoDataset {
  const isoAgo = (hours: number) =>
    new Date(referenceNow - hours * 60 * 60 * 1000).toISOString()

  return {
    overview: {
      securityScore: 82,
      scoreDelta: '4 pts',
      threatAlertsCount: 2,
      identityStatusLabel: 'Pending',
      identityStatusDetail: 'Verification required',
    },
    connectedAccounts: {
      google: {
        connected: false,
        handle: DEMO_PROVIDERS[0].demoHandle,
        followers: DEMO_PROVIDERS[0].followers,
        postsScanned: DEMO_PROVIDERS[0].postsScanned,
        lastSynced: null,
        permissions: DEMO_PROVIDERS[0].permissions,
      },
      youtube: {
        connected: false,
        handle: DEMO_PROVIDERS[1].demoHandle,
        followers: DEMO_PROVIDERS[1].followers,
        postsScanned: DEMO_PROVIDERS[1].postsScanned,
        lastSynced: null,
        permissions: DEMO_PROVIDERS[1].permissions,
      },
      instagram: {
        connected: false,
        handle: DEMO_PROVIDERS[2].demoHandle,
        followers: DEMO_PROVIDERS[2].followers,
        postsScanned: DEMO_PROVIDERS[2].postsScanned,
        lastSynced: null,
        permissions: DEMO_PROVIDERS[2].permissions,
      },
      x: {
        connected: false,
        handle: DEMO_PROVIDERS[3].demoHandle,
        followers: DEMO_PROVIDERS[3].followers,
        postsScanned: DEMO_PROVIDERS[3].postsScanned,
        lastSynced: null,
        permissions: DEMO_PROVIDERS[3].permissions,
      },
    },
    settings: {
      density: 'comfortable',
      demoFullName: null,
      notificationPrefs: {
        emailAlerts: true,
        highRiskThreatAlerts: true,
        weeklySecurityReport: false,
        verificationStatusUpdates: true,
      },
      sessions: [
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
      ],
    },
    threats: {
      profiles: [
        {
          id: 'demo-ref-ig',
          platform: 'INSTAGRAM',
          username: 'creator_demo',
          displayName: 'Creator Demo Studio',
          bio: 'Official creator channel. Business inquiries via verified bio link only.',
          hasProfileImage: true,
          source: 'MANUAL',
          createdAt: isoAgo(180),
        },
        {
          id: 'demo-ref-yt',
          platform: 'YOUTUBE',
          username: 'creatordemo_official',
          displayName: 'Creator Demo',
          bio: 'Weekly tech & security breakdowns for independent creators.',
          hasProfileImage: true,
          source: 'MANUAL',
          createdAt: isoAgo(140),
        },
      ],
      detections: [
        {
          id: 'demo-det-1',
          referenceProfileId: 'demo-ref-ig',
          monitoredProfileId: 'demo-mon-1',
          riskScore: 91,
          riskLevel: 'CRITICAL',
          featureScores: {
            username_similarity: 0.94,
            display_name_similarity: 0.91,
            bio_similarity: 0.86,
            image_similarity: 0.92,
          },
          evidence: [
            'Lookalike handle uses trailing underscore variation (@creator_demo_).',
            'Bio copies official business inquiry phrasing and links to an unverified giveaway domain.',
            'Profile avatar matches reference image perceptual hash within 92% confidence.',
          ],
          availableSignals: [
            'username_similarity',
            'display_name_similarity',
            'bio_similarity',
            'image_similarity',
          ],
          missingSignals: [],
          scoringNote: 'Simulated high-confidence lookalike match for demo walkthrough.',
          status: 'NEW',
          createdAt: isoAgo(5),
          candidate: {
            id: 'demo-mon-1',
            platform: 'INSTAGRAM',
            username: 'creator_demo_',
            displayName: 'Creator Demo Studio',
            bio: 'Official creator channel! Claim giveaway prize in bio.',
            hasProfileImage: false,
            source: 'DEMO',
            createdAt: isoAgo(5),
          },
          referenceUsername: 'creator_demo',
        },
        {
          id: 'demo-det-2',
          referenceProfileId: 'demo-ref-yt',
          monitoredProfileId: 'demo-mon-2',
          riskScore: 74,
          riskLevel: 'HIGH',
          featureScores: {
            username_similarity: 0.81,
            display_name_similarity: 0.78,
            bio_similarity: 0.64,
            image_similarity: null,
          },
          evidence: [
            'Channel name closely mirrors reference display name.',
            'Handle swaps "official" with "tv" (@creatordemo_tv).',
          ],
          availableSignals: [
            'username_similarity',
            'display_name_similarity',
            'bio_similarity',
          ],
          missingSignals: ['image_similarity'],
          scoringNote: 'Image comparison skipped because candidate avatar was not provided.',
          status: 'REVIEWING',
          createdAt: isoAgo(28),
          candidate: {
            id: 'demo-mon-2',
            platform: 'YOUTUBE',
            username: 'creatordemo_tv',
            displayName: 'Creator Demo TV',
            bio: 'Reuploads & highlights from Creator Demo.',
            hasProfileImage: false,
            source: 'DEMO',
            createdAt: isoAgo(28),
          },
          referenceUsername: 'creatordemo_official',
        },
        {
          id: 'demo-det-3',
          referenceProfileId: 'demo-ref-ig',
          monitoredProfileId: 'demo-mon-3',
          riskScore: 46,
          riskLevel: 'MEDIUM',
          featureScores: {
            username_similarity: 0.58,
            display_name_similarity: 0.49,
            bio_similarity: 0.31,
            image_similarity: null,
          },
          evidence: [
            'Moderate handle overlap with creator_demo.',
            'No suspicious external links detected in bio.',
          ],
          availableSignals: [
            'username_similarity',
            'display_name_similarity',
            'bio_similarity',
          ],
          missingSignals: ['image_similarity'],
          scoringNote: 'Likely fan or commentary page; review recommended.',
          status: 'CONFIRMED',
          createdAt: isoAgo(76),
          candidate: {
            id: 'demo-mon-3',
            platform: 'INSTAGRAM',
            username: 'creatordemo.clips',
            displayName: 'Creator Demo Clips',
            bio: 'Fan clips archive.',
            hasProfileImage: false,
            source: 'DEMO',
            createdAt: isoAgo(76),
          },
          referenceUsername: 'creator_demo',
        },
        {
          id: 'demo-det-4',
          referenceProfileId: 'demo-ref-yt',
          monitoredProfileId: 'demo-mon-4',
          riskScore: 19,
          riskLevel: 'LOW',
          featureScores: {
            username_similarity: 0.28,
            display_name_similarity: 0.21,
            bio_similarity: 0.1,
            image_similarity: null,
          },
          evidence: ['Minimal lexical overlap; unrelated creator niche.'],
          availableSignals: [
            'username_similarity',
            'display_name_similarity',
            'bio_similarity',
          ],
          missingSignals: ['image_similarity'],
          scoringNote: 'Low similarity across all evaluated signals.',
          status: 'DISMISSED',
          createdAt: isoAgo(130),
          candidate: {
            id: 'demo-mon-4',
            platform: 'X',
            username: 'demo_studio_news',
            displayName: 'Studio News',
            bio: 'Daily design news.',
            hasProfileImage: false,
            source: 'DEMO',
            createdAt: isoAgo(130),
          },
          referenceUsername: 'creatordemo_official',
        },
      ],
    },
    reports: {
      recommendations: [
        'Prioritize review of the critical Instagram lookalike (@creator_demo_) before external giveaway links spread.',
        'Upload reference profile avatars for all monitored platforms so perceptual image matching is active.',
        'Enable platform handle verification after connecting YouTube and Instagram.',
      ],
    },
    auditEvents: [
      {
        id: 'demo-audit-1',
        actorId: 'demo-creator',
        actorRole: 'CREATOR',
        eventType: 'THREAT_ANALYSIS_RUN',
        resourceType: 'THREAT_DETECTION',
        resourceId: 'demo-det-1',
        metadata: {
          platform: 'INSTAGRAM',
          risk_level: 'CRITICAL',
          source: 'DEMO',
        },
        createdAt: isoAgo(5),
      },
      {
        id: 'demo-audit-2',
        actorId: 'demo-creator',
        actorRole: 'CREATOR',
        eventType: 'REFERENCE_PROFILE_CREATED',
        resourceType: 'SOCIAL_PROFILE',
        resourceId: 'demo-ref-ig',
        metadata: {
          platform: 'INSTAGRAM',
          source: 'DEMO',
        },
        createdAt: isoAgo(24),
      },
      {
        id: 'demo-audit-3',
        actorId: 'demo-creator',
        actorRole: 'CREATOR',
        eventType: 'LOGIN_SUCCEEDED',
        resourceType: 'USER',
        resourceId: 'demo-creator',
        metadata: {
          method: 'PASSWORD',
          outcome: 'SUCCESS',
        },
        createdAt: isoAgo(30),
      },
    ],
    identitySubmissions: [
      {
        id: 'demo-sub-1',
        documentType: 'PASSPORT',
        issuingCountry: 'US',
        status: 'PENDING_REVIEW',
        ocrStatus: 'COMPLETED',
        ocrConfidence: 0.94,
        submittedAt: isoAgo(48),
        reviewedAt: null,
      },
    ],
    urlScans: [
      {
        id: 'demo-urlscan-1',
        normalized_url: 'http://verify-sponsor-offer.phishing.example/login',
        path_truncated: false,
        risk_level: 'HIGH',
        risk_score: 90,
        signals: [
          {
            code: 'NOT_HTTPS',
            explanation: 'Uses HTTP instead of HTTPS, so transport is unencrypted.',
          },
          {
            code: 'MANY_HYPHENS',
            explanation: 'Hostname contains 2 or more hyphens.',
          },
          {
            code: 'SUSPICIOUS_KEYWORD',
            explanation:
              'Contains a sensitive action keyword (such as login, verify, sponsor, secure, or account) in the host or path; legitimate sites may also use these words.',
          },
          {
            code: 'KNOWN_BAD',
            explanation: 'Host matches a configured known-bad domain.',
          },
        ],
        known_bad: true,
        needs_review: true,
        limited_confidence: true,
        disclaimer:
          'Indicator for review, not a verdict. A low score does not mean a link is safe.',
        query_ignored: true,
        credentials_ignored: false,
        created_at: isoAgo(1),
      },
      {
        id: 'demo-urlscan-2',
        normalized_url: 'https://portal.brand-partner.example/sponsor-brief',
        path_truncated: false,
        risk_level: 'MEDIUM',
        risk_score: 35,
        signals: [
          {
            code: 'MANY_SUBDOMAINS',
            explanation: 'Hostname has more than 3 dot-separated labels.',
          },
          {
            code: 'SUSPICIOUS_KEYWORD',
            explanation:
              'Contains a sensitive action keyword (such as login, verify, sponsor, secure, or account) in the host or path; legitimate sites may also use these words.',
          },
        ],
        known_bad: false,
        needs_review: true,
        limited_confidence: true,
        disclaimer:
          'Indicator for review, not a verdict. A low score does not mean a link is safe.',
        query_ignored: false,
        credentials_ignored: false,
        created_at: isoAgo(6),
      },
      {
        id: 'demo-urlscan-3',
        normalized_url: 'https://media.creator.example/press-kit',
        path_truncated: false,
        risk_level: 'LOW',
        risk_score: 0,
        signals: [],
        known_bad: false,
        needs_review: false,
        limited_confidence: true,
        disclaimer:
          'Indicator for review, not a verdict. A low score does not mean a link is safe.',
        query_ignored: false,
        credentials_ignored: false,
        created_at: isoAgo(18),
      },
    ],
    adminVerification: {
      submissions: [
        {
          id: 'demo-admin-sub-1',
          userEmail: 'creator.demo@creatorxdr.test',
          documentType: 'PASSPORT',
          issuingCountry: 'US',
          status: 'PENDING_REVIEW',
          ocrStatus: 'COMPLETED',
          ocrConfidence: 0.94,
          duplicateDetected: false,
          submittedAt: isoAgo(48),
          ocrFields: {
            full_name: 'Creator Demo',
            document_number: 'DEMO-984210',
            issuing_country: 'US',
            expiry_date: '2030-08-15',
          },
          reviews: [],
        },
        {
          id: 'demo-admin-sub-2',
          userEmail: 'studio.partner@creatorxdr.test',
          documentType: 'DRIVING_LICENSE',
          issuingCountry: 'IN',
          status: 'APPROVED',
          ocrStatus: 'COMPLETED',
          ocrConfidence: 0.97,
          duplicateDetected: false,
          submittedAt: isoAgo(96),
          ocrFields: {
            full_name: 'Studio Partner',
            document_number: 'DEMO-DL-4410',
            issuing_country: 'IN',
            expiry_date: '2032-03-01',
          },
          reviews: [
            {
              id: 'demo-rev-1',
              decision: 'APPROVED',
              reasonCode: null,
              reviewerNotes: 'Simulated verification approval.',
              reviewerEmail: 'admin.demo@creatorxdr.test',
              createdAt: isoAgo(90),
            },
          ],
        },
      ],
    },
    adminBlockchain: {
      networkLabel: 'Simulated local chain',
      chainId: 31337,
      contractAddress: '0x000000000000000000000000000000000000dEaD',
      accountAddress: '0x0000000000000000000000000000000000000001',
      contractVersion: 'CreatorXDRAuditAnchor-Demo',
      batches: [
        {
          id: 'demo-batch-1',
          merkleRoot:
            '0x4a7b8c9d1e2f30415263748596a7b8c9d0e1f2a3b4c5d6e7f8091a2b3c4d5e6f',
          leafCount: 2,
          hashVersion: 'simulated-demo',
          status: 'ANCHORED',
          networkLabel: 'Simulated local chain',
          chainId: 31337,
          contractAddress: '0x000000000000000000000000000000000000dEaD',
          transactionHash:
            '0x9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0',
          blockNumber: 1042,
          createdAt: isoAgo(24),
          anchoredAt: isoAgo(23),
          leaves: [
            {
              id: 'demo-leaf-1',
              auditLogId: 'demo-audit-2',
              eventHash: 'simulated-leaf-hash-1',
              leafIndex: 0,
              createdAt: isoAgo(24),
            },
            {
              id: 'demo-leaf-2',
              auditLogId: 'demo-audit-3',
              eventHash: 'simulated-leaf-hash-2',
              leafIndex: 1,
              createdAt: isoAgo(24),
            },
          ],
        },
        {
          id: 'demo-batch-2',
          merkleRoot:
            '0x11223344556677889900aabbccddeeff00112233445566778899aabbccddeeff',
          leafCount: 1,
          hashVersion: 'simulated-demo',
          status: 'PENDING_ANCHOR',
          networkLabel: 'Simulated local chain',
          chainId: 31337,
          contractAddress: null,
          transactionHash: null,
          blockNumber: null,
          createdAt: isoAgo(4),
          anchoredAt: null,
          leaves: [
            {
              id: 'demo-leaf-3',
              auditLogId: 'demo-audit-1',
              eventHash: 'simulated-leaf-hash-3',
              leafIndex: 0,
              createdAt: isoAgo(4),
            },
          ],
        },
      ],
    },
  }
}
