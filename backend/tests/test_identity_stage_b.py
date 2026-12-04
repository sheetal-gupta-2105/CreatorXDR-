from datetime import date, datetime, timedelta, timezone
from io import BytesIO
import json
from pathlib import Path
from unittest.mock import patch

from cryptography.fernet import Fernet
from flask_jwt_extended import create_access_token
from PIL import Image, ImageDraw, ImageFont
import pytest

from app import create_app
from app.blockchain.hashing import verify_audit_event
from app.extensions import db, limiter
from app.models.admin_audit import AdminAuditLog
from app.models.ocr_result import OCRResult
from app.models.user import User
from app.models.verification import IdentityFingerprint, VerificationSubmission
from app.services.auth_service import hash_password
from app.services.document_retention import cleanup_identity_documents
from app.services.ocr_service import (
    decrypt_identity_payload,
    validate_aadhaar_number,
    validate_date_of_birth,
    validate_expiry_date,
    validate_pan_number,
    validate_passport_number,
)
from app.tasks.retention_tasks import execute_identity_retention_job


def _make_text_image(lines: list[str], size=(900, 300)) -> Image.Image:
    img = Image.new("RGB", size, color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=36)
    y = 40
    for line in lines:
        draw.text((40, y), line, fill=(0, 0, 0), font=font)
        y += 70
    return img


def _make_png_bytes_with_text(lines: list[str]) -> bytes:
    buf = BytesIO()
    img = _make_text_image(lines)
    img.save(buf, format="PNG")
    return buf.getvalue()


def _make_multipage_pdf_bytes(pages_lines: list[list[str]]) -> bytes:
    images = [_make_text_image(lines) for lines in pages_lines]
    buf = BytesIO()
    images[0].save(
        buf,
        format="PDF",
        save_all=True,
        append_images=images[1:],
    )
    for im in images:
        im.close()
    return buf.getvalue()


@pytest.fixture
def stageb_app(tmp_path):
    db_path = tmp_path / "identity_stage_b.db"
    storage_base = tmp_path / "storage"
    identity_dir = storage_base / "identity_documents"
    quarantine_dir = storage_base / "quarantined_documents"
    profile_dir = storage_base / "profile_images"
    identity_dir.mkdir(parents=True)
    quarantine_dir.mkdir(parents=True)
    profile_dir.mkdir(parents=True)

    fernet_key = Fernet.generate_key().decode("utf-8")
    app = create_app({
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": f"sqlite:///{db_path}",
        "RATELIMIT_ENABLED": False,
        "AUDIT_HMAC_KEY": "stageb-audit-hmac-key",
        "IDENTITY_HMAC_KEY": "stageb-identity-hmac-key",
        "OCR_ENCRYPTION_KEY": fernet_key,
        "IDENTITY_STORAGE_BASE": str(storage_base),
        "IDENTITY_STORAGE_PATH": str(identity_dir),
        "QUARANTINE_STORAGE_PATH": str(quarantine_dir),
        "PROFILE_IMAGE_STORAGE_PATH": str(profile_dir),
        "UPLOAD_QUOTA_DAILY": 10,
        "UPLOAD_QUOTA_TOTAL": 20,
        "REDIS_URL": "",
    })
    with app.app_context():
        db.create_all()
        yield app
        db.session.remove()
        db.drop_all()


@pytest.fixture
def rate_limited_stageb_app(tmp_path):
    db_path = tmp_path / "stageb_ratelimit.db"
    storage_base = tmp_path / "storage_rl"
    identity_dir = storage_base / "identity_documents"
    quarantine_dir = storage_base / "quarantined_documents"
    identity_dir.mkdir(parents=True)
    quarantine_dir.mkdir(parents=True)

    app = create_app({
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": f"sqlite:///{db_path}",
        "RATELIMIT_ENABLED": True,
        "RATELIMIT_STORAGE_URI": "memory://",
        "RATELIMIT_STRATEGY": "moving-window",
        "RATELIMIT_VERIFICATION_CONFIRM": "2 per minute",
        "AUDIT_HMAC_KEY": "stageb-audit-hmac-key",
        "IDENTITY_HMAC_KEY": "stageb-identity-hmac-key",
        "OCR_ENCRYPTION_KEY": Fernet.generate_key().decode("utf-8"),
        "IDENTITY_STORAGE_PATH": str(identity_dir),
        "QUARANTINE_STORAGE_PATH": str(quarantine_dir),
        "REDIS_URL": "",
    })
    with app.app_context():
        db.create_all()
        yield app
        db.session.remove()
        db.drop_all()
    try:
        limiter.reset()
    except Exception:
        pass


