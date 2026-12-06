import { refreshAccessToken } from './api'

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:5001/api'

const ACCESS_TOKEN_KEY = 'creatorxdr_access_token'

export type UrlRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH'

export type UrlScanSignal = {
  code: string
  explanation: string
}

export type UrlScanResult = {
  id: string
  normalized_url: string
  path_truncated: boolean
  risk_level: UrlRiskLevel
  risk_score: number
  signals: UrlScanSignal[]
  known_bad: boolean
  needs_review: boolean
  limited_confidence: boolean
  disclaimer: string
  query_ignored: boolean
  credentials_ignored: boolean
  created_at: string
}

export type UrlScanListResponse = {
  items: UrlScanResult[]
  total: number
  limit: number
  offset: number
}

type ApiErrorBody = {
  error?: string
  message?: string
  retry_after?: number
}

export class UrlScanApiError extends Error {
  status: number
  retryAfterSeconds?: number

  constructor(
    message: string,
    status: number,
    options?: { retryAfterSeconds?: number },
  ) {
    super(message)
    this.name = 'UrlScanApiError'
    this.status = status
    this.retryAfterSeconds = options?.retryAfterSeconds
  }
}

function formatRetryWindow(seconds: number): string {
  if (seconds < 60) {
    return `${seconds} second${seconds === 1 ? '' : 's'}`
  }
  const mins = Math.ceil(seconds / 60)
  return `${mins} minute${mins === 1 ? '' : 's'}`
}

async function buildApiError(response: Response): Promise<UrlScanApiError> {
  let body: ApiErrorBody = {}
  try {
    body = (await response.json()) as ApiErrorBody
  } catch {
    body = {}
  }

  const headerRetry = response.headers.get('Retry-After')
  const parsedHeaderRetry =
    headerRetry && /^\d+$/.test(headerRetry.trim())
      ? Number(headerRetry.trim())
      : undefined
  const retryAfterSeconds =
    typeof body.retry_after === 'number' ? body.retry_after : parsedHeaderRetry

  let message =
    body.error ?? body.message ?? 'The URL scan request could not be completed.'

  if (response.status === 400 && !body.error && !body.message) {
    message = 'Please enter a valid http or https URL.'
  } else if (response.status === 422 && !body.error && !body.message) {
    message =
      'The URL path appears to contain personal contact details and cannot be scanned.'
  } else if (response.status === 429) {
    const retryPart =
      typeof retryAfterSeconds === 'number' && retryAfterSeconds > 0
        ? ` Please try again in ${formatRetryWindow(retryAfterSeconds)}.`
        : ' Please wait a moment and try again.'
    message = `${message}${retryPart}`
  }

  return new UrlScanApiError(message, response.status, { retryAfterSeconds })
}

async function authenticatedRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  let accessToken = sessionStorage.getItem(ACCESS_TOKEN_KEY)

  if (!accessToken) {
    throw new UrlScanApiError(
      'Your session has expired. Please sign in again.',
      401,
    )
  }

  const sendRequest = (token: string) => {
    const headers = new Headers(options.headers)
    headers.set('Authorization', `Bearer ${token}`)

    return fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
    })
  }

  let response = await sendRequest(accessToken)

  if (response.status === 401) {
    accessToken = await refreshAccessToken()

    if (!accessToken) {
      throw new UrlScanApiError(
        'Your session has expired. Please sign in again.',
        401,
      )
    }

    response = await sendRequest(accessToken)
  }

  if (!response.ok) {
    throw await buildApiError(response)
  }

  return (await response.json()) as T
}

export async function scanUrl(url: string): Promise<UrlScanResult> {
  return authenticatedRequest<UrlScanResult>('/url-scans', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ url }),
  })
}

export async function listUrlScans(
  limit = 20,
  offset = 0,
): Promise<UrlScanListResponse> {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  })

  return authenticatedRequest<UrlScanListResponse>(
    `/url-scans?${params.toString()}`,
    {
      method: 'GET',
      cache: 'no-store',
    },
  )
}
