import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  FileCheck2,
  FileImage,
  FileText,
  Fingerprint,
  LoaderCircle,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react'
import {
  confirmSubmission,
  getIdentitySubmissions,
  getOcrPreview,
  IdentityApiError,
  uploadIdentityDocument,
  type ConfirmSubmissionFields,
  type IdentitySubmission,
  type OcrPreviewResponse,
} from '../services/identityApi'
import { useAuth } from '../context/AuthContext'
import { useDataMode } from '../context/DataModeContext'
import { DEMO_IDENTITY_OCR_SAMPLE } from '../demo/demoDataset'
import { mapDemoIdentitySubmission } from '../demo/demoMappers'
import './Identity.css'

const DOCUMENT_TYPES = [
  { value: 'PASSPORT', label: 'Passport' },
  { value: 'DRIVING_LICENSE', label: 'Driving licence' },
  { value: 'NATIONAL_ID', label: 'National identity card' },
  { value: 'PAN_CARD', label: 'PAN card' },
  { value: 'AADHAAR', label: 'Aadhaar card' },
]

const STATUS_LABELS: Record<string, string> = {
  AWAITING_CONFIRMATION: 'Awaiting confirmation',
  QUARANTINED: 'Quarantined',
  PENDING_REVIEW: 'Pending review',
  UNDER_REVIEW: 'Under review',
  NEEDS_RESUBMISSION: 'Needs resubmission',
  REJECTED: 'Rejected',
  APPROVED: 'Approved',
  PENDING_CHAIN: 'Blockchain registration pending',
  CHAIN_FAILED: 'Blockchain registration failed',
  VERIFIED: 'Verified',
  FAILED: 'Processing failed',
}

function formatDate(value: string): string {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return 'Date unavailable'
  }

  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function getStatusClass(status: string): string {
  switch (status) {
    case 'VERIFIED':
    case 'APPROVED':
      return 'identity-status-success'
    case 'QUARANTINED':
    case 'REJECTED':
    case 'FAILED':
    case 'CHAIN_FAILED':
      return 'identity-status-danger'
    case 'UNDER_REVIEW':
    case 'PENDING_CHAIN':
      return 'identity-status-progress'
    case 'AWAITING_CONFIRMATION':
    case 'NEEDS_RESUBMISSION':
      return 'identity-status-warning'
    default:
      return 'identity-status-pending'
  }
}

function getDocumentLabel(documentType: string): string {
  return (
    DOCUMENT_TYPES.find((item) => item.value === documentType)?.label ??
    documentType.replaceAll('_', ' ')
  )
}

function getOcrLabel(status: string): string {
  switch (status) {
    case 'COMPLETED':
      return 'Completed'
    case 'FAILED':
      return 'Could not complete'
    case 'PENDING':
      return 'Pending'
    default:
      return status.replaceAll('_', ' ').toLowerCase()
  }
}

function formatConfidenceText(
  averageConfidence?: number | null,
  level?: string | null,
): string {
  const normalizedLevel = level ? level.charAt(0) + level.slice(1).toLowerCase() : null
  if (typeof averageConfidence === 'number') {
    const clamped = Math.min(100, Math.max(0, averageConfidence)).toFixed(1)
    return normalizedLevel
      ? `Confidence: ${normalizedLevel} (${clamped}%)`
      : `Confidence: ${clamped}%`
  }
  if (normalizedLevel) {
    return `Confidence: ${normalizedLevel}`
  }
  return 'Confidence: Unavailable'
}

function getCheckStatusLabel(checkValue?: string): string {
  switch (checkValue) {
    case 'VALID':
      return 'Format valid'
    case 'INVALID':
      return 'Format invalid — please correct'
    case 'NOT_PROVIDED':
      return 'Not detected — enter manually if shown on document'
    default:
      return 'Check value against your document'
  }
}

