
import hashlib
import json
from datetime import datetime, timezone
from typing import Any


HASH_ALGORITHM = "sha256"

HASH_VERSION_V1 = "creatorxdr-audit-v1"
HASH_VERSION_V2 = "creatorxdr-audit-v2"

# Keep v1 active until the schema migration and audit service are ready.
HASH_VERSION = HASH_VERSION_V1

SUPPORTED_HASH_VERSIONS = {
    HASH_VERSION_V1,
    HASH_VERSION_V2,
}


def _normalize_timestamp(value: datetime) -> str:
    """Convert timestamps into a consistent UTC ISO-8601 representation."""
    if not isinstance(value, datetime):
        raise TypeError("created_at must be a datetime object")

    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)

    return (
        value.astimezone(timezone.utc)
        .isoformat(timespec="microseconds")
        .replace("+00:00", "Z")
    )


def _event_hash_version(audit_log: Any) -> str:
    """Resolve the stored version, treating legacy records as v1."""
    version = getattr(audit_log, "hash_version", None)

    if version is None:
        return HASH_VERSION_V1

    if version not in SUPPORTED_HASH_VERSIONS:
        raise ValueError(f"Unsupported audit hash version: {version}")

    return version


def canonicalize_audit_event(audit_log: Any) -> bytes:
    """
    Create deterministic bytes from an audit event.

    V1 deliberately preserves its original canonical payload.
    V2 adds non-sensitive event context.

    Actor IDs and submission IDs are deliberately excluded.
    """
    version = _event_hash_version(audit_log)

    payload = {
        "version": version,
        "event_id": str(audit_log.id),
        "event_type": str(audit_log.event_type),
        "created_at": _normalize_timestamp(audit_log.created_at),
    }

    if version == HASH_VERSION_V2:
        payload.update({
            "actor_role": getattr(audit_log, "actor_role", None),
            "resource_type": getattr(audit_log, "resource_type", None),
            "resource_id": getattr(audit_log, "resource_id", None),
           "metadata": getattr(audit_log, "event_metadata", None) or {},
        })

    canonical_json = json.dumps(
        payload,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )

    return canonical_json.encode("utf-8")


def hash_audit_event(audit_log: Any) -> str:
    """Return the SHA-256 hash of a versioned canonical audit event."""
    event_bytes = canonicalize_audit_event(audit_log)
    return hashlib.sha256(event_bytes).hexdigest()


def verify_audit_event(audit_log: Any, expected_hash: str) -> bool:
    """Verify an audit event against its previously stored hash."""
    if not isinstance(expected_hash, str) or len(expected_hash) != 64:
        return False

    try:
        actual_hash = hash_audit_event(audit_log)
    except (TypeError, ValueError, AttributeError):
        return False

    return actual_hash == expected_hash.lower()