def _create_user(email, role="CREATOR"):
    user = User(
        email=email,
        full_name="Stage B User",
        password_hash=hash_password("ValidPassword123!"),
        role=role,
        email_verified=True,
        account_status="ACTIVE",
    )
    db.session.add(user)
    db.session.commit()
    return user


def test_ocr_validators_pan_aadhaar_passport_and_dates():
    assert validate_pan_number(" abcde1234f ")[0:2] == (True, "ABCDE1234F")
    assert validate_pan_number("INVALID")[0] is False

    assert validate_aadhaar_number("2345 6789 0123")[0:2] == (True, "234567890123")
    assert validate_aadhaar_number("1345 6789 0123")[0] is False

    assert validate_passport_number("a1234567", country="IN")[0:2] == (True, "A1234567")
    assert validate_passport_number("BAD", country="IN")[0] is False

    assert validate_date_of_birth("1995-05-15")[0] is True
    assert validate_date_of_birth("2099-01-01")[0] is False
    assert validate_date_of_birth("1850-01-01")[0] is False

    future_exp = (date.today() + timedelta(days=365)).isoformat()
    assert validate_expiry_date(future_exp)[0] is True
    assert validate_expiry_date("2000-01-01")[0] is False


def test_real_ocr_synthetic_image_and_multipage_pdf(stageb_app):
    client = stageb_app.test_client()
    creator = _create_user("realocr@test.local")
    token = create_access_token(identity=creator.id, additional_claims={"role": "CREATOR"})

    # 1. Real OCR on synthetic PAN image (no mocking)
    pan_png = _make_png_bytes_with_text(["INCOME TAX DEPARTMENT", "ABCDE1234F"])
    r_img = client.post(
        "/api/verification/upload",
        headers={"Authorization": f"Bearer {token}"},
        data={
            "document_type": "PAN_CARD",
            "issuing_country": "IN",
            "document": (BytesIO(pan_png), "synthetic_pan.png", "image/png"),
        },
        content_type="multipart/form-data",
    )
    assert r_img.status_code == 201
    sub_img = r_img.get_json()["submission"]
    assert sub_img["status"] == "AWAITING_CONFIRMATION"
    assert sub_img["ocr_status"] == "COMPLETED"
    assert IdentityFingerprint.query.count() == 0

    ocr_row_img = OCRResult.query.filter_by(submission_id=sub_img["id"]).one()
    payload = decrypt_identity_payload(
        ocr_row_img.encrypted_identity_data,
        stageb_app.config["OCR_ENCRYPTION_KEY"],
    )
    assert payload["document_number"] == "ABCDE1234F"
    assert "confidence" in payload
    assert "validation" in payload

    # 2. Real OCR on synthetic 2-page PDF (no mocking)
    pdf_bytes = _make_multipage_pdf_bytes([
        ["REPUBLIC OF INDIA", "PASSPORT"],
        ["PASSPORT NO", "A1234567"],
    ])
    r_pdf = client.post(
        "/api/verification/upload",
        headers={"Authorization": f"Bearer {token}"},
        data={
            "document_type": "PASSPORT",
            "issuing_country": "IN",
            "document": (BytesIO(pdf_bytes), "synthetic_passport.pdf", "application/pdf"),
        },
        content_type="multipart/form-data",
    )
    assert r_pdf.status_code == 201
    sub_pdf = r_pdf.get_json()["submission"]
    assert sub_pdf["status"] == "AWAITING_CONFIRMATION"
    ocr_row_pdf = OCRResult.query.filter_by(submission_id=sub_pdf["id"]).one()
    assert ocr_row_pdf.page_count == 2


