from io import BytesIO
import json
from unittest.mock import patch
import pytest
from PIL import Image

from app import create_app
from app.blockchain.hashing import verify_audit_event
from app.extensions import db
from app.models.admin_audit import AdminAuditLog
from app.models.user import RefreshToken, User
from app.services.audit_service import compute_email_hmac
from app.services.auth_service import (
    _DEV_REVOKED_JTIS,
    create_password_reset_token,
    create_verification_challenge,
    hash_password,
)


@pytest.fixture
def stage2_app(tmp_path):
    db_path = tmp_path / "stage2_audit.db"
    identity_dir = tmp_path / "identity"
    quarantine_dir = tmp_path / "quarantine"
    identity_dir.mkdir()
    quarantine_dir.mkdir()

    app = create_app({
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": f"sqlite:///{db_path}",
        "RATELIMIT_ENABLED": False,
        "EMAIL_PROVIDER": "console",
        "EMAIL_SYNC_FALLBACK": True,
        "FRONTEND_BASE_URL": "https://app.creatorxdr.test",
        "AUDIT_HMAC_KEY": "stage2-audit-hmac-key",
        "IDENTITY_HMAC_KEY": "stage2-identity-hmac-key",
        "IDENTITY_STORAGE_PATH": str(identity_dir),
        "QUARANTINE_STORAGE_PATH": str(quarantine_dir),
        "OCR_ENCRYPTION_KEY": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        "REDIS_URL": "",
        "JWT_SECRET_KEY": "stage2-test-jwt-secret-key-for-testing-only",
    })
    _DEV_REVOKED_JTIS.clear()
    with app.app_context():
        db.create_all()
        yield app
        db.session.remove()
        db.drop_all()
    _DEV_REVOKED_JTIS.clear()


def _create_user(
    email="creator@test.local",
    password="ValidPassword123!",
    verified=True,
    status="ACTIVE",
    role="CREATOR",
):
    user = User(
        email=email,
        full_name="Test Creator",
        password_hash=hash_password(password),
        role=role,
        email_verified=verified,
        account_status=status,
    )
    db.session.add(user)
    db.session.commit()
    return user


def _assert_no_sensitive_strings(rows, forbidden_values):
    for row in rows:
        assert verify_audit_event(row, row.event_hash)
        serialized = json.dumps(row.to_dict())
        for secret in forbidden_values:
            if secret:
                assert secret not in serialized


def _make_png_bytes():
    buf = BytesIO()
    Image.new("RGB", (40, 40), color=(10, 20, 30)).save(buf, format="PNG")
    return buf.getvalue()


def test_register_verify_and_resend_otp_audit_events(stage2_app):
    client = stage2_app.test_client()
    email = "newcreator@test.local"
    captured = {}

    def fake_send_email(*, to_email, user_name, otp_code):
        captured["otp"] = otp_code

    with patch("app.routes.auth.send_verification_email", side_effect=fake_send_email):
        resp = client.post(
            "/api/auth/register",
            json={
                "email": email,
                "full_name": "New Creator",
                "password": "ValidPassword123!",
            },
            environ_base={"REMOTE_ADDR": "203.0.113.10"},
        )
        assert resp.status_code == 201

        # Invalid OTP failure path (400)
        bad_verify = client.post(
            "/api/auth/verify-email",
            json={"email": email, "code": "000000"},
            environ_base={"REMOTE_ADDR": "203.0.113.10"},
        )
        assert bad_verify.status_code == 400

        # Valid OTP verification (200)
        good_verify = client.post(
            "/api/auth/verify-email",
            json={"email": email, "code": captured["otp"]},
            environ_base={"REMOTE_ADDR": "203.0.113.10"},
        )
        assert good_verify.status_code == 200

    rows = AdminAuditLog.query.order_by(AdminAuditLog.created_at.asc()).all()
    event_types = [r.event_type for r in rows]
    assert event_types == ["REGISTER", "EMAIL_VERIFICATION_FAILED", "EMAIL_VERIFIED"]

    failed_row = rows[1]
    assert failed_row.actor_role == "ANONYMOUS"
    assert failed_row.actor_id is None
    assert failed_row.event_metadata["reason"] == "OTP_INVALID"

    _assert_no_sensitive_strings(rows, [email, captured["otp"], "203.0.113.10", "ValidPassword123!"])


