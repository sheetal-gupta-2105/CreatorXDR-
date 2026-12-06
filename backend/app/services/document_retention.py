from datetime import datetime, timedelta, timezone
from pathlib import Path

from flask import current_app

from app.extensions import db
from app.models.ocr_result import OCRResult
from app.models.verification import VerificationSubmission
from app.services.audit_service import record_audit_event_safe
from app.services.retention_utils import (
    cleanup_orphan_files,
    ensure_utc,
    safe_resolve_storage_file,
    validate_storage_dir,
)

DRAFT_STATUSES = {"AWAITING_CONFIRMATION"}
REJECTED_STATUSES = {"REJECTED", "NEEDS_RESUBMISSION", "FAILED"}
APPROVED_STATUSES = {"APPROVED", "VERIFIED", "PENDING_CHAIN", "CHAIN_FAILED"}


def _get_retention_policy(
    submission: VerificationSubmission,
    *,
    draft_days: int,
    quarantined_days: int,
    rejected_days: int,
    approved_days: int,
) -> tuple[int, str, datetime] | None:
    """Return (retention_days, deletion_reason, reference_timestamp) or None if active."""
    if submission.quarantined or submission.status == "QUARANTINED":
        return (
            quarantined_days,
            "RETENTION_EXPIRED_QUARANTINED",
            ensure_utc(submission.submitted_at),
        )

    if submission.status in DRAFT_STATUSES:
        return (
            draft_days,
            "RETENTION_EXPIRED_DRAFT",
            ensure_utc(submission.submitted_at),
        )

    if submission.status in REJECTED_STATUSES:
        ref_dt = submission.reviewed_at or submission.submitted_at
        return (
            rejected_days,
            "RETENTION_EXPIRED_REJECTED",
            ensure_utc(ref_dt),
        )

    if submission.status in APPROVED_STATUSES:
        ref_dt = submission.reviewed_at or submission.submitted_at
        return (
            approved_days,
            "RETENTION_EXPIRED_APPROVED",
            ensure_utc(ref_dt),
        )

    # PENDING_REVIEW and UNDER_REVIEW are active admin queue items: never purge.
    return None


def _is_identity_key_referenced(filename: str) -> bool:
    return (
        db.session.query(VerificationSubmission.id)
        .filter(
            VerificationSubmission.storage_key == filename,
            VerificationSubmission.document_deleted_at.is_(None),
        )
        .first()
        is not None
    )


