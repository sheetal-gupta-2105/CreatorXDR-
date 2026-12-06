"""Structure-only URL analyzer (no network, no Flask, no DB imports)."""

from __future__ import annotations

import ipaddress
import logging
import re
from dataclasses import dataclass
from typing import Any, Mapping
from urllib.parse import unquote, urlsplit

logger = logging.getLogger(__name__)

MAX_URL_LENGTH = 2048
MAX_HOST_LENGTH = 255
MAX_PATH_LENGTH = 512

DISCLAIMER_TEXT = (
    "Indicator for review, not a verdict. "
    "A low score does not mean a link is safe."
)

SIGNAL_EXPLANATIONS: dict[str, str] = {
    "NOT_HTTPS": "Uses HTTP instead of HTTPS, so transport is unencrypted.",
    "LONG_URL": "Full URL is unusually long, which can obscure the destination.",
    "MANY_SUBDOMAINS": "Hostname has more than 3 dot-separated labels.",
    "IP_HOST": "Uses a literal IP address instead of a domain name.",
    "USERINFO_AT": "Contains embedded userinfo or an '@' before the host.",
    "MANY_HYPHENS": "Hostname contains 2 or more hyphens.",
    "SUSPICIOUS_KEYWORD": (
        "Contains a sensitive action keyword (such as login, verify, sponsor, "
        "secure, or account) in the host or path; legitimate sites may also "
        "use these words."
    ),
    "MANY_DIGITS": "Hostname contains 6 or more digits.",
    "UNCOMMON_TLD": "Uses a top-level domain configured as uncommon.",
    "KNOWN_BAD": "Host matches a configured known-bad domain.",
}

_DEFAULT_SUSPICIOUS_KEYWORDS = ("login", "verify", "sponsor", "secure", "account")
_DEFAULT_UNCOMMON_TLDS = ("xyz", "top", "click", "work", "tk", "gq", "ml", "cf")
_DEFAULT_KNOWN_BAD_DOMAINS = (
    "malware.example",
    "phishing.example",
    "scam.example",
)

_HOST_LABEL_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
_EMAIL_IN_PATH_RE = re.compile(
    r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"
)
_PHONE_IN_PATH_RE = re.compile(
    r"(?:"
    r"\+\d{1,3}[\s.-]?(?:\(?\d{2,4}\)?[\s.-]?){1,2}\d{3,4}[\s.-]?\d{3,4}"
    r"|"
    r"\(\d{2,4}\)[\s.-]?\d{3,4}[\s.-]?\d{3,4}"
    r"|"
    r"(?<!\d)\d{3}[\s.-]\d{3,4}[\s.-]\d{4}(?!\d)"
    r"|"
    r"(?<!\d)\d{10,15}(?!\d)"
    r")"
)