def test_creator_ocr_preview_confirm_mismatch_duplicate_and_admin_view(stageb_app):
    client = stageb_app.test_client()
    creator1 = _create_user("creator1@test.local", role="CREATOR")
    creator2 = _create_user("creator2@test.local", role="CREATOR")
    admin = _create_user("admin@test.local", role="ADMIN")

    t1 = create_access_token(identity=creator1.id, additional_claims={"role": "CREATOR"})
    t2 = create_access_token(identity=creator2.id, additional_claims={"role": "CREATOR"})
    ta = create_access_token(identity=admin.id, additional_claims={"role": "ADMIN"})

    pan_png = _make_png_bytes_with_text(["PAN CARD", "ABCDE1234F"])
    r_up1 = client.post(
        "/api/verification/upload",
        headers={"Authorization": f"Bearer {t1}"},
        data={
            "document_type": "PAN_CARD",
            "issuing_country": "IN",
            "document": (BytesIO(pan_png), "pan1.png", "image/png"),
        },
        content_type="multipart/form-data",
    )
    assert r_up1.status_code == 201
    sub1_id = r_up1.get_json()["submission"]["id"]

    # Non-owner cannot view preview or confirm
    assert client.get(
        f"/api/verification/submissions/{sub1_id}/ocr",
        headers={"Authorization": f"Bearer {t2}"},
    ).status_code == 404
    assert client.post(
        f"/api/verification/submissions/{sub1_id}/confirm",
        headers={"Authorization": f"Bearer {t2}"},
        json={"document_number": "ABCDE1234F"},
    ).status_code == 404

    # Creator1 preview has Cache-Control: no-store and no raw OCR text
    preview = client.get(
        f"/api/verification/submissions/{sub1_id}/ocr",
        headers={"Authorization": f"Bearer {t1}"},
    )
    assert preview.status_code == 200
    assert preview.headers.get("Cache-Control") == "no-store"
    preview_json = preview.get_json()
    assert "text" not in preview_json
    assert preview_json["fields"]["document_number"] == "ABCDE1234F"

    # Excluded from admin queue while AWAITING_CONFIRMATION
    q_before = client.get(
        "/api/admin/verification/submissions",
        headers={"Authorization": f"Bearer {ta}"},
    )
    assert q_before.get_json()["total"] == 0

    # Invalid confirmation fails with 400 + OCR_VALIDATION_FAILED audit row (no OCR values)
    bad_confirm = client.post(
        f"/api/verification/submissions/{sub1_id}/confirm",
        headers={"Authorization": f"Bearer {t1}"},
        json={"document_number": "BADPAN123"},
    )
    assert bad_confirm.status_code == 400
    fail_audit = AdminAuditLog.query.filter_by(event_type="OCR_VALIDATION_FAILED").one()
    assert fail_audit.actor_id == creator1.id
    assert verify_audit_event(fail_audit, fail_audit.event_hash)
    assert "BADPAN123" not in json.dumps(fail_audit.to_dict())

    # Valid confirmation with material correction -> correction_mismatch=True, status=PENDING_REVIEW
    ok_confirm = client.post(
        f"/api/verification/submissions/{sub1_id}/confirm",
        headers={"Authorization": f"Bearer {t1}"},
        json={
            "document_number": "ZZZZZ9999Z",
            "full_name": "Creator One",
            "date_of_birth": "1994-03-10",
        },
    )
    assert ok_confirm.status_code == 200
    sub1_data = ok_confirm.get_json()["submission"]
    assert sub1_data["status"] == "PENDING_REVIEW"

    sub1_row = db.session.get(VerificationSubmission, sub1_id)
    assert sub1_row.correction_mismatch is True
    assert sub1_row.confirmed_at is not None

    # Double-submit & post-confirm preview both rejected with 409
    assert client.post(
        f"/api/verification/submissions/{sub1_id}/confirm",
        headers={"Authorization": f"Bearer {t1}"},
        json={"document_number": "ZZZZZ9999Z"},
    ).status_code == 409
    assert client.get(
        f"/api/verification/submissions/{sub1_id}/ocr",
        headers={"Authorization": f"Bearer {t1}"},
    ).status_code == 409

    # Admin detail shows BOTH original and corrected data
    admin_detail = client.get(
        f"/api/admin/verification/submissions/{sub1_id}",
        headers={"Authorization": f"Bearer {ta}"},
    )
    assert admin_detail.status_code == 200
    ocr_detail = admin_detail.get_json()["ocr"]
    assert ocr_detail["identity_data"]["document_number"] == "ABCDE1234F"
    assert ocr_detail["corrected_identity_data"]["document_number"] == "ZZZZZ9999Z"

    # Creator2 submits same original number -> duplicate_detected=True and status=UNDER_REVIEW at confirm
    r_up2 = client.post(
        "/api/verification/upload",
        headers={"Authorization": f"Bearer {t2}"},
        data={
            "document_type": "PAN_CARD",
            "issuing_country": "IN",
            "document": (BytesIO(pan_png), "pan2.png", "image/png"),
        },
        content_type="multipart/form-data",
    )
    sub2_id = r_up2.get_json()["submission"]["id"]
    dup_confirm = client.post(
        f"/api/verification/submissions/{sub2_id}/confirm",
        headers={"Authorization": f"Bearer {t2}"},
        json={"document_number": "ABCDE1234F"},
    )
    assert dup_confirm.status_code == 200
    assert dup_confirm.get_json()["submission"]["status"] == "UNDER_REVIEW"
    assert db.session.get(VerificationSubmission, sub2_id).duplicate_detected is True

    # Ensure no audit row contains raw OCR values or emails
    for row in AdminAuditLog.query.all():
        assert verify_audit_event(row, row.event_hash)
        dumped = json.dumps(row.to_dict())
        assert "ABCDE1234F" not in dumped
        assert "ZZZZZ9999Z" not in dumped
        assert "creator1@test.local" not in dumped


