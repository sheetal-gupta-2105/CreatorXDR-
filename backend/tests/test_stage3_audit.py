from datetime import datetime, timedelta, timezone
import os
import pytest

from app import create_app
from app.blockchain.hashing import HASH_VERSION_V2, verify_audit_event
from app.extensions import db
from app.models.admin_audit import AdminAuditLog
from app.models.monitored_profile import MonitoredProfile
from app.models.threat_detection import ThreatDetection
from app.models.user import User
from app.services.auth_service import hash_password
from app.services.threat_detection.image_retention import cleanup_threat_images


@pytest.fixture
def stage3_app(tmp_path):
    db_path = tmp_path / "stage3_audit.db"
    base_dir = tmp_path / "storage"
    profile_dir = base_dir / "profile_images"
    profile_dir.mkdir(parents=True)

    app = create_app({
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": f"sqlite:///{db_path}",
        "RATELIMIT_ENABLED": False,
        "AUDIT_HMAC_KEY": "stage3-audit-hmac-key",
        "PROFILE_IMAGE_STORAGE_BASE": str(base_dir),
        "PROFILE_IMAGE_STORAGE_PATH": str(profile_dir),
        "REDIS_URL": "",
    })
    with app.app_context():
        db.create_all()
        yield app, profile_dir
        db.session.remove()
        db.drop_all()


def test_threat_image_retention_emits_audit_only_on_non_dry_run(stage3_app):
    _, profile_dir = stage3_app
    now = datetime.now(timezone.utc)
    old_ts = now - timedelta(days=120)

    user = User(
        email="retcreator@test.local",
        full_name="Retention Creator",
        password_hash=hash_password("ValidPassword123!"),
        role="CREATOR",
        email_verified=True,
        account_status="ACTIVE",
    )
    db.session.add(user)
    db.session.flush()

    expired_file = profile_dir / "expired_candidate.jpg"
    expired_file.write_bytes(b"fake-jpg")
    old_epoch = old_ts.timestamp()
    os.utime(expired_file, (old_epoch, old_epoch))

    monitored = MonitoredProfile(
        platform="INSTAGRAM",
        username="fake_profile",
        profile_image_path="expired_candidate.jpg",
        created_at=old_ts,
    )
    db.session.add(monitored)
    db.session.flush()

    detection = ThreatDetection(
        reference_profile_id="ref-1",
        monitored_profile_id=monitored.id,
        risk_score=10.0,
        risk_level="LOW",
        feature_scores={},
        evidence=[],
        available_signals=[],
        missing_signals=[],
        investigation_status="DISMISSED",
        created_at=old_ts,
    )
    db.session.add(detection)
    db.session.commit()

    # Dry run must emit NO audit event
    dry_summary = cleanup_threat_images(
        storage_path=profile_dir,
        retention_days=90,
        dry_run=True,
        now=now,
    )
    assert dry_summary["expired_cleared"] == 1
    assert AdminAuditLog.query.filter_by(event_type="THREAT_IMAGE_RETENTION_RUN").count() == 0

    # Real run emits THREAT_IMAGE_RETENTION_RUN with SYSTEM actor and counts
    real_summary = cleanup_threat_images(
        storage_path=profile_dir,
        retention_days=90,
        dry_run=False,
        now=now,
    )
    assert real_summary["expired_cleared"] == 1

    row = AdminAuditLog.query.filter_by(event_type="THREAT_IMAGE_RETENTION_RUN").one()
    assert row.actor_id is None
    assert row.actor_role == "SYSTEM"
    assert row.resource_type == "MONITORED_PROFILE"
    assert row.resource_id is None
    assert row.hash_version == HASH_VERSION_V2
    assert verify_audit_event(row, row.event_hash)
    assert row.event_metadata == {
        "outcome": "APPLIED",
        "retention_days": 90,
        "expired_cleared": 1,
        "orphans_deleted": 0,
        "missing_files": 0,
        "skipped": 0,
    }
