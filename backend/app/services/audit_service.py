
import hashlib
import hmac
import logging
import re
from typing import Optional

from flask import current_app

from app.extensions import db
from app.models.admin_audit import AdminAuditLog
from app.blockchain.hashing import (
    HASH_VERSION_V2,
    hash_audit_event,
)


logger = logging.getLogger(__name__)

ALLOWED_ACTOR_ROLES = {"ADMIN", "CREATOR", "SYSTEM", "ANONYMOUS"}
SYSTEM_OR_ANONYMOUS_ROLES = {"SYSTEM", "ANONYMOUS"}

ALLOWED_RESOURCE_TYPES = {
    "USER",
    "SOCIAL_PROFILE",
    "MONITORED_PROFILE",
    "THREAT_DETECTION",
    "VERIFICATION_SUBMISSION",
    "SECURITY_REPORT",
    "AUDIT_EVENT",
    "URL_SCAN",
}

# IMPORTANT: batch_service.py currently selects all AdminAuditLog rows matching
# HASH_VERSION without an event_type filter. Do NOT switch HASH_VERSION in
# blockchain/hashing.py to HASH_VERSION_V2 until batch_service.py adds an
# explicit event_type allowlist so high-volume auth events (LOGIN_FAILED,
# LOGIN_SUCCEEDED, OTP_RESENT, PASSWORD_RESET_REQUESTED) are never anchored.
AUDIT_EVENT_TYPES = {
    "REGISTER",
    "LOGIN_SUCCEEDED",
    "LOGIN_FAILED",
    "EMAIL_VERIFIED",
    "EMAIL_VERIFICATION_FAILED",
    "OTP_RESENT",
    "PASSWORD_RESET_REQUESTED",
    "PASSWORD_RESET_COMPLETED",
    "PASSWORD_RESET_FAILED",
    "LOGOUT",
    "REFRESH_TOKEN_REUSE_DETECTED",
    "DOCUMENT_UPLOADED",
    "DOCUMENT_QUARANTINED",
    "OCR_CONFIRMED",
    "OCR_VALIDATION_FAILED",
    "DOCUMENT_RETENTION_PURGED",
    "IDENTITY_DOCUMENT_RETENTION_RUN",
    "THREAT_IMAGE_RETENTION_RUN",
    "URL_SCANNED",
    "URL_SCAN_RETENTION_RUN",
}

ALLOWED_OUTCOMES = {
    "SUCCESS",
    "FAILED",
    "REUSE_DETECTED",
    "APPLIED",
    "QUARANTINED",
}

ALLOWED_REASONS = {
    "INVALID_CREDENTIALS",
    "INACTIVE_ACCOUNT",
    "EMAIL_UNVERIFIED",
    "INVALID_REQUEST",
    "ALREADY_VERIFIED",
    "NO_ACTIVE_CHALLENGE",
    "OTP_INVALID",
    "OTP_EXPIRED",
    "OTP_ALREADY_USED",
    "OTP_MAX_ATTEMPTS",
    "RESET_TOKEN_INVALID",
    "ACCOUNT_UNAVAILABLE",
    "RATE_LIMITED",
    "INVALID_MAGIC_BYTES",
    "MIME_MISMATCH",
    "EXTENSION_MISMATCH",
    "SUSPICIOUS_PDF_ACTIVE_CONTENT",
    "ENCRYPTED_PDF",
    "EMPTY_PDF",
    "CORRUPTED_PDF",
    "IMAGE_FORMAT_MISMATCH",
    "IMAGE_PIXEL_LIMIT_EXCEEDED",
    "IMAGE_DECOMPRESSION_BOMB",
    "CORRUPTED_IMAGE",
    "INVALID_PAN_FORMAT",
    "INVALID_AADHAAR_FORMAT",
    "INVALID_PASSPORT_FORMAT",
    "INVALID_DOCUMENT_NUMBER",
    "INVALID_DATE_OF_BIRTH",
    "INVALID_EXPIRY_DATE",
    "INVALID_FULL_NAME",
    "UNKNOWN_FIELD",
    "OCR_DATA_MISSING",
    "RETENTION_EXPIRED_DRAFT",
    "RETENTION_EXPIRED_QUARANTINED",
    "RETENTION_EXPIRED_REJECTED",
    "RETENTION_EXPIRED_APPROVED",
}

# Only these metadata keys can enter the audit record and its hash.
ALLOWED_METADATA_KEYS = {
    "platform",
    "status",
    "risk_level",
    "decision",
    "source",
    "verification_status",
    "investigation_status",
    "outcome",
    "reason",
    "method",
    "document_type",
    "email_hmac",
    "expired_cleared",
    "orphans_deleted",
    "missing_files",
    "skipped",
    "retention_days",
    "risk_score",
    "signal_count",
}


class AuditServiceError(ValueError):
    """Raised when an audit event contains invalid data."""


