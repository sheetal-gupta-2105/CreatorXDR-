import type { UrlRiskLevel, UrlScanResult, UrlScanSignal } from '../services/urlScanApi'

const MAX_URL_LENGTH = 2048
const MAX_PATH_LENGTH = 512
const DISCLAIMER_TEXT =
  'Indicator for review, not a verdict. A low score does not mean a link is safe.'

const SUSPICIOUS_KEYWORDS = ['login', 'verify', 'sponsor', 'secure', 'account']
const UNCOMMON_TLDS = new Set(['xyz', 'top', 'click', 'work', 'tk', 'gq', 'ml', 'cf'])
const KNOWN_BAD_DOMAINS = ['malware.example', 'phishing.example', 'scam.example']

const SIGNAL_EXPLANATIONS: Record<string, string> = {
  NOT_HTTPS: 'Uses HTTP instead of HTTPS, so transport is unencrypted.',
  LONG_URL: 'Full URL is unusually long, which can obscure the destination.',
  MANY_SUBDOMAINS: 'Hostname has more than 3 dot-separated labels.',
  IP_HOST: 'Uses a literal IP address instead of a domain name.',
  USERINFO_AT: "Contains embedded userinfo or an '@' before the host.",
  MANY_HYPHENS: 'Hostname contains 2 or more hyphens.',
  SUSPICIOUS_KEYWORD:
    'Contains a sensitive action keyword (such as login, verify, sponsor, secure, or account) in the host or path; legitimate sites may also use these words.',
  MANY_DIGITS: 'Hostname contains 6 or more digits.',
  UNCOMMON_TLD: 'Uses a top-level domain configured as uncommon.',
  KNOWN_BAD: 'Host matches a configured known-bad domain.',
}

const HOST_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/
const EMAIL_IN_PATH_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/
const PHONE_IN_PATH_RE =
  /(?:\+\d{1,3}[\s.-]?(?:\(?\d{2,4}\)?[\s.-]?){1,2}\d{3,4}[\s.-]?\d{3,4}|\(\d{2,4}\)[\s.-]?\d{3,4}[\s.-]?\d{3,4}|(?<!\d)\d{3}[\s.-]\d{3,4}[\s.-]\d{4}(?!\d)|(?<!\d)\d{10,15}(?!\d))/

function isValidIpv4(host: string): boolean {
  if (!IPV4_RE.test(host)) return false
  return host.split('.').every((part) => {
    const n = Number(part)
    return Number.isInteger(n) && n >= 0 && n <= 255
  })
}

function isValidDottedDomain(host: string): boolean {
  if (!host || host.length > 255 || !host.includes('.')) return false
  const labels = host.split('.')
  return labels.every((label) => label.length > 0 && HOST_LABEL_RE.test(label))
}

export class DemoUrlValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DemoUrlValidationError'
  }
}

