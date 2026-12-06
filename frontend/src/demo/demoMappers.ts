import type { AuditEvent, AuditFilters } from '../auditApi'
import type {
  BlockchainOverview,
  MerkleBatch,
  MerkleBatchDetails,
} from '../services/adminBlockchainApi'
import type {
  AdminSubmission,
  SubmissionDetails,
} from '../services/adminVerificationApi'
import type { IdentitySubmission } from '../services/identityApi'
import type { SocialProfile, ThreatDetection } from '../services/threatApi'
import type {
  DemoAdminQueueItem,
  DemoAuditEntry,
  DemoBlockchainBatch,
  DemoDataset,
  DemoDetection,
  DemoIdentitySubmission,
  DemoReferenceProfile,
} from './demoDataset'

export function mapDemoProfile(profile: DemoReferenceProfile): SocialProfile {
  return {
    id: profile.id,
    platform: profile.platform,
    username: profile.username,
    display_name: profile.displayName,
    bio: profile.bio,
    has_profile_image: profile.hasProfileImage,
    source: profile.source,
    created_at: profile.createdAt,
  }
}

export function mapDemoDetection(
  det: DemoDetection,
  profiles: DemoReferenceProfile[],
): ThreatDetection {
  const ref = profiles.find((p) => p.id === det.referenceProfileId)
  return {
    id: det.id,
    reference_profile_id: det.referenceProfileId,
    monitored_profile_id: det.monitoredProfileId,
    risk_score: det.riskScore,
    risk_level: det.riskLevel,
    feature_scores: det.featureScores,
    evidence: det.evidence,
    available_signals: det.availableSignals,
    missing_signals: det.missingSignals,
    scoring_note: det.scoringNote,
    investigation_status: det.status,
    created_at: det.createdAt,
    candidate_profile: {
      id: det.candidate.id,
      platform: det.candidate.platform,
      username: det.candidate.username,
      display_name: det.candidate.displayName,
      bio: det.candidate.bio,
      has_profile_image: det.candidate.hasProfileImage,
      source: det.candidate.source,
      created_at: det.candidate.createdAt,
    },
    reference_profile: ref ? mapDemoProfile(ref) : undefined,
    reference_username: det.referenceUsername,
    candidate_username: det.candidate.username,
  }
}

export function mapDemoAuditEvent(entry: DemoAuditEntry): AuditEvent {
  return {
    id: entry.id,
    actor_id: entry.actorId,
    actor_role: entry.actorRole,
    admin_id: null,
    submission_id:
      entry.resourceType === 'VERIFICATION_SUBMISSION'
        ? entry.resourceId
        : null,
    event_type: entry.eventType,
    resource_type: entry.resourceType,
    resource_id: entry.resourceId,
    metadata: entry.metadata,
    created_at: entry.createdAt,
    event_hash: null,
    hash_version: 'simulated-demo',
  }
}

export function filterDemoAuditEvents(
  entries: DemoAuditEntry[],
  filters: AuditFilters,
): { total: number; events: AuditEvent[] } {
  const mapped = entries.map(mapDemoAuditEvent)
  const filtered = mapped.filter((item) => {
    if (
      filters.eventType &&
      !item.event_type.toUpperCase().includes(filters.eventType.toUpperCase())
    ) {
      return false
    }
    if (
      filters.resourceType &&
      !(item.resource_type ?? '')
        .toUpperCase()
        .includes(filters.resourceType.toUpperCase())
    ) {
      return false
    }
    if (
      filters.actorId &&
      !(item.actor_id ?? '')
        .toLowerCase()
        .includes(filters.actorId.toLowerCase())
    ) {
      return false
    }
    if (filters.from) {
      const fromMs = new Date(filters.from).getTime()
      const itemMs = new Date(item.created_at).getTime()
      if (!Number.isNaN(fromMs) && itemMs < fromMs) return false
    }
    if (filters.to) {
      const toMs = new Date(filters.to).getTime()
      const itemMs = new Date(item.created_at).getTime()
      if (!Number.isNaN(toMs) && itemMs > toMs) return false
    }
    return true
  })

  const offset = filters.offset ?? 0
  const limit = filters.limit ?? 25
  return {
    total: filtered.length,
    events: filtered.slice(offset, offset + limit),
  }
}

export function mapDemoIdentitySubmission(
  sub: DemoIdentitySubmission,
): IdentitySubmission {
  return {
    id: sub.id,
    document_type: sub.documentType,
    issuing_country: sub.issuingCountry,
    status: sub.status,
    ocr_status: sub.ocrStatus,
    ocr_confidence: sub.ocrConfidence,
    submitted_at: sub.submittedAt,
    reviewed_at: sub.reviewedAt,
  }
}

export function mapDemoAdminSubmission(
  item: DemoAdminQueueItem,
): AdminSubmission {
  return {
    id: item.id,
    user_email: item.userEmail,
    document_type: item.documentType,
    issuing_country: item.issuingCountry,
    status: item.status,
    ocr_status: item.ocrStatus,
    ocr_confidence: item.ocrConfidence,
    duplicate_detected: item.duplicateDetected,
    submitted_at: item.submittedAt,
  }
}

export function mapDemoAdminSubmissionDetails(
  item: DemoAdminQueueItem,
): SubmissionDetails {
  return {
    submission: mapDemoAdminSubmission(item),
    ocr: {
      identity_data: item.ocrFields,
      text: Object.entries(item.ocrFields)
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n'),
    },
    reviews: item.reviews.map((rev) => ({
      id: rev.id,
      decision: rev.decision,
      reason_code: rev.reasonCode,
      reviewer_notes: rev.reviewerNotes,
      reviewer_email: rev.reviewerEmail,
      created_at: rev.createdAt,
    })),
  }
}

export function mapDemoBlockchainOverview(
  bc: DemoDataset['adminBlockchain'],
): BlockchainOverview {
  const pending = bc.batches.filter((b) => b.status === 'PENDING_ANCHOR').length
  const anchored = bc.batches.filter((b) => b.status === 'ANCHORED').length
  const failed = bc.batches.filter((b) => b.status === 'FAILED').length
  return {
    success: true,
    batches: {
      total: bc.batches.length,
      pending,
      anchored,
      failed,
    },
    blockchain: {
      connected: true,
      chain_id: bc.chainId,
      account_address: bc.accountAddress,
      contract_address: bc.contractAddress,
      contract_version: bc.contractVersion,
      total_anchored_roots: anchored,
    },
  }
}

export function mapDemoBatch(batch: DemoBlockchainBatch): MerkleBatch {
  return {
    id: batch.id,
    merkle_root: batch.merkleRoot,
    leaf_count: batch.leafCount,
    hash_version: batch.hashVersion,
    status: batch.status,
    chain_id: batch.chainId,
    contract_address: batch.contractAddress,
    transaction_hash: batch.transactionHash,
    block_number: batch.blockNumber,
    created_at: batch.createdAt,
    anchored_at: batch.anchoredAt,
  }
}

export function mapDemoBatchDetails(
  batch: DemoBlockchainBatch,
): MerkleBatchDetails {
  return {
    ...mapDemoBatch(batch),
    leaves: batch.leaves.map((leaf) => ({
      id: leaf.id,
      batch_id: batch.id,
      audit_log_id: leaf.auditLogId,
      event_hash: leaf.eventHash,
      leaf_index: leaf.leafIndex,
      created_at: leaf.createdAt,
    })),
  }
}