def cleanup_identity_documents(
    *,
    identity_storage_path: str | Path,
    quarantine_storage_path: str | Path,
    draft_days: int = 7,
    quarantined_days: int = 30,
    rejected_days: int = 90,
    approved_days: int = 365,
    orphan_grace_seconds: int = 3600,
    dry_run: bool = False,
    now: datetime | None = None,
    allowed_base_dir: str | Path | None = None,
) -> dict:
    """
    Idempotent identity document retention cleanup.

    - Deletes expired document files FIRST, then updates DB (`document_deleted_at`,
      `deletion_reason`) and clears `OCRResult.encrypted_text = None`.
    - Preserves `IdentityFingerprint` rows for duplicate detection.
    - Emits `DOCUMENT_RETENTION_PURGED` per purged submission and
      `IDENTITY_DOCUMENT_RETENTION_RUN` once per non-dry run.
    - Dry runs modify neither disk nor DB and emit zero audit events.
    """
    for name, value in (
        ("draft_days", draft_days),
        ("quarantined_days", quarantined_days),
        ("rejected_days", rejected_days),
        ("approved_days", approved_days),
        ("orphan_grace_seconds", orphan_grace_seconds),
    ):
        if value < 0:
            raise ValueError(f"{name} must be non-negative.")

    identity_dir = validate_storage_dir(
        identity_storage_path,
        allowed_base_dir=allowed_base_dir,
        base_config_key="IDENTITY_STORAGE_BASE",
        protected_config_keys=("PROFILE_IMAGE_STORAGE_PATH", "QUARANTINE_STORAGE_PATH"),
    )
    quarantine_dir = validate_storage_dir(
        quarantine_storage_path,
        allowed_base_dir=allowed_base_dir,
        base_config_key="IDENTITY_STORAGE_BASE",
        protected_config_keys=("PROFILE_IMAGE_STORAGE_PATH", "IDENTITY_STORAGE_PATH"),
    )

    current_time = ensure_utc(now) if now else datetime.now(timezone.utc)

    summary = {
        "dry_run": dry_run,
        "expired_deleted": 0,
        "orphans_deleted": 0,
        "missing_files": 0,
        "skipped": 0,
    }

    candidate_ids = [
        row[0]
        for row in db.session.query(VerificationSubmission.id)
        .filter(VerificationSubmission.document_deleted_at.is_(None))
        .all()
    ]

    for submission_id in candidate_ids:
        submission = (
            db.session.query(VerificationSubmission)
            .filter_by(id=submission_id)
            .with_for_update()
            .first()
        )
        if submission is None or submission.document_deleted_at is not None:
            summary["skipped"] += 1
            continue

        policy = _get_retention_policy(
            submission,
            draft_days=draft_days,
            quarantined_days=quarantined_days,
            rejected_days=rejected_days,
            approved_days=approved_days,
        )
        if policy is None:
            continue

        retention_days, deletion_reason, ref_dt = policy
        cutoff = current_time - timedelta(days=retention_days)
        if ref_dt >= cutoff:
            continue

        target_dir = (
            quarantine_dir
            if (submission.quarantined or submission.status == "QUARANTINED")
            else identity_dir
        )
        resolved_file = safe_resolve_storage_file(target_dir, submission.storage_key)
        file_exists = resolved_file is not None and resolved_file.is_file()

        if dry_run:
            if not file_exists:
                summary["missing_files"] += 1
            summary["expired_deleted"] += 1
            continue

        # Delete the file FIRST before updating the database.
        if file_exists:
            if resolved_file.is_symlink() or resolved_file.resolve().parent != target_dir:
                summary["skipped"] += 1
                continue
            try:
                resolved_file.unlink(missing_ok=True)
            except OSError:
                current_app.logger.warning(
                    "Failed to delete expired identity document file."
                )
                summary["skipped"] += 1
                continue
        else:
            summary["missing_files"] += 1

        # Now update DB: mark document deleted, clear raw OCR text, keep fingerprint.
        submission.document_deleted_at = current_time
        submission.deletion_reason = deletion_reason

        ocr_result = OCRResult.query.filter_by(submission_id=submission.id).first()
        if ocr_result and ocr_result.encrypted_text is not None:
            ocr_result.encrypted_text = None

        record_audit_event_safe(
            actor_id=None,
            actor_role="SYSTEM",
            event_type="DOCUMENT_RETENTION_PURGED",
            resource_type="VERIFICATION_SUBMISSION",
            resource_id=submission.id,
            submission_id=submission.id,
            metadata={
                "outcome": "APPLIED",
                "reason": deletion_reason,
                "status": submission.status,
                "retention_days": retention_days,
            },
        )
        db.session.commit()
        summary["expired_deleted"] += 1

    active_keys = {
        row[0]
        for row in db.session.query(VerificationSubmission.storage_key)
        .filter(VerificationSubmission.document_deleted_at.is_(None))
        .all()
    }

    for folder in (identity_dir, quarantine_dir):
        deleted_count, skipped_count = cleanup_orphan_files(
            folder,
            referenced_filenames=active_keys,
            is_referenced_fn=_is_identity_key_referenced,
            orphan_grace_seconds=orphan_grace_seconds,
            current_time=current_time,
            dry_run=dry_run,
            logger=current_app.logger,
        )
        summary["orphans_deleted"] += deleted_count
        summary["skipped"] += skipped_count

    if not dry_run:
        record_audit_event_safe(
            actor_id=None,
            actor_role="SYSTEM",
            event_type="IDENTITY_DOCUMENT_RETENTION_RUN",
            resource_type="VERIFICATION_SUBMISSION",
            resource_id=None,
            metadata={
                "outcome": "APPLIED",
                "expired_cleared": summary["expired_deleted"],
                "orphans_deleted": summary["orphans_deleted"],
                "missing_files": summary["missing_files"],
                "skipped": summary["skipped"],
            },
        )
        try:
            db.session.commit()
        except Exception:
            db.session.rollback()

    return summary