export function analyzeDemoUrl(rawUrl: string): UrlScanResult {
  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new DemoUrlValidationError('A valid URL string is required.')
  }

  if (rawUrl.length > MAX_URL_LENGTH) {
    throw new DemoUrlValidationError(
      `URL exceeds maximum length of ${MAX_URL_LENGTH} characters.`,
    )
  }

  for (let i = 0; i < rawUrl.length; i += 1) {
    const code = rawUrl.charCodeAt(i)
    if (code < 32 || code === 127 || /\s/.test(rawUrl[i])) {
      throw new DemoUrlValidationError(
        'URL must not contain whitespace or control characters.',
      )
    }
  }

  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new DemoUrlValidationError('Invalid URL format.')
  }

  const scheme = parsed.protocol.replace(':', '').toLowerCase()
  if (scheme !== 'http' && scheme !== 'https') {
    throw new DemoUrlValidationError('Only http and https URLs are supported.')
  }

  const rawHostname = parsed.hostname.toLowerCase().replace(/\.+$/, '')
  if (!rawHostname) {
    throw new DemoUrlValidationError('URL must include a valid host.')
  }

  const isBracketedIpv6 = rawHostname.startsWith('[') && rawHostname.endsWith(']')
  const host = isBracketedIpv6 ? rawHostname.slice(1, -1) : rawHostname
  const isIp = isValidIpv4(host) || isBracketedIpv6

  if (!isIp && !isValidDottedDomain(host)) {
    throw new DemoUrlValidationError(
      'URL host must be a valid dotted domain or IP address.',
    )
  }

  const rawPath = parsed.pathname || ''
  let decodedPath = rawPath
  try {
    decodedPath = decodeURIComponent(rawPath)
  } catch {
    decodedPath = rawPath
  }

  if (
    EMAIL_IN_PATH_RE.test(rawPath) ||
    EMAIL_IN_PATH_RE.test(decodedPath) ||
    PHONE_IN_PATH_RE.test(rawPath) ||
    PHONE_IN_PATH_RE.test(decodedPath)
  ) {
    throw new DemoUrlValidationError(
      'URL path appears to contain personal contact information.',
    )
  }

  const credentialsIgnored = Boolean(parsed.username || parsed.password)
  const queryIgnored = Boolean(parsed.search && parsed.search.length > 1)
  const pathTruncated = rawPath.length > MAX_PATH_LENGTH
  const storedPath = rawPath.slice(0, MAX_PATH_LENGTH)
  const displayHost = isBracketedIpv6 ? `[${host}]` : host
  const normalizedUrl = `${scheme}://${displayHost}${storedPath}`

  const signalCodes: string[] = []
  let score = 0

  if (scheme !== 'https') {
    signalCodes.push('NOT_HTTPS')
    score += 25
  }

  if (rawUrl.length > 75) {
    signalCodes.push('LONG_URL')
    score += 15
  }

  if (!isIp && host.split('.').length > 3) {
    signalCodes.push('MANY_SUBDOMAINS')
    score += 15
  }

  if (isIp) {
    signalCodes.push('IP_HOST')
    score += 35
  }

  if (credentialsIgnored) {
    signalCodes.push('USERINFO_AT')
    score += 25
  }

  if ((host.match(/-/g) ?? []).length >= 2) {
    signalCodes.push('MANY_HYPHENS')
    score += 10
  }

  const keywordTarget = `${host}${rawPath}`.toLowerCase()
  if (SUSPICIOUS_KEYWORDS.some((kw) => keywordTarget.includes(kw))) {
    signalCodes.push('SUSPICIOUS_KEYWORD')
    score += 20
  }

  if ((host.match(/\d/g) ?? []).length >= 6) {
    signalCodes.push('MANY_DIGITS')
    score += 10
  }

  if (!isIp) {
    const tld = host.split('.').pop() ?? ''
    if (UNCOMMON_TLDS.has(tld)) {
      signalCodes.push('UNCOMMON_TLD')
      score += 15
    }
  }

  const knownBad =
    !isIp &&
    KNOWN_BAD_DOMAINS.some(
      (bad) => host === bad || host.endsWith(`.${bad}`),
    )

  if (knownBad) {
    signalCodes.push('KNOWN_BAD')
    score = Math.max(score, 90)
  }

  score = Math.min(100, Math.max(0, score))

  let riskLevel: UrlRiskLevel = 'LOW'
  if (score >= 60) {
    riskLevel = 'HIGH'
  } else if (score >= 30) {
    riskLevel = 'MEDIUM'
  }

  const signals: UrlScanSignal[] = signalCodes.map((code) => ({
    code,
    explanation:
      SIGNAL_EXPLANATIONS[code] ?? 'Structural indicator flagged for review.',
  }))

  return {
    id: `demo-urlscan-${Date.now()}`,
    normalized_url: normalizedUrl,
    path_truncated: pathTruncated,
    risk_level: riskLevel,
    risk_score: score,
    signals,
    known_bad: knownBad,
    needs_review: riskLevel === 'MEDIUM' || riskLevel === 'HIGH',
    limited_confidence: true,
    disclaimer: DISCLAIMER_TEXT,
    query_ignored: queryIgnored,
    credentials_ignored: credentialsIgnored,
    created_at: new Date().toISOString(),
  }
}