class UrlValidationError(ValueError):
    """Raised when an input URL fails validation."""

    def __init__(self, message: str, *, status_code: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


@dataclass(frozen=True)
class UrlScanConfig:
    weight_not_https: int = 25
    weight_long_url: int = 15
    long_url_threshold: int = 75
    weight_many_subdomains: int = 15
    max_subdomain_labels: int = 3
    weight_ip_host: int = 35
    weight_userinfo_at: int = 25
    weight_many_hyphens: int = 10
    min_hyphens: int = 2
    weight_suspicious_keyword: int = 20
    suspicious_keywords: tuple[str, ...] = _DEFAULT_SUSPICIOUS_KEYWORDS
    weight_many_digits: int = 10
    min_digits: int = 6
    weight_uncommon_tld: int = 15
    uncommon_tlds: tuple[str, ...] = _DEFAULT_UNCOMMON_TLDS
    known_bad_domains: tuple[str, ...] = _DEFAULT_KNOWN_BAD_DOMAINS
    known_bad_min_score: int = 90
    threshold_medium: int = 30
    threshold_high: int = 60


@dataclass(frozen=True)
class UrlAnalysisResult:
    scheme: str
    host: str
    path: str
    path_truncated: bool
    normalized_url: str
    risk_score: int
    risk_level: str
    signals: list[str]
    known_bad: bool
    needs_review: bool
    limited_confidence: bool
    query_ignored: bool
    credentials_ignored: bool


def _parse_non_negative_int(
    mapping: Mapping[str, Any],
    key: str,
    default: int,
    *,
    minimum: int = 0,
    maximum: int | None = None,
) -> int:
    if key not in mapping or mapping[key] is None or mapping[key] == "":
        return default
    raw = mapping[key]
    if isinstance(raw, bool):
        logger.warning("Invalid %s config value; falling back to default %s.", key, default)
        return default
    try:
        value = int(raw)
    except (TypeError, ValueError):
        logger.warning("Invalid %s config value; falling back to default %s.", key, default)
        return default

    if value < minimum or (maximum is not None and value > maximum):
        logger.warning("Out-of-range %s config value; falling back to default %s.", key, default)
        return default
    return value


def _parse_csv_tokens(
    mapping: Mapping[str, Any],
    key: str,
    default: tuple[str, ...],
) -> tuple[str, ...]:
    if key not in mapping or mapping[key] is None:
        return default
    raw = mapping[key]
    if isinstance(raw, str):
        items = [part.strip().lower().lstrip(".") for part in raw.split(",")]
    elif isinstance(raw, (list, tuple, set)):
        items = [str(part).strip().lower().lstrip(".") for part in raw]
    else:
        logger.warning("Invalid %s list config; falling back to default.", key)
        return default

    cleaned = tuple(dict.fromkeys(item for item in items if item))
    if not cleaned:
        logger.warning("Empty %s list config; falling back to default.", key)
        return default
    return cleaned


def load_urlscan_config(mapping: Mapping[str, Any] | None = None) -> UrlScanConfig:
    """Load and validate URL scanner config from a mapping (e.g. app.config)."""
    if not mapping:
        return UrlScanConfig()

    defaults = UrlScanConfig()

    threshold_medium = _parse_non_negative_int(
        mapping, "URLSCAN_THRESHOLD_MEDIUM", defaults.threshold_medium, minimum=1, maximum=99
    )
    threshold_high = _parse_non_negative_int(
        mapping, "URLSCAN_THRESHOLD_HIGH", defaults.threshold_high, minimum=2, maximum=100
    )
    if threshold_medium >= threshold_high:
        logger.warning(
            "Invalid URLSCAN threshold ordering (medium >= high); falling back to defaults."
        )
        threshold_medium = defaults.threshold_medium
        threshold_high = defaults.threshold_high

    return UrlScanConfig(
        weight_not_https=_parse_non_negative_int(
            mapping, "URLSCAN_WEIGHT_NOT_HTTPS", defaults.weight_not_https
        ),
        weight_long_url=_parse_non_negative_int(
            mapping, "URLSCAN_WEIGHT_LONG_URL", defaults.weight_long_url
        ),
        long_url_threshold=_parse_non_negative_int(
            mapping, "URLSCAN_LONG_URL_THRESHOLD", defaults.long_url_threshold, minimum=1
        ),
        weight_many_subdomains=_parse_non_negative_int(
            mapping, "URLSCAN_WEIGHT_MANY_SUBDOMAINS", defaults.weight_many_subdomains
        ),
        max_subdomain_labels=_parse_non_negative_int(
            mapping, "URLSCAN_MAX_SUBDOMAIN_LABELS", defaults.max_subdomain_labels, minimum=1
        ),
        weight_ip_host=_parse_non_negative_int(
            mapping, "URLSCAN_WEIGHT_IP_HOST", defaults.weight_ip_host
        ),
        weight_userinfo_at=_parse_non_negative_int(
            mapping, "URLSCAN_WEIGHT_USERINFO_AT", defaults.weight_userinfo_at
        ),
        weight_many_hyphens=_parse_non_negative_int(
            mapping, "URLSCAN_WEIGHT_MANY_HYPHENS", defaults.weight_many_hyphens
        ),
        min_hyphens=_parse_non_negative_int(
            mapping, "URLSCAN_MIN_HYPHENS", defaults.min_hyphens, minimum=1
        ),
        weight_suspicious_keyword=_parse_non_negative_int(
            mapping, "URLSCAN_WEIGHT_SUSPICIOUS_KEYWORD", defaults.weight_suspicious_keyword
        ),
        suspicious_keywords=_parse_csv_tokens(
            mapping, "URLSCAN_SUSPICIOUS_KEYWORDS", defaults.suspicious_keywords
        ),
        weight_many_digits=_parse_non_negative_int(
            mapping, "URLSCAN_WEIGHT_MANY_DIGITS", defaults.weight_many_digits
        ),
        min_digits=_parse_non_negative_int(
            mapping, "URLSCAN_MIN_DIGITS", defaults.min_digits, minimum=1
        ),
        weight_uncommon_tld=_parse_non_negative_int(
            mapping, "URLSCAN_WEIGHT_UNCOMMON_TLD", defaults.weight_uncommon_tld
        ),
        uncommon_tlds=_parse_csv_tokens(
            mapping, "URLSCAN_UNCOMMON_TLDS", defaults.uncommon_tlds
        ),
        known_bad_domains=_parse_csv_tokens(
            mapping, "URLSCAN_KNOWN_BAD_DOMAINS", defaults.known_bad_domains
        ),
        known_bad_min_score=_parse_non_negative_int(
            mapping, "URLSCAN_KNOWN_BAD_MIN_SCORE", defaults.known_bad_min_score, minimum=0, maximum=100
        ),
        threshold_medium=threshold_medium,
        threshold_high=threshold_high,
    )


def _is_valid_dotted_domain(host: str) -> bool:
    if not host or len(host) > MAX_HOST_LENGTH or "." not in host:
        return False
    labels = host.split(".")
    if any(not label or not _HOST_LABEL_RE.fullmatch(label) for label in labels):
        return False
    return True


def _contains_sensitive_path_pii(path: str) -> bool:
    candidates = (path, unquote(path))
    for text in candidates:
        if _EMAIL_IN_PATH_RE.search(text) or _PHONE_IN_PATH_RE.search(text):
            return True
    return False


def explain_signals(signal_codes: list[str]) -> list[dict[str, str]]:
    """Expand signal codes into code + short plain-language explanation."""
    return [
        {
            "code": code,
            "explanation": SIGNAL_EXPLANATIONS.get(
                code, "Structural indicator flagged for review."
            ),
        }
        for code in signal_codes
    ]


def analyze_url(
    raw_url: Any,
    config: UrlScanConfig | None = None,
) -> UrlAnalysisResult:
    """Validate, normalize, and structurally score an HTTP/HTTPS URL."""
    cfg = config or UrlScanConfig()

    if not isinstance(raw_url, str) or not raw_url:
        raise UrlValidationError("A valid URL string is required.", status_code=400)

    if len(raw_url) > MAX_URL_LENGTH:
        raise UrlValidationError(
            f"URL exceeds maximum length of {MAX_URL_LENGTH} characters.",
            status_code=400,
        )

    if any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in raw_url):
        raise UrlValidationError(
            "URL must not contain whitespace or control characters.",
            status_code=400,
        )

    try:
        parsed = urlsplit(raw_url)
    except ValueError as exc:
        raise UrlValidationError("Invalid URL format.", status_code=400) from exc

    scheme = (parsed.scheme or "").lower()
    if scheme not in {"http", "https"}:
        raise UrlValidationError(
            "Only http and https URLs are supported.",
            status_code=400,
        )

    if not parsed.netloc:
        raise UrlValidationError("URL must include a valid host.", status_code=400)

    try:
        _ = parsed.port
    except ValueError as exc:
        raise UrlValidationError("Invalid port in URL.", status_code=400) from exc

    raw_hostname = parsed.hostname
    if not raw_hostname:
        raise UrlValidationError("URL must include a valid host.", status_code=400)

    host = raw_hostname.lower().rstrip(".")
    if not host or len(host) > MAX_HOST_LENGTH:
        raise UrlValidationError("URL host is invalid.", status_code=400)

    is_ip = False
    is_ipv6 = False
    try:
        ip_obj = ipaddress.ip_address(host)
        is_ip = True
        is_ipv6 = ip_obj.version == 6
    except ValueError:
        if not _is_valid_dotted_domain(host):
            raise UrlValidationError(
                "URL host must be a valid dotted domain or IP address.",
                status_code=400,
            )

    if is_ipv6:
        host_part = parsed.netloc.rsplit("@", 1)[-1]
        if not host_part.startswith("["):
            raise UrlValidationError(
                "IPv6 hosts must be enclosed in brackets.",
                status_code=400,
            )

    raw_path = parsed.path or ""
    if _contains_sensitive_path_pii(raw_path):
        raise UrlValidationError(
            "URL path appears to contain personal contact information.",
            status_code=422,
        )

    credentials_ignored = bool(
        parsed.username is not None
        or parsed.password is not None
        or "@" in parsed.netloc
    )
    query_ignored = bool(parsed.query)

    path_truncated = len(raw_path) > MAX_PATH_LENGTH
    stored_path = raw_path[:MAX_PATH_LENGTH]
    display_host = f"[{host}]" if is_ipv6 else host
    normalized_url = f"{scheme}://{display_host}{stored_path}"

    signals: list[str] = []
    score = 0

    if scheme != "https":
        signals.append("NOT_HTTPS")
        score += cfg.weight_not_https

    if len(raw_url) > cfg.long_url_threshold:
        signals.append("LONG_URL")
        score += cfg.weight_long_url

    if not is_ip and len(host.split(".")) > cfg.max_subdomain_labels:
        signals.append("MANY_SUBDOMAINS")
        score += cfg.weight_many_subdomains

    if is_ip:
        signals.append("IP_HOST")
        score += cfg.weight_ip_host

    if credentials_ignored:
        signals.append("USERINFO_AT")
        score += cfg.weight_userinfo_at

    if host.count("-") >= cfg.min_hyphens:
        signals.append("MANY_HYPHENS")
        score += cfg.weight_many_hyphens

    keyword_target = f"{host}{raw_path}".lower()
    if any(kw in keyword_target for kw in cfg.suspicious_keywords):
        signals.append("SUSPICIOUS_KEYWORD")
        score += cfg.weight_suspicious_keyword

    if sum(1 for ch in host if ch.isdigit()) >= cfg.min_digits:
        signals.append("MANY_DIGITS")
        score += cfg.weight_many_digits

    if not is_ip:
        tld = host.rsplit(".", 1)[-1]
        if tld in cfg.uncommon_tlds:
            signals.append("UNCOMMON_TLD")
            score += cfg.weight_uncommon_tld

    known_bad = False
    if not is_ip:
        for bad_domain in cfg.known_bad_domains:
            if host == bad_domain or host.endswith(f".{bad_domain}"):
                known_bad = True
                break

    if known_bad:
        signals.append("KNOWN_BAD")
        score = max(score, cfg.known_bad_min_score)

    score = min(100, max(0, score))

    if score >= cfg.threshold_high:
        risk_level = "HIGH"
    elif score >= cfg.threshold_medium:
        risk_level = "MEDIUM"
    else:
        risk_level = "LOW"

    return UrlAnalysisResult(
        scheme=scheme,
        host=host,
        path=stored_path,
        path_truncated=path_truncated,
        normalized_url=normalized_url,
        risk_score=score,
        risk_level=risk_level,
        signals=signals,
        known_bad=known_bad,
        needs_review=risk_level in {"MEDIUM", "HIGH"},
        limited_confidence=True,
        query_ignored=query_ignored,
        credentials_ignored=credentials_ignored,
    )
