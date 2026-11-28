
import { apiGet } from './services/api'
export type AuditEvent = {
  id: string
  actor_id: string | null
  actor_role: string | null
  admin_id: string | null
  submission_id: string | null
  event_type: string
  resource_type: string | null
  resource_id: string | null
  metadata: Record<string, string | number | boolean | null> | null
  created_at: string
  event_hash: string | null
  hash_version: string | null
}

export type AuditFilters = {
  limit?: number
  offset?: number
  eventType?: string
  resourceType?: string
  actorId?: string
  from?: string
  to?: string
}

export type AuditEventsResponse = {
  total: number
  limit: number
  offset: number
  audit_events: AuditEvent[]
}

export async function getAuditEvents(
  filters: AuditFilters = {},
): Promise<AuditEventsResponse> {
  const params = new URLSearchParams()

  params.set('limit', String(filters.limit ?? 25))
  params.set('offset', String(filters.offset ?? 0))

  if (filters.eventType) {
    params.set('event_type', filters.eventType)
  }

  if (filters.resourceType) {
    params.set('resource_type', filters.resourceType)
  }

  if (filters.actorId) {
    params.set('actor_id', filters.actorId)
  }

  if (filters.from) {
    params.set('from', filters.from)
  }

  if (filters.to) {
    params.set('to', filters.to)
  }

  return apiGet<AuditEventsResponse>(
    `/audit/events?${params.toString()}`,
  )
}