def test_confirm_endpoint_rate_limited(rate_limited_stageb_app):
    client = rate_limited_stageb_app.test_client()
    creator = _create_user("rl@test.local")
    token = create_access_token(identity=creator.id, additional_claims={"role": "CREATOR"})

    for _ in range(2):
        r = client.post(
            "/api/verification/submissions/nonexistent-id/confirm",
            headers={"Authorization": f"Bearer {token}"},
            json={"document_number": "ABCDE1234F"},
        )
        assert r.status_code == 404

    r_limited = client.post(
        "/api/verification/submissions/nonexistent-id/confirm",
        headers={"Authorization": f"Bearer {token}"},
        json={"document_number": "ABCDE1234F"},
    )
    assert r_limited.status_code == 429


def test_identity_document_retention_dry_run_file_first_idempotency_and_audit(stageb_app):
    identity_dir = Path(stageb_app.config["IDENTITY_STORAGE_PATH"])
    quarantine_dir = Path(stageb_app.config["QUARANTINE_STORAGE_PATH"])
    creator = _create_user("retention@test.local")

    now = datetime.now(timezone.utc)
    old_draft_dt = now - timedelta(days=10)
    old_quarantine_dt = now - timedelta(days=40)

    draft_file = identity_dir / "old_draft.png"
    draft_file.write_bytes(b"draft-bytes")
    quarantine_file = quarantine_dir / "old_quarantine.bin"
    quarantine_file.write_bytes(b"quarantine-bytes")
    active_file = identity_dir / "active_review.png"
    active_file.write_bytes(b"active-bytes")

    draft_sub = VerificationSubmission(
        user_id=creator.id,
        document_type="PAN_CARD",
        issuing_country="IN",
        storage_key="old_draft.png",
        mime_type="image/png",
        file_size_bytes=11,
        document_hmac="1" * 64,
        status="AWAITING_CONFIRMATION",
        ocr_status="COMPLETED",
        submitted_at=old_draft_dt,
    )
    quarantine_sub = VerificationSubmission(
        user_id=creator.id,
        document_type="PASSPORT",
        issuing_country="IN",
        storage_key="old_quarantine.bin",
        mime_type="application/octet-stream",
        file_size_bytes=16,
        document_hmac="2" * 64,
        status="QUARANTINED",
        ocr_status="FAILED",
        quarantined=True,
        quarantine_reason="INVALID_MAGIC_BYTES",
        submitted_at=old_quarantine_dt,
    )
    active_sub = VerificationSubmission(
        user_id=creator.id,
        document_type="PASSPORT",
        issuing_country="IN",
        storage_key="active_review.png",
        mime_type="image/png",
        file_size_bytes=12,
        document_hmac="3" * 64,
        status="PENDING_REVIEW",
        ocr_status="COMPLETED",
        submitted_at=old_quarantine_dt,
    )
    db.session.add_all([draft_sub, quarantine_sub, active_sub])
    db.session.flush()

    ocr_draft = OCRResult(
        submission_id=draft_sub.id,
        encrypted_text="fernet-encrypted-raw-ocr-text",
        extraction_status="EXTRACTED",
    )
    fp_draft = IdentityFingerprint(
        fingerprint="f" * 64,
        user_id=creator.id,
        submission_id=draft_sub.id,
    )
    db.session.add_all([ocr_draft, fp_draft])
    db.session.commit()

    # 1. Dry run: nothing deleted, no DB updates, no audit events
    dry = cleanup_identity_documents(
        identity_storage_path=identity_dir,
        quarantine_storage_path=quarantine_dir,
        dry_run=True,
        now=now,
    )
    assert dry["expired_deleted"] == 2
    assert draft_file.is_file()
    assert quarantine_file.is_file()
    assert active_file.is_file()
    assert AdminAuditLog.query.count() == 0

    # 2. File-first guarantee: if unlink fails, DB must NOT be marked deleted
    with patch("pathlib.Path.unlink", side_effect=OSError("disk locked")):
        failed_run = cleanup_identity_documents(
            identity_storage_path=identity_dir,
            quarantine_storage_path=quarantine_dir,
            dry_run=False,
            now=now,
        )
        assert failed_run["skipped"] >= 2
        assert db.session.get(VerificationSubmission, draft_sub.id).document_deleted_at is None

    # 3. Real run: deletes expired files, clears encrypted_text, keeps fingerprint, preserves active
    real_run = execute_identity_retention_job(dry_run=False)
    assert real_run["expired_deleted"] == 2
    assert not draft_file.exists()
    assert not quarantine_file.exists()
    assert active_file.is_file()

    refreshed_draft = db.session.get(VerificationSubmission, draft_sub.id)
    assert refreshed_draft.document_deleted_at is not None
    assert refreshed_draft.deletion_reason == "RETENTION_EXPIRED_DRAFT"
    assert db.session.get(OCRResult, ocr_draft.id).encrypted_text is None
    assert IdentityFingerprint.query.filter_by(submission_id=draft_sub.id).count() == 1

    purged_events = AdminAuditLog.query.filter_by(event_type="DOCUMENT_RETENTION_PURGED").all()
    run_events = AdminAuditLog.query.filter_by(event_type="IDENTITY_DOCUMENT_RETENTION_RUN").order_by(AdminAuditLog.created_at.asc()).all()
    assert len(purged_events) == 2
    assert len(run_events) == 2
    assert run_events[0].event_metadata["expired_cleared"] == 0
    assert run_events[1].event_metadata["expired_cleared"] == 2
    for ev in purged_events + run_events:
        assert ev.actor_role == "SYSTEM"
        assert ev.actor_id is None
        assert verify_audit_event(ev, ev.event_hash)

    # 4. Idempotent second run: 0 expired_deleted, 0 new DOCUMENT_RETENTION_PURGED
    second_run = cleanup_identity_documents(
        identity_storage_path=identity_dir,
        quarantine_storage_path=quarantine_dir,
        dry_run=False,
        now=now,
    )
    assert second_run["expired_deleted"] == 0
    assert AdminAuditLog.query.filter_by(event_type="DOCUMENT_RETENTION_PURGED").count() == 2
