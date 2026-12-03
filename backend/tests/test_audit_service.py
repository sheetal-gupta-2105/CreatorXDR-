from unittest.mock import patch
import hashlib
import hmac
import pytest
from flask_jwt_extended import create_access_token

from app import create_app
from app.blockchain.hashing import HASH_VERSION_V2, verify_audit_event
from app.extensions import db, limiter
from app.models.admin_audit import AdminAuditLog
from app.models.user import User
from app.services.audit_service import (
    AuditServiceError,
    compute_email_hmac,
    record_audit_event,
    record_audit_event_safe,
)
from app.services.auth_service import hash_password


@pytest.fixture
def audit_app(tmp_path):
    db_path = tmp_path / "audit_service.db"
    app = create_app({
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": f"sqlite:///{db_path}",
        "RATELIMIT_ENABLED": False,
        "AUDIT_HMAC_KEY": "test-audit-hmac-secret",
        "IDENTITY_HMAC_KEY": "test-identity-hmac-secret",
        "REDIS_URL": "",
    })
    with app.app_context():
        db.create_all()
        yield app
        db.session.remove()
        db.drop_all()


@pytest.fixture
def rate_limited_audit_app(tmp_path):
    db_path = tmp_path / "audit_rate_limit.db"
    app = create_app({
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": f"sqlite:///{db_path}",
        "RATELIMIT_ENABLED": True,
        "RATELIMIT_STORAGE_URI": "memory://",
        "RATELIMIT_STRATEGY": "moving-window",
        "RATELIMIT_AUDIT_EVENTS": "2 per minute",
        "AUDIT_HMAC_KEY": "test-audit-hmac-secret",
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


def _create_user(email, role="CREATOR", verified=True, status="ACTIVE"):
    user = User(
        email=email,
        full_name="Test User",
        password_hash=hash_password("ValidPassword123!"),
        role=role,
        email_verified=verified,
        account_status=status,
    )
    db.session.add(user)
    db.session.commit()
    return user


def test_record_audit_event_writes_v2_and_verifies(audit_app):
    creator = _create_user("creator@test.local", role="CREATOR")

    event = record_audit_event(
        actor_id=creator.id,
        actor_role="CREATOR",
        event_type="LOGIN_SUCCEEDED",
        resource_type="USER",
        resource_id=creator.id,
        metadata={"outcome": "SUCCESS", "method": "PASSWORD"},
    )
    db.session.commit()

    assert event.hash_version == HASH_VERSION_V2
    assert event.event_hash is not None
    assert verify_audit_event(event, event.event_hash)


def test_system_and_anonymous_roles_allow_null_actor_and_resource(audit_app):
    sys_event = record_audit_event(
        actor_id=None,
        actor_role="SYSTEM",
        event_type="THREAT_IMAGE_RETENTION_RUN",
        resource_type="MONITORED_PROFILE",
        resource_id=None,
        metadata={"outcome": "APPLIED", "expired_cleared": 2, "orphans_deleted": 1},
    )
    anon_event = record_audit_event(
        actor_id=None,
        actor_role="ANONYMOUS",
        event_type="LOGIN_FAILED",
        resource_type="USER",
        resource_id=None,
        metadata={
            "outcome": "FAILED",
            "reason": "INVALID_CREDENTIALS",
            "email_hmac": compute_email_hmac("unknown@test.local"),
        },
    )
    db.session.commit()

    assert sys_event.actor_id is None
    assert sys_event.resource_id is None
    assert sys_event.hash_version == HASH_VERSION_V2
    assert verify_audit_event(sys_event, sys_event.event_hash)

    assert anon_event.actor_id is None
    assert anon_event.resource_id is None
    assert anon_event.hash_version == HASH_VERSION_V2
    assert verify_audit_event(anon_event, anon_event.event_hash)


def test_admin_and_creator_still_require_actor_id(audit_app):
    with pytest.raises(AuditServiceError):
        record_audit_event(
            actor_id=None,
            actor_role="CREATOR",
            event_type="LOGIN_SUCCEEDED",
            resource_type="USER",
            resource_id="user-1",
        )

    with pytest.raises(AuditServiceError):
        record_audit_event(
            actor_id="   ",
            actor_role="ADMIN",
            event_type="DOCUMENT_ACCESSED",
            resource_type="VERIFICATION_SUBMISSION",
            resource_id="sub-1",
        )


def test_reason_and_outcome_reject_arbitrary_strings(audit_app):
    creator = _create_user("creator@test.local")

    with pytest.raises(AuditServiceError):
        record_audit_event(
            actor_id=creator.id,
            actor_role="CREATOR",
            event_type="LOGIN_FAILED",
            resource_type="USER",
            resource_id=creator.id,
            metadata={"reason": "psycopg.OperationalError: connection refused"},
        )

    with pytest.raises(AuditServiceError):
        record_audit_event(
            actor_id=creator.id,
            actor_role="CREATOR",
            event_type="LOGIN_FAILED",
            resource_type="USER",
            resource_id=creator.id,
            metadata={"outcome": "user supplied text"},
        )


def test_email_hmac_uses_domain_prefix_and_dedicated_key(audit_app):
    digest = compute_email_hmac("  Alice@Example.COM ")
    expected = hmac.new(
        b"test-audit-hmac-secret",
        b"audit-email-v1:alice@example.com",
        hashlib.sha256,
    ).hexdigest()

    assert digest == expected
    assert "alice" not in digest
    assert "@" not in digest

    # Must not use IDENTITY_HMAC_KEY
    identity_digest = hmac.new(
        b"test-identity-hmac-secret",
        b"audit-email-v1:alice@example.com",
        hashlib.sha256,
    ).hexdigest()
    assert digest != identity_digest


def test_production_requires_audit_hmac_key(tmp_path):
    db_path = tmp_path / "prod_check.db"
    with pytest.raises(RuntimeError, match="AUDIT_HMAC_KEY"):
        create_app({
            "TESTING": False,
            "DEBUG": False,
            "SQLALCHEMY_DATABASE_URI": f"sqlite:///{db_path}",
            "JWT_SECRET_KEY": "prod-jwt-secret",
            "AUDIT_HMAC_KEY": "",
        })


def test_record_audit_event_safe_uses_savepoint_and_preserves_outer_tx(audit_app):
    creator = _create_user("savepoint@test.local")
    creator.full_name = "Updated Before Audit"

    with patch("app.services.audit_service.record_audit_event", side_effect=RuntimeError("db error")):
        result = record_audit_event_safe(
            actor_id=creator.id,
            actor_role="CREATOR",
            event_type="LOGIN_SUCCEEDED",
            resource_type="USER",
            resource_id=creator.id,
        )

    assert result is None
    db.session.commit()

    refreshed = db.session.get(User, creator.id)
    assert refreshed.full_name == "Updated Before Audit"
    assert AdminAuditLog.query.count() == 0


def test_creator_cannot_see_other_users_or_anonymous_events(audit_app):
    creator_a = _create_user("a@test.local", role="CREATOR")
    creator_b = _create_user("b@test.local", role="CREATOR")

    record_audit_event(
        actor_id=creator_a.id,
        actor_role="CREATOR",
        event_type="LOGIN_SUCCEEDED",
        resource_type="USER",
        resource_id=creator_a.id,
    )
    record_audit_event(
        actor_id=creator_b.id,
        actor_role="CREATOR",
        event_type="LOGIN_SUCCEEDED",
        resource_type="USER",
        resource_id=creator_b.id,
    )
    record_audit_event(
        actor_id=None,
        actor_role="ANONYMOUS",
        event_type="LOGIN_FAILED",
        resource_type="USER",
        resource_id=creator_a.id,
        metadata={"outcome": "FAILED", "reason": "INVALID_CREDENTIALS"},
    )
    db.session.commit()

    token_a = create_access_token(identity=creator_a.id)
    client = audit_app.test_client()
    resp = client.get(
        "/api/audit/events",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert resp.status_code == 200
    data = resp.get_json()
    assert data["total"] == 1
    assert data["audit_events"][0]["actor_id"] == creator_a.id


def test_audit_events_endpoint_rate_limited(rate_limited_audit_app):
    creator = _create_user("limited@test.local", role="CREATOR")
    token = create_access_token(identity=creator.id)
    client = rate_limited_audit_app.test_client()

    for _ in range(2):
        resp = client.get(
            "/api/audit/events",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert resp.status_code == 200

    resp = client.get(
        "/api/audit/events",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 429
