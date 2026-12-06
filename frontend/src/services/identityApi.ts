import { refreshAccessToken } from './api'

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:5001/api'

const ACCESS_TOKEN_KEY = 'creatorxdr_access_token'

export type IdentitySubmission = {
  id: string
  document_type: string
  issuing_country: string
  status: string
  ocr_status: string
  ocr_confidence: number | null
  quarantined?: boolean
  confirmed_at?: string | null
  submitted_at: string
  reviewed_at: string | null
}

export type OcrPreviewFields = {
  document_number?: string | null
  detected_type?: string | null
  full_name?: string | null
  date_of_birth?: string | null
  expiry_date?: string | null
  confidence?: {
    average_confidence?: number | null
    level?: string | null
  }
  validation?: {
    valid?: boolean
    checks?: Record<string, string>
    errors?: string[]
  }
}

export type OcrPreviewResponse = {
  submission_id: string
  document_type: string
  issuing_country: string
  ocr_status: string
  extraction_status: string | null
  page_count: number | null
  fields: OcrPreviewFields
}

export type ConfirmSubmissionFields = {
  document_number?: string
  detected_type?: string
  full_name?: string
  date_of_birth?: string
  expiry_date?: string
}

export type ConfirmSubmissionResponse = {
  message: string
  submission: IdentitySubmission
}

type SubmissionListResponse = {
  submissions: IdentitySubmission[]
}

type UploadResponse = {
  message: string
  submission: IdentitySubmission
}

type ApiErrorBody = {
  error?: string
  message?: string
  retry_after?: number
  remaining?: number
  remaining_uploads?: number
}

export class IdentityApiError extends Error {
  status: number
  retryAfterSeconds?: number
  remainingUploads?: number

  constructor(
    message: string,
    status: number,
    options?: { retryAfterSeconds?: number; remainingUploads?: number },
  ) {
    super(message)
    this.name = 'IdentityApiError'
    this.status = status
    this.retryAfterSeconds = options?.retryAfterSeconds
    this.remainingUploads = options?.remainingUploads
  }
}

function formatRetryWindow(seconds: number): string {
  if (seconds < 60) {
    return `${seconds} second${seconds === 1 ? '' : 's'}`
  }
  const mins = Math.ceil(seconds / 60)
  return `${mins} minute${mins === 1 ? '' : 's'}`
}

async function buildApiError(response: Response): Promise<IdentityApiError> {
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
  const remainingUploads =
    typeof body.remaining_uploads === 'number'
      ? body.remaining_uploads
      : typeof body.remaining === 'number'
        ? body.remaining
        : undefined

  let message =
    body.error ?? body.message ?? 'The request could not be completed.'

  if (response.status === 429) {
    const parts: string[] = [message]
    if (typeof remainingUploads === 'number') {
      parts.push(`Uploads remaining: ${remainingUploads}.`)
    }
    if (typeof retryAfterSeconds === 'number' && retryAfterSeconds > 0) {
      parts.push(`Please try again in ${formatRetryWindow(retryAfterSeconds)}.`)
    }
    message = parts.join(' ')
  } else if (response.status === 409 && !body.error && !body.message) {
    message = 'This submission is no longer awaiting confirmation.'
  } else if (response.status === 422 && !body.error && !body.message) {
    message = 'One or more identity fields could not be validated.'
  }

  return new IdentityApiError(message, response.status, {
    retryAfterSeconds,
    remainingUploads,
  })
}

async function authenticatedRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  let accessToken = sessionStorage.getItem(ACCESS_TOKEN_KEY)

  if (!accessToken) {
    throw new IdentityApiError(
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
      throw new IdentityApiError(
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

export async function getIdentitySubmissions(): Promise<IdentitySubmission[]> {
  const data = await authenticatedRequest<SubmissionListResponse>(
    '/verification/submissions',
    {
      method: 'GET',
    },
  )

  return data.submissions ?? []
}

export async function uploadIdentityDocument(
  file: File,
  documentType: string,
  issuingCountry: string,
): Promise<IdentitySubmission> {
  const formData = new FormData()

  formData.append('document', file)
  formData.append('document_type', documentType)
  formData.append('issuing_country', issuingCountry.toUpperCase())

  const data = await authenticatedRequest<UploadResponse>(
    '/verification/upload',
    {
      method: 'POST',
      body: formData,
    },
  )

  return data.submission
}

export async function getOcrPreview(
  submissionId: string,
): Promise<OcrPreviewResponse> {
  return authenticatedRequest<OcrPreviewResponse>(
    `/verification/submissions/${encodeURIComponent(submissionId)}/ocr`,
    {
      method: 'GET',
      cache: 'no-store',
    },
  )
}

export async function confirmSubmission(
  submissionId: string,
  fields: ConfirmSubmissionFields,
): Promise<ConfirmSubmissionResponse> {
  return authenticatedRequest<ConfirmSubmissionResponse>(
    `/verification/submissions/${encodeURIComponent(submissionId)}/confirm`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields }),
    },
  )
}