def test_resend_otp_identical_for_existing_and_unknown_emails(stage2_app):
    client = stage2_app.test_client()
    existing_email = "unverified@test.local"
    unknown_email = "nobody@test.local"
    _create_user(email=existing_email, verified=False)

    with patch("app.routes.auth.send_verification_email"):
        r1 = client.post("/api/auth/resend-otp", json={"email": existing_email})
        r2 = client.post("/api/auth/resend-otp", json={"email": unknown_email})

    assert r1.status_code == 200
    assert r2.status_code == 200
    assert r1.get_json() == r2.get_json()

    rows = AdminAuditLog.query.filter_by(event_type="OTP_RESENT").order_by(AdminAuditLog.created_at.asc()).all()
    assert len(rows) == 2
    for row, expected_email in zip(rows, [existing_email, unknown_email]):
        assert row.actor_role == "ANONYMOUS"
        assert row.actor_id is None
        assert row.resource_type == "USER"
        assert row.resource_id is None
        assert row.event_metadata == {
            "outcome": "SUCCESS",
            "email_hmac": compute_email_hmac(expected_email),
        }
    _assert_no_sensitive_strings(rows, [existing_email, unknown_email])


def test_forgot_and_reset_password_audit_events(stage2_app):
    client = stage2_app.test_client()
    existing_email = "resetme@test.local"
    unknown_email = "missing@test.local"
    user = _create_user(email=existing_email, verified=True)
    captured = {}

    def fake_reset_email(*, to_email, user_name, reset_url):
        captured["url"] = reset_url

    with patch("app.routes.auth.send_password_reset_email", side_effect=fake_reset_email), \
         patch("app.routes.auth.send_password_changed_email"):
        r1 = client.post("/api/auth/forgot-password", json={"email": existing_email})
        r2 = client.post("/api/auth/forgot-password", json={"email": unknown_email})

        assert r1.status_code == 200
        assert r2.status_code == 200
        assert r1.get_json() == r2.get_json()

        # Failed reset (invalid token -> 400)
        bad_reset = client.post(
            "/api/auth/reset-password",
            json={"token": "not-a-real-token", "new_password": "NewValidPassword123!"},
        )
        assert bad_reset.status_code == 400

        # Valid reset
        raw_token = captured["url"].split("token=")[-1]
        good_reset = client.post(
            "/api/auth/reset-password",
            json={"token": raw_token, "new_password": "NewValidPassword123!"},
        )
        assert good_reset.status_code == 200

    req_rows = AdminAuditLog.query.filter_by(event_type="PASSWORD_RESET_REQUESTED").all()
    assert len(req_rows) == 2
    for row, expected_email in zip(req_rows, [existing_email, unknown_email]):
        assert row.actor_role == "ANONYMOUS"
        assert row.actor_id is None
        assert row.resource_type == "USER"
        assert row.resource_id is None
        assert row.event_metadata == {
            "outcome": "SUCCESS",
            "email_hmac": compute_email_hmac(expected_email),
        }

    fail_row = AdminAuditLog.query.filter_by(event_type="PASSWORD_RESET_FAILED").one()
    assert fail_row.actor_role == "ANONYMOUS"
    assert fail_row.actor_id is None
    assert fail_row.event_metadata["reason"] == "RESET_TOKEN_INVALID"

    ok_row = AdminAuditLog.query.filter_by(event_type="PASSWORD_RESET_COMPLETED").one()
    assert ok_row.actor_id == user.id
    assert ok_row.actor_role == "CREATOR"
    assert ok_row.resource_id == user.id

    _assert_no_sensitive_strings(
        AdminAuditLog.query.all(),
        [existing_email, unknown_email, raw_token, "not-a-real-token", "NewValidPassword123!"],
    )