def compute_email_hmac(email: Optional[str]) -> Optional[str]:
    """Compute a keyed HMAC-SHA256 digest of a normalized email address."""
    if not isinstance(email, str):
        return None

    normalized = email.strip().lower()
    if not normalized:
        return None

    key = current_app.config.get("AUDIT_HMAC_KEY")
    if not key:
        if not current_app.config.get("DEBUG") and not current_app.config.get("TESTING"):
            raise AuditServiceError("AUDIT_HMAC_KEY is not configured.")
        key = "creatorxdr-dev-audit-hmac-key"

    payload = f"audit-email-v1:{normalized}".encode("utf-8")
    return hmac.new(key.encode("utf-8"), payload, hashlib.sha256).hexdigest()


def _sanitize_metadata(metadata):
    if metadata is None:
        return {}

    if not isinstance(metadata, dict):
        raise AuditServiceError("Metadata must be a dictionary.")

    unexpected = set(metadata) - ALLOWED_METADATA_KEYS

    if unexpected:
        raise AuditServiceError(
            f"Unsupported metadata fields: {sorted(unexpected)}"
        )

    sanitized = {}

    for key, value in metadata.items():
        if not isinstance(value, (str, int, float, bool)) and value is not None:
            raise AuditServiceError(
                f"Invalid metadata value for '{key}'."
            )

        if isinstance(value, str):
            value = value.strip()

            if len(value) > 100:
                raise AuditServiceError(
                    f"Metadata value for '{key}' is too long."
                )

        if key == "outcome" and value is not None:
            if value not in ALLOWED_OUTCOMES:
                raise AuditServiceError("Unsupported audit outcome constant.")

        if key == "reason" and value is not None:
            if value not in ALLOWED_REASONS:
                raise AuditServiceError("Unsupported audit reason constant.")

        if key == "email_hmac" and value is not None:
            if not isinstance(value, str) or not re.fullmatch(r"[0-9a-f]{64}", value):
                raise AuditServiceError("Invalid email_hmac format.")

        sanitized[key] = value

    return sanitized


def record_audit_event(
    *,
    actor_id: Optional[str] = None,
    actor_role: str,
    event_type: str,
    resource_type: str,
    resource_id: Optional[str] = None,
    metadata: Optional[dict] = None,
    submission_id: Optional[str] = None,
):
    """
    Create a v2 audit event.

    This function flushes but does not commit.
    The calling route must commit the audit event
    together with the action being recorded.
    """

    if actor_role not in ALLOWED_ACTOR_ROLES:
        raise AuditServiceError("Invalid actor role.")

    if actor_role in SYSTEM_OR_ANONYMOUS_ROLES:
        if actor_id is not None and (not isinstance(actor_id, str) or not actor_id.strip()):
            raise AuditServiceError("Invalid actor ID.")
        normalized_actor_id = actor_id.strip() if isinstance(actor_id, str) else None
    else:
        if not isinstance(actor_id, str) or not actor_id.strip():
            raise AuditServiceError("Actor ID is required.")
        normalized_actor_id = actor_id.strip()

    if not isinstance(event_type, str) or not re.fullmatch(
        r"[A-Z][A-Z0-9_]{1,49}", event_type
    ):
        raise AuditServiceError("Invalid event type.")

    if resource_type not in ALLOWED_RESOURCE_TYPES:
        raise AuditServiceError("Invalid resource type.")

    if resource_id is not None:
        if not isinstance(resource_id, str) or not resource_id.strip():
            raise AuditServiceError("Invalid resource ID.")
        normalized_resource_id = resource_id.strip()
    else:
        normalized_resource_id = None

    safe_metadata = _sanitize_metadata(metadata)

    audit_log = AdminAuditLog(
        actor_id=normalized_actor_id,
        actor_role=actor_role,
        admin_id=normalized_actor_id if actor_role == "ADMIN" else None,
        submission_id=submission_id,
        event_type=event_type,
        resource_type=resource_type,
        resource_id=normalized_resource_id,
        event_metadata=safe_metadata,
        hash_version=HASH_VERSION_V2,
    )

    db.session.add(audit_log)
    db.session.flush()

    audit_log.event_hash = hash_audit_event(audit_log)

    return audit_log


def record_audit_event_safe(
    *,
    actor_id: Optional[str] = None,
    actor_role: str,
    event_type: str,
    resource_type: str,
    resource_id: Optional[str] = None,
    metadata: Optional[dict] = None,
    submission_id: Optional[str] = None,
):
    """
    Record an audit event inside a savepoint so an audit write failure
    never rolls back the caller's main transaction. Fails open and logs
    without PII.
    """
    try:
        with db.session.begin_nested():
            return record_audit_event(
                actor_id=actor_id,
                actor_role=actor_role,
                event_type=event_type,
                resource_type=resource_type,
                resource_id=resource_id,
                metadata=metadata,
                submission_id=submission_id,
            )
    except Exception:
        logger.exception(
            "Audit event write failed: event_type=%s resource_type=%s actor_role=%s",
            event_type,
            resource_type,
            actor_role,
        )
        return None