function SubmissionCard({
  submission,
  onSelectAwaiting,
}: {
  submission: IdentitySubmission
  onSelectAwaiting?: (submission: IdentitySubmission) => void
}) {
  const isVerified = submission.status === 'VERIFIED'
  const isQuarantined = submission.status === 'QUARANTINED' || Boolean(submission.quarantined)
  const isAwaiting = submission.status === 'AWAITING_CONFIRMATION'

  return (
    <article className="identity-submission-card">
      <div className="identity-submission-icon">
        <FileText size={19} />
      </div>

      <div className="identity-submission-main">
        <div className="identity-submission-title">
          <strong>{getDocumentLabel(submission.document_type)}</strong>
          <span className={`identity-status ${getStatusClass(submission.status)}`}>
            {STATUS_LABELS[submission.status] ??
              submission.status.replaceAll('_', ' ')}
          </span>
        </div>

        <p>Issued by country code: {submission.issuing_country}</p>

        <div className="identity-submission-meta">
          <span>Submitted {formatDate(submission.submitted_at)}</span>
          {submission.reviewed_at && (
            <span>Reviewed {formatDate(submission.reviewed_at)}</span>
          )}
        </div>

        <div className="identity-ocr-row">
          <span className="identity-ocr-label">
            OCR processing: {getOcrLabel(submission.ocr_status)}
          </span>

          {typeof submission.ocr_confidence === 'number' && (
            <span>
              OCR confidence:{' '}
              {`${Math.min(100, Math.max(0, submission.ocr_confidence)).toFixed(1)}%`}
            </span>
          )}
        </div>

        {isQuarantined && (
          <p className="identity-quarantine-note">
            The uploaded document could not be accepted. Please upload a different valid document.
          </p>
        )}

        {isAwaiting && onSelectAwaiting && (
          <div style={{ marginTop: '10px' }}>
            <button
              type="button"
              className="identity-refresh-button"
              onClick={() => onSelectAwaiting(submission)}
            >
              Review &amp; confirm fields
            </button>
          </div>
        )}

        {isVerified && (
          <div className="identity-verified-note">
            <CheckCircle2 size={14} />
            Identity verification completed
          </div>
        )}
      </div>
    </article>
  )
}