def test_login_success_failures_logout_and_failing_audit_write(stage2_app):
    client = stage2_app.test_client()
    active_user = _create_user(email="active@test.local", verified=True, status="ACTIVE")
    unverified_user = _create_user(email="unverified@test.local", verified=False, status="ACTIVE")
    suspended_user = _create_user(email="suspended@test.local", verified=True, status="SUSPENDED")

    # 1. Unknown email -> 401, resource_id=None
    r_unknown = client.post(
        "/api/auth/login",
        json={"email": "ghost@test.local", "password": "ValidPassword123!"},
        environ_base={"REMOTE_ADDR": "198.51.100.5"},
    )
    assert r_unknown.status_code == 401

    # 2. Wrong password -> 401, resource_id=active_user.id, actor_id=None
    r_bad_pw = client.post(
        "/api/auth/login",
        json={"email": active_user.email, "password": "WrongPassword123!"},
        environ_base={"REMOTE_ADDR": "198.51.100.5"},
    )
    assert r_bad_pw.status_code == 401

    # 3. Suspended -> 403
    r_susp = client.post(
        "/api/auth/login",
        json={"email": suspended_user.email, "password": "ValidPassword123!"},
    )
    assert r_susp.status_code == 403

    # 4. Unverified -> 403
    r_unver = client.post(
        "/api/auth/login",
        json={"email": unverified_user.email, "password": "ValidPassword123!"},
    )
    assert r_unver.status_code == 403

    # 5. Valid login -> 200 + logout -> 200
    r_ok = client.post(
        "/api/auth/login",
        json={"email": active_user.email, "password": "ValidPassword123!"},
    )
    assert r_ok.status_code == 200
    tokens = r_ok.get_json()

    r_logout = client.post(
        "/api/auth/logout",
        headers={"Authorization": f"Bearer {tokens['access_token']}"},
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert r_logout.status_code == 200

    failed_rows = AdminAuditLog.query.filter_by(event_type="LOGIN_FAILED").order_by(AdminAuditLog.created_at.asc()).all()
    assert len(failed_rows) == 4
    for row in failed_rows:
        assert row.actor_role == "ANONYMOUS"
        assert row.actor_id is None
        assert row.resource_type == "USER"

    assert failed_rows[0].resource_id is None
    assert failed_rows[0].event_metadata["reason"] == "INVALID_CREDENTIALS"
    assert failed_rows[1].resource_id == active_user.id
    assert failed_rows[1].event_metadata["reason"] == "INVALID_CREDENTIALS"
    assert failed_rows[2].resource_id == suspended_user.id
    assert failed_rows[2].event_metadata["reason"] == "INACTIVE_ACCOUNT"
    assert failed_rows[3].resource_id == unverified_user.id
    assert failed_rows[3].event_metadata["reason"] == "EMAIL_UNVERIFIED"

    login_ok = AdminAuditLog.query.filter_by(event_type="LOGIN_SUCCEEDED").one()
    assert login_ok.actor_id == active_user.id

    logout_row = AdminAuditLog.query.filter_by(event_type="LOGOUT").one()
    assert logout_row.actor_id == active_user.id

    _assert_no_sensitive_strings(
        AdminAuditLog.query.all(),
        [
            "ghost@test.local",
            active_user.email,
            unverified_user.email,
            suspended_user.email,
            tokens["access_token"],
            tokens["refresh_token"],
            "198.51.100.5",
        ],
    )

    # 6. Failing audit write must NEVER break login
    with patch("app.services.audit_service.record_audit_event", side_effect=RuntimeError("audit down")):
        r_resilient = client.post(
            "/api/auth/login",
            json={"email": active_user.email, "password": "ValidPassword123!"},
        )
        assert r_resilient.status_code == 200
        assert "access_token" in r_resilient.get_json()


def test_ordinary_refresh_not_audited_and_reuse_detected_is_atomic(stage2_app):
    client = stage2_app.test_client()
    user = _create_user(email="reuse@test.local", verified=True)

    login_resp = client.post(
        "/api/auth/login",
        json={"email": user.email, "password": "ValidPassword123!"},
    )
    assert login_resp.status_code == 200
    old_refresh = login_resp.get_json()["refresh_token"]

    # Ordinary refresh -> 200, no audit event emitted
    before_count = AdminAuditLog.query.count()
    refresh_resp = client.post(
        "/api/auth/refresh",
        headers={"Authorization": f"Bearer {old_refresh}"},
    )
    assert refresh_resp.status_code == 200
    assert AdminAuditLog.query.count() == before_count

    # Reuse old refresh token -> 401, family revoked + REFRESH_TOKEN_REUSE_DETECTED committed atomically
    reuse_resp = client.post(
        "/api/auth/refresh",
        headers={"Authorization": f"Bearer {old_refresh}"},
    )
    assert reuse_resp.status_code == 401

    reuse_row = AdminAuditLog.query.filter_by(event_type="REFRESH_TOKEN_REUSE_DETECTED").one()
    assert reuse_row.actor_id == user.id
    assert reuse_row.actor_role == "CREATOR"
    assert reuse_row.event_metadata["outcome"] == "REUSE_DETECTED"
    assert verify_audit_event(reuse_row, reuse_row.event_hash)
    assert RefreshToken.query.filter_by(user_id=user.id, revoked_at=None).count() == 0
    _assert_no_sensitive_strings([reuse_row], [user.email, old_refresh])


def test_verification_upload_and_quarantine_audit_events(stage2_app):
    client = stage2_app.test_client()
    user = _create_user(email="uploader@test.local", verified=True)

    login_resp = client.post(
        "/api/auth/login",
        json={"email": user.email, "password": "ValidPassword123!"},
    )
    access_token = login_resp.get_json()["access_token"]

    # 1. Valid upload (mock OCR so test does not depend on image text)
    with patch("app.routes.verification.process_submission_ocr"):
        upload_resp = client.post(
            "/api/verification/upload",
            headers={"Authorization": f"Bearer {access_token}"},
            data={
                "document_type": "PASSPORT",
                "issuing_country": "US",
                "document": (BytesIO(_make_png_bytes()), "passport.png", "image/png"),
            },
            content_type="multipart/form-data",
        )
        assert upload_resp.status_code == 201

    # 2. Suspicious upload -> quarantine (400)
    quarantine_resp = client.post(
        "/api/verification/upload",
        headers={"Authorization": f"Bearer {access_token}"},
        data={
            "document_type": "PASSPORT",
            "issuing_country": "US",
            "document": (BytesIO(b"not-a-real-png-at-all"), "fake.png", "image/png"),
        },
        content_type="multipart/form-data",
    )
    assert quarantine_resp.status_code == 400

    uploaded_row = AdminAuditLog.query.filter_by(event_type="DOCUMENT_UPLOADED").one()
    assert uploaded_row.actor_id == user.id
    assert uploaded_row.resource_type == "VERIFICATION_SUBMISSION"
    assert uploaded_row.submission_id == uploaded_row.resource_id
    assert uploaded_row.event_metadata["outcome"] == "SUCCESS"
    assert uploaded_row.event_metadata["document_type"] == "PASSPORT"

    quarantined_row = AdminAuditLog.query.filter_by(event_type="DOCUMENT_QUARANTINED").one()
    assert quarantined_row.actor_id == user.id
    assert quarantined_row.resource_type == "VERIFICATION_SUBMISSION"
    assert quarantined_row.submission_id == quarantined_row.resource_id
    assert quarantined_row.event_metadata["outcome"] == "QUARANTINED"
    assert quarantined_row.event_metadata["reason"] == "INVALID_MAGIC_BYTES"

    _assert_no_sensitive_strings([uploaded_row, quarantined_row], [user.email, access_token])
