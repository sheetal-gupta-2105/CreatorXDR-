
import re
from typing import Optional

from app.extensions import db
from app.models.admin_audit import AdminAuditLog
from app.blockchain.hashing import (
    HASH_VERSION_V2,
    hash_audit_event,
)


ALLOWED_ACTOR_ROLES = {"ADMIN", "CREATOR"}

ALLOWED_RESOURCE_TYPES = {
    "USER",
    "SOCIAL_PROFILE",
    "MONITORED_PROFILE",
    "THREAT_DETECTION",
    "VERIFICATION_SUBMISSION",
    "SECURITY_REPORT",
    "AUDIT_EVENT",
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
}


class AuditServiceError(ValueError):
    """Raised when an audit event contains invalid data."""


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

        sanitized[key] = value

    return sanitized


def record_audit_event(
    *,
    actor_id: str,
    actor_role: str,
    event_type: str,
    resource_type: str,
    resource_id: str,
    metadata: Optional[dict] = None,
    submission_id: Optional[str] = None,
):
    """
    Create a v2 audit event.

    This function flushes but does not commit.
    The calling route must commit the audit event
    together with the action being recorded.
    """

    if not actor_id:
        raise AuditServiceError("Actor ID is required.")

    if actor_role not in ALLOWED_ACTOR_ROLES:
        raise AuditServiceError("Invalid actor role.")

    if not isinstance(event_type, str) or not re.fullmatch(
        r"[A-Z][A-Z0-9_]{1,49}", event_type
    ):
        raise AuditServiceError("Invalid event type.")

    if resource_type not in ALLOWED_RESOURCE_TYPES:
        raise AuditServiceError("Invalid resource type.")

    if not isinstance(resource_id, str) or not resource_id.strip():
        raise AuditServiceError("Resource ID is required.")

    safe_metadata = _sanitize_metadata(metadata)

    audit_log = AdminAuditLog(
        actor_id=actor_id,
        actor_role=actor_role,
        admin_id=actor_id if actor_role == "ADMIN" else None,
        submission_id=submission_id,
        event_type=event_type,
        resource_type=resource_type,
        resource_id=resource_id,
        event_metadata=safe_metadata,
        hash_version=HASH_VERSION_V2,
    )

    db.session.add(audit_log)
    db.session.flush()

    audit_log.event_hash = hash_audit_event(audit_log)

    return audit_log
