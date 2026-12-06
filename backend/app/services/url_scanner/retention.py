from datetime import datetime, timedelta, timezone

from app.extensions import db
from app.models.url_scan import UrlScan
from app.services.audit_service import record_audit_event_safe
from app.services.retention_utils import ensure_utc


def cleanup_url_scans(
    *,
    retention_days: int = 90,
    dry_run: bool = False,
    now: datetime | None = None,
) -> dict:
    """
    Idempotent retention cleanup for expired URL scan records.

    - Dry runs do not delete rows and emit zero audit events.
    - Non-dry runs delete expired rows and emit a SYSTEM summary audit event
      with counts only (never URLs, hosts, or paths).
    """
    if isinstance(retention_days, bool) or not isinstance(retention_days, int) or retention_days < 1:
        raise ValueError("retention_days must be a positive integer.")

    current_time = ensure_utc(now) if now is not None else datetime.now(timezone.utc)
    cutoff = current_time - timedelta(days=retention_days)

    expired_query = UrlScan.query.filter(UrlScan.created_at < cutoff)
    eligible_count = expired_query.count()

    if dry_run:
        return {
            "eligible": eligible_count,
            "deleted": 0,
            "retention_days": retention_days,
            "dry_run": True,
        }

    deleted_count = expired_query.delete(synchronize_session=False)

    record_audit_event_safe(
        actor_id=None,
        actor_role="SYSTEM",
        event_type="URL_SCAN_RETENTION_RUN",
        resource_type="URL_SCAN",
        resource_id=None,
        metadata={
            "outcome": "APPLIED",
            "expired_cleared": int(deleted_count),
            "retention_days": retention_days,
        },
    )

    try:
        db.session.commit()
    except Exception:
        db.session.rollback()
        raise

    return {
        "eligible": int(deleted_count),
        "deleted": int(deleted_count),
        "retention_days": retention_days,
        "dry_run": False,
    }