export default function IdentityPage() {
  const { user } = useAuth()
  const { isDemo, dataset, submitDemoIdentitySample, showToast } = useDataMode()
  const [liveSubmissions, setLiveSubmissions] = useState<IdentitySubmission[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [documentType, setDocumentType] = useState('PASSPORT')
  const [issuingCountry, setIssuingCountry] = useState('IN')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Live confirmation state (component memory only; cleared on unmount & logout)
  const [awaitingSubmission, setAwaitingSubmission] =
    useState<IdentitySubmission | null>(null)
  const [ocrPreview, setOcrPreview] = useState<OcrPreviewResponse | null>(null)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [confirmedOutcome, setConfirmedOutcome] =
    useState<IdentitySubmission | null>(null)

  const [fieldDocNumber, setFieldDocNumber] = useState('')
  const [fieldFullName, setFieldFullName] = useState('')
  const [fieldDob, setFieldDob] = useState('')
  const [fieldExpiry, setFieldExpiry] = useState('')

  // Demo wizard state (mirrors real upload -> OCR -> confirm -> pending review -> approved)
  const [sampleStep, setSampleStep] = useState<
    'idle' | 'uploaded' | 'confirm' | 'pending_review' | 'approved'
  >('idle')
  const [demoDocNumber, setDemoDocNumber] = useState(
    DEMO_IDENTITY_OCR_SAMPLE.document_number,
  )
  const [demoFullName, setDemoFullName] = useState(
    DEMO_IDENTITY_OCR_SAMPLE.full_name,
  )
  const [demoDob, setDemoDob] = useState(DEMO_IDENTITY_OCR_SAMPLE.date_of_birth)
  const [demoExpiry, setDemoExpiry] = useState(
    DEMO_IDENTITY_OCR_SAMPLE.expiry_date,
  )

  const clearSensitiveOcrState = useCallback(() => {
    setAwaitingSubmission(null)
    setOcrPreview(null)
    setFieldDocNumber('')
    setFieldFullName('')
    setFieldDob('')
    setFieldExpiry('')
    setDemoDocNumber(DEMO_IDENTITY_OCR_SAMPLE.document_number)
    setDemoFullName(DEMO_IDENTITY_OCR_SAMPLE.full_name)
    setDemoDob(DEMO_IDENTITY_OCR_SAMPLE.date_of_birth)
    setDemoExpiry(DEMO_IDENTITY_OCR_SAMPLE.expiry_date)
  }, [])

  // Clear OCR field values on unmount and on logout.
  useEffect(() => {
    return () => {
      clearSensitiveOcrState()
    }
  }, [clearSensitiveOcrState])

  useEffect(() => {
    if (!user) {
      clearSensitiveOcrState()
    }
  }, [user, clearSensitiveOcrState])

  const submissions = isDemo
    ? dataset.identitySubmissions.map(mapDemoIdentitySubmission)
    : liveSubmissions

  const openConfirmationStep = useCallback(
    async (submission: IdentitySubmission) => {
      setAwaitingSubmission(submission)
      setConfirmedOutcome(null)
      setLoadingPreview(true)
      setError('')

      try {
        const preview = await getOcrPreview(submission.id)
        setOcrPreview(preview)
        setFieldDocNumber(preview.fields.document_number ?? '')
        setFieldFullName(preview.fields.full_name ?? '')
        setFieldDob(preview.fields.date_of_birth ?? '')
        setFieldExpiry(preview.fields.expiry_date ?? '')
      } catch (err) {
        if (err instanceof IdentityApiError && err.status === 409) {
          setAwaitingSubmission(null)
          setOcrPreview(null)
        } else {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load extracted OCR fields for confirmation.',
          )
        }
      } finally {
        setLoadingPreview(false)
      }
    },
    [],
  )

  const loadSubmissions = useCallback(
    async (showRefresh = false) => {
      if (isDemo) {
        setLoading(false)
        setRefreshing(false)
        setError('')
        return
      }

      if (showRefresh) {
        setRefreshing(true)
      } else {
        setLoading(true)
      }

      setError('')

      try {
        const data = await getIdentitySubmissions()
        setLiveSubmissions(data)

        // Reload recovery: land back on confirmation step if a submission is awaiting confirmation.
        const awaiting = data.find(
          (item) => item.status === 'AWAITING_CONFIRMATION',
        )
        if (awaiting) {
          void openConfirmationStep(awaiting)
        } else {
          setAwaitingSubmission(null)
          setOcrPreview(null)
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load your verification submissions.',
        )
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [isDemo, openConfirmationStep],
  )

  useEffect(() => {
    void loadSubmissions()
  }, [loadSubmissions])

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null
    setError('')
    setNotice('')

    if (!file) {
      setSelectedFile(null)
      return
    }

    const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png']

    if (!allowedTypes.includes(file.type)) {
      setSelectedFile(null)
      event.target.value = ''
      setError('Choose a PDF, JPEG, or PNG document.')
      return
    }

    setSelectedFile(file)
  }

  async function handleUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    setConfirmedOutcome(null)

    if (!selectedFile) {
      setError('Select a document before submitting.')
      return
    }

    if (!/^[A-Za-z]{2}$/.test(issuingCountry.trim())) {
      setError('Enter a valid two-letter country code, such as IN.')
      return
    }

    setUploading(true)

    try {
      const submission = await uploadIdentityDocument(
        selectedFile,
        documentType,
        issuingCountry.trim(),
      )

      setSelectedFile(null)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }

      await loadSubmissions(true)

      if (submission.status === 'AWAITING_CONFIRMATION') {
        setNotice(
          'Document uploaded. Check the extracted fields below and confirm to submit for review.',
        )
        await openConfirmationStep(submission)
      } else {
        setNotice(
          'Your document was submitted. It is awaiting the verification process.',
        )
      }
    } catch (err) {
      if (err instanceof IdentityApiError && err.status === 401) {
        setError('Your session has expired. Sign in again to continue.')
      } else if (err instanceof IdentityApiError && err.status === 429) {
        setError(err.message)
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'The document could not be uploaded.',
        )
      }
    } finally {
      setUploading(false)
    }
  }

  async function handleConfirmSubmission(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault()
    if (!awaitingSubmission || confirming) return

    setConfirming(true)
    setError('')
    setNotice('')

    const payload: ConfirmSubmissionFields = {
      detected_type:
        ocrPreview?.fields.detected_type ?? awaitingSubmission.document_type,
      document_number: fieldDocNumber.trim(),
    }
    if (fieldFullName.trim()) {
      payload.full_name = fieldFullName.trim()
    }
    if (fieldDob.trim()) {
      payload.date_of_birth = fieldDob.trim()
    }
    if (fieldExpiry.trim()) {
      payload.expiry_date = fieldExpiry.trim()
    }

    try {
      const result = await confirmSubmission(awaitingSubmission.id, payload)
      clearSensitiveOcrState()
      setConfirmedOutcome(result.submission)
      setNotice(
        result.submission.status === 'UNDER_REVIEW'
          ? 'Confirmed. Your submission is under additional review.'
          : 'Confirmed. Your submission is now pending administrator review.',
      )
      await loadSubmissions(true)
    } catch (err) {
      if (err instanceof IdentityApiError && err.status === 409) {
        clearSensitiveOcrState()
        await loadSubmissions(true)
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to confirm identity fields.',
      )
    } finally {
      setConfirming(false)
    }
  }

  return (
    <div className="page-content identity-page">
      <div className="page-heading">
        <div>
          <div className="page-kicker">
            <span className="kicker-line" />
            CREATORXDR IDENTITY
          </div>
          <h1>
            Identity verification<span className="heading-period">.</span>
          </h1>
          <p className="page-subtitle">
            Establish your identity before connecting creator accounts.
          </p>
        </div>

        <div className="heading-actions">
          {isDemo && <span className="demo-tag">Simulated</span>}
          <span className="workspace-badge">
            <span className="status-dot" />
            {isDemo ? 'DEMO VERIFICATION' : 'PRIVATE VERIFICATION'}
          </span>
        </div>
      </div>

      <div className="identity-intro-grid">
        <section className="panel identity-intro-panel">
          <div className="identity-intro-icon">
            <Fingerprint size={25} />
          </div>
          <div>
            <p className="eyebrow">IDENTITY FOUNDATION</p>
            <h2>Prove your identity. Protect your creator presence.</h2>
            <p>
              Submit a valid government-issued photo ID. Your submission will
              be reviewed by an authorized administrator before verification
              can be completed.
            </p>
          </div>
        </section>

        <section className="panel identity-privacy-panel">
          <div className="identity-privacy-heading">
            <LockKeyhole size={18} />
            <strong>Privacy by design</strong>
          </div>
          <ul>
            <li>Your ID document is not published on your profile.</li>
            <li>Identity documents are not written to the blockchain.</li>
            <li>OCR assists review and does not approve identities.</li>
          </ul>
        </section>
      </div>

      <div className="identity-content-grid">
        <section className="panel identity-upload-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">
                {awaitingSubmission ? 'CONFIRM EXTRACTED FIELDS' : 'SUBMIT DOCUMENT'}
              </p>
              <h2>
                {awaitingSubmission ? 'Review & confirm OCR' : 'Start verification'}
              </h2>
            </div>
            <ShieldCheck size={20} className="muted-icon" />
          </div>

          <p className="identity-form-description">
            {isDemo
              ? 'Walk through a simulated verification flow mirroring upload, OCR confirmation, pending review, and approval. Nothing is sent to the backend.'
              : awaitingSubmission
                ? 'Review the extracted structured fields below and correct any mistakes before confirming.'
                : 'Use a clear, readable image or PDF of a valid government-issued photo ID.'}
          </p>

          {isDemo ? (
            <div className="identity-form">
              <div className="identity-ocr-row" style={{ marginBottom: '10px' }}>
                <span className="identity-ocr-label">
                  Simulated verification workflow
                </span>
                <span className="demo-tag">Simulated</span>
              </div>

              {sampleStep === 'idle' && (
                <>
                  <label className="identity-field">
                    <span>Document type</span>
                    <select
                      value={documentType}
                      onChange={(event) => setDocumentType(event.target.value)}
                    >
                      {DOCUMENT_TYPES.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="identity-field">
                    <span>Issuing country code</span>
                    <input
                      type="text"
                      value={issuingCountry}
                      onChange={(event) =>
                        setIssuingCountry(event.target.value.toUpperCase())
                      }
                      maxLength={2}
                    />
                  </label>

                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => setSampleStep('uploaded')}
                  >
                    Try a sample submission
                  </button>
                </>
              )}

              {sampleStep === 'uploaded' && (
                <div className="identity-confirm-box">
                  <div className="identity-confirm-header">
                    <strong>1. Sample document uploaded (Simulated)</strong>
                    <span className="identity-status identity-status-warning">
                      Awaiting confirmation
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: '12px' }}>
                    Loaded sample fixture for {getDocumentLabel(documentType)} ({issuingCountry}). OCR extracted structured fields for review.
                  </p>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => setSampleStep('confirm')}
                  >
                    2. Review extracted OCR fields
                  </button>
                </div>
              )}

              {sampleStep === 'confirm' && (
                <div className="identity-confirm-box">
                  <div className="identity-confirm-header">
                    <strong>2. Confirm extracted fields (Simulated)</strong>
                    <span className="identity-confidence-label">
                      {formatConfidenceText(
                        DEMO_IDENTITY_OCR_SAMPLE.confidence.average_confidence,
                        DEMO_IDENTITY_OCR_SAMPLE.confidence.level,
                      )}
                    </span>
                  </div>

                  <p className="identity-confirm-note">
                    OCR can misread characters. Check every value carefully before confirming.
                  </p>

                  <label className="identity-field">
                    <span>Document number</span>
                    <input
                      type="text"
                      value={demoDocNumber}
                      onChange={(e) => setDemoDocNumber(e.target.value)}
                    />
                    <span className="identity-field-meta">
                      {getCheckStatusLabel(
                        DEMO_IDENTITY_OCR_SAMPLE.validation.checks.document_number,
                      )}
                    </span>
                  </label>

                  <label className="identity-field">
                    <span>Full name</span>
                    <input
                      type="text"
                      value={demoFullName}
                      onChange={(e) => setDemoFullName(e.target.value)}
                    />
                  </label>

                  <label className="identity-field">
                    <span>Date of birth (YYYY-MM-DD)</span>
                    <input
                      type="text"
                      value={demoDob}
                      onChange={(e) => setDemoDob(e.target.value)}
                    />
                  </label>

                  <label className="identity-field">
                    <span>Expiry date (YYYY-MM-DD, optional)</span>
                    <input
                      type="text"
                      value={demoExpiry}
                      onChange={(e) => setDemoExpiry(e.target.value)}
                    />
                  </label>

                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => {
                      submitDemoIdentitySample(documentType, issuingCountry)
                      setSampleStep('pending_review')
                      showToast('Simulated confirmation moved to Pending review.')
                    }}
                  >
                    3. Confirm &amp; submit (Demo)
                  </button>
                </div>
              )}

              {sampleStep === 'pending_review' && (
                <div className="identity-confirm-box">
                  <div className="identity-confirm-header">
                    <strong>3. Pending review (Simulated)</strong>
                    <span className="identity-status identity-status-pending">
                      Pending review
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: '12px' }}>
                    Added to your simulated submission history and simulated audit trail. Next, an administrator reviews the confirmed fields.
                  </p>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => setSampleStep('approved')}
                  >
                    4. Preview Approved state
                  </button>
                </div>
              )}

              {sampleStep === 'approved' && (
                <div className="identity-confirm-box">
                  <div className="identity-confirm-header">
                    <strong>4. Approved (Simulated)</strong>
                    <span className="identity-status identity-status-success">
                      Approved
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: '12px' }}>
                    Verification workflow complete in demo mode. No real files were uploaded.
                  </p>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => {
                      clearSensitiveOcrState()
                      setSampleStep('idle')
                    }}
                  >
                    Start another sample
                  </button>
                </div>
              )}
            </div>
          ) : awaitingSubmission ? (
            <form onSubmit={handleConfirmSubmission} className="identity-form">
              {error && (
                <div className="identity-alert identity-alert-error" role="alert">
                  <AlertCircle size={17} />
                  <span>{error}</span>
                </div>
              )}

              {notice && (
                <div className="identity-alert identity-alert-success" role="status">
                  <CheckCircle2 size={17} />
                  <span>{notice}</span>
                </div>
              )}

              {loadingPreview ? (
                <div className="identity-empty-state">
                  <LoaderCircle size={20} className="identity-spinner" />
                  <span>Loading extracted OCR fields...</span>
                </div>
              ) : (
                <div className="identity-confirm-box">
                  <div className="identity-confirm-header">
                    <strong>
                      {getDocumentLabel(awaitingSubmission.document_type)} (
                      {awaitingSubmission.issuing_country})
                    </strong>
                    <span className="identity-confidence-label">
                      {formatConfidenceText(
                        ocrPreview?.fields.confidence?.average_confidence ??
                          awaitingSubmission.ocr_confidence,
                        ocrPreview?.fields.confidence?.level,
                      )}
                    </span>
                  </div>

                  <p className="identity-confirm-note">
                    OCR can misread characters. Check every value carefully before confirming.
                  </p>

                  <label className="identity-field">
                    <span>Document number</span>
                    <input
                      type="text"
                      value={fieldDocNumber}
                      onChange={(event) => setFieldDocNumber(event.target.value)}
                      required
                      disabled={confirming}
                      aria-label="Document number"
                    />
                    <span className="identity-field-meta">
                      {getCheckStatusLabel(
                        ocrPreview?.fields.validation?.checks?.document_number,
                      )}
                    </span>
                  </label>

                  <label className="identity-field">
                    <span>Full name (as on document)</span>
                    <input
                      type="text"
                      value={fieldFullName}
                      onChange={(event) => setFieldFullName(event.target.value)}
                      disabled={confirming}
                      placeholder="Optional if not shown"
                      aria-label="Full name"
                    />
                  </label>

                  <label className="identity-field">
                    <span>Date of birth (YYYY-MM-DD)</span>
                    <input
                      type="text"
                      value={fieldDob}
                      onChange={(event) => setFieldDob(event.target.value)}
                      disabled={confirming}
                      placeholder="YYYY-MM-DD"
                      aria-label="Date of birth"
                    />
                    {ocrPreview?.fields.validation?.checks?.date_of_birth && (
                      <span className="identity-field-meta">
                        {getCheckStatusLabel(
                          ocrPreview.fields.validation.checks.date_of_birth,
                        )}
                      </span>
                    )}
                  </label>

                  <label className="identity-field">
                    <span>Expiry date (YYYY-MM-DD)</span>
                    <input
                      type="text"
                      value={fieldExpiry}
                      onChange={(event) => setFieldExpiry(event.target.value)}
                      disabled={confirming}
                      placeholder="YYYY-MM-DD (if applicable)"
                      aria-label="Expiry date"
                    />
                    {ocrPreview?.fields.validation?.checks?.expiry_date && (
                      <span className="identity-field-meta">
                        {getCheckStatusLabel(
                          ocrPreview.fields.validation.checks.expiry_date,
                        )}
                      </span>
                    )}
                  </label>

                  <button
                    type="submit"
                    className="primary-button identity-submit-button"
                    disabled={confirming || !fieldDocNumber.trim()}
                  >
                    {confirming ? (
                      <>
                        <LoaderCircle size={17} className="identity-spinner" />
                        Confirming submission...
                      </>
                    ) : (
                      <>
                        Confirm &amp; submit for review
                        <CheckCircle2 size={16} />
                      </>
                    )}
                  </button>
                </div>
              )}
            </form>
          ) : (
            <form onSubmit={handleUpload} className="identity-form">
              <label className="identity-field">
                <span>Document type</span>
                <select
                  value={documentType}
                  onChange={(event) => setDocumentType(event.target.value)}
                  disabled={uploading}
                >
                  {DOCUMENT_TYPES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="identity-field">
                <span>Issuing country code</span>
                <input
                  type="text"
                  value={issuingCountry}
                  onChange={(event) =>
                    setIssuingCountry(event.target.value.toUpperCase())
                  }
                  maxLength={2}
                  placeholder="IN"
                  disabled={uploading}
                  required
                />
              </label>

              <div className="identity-field">
                <span>Identity document</span>

                <label className="identity-file-dropzone">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/pdf,image/jpeg,image/png"
                    onChange={handleFileChange}
                    disabled={uploading}
                  />

                  <div className="identity-dropzone-icon">
                    {selectedFile ? (
                      <FileCheck2 size={21} />
                    ) : (
                      <FileImage size={21} />
                    )}
                  </div>

                  <div className="identity-dropzone-copy">
                    <strong>
                      {selectedFile
                        ? selectedFile.name
                        : 'Select PDF, JPEG, or PNG'}
                    </strong>
                    <span>
                      {selectedFile
                        ? `${Math.max(1, Math.round(selectedFile.size / 1024))} KB ready to submit`
                        : 'Maximum file size is 5 MB'}
                    </span>
                  </div>
                </label>
              </div>

              {error && (
                <div className="identity-alert identity-alert-error" role="alert">
                  <AlertCircle size={17} />
                  <span>{error}</span>
                </div>
              )}

              {notice && (
                <div className="identity-alert identity-alert-success" role="status">
                  <CheckCircle2 size={17} />
                  <span>{notice}</span>
                </div>
              )}

              {confirmedOutcome && (
                <div className="identity-confirm-box" role="status">
                  <div className="identity-confirm-header">
                    <strong>Submission confirmed</strong>
                    <span
                      className={`identity-status ${getStatusClass(confirmedOutcome.status)}`}
                    >
                      {STATUS_LABELS[confirmedOutcome.status] ??
                        confirmedOutcome.status}
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: '12px' }}>
                    {confirmedOutcome.status === 'UNDER_REVIEW'
                      ? 'Your submission has been routed for additional administrator verification.'
                      : 'Your submission is now in the administrator review queue. You will be notified once a decision is recorded.'}
                  </p>
                </div>
              )}

              <button
                type="submit"
                className="primary-button identity-submit-button"
                disabled={uploading || !selectedFile}
              >
                {uploading ? (
                  <>
                    <LoaderCircle size={17} className="identity-spinner" />
                    Submitting document
                  </>
                ) : (
                  <>
                    Submit for review
                    <Upload size={16} />
                  </>
                )}
              </button>

              <p className="identity-upload-disclaimer">
                Only submit your own document. Do not upload documents belonging
                to another person.
              </p>
            </form>
          )}
        </section>

        <section className="panel identity-process-panel">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">WHAT HAPPENS NEXT</p>
              <h2>Verification process</h2>
            </div>
            <Clock3 size={19} className="muted-icon" />
          </div>

          <div className="identity-process-list">
            <div className="identity-process-step">
              <span className="identity-process-number">01</span>
              <div>
                <strong>Secure submission</strong>
                <p>Your document is uploaded to private local storage.</p>
              </div>
            </div>

            <div className="identity-process-step">
              <span className="identity-process-number">02</span>
              <div>
                <strong>OCR assistance &amp; confirmation</strong>
                <p>
                  You review and confirm extracted fields before your submission
                  enters the review queue.
                </p>
              </div>
            </div>

            <div className="identity-process-step">
              <span className="identity-process-number">03</span>
              <div>
                <strong>Administrator review</strong>
                <p>
                  An authorized reviewer checks the submission and records a
                  decision.
                </p>
              </div>
            </div>

            <div className="identity-process-step">
              <span className="identity-process-number">04</span>
              <div>
                <strong>Verification credential</strong>
                <p>
                  Blockchain registration follows approval. Verification is
                  complete only after the required confirmation.
                </p>
              </div>
            </div>
          </div>

          <div className="identity-process-note">
            <LockKeyhole size={15} />
            Your identity details remain off-chain.
          </div>
        </section>
      </div>

      <section className="panel identity-history-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">YOUR RECORDS</p>
            <h2>Submission history</h2>
          </div>

          <button
            type="button"
            className="identity-refresh-button"
            onClick={() => void loadSubmissions(true)}
            disabled={refreshing || loading}
          >
            <RefreshCw
              size={15}
              className={refreshing ? 'identity-spinner' : ''}
            />
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="identity-empty-state">
            <LoaderCircle size={22} className="identity-spinner" />
            <span>Loading your submissions...</span>
          </div>
        ) : error && submissions.length === 0 ? (
          <div className="identity-empty-state identity-empty-error">
            <AlertCircle size={22} />
            <span>{error}</span>
          </div>
        ) : submissions.length === 0 ? (
          <div className="identity-empty-state">
            <FileText size={24} />
            <strong>No identity submissions yet</strong>
            <span>Your submitted documents will appear here.</span>
          </div>
        ) : (
          <div className="identity-submission-list">
            {submissions.map((submission) => (
              <SubmissionCard
                key={submission.id}
                submission={submission}
                onSelectAwaiting={
                  !isDemo ? (sub) => void openConfirmationStep(sub) : undefined
                }
              />
            ))}
          </div>
        )}
      </section>

      <footer className="page-footer">
        <span>
          CREATORXDR <span className="footer-dot">•</span> CREATOR SECURITY PLATFORM
        </span>
        <span>
          PRIVATE IDENTITY WORKFLOW <span className="footer-version">v0.1.0</span>
        </span>
      </footer>
    </div>
  )
}
