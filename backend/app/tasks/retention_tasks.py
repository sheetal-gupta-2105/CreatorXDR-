from typing import Optional
from rq import Queue

from app.tasks.email_tasks import get_redis_connection


def get_retention_queue() -> Optional[Queue]:
    """Get the RQ queue for retention tasks, or None if Redis is unreachable."""
    conn = get_redis_connection()
    if conn:
        return Queue("retention_queue", connection=conn)
    return None


def execute_identity_retention_job(
    *,
    dry_run: bool = False,
    draft_days: Optional[int] = None,
    quarantined_days: Optional[int] = None,
    rejected_days: Optional[int] = None,
    approved_days: Optional[int] = None,
) -> dict:
    """RQ worker entrypoint for identity document retention cleanup."""
    from flask import has_app_context, current_app
    from app import create_app
    from app.services.document_retention import cleanup_identity_documents

    def _run_with_app(app):
        return cleanup_identity_documents(
            identity_storage_path=app.config["IDENTITY_STORAGE_PATH"],
            quarantine_storage_path=app.config["QUARANTINE_STORAGE_PATH"],
            draft_days=(
                draft_days
                if draft_days is not None
                else app.config.get("RETENTION_DRAFT_DAYS", 7)
            ),
            quarantined_days=(
                quarantined_days
                if quarantined_days is not None
                else app.config.get("RETENTION_QUARANTINED_DAYS", 30)
            ),
            rejected_days=(
                rejected_days
                if rejected_days is not None
                else app.config.get("RETENTION_REJECTED_DAYS", 90)
            ),
            approved_days=(
                approved_days
                if approved_days is not None
                else app.config.get("RETENTION_APPROVED_DAYS", 365)
            ),
            dry_run=dry_run,
        )

    if has_app_context():
        return _run_with_app(current_app)

    app = create_app()
    with app.app_context():
        return _run_with_app(app)


def execute_url_scan_retention_job(
    *,
    dry_run: bool = False,
    retention_days: Optional[int] = None,
) -> dict:
    """RQ worker entrypoint for URL scan retention cleanup."""
    from flask import current_app, has_app_context
    from app import create_app
    from app.services.url_scanner.retention import cleanup_url_scans

    def _run_with_app(app):
        return cleanup_url_scans(
            retention_days=(
                retention_days
                if retention_days is not None
                else app.config.get("URLSCAN_RETENTION_DAYS", 90)
            ),
            dry_run=dry_run,
        )

    if has_app_context():
        return _run_with_app(current_app)

    app = create_app()
    with app.app_context():
        return _run_with_app(app)
