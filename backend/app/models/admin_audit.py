
from datetime import datetime, timezone
from uuid import uuid4

from app.extensions import db


def utc_now():
    return datetime.now(timezone.utc)


class AdminAuditLog(db.Model):
    __tablename__ = "admin_audit_logs"

    id = db.Column(
        db.String(36),
        primary_key=True,
        default=lambda: str(uuid4()),
    )

    # General actor fields for creator and administrator activity.
    actor_id = db.Column(
        db.String(36),
        db.ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )

    actor_role = db.Column(
        db.String(20),
        nullable=True,
        index=True,
    )

    # Legacy administrator field retained for compatibility.
    admin_id = db.Column(
        db.String(36),
        db.ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )

    # Legacy verification submission relationship retained.
    submission_id = db.Column(
        db.String(36),
        db.ForeignKey(
            "verification_submissions.id",
            ondelete="SET NULL",
        ),
        nullable=True,
        index=True,
    )

    event_type = db.Column(
        db.String(50),
        nullable=False,
    )

    resource_type = db.Column(
        db.String(50),
        nullable=True,
        index=True,
    )

    resource_id = db.Column(
        db.String(36),
        nullable=True,
        index=True,
    )

    # Python attribute is event_metadata because metadata is reserved.
    event_metadata = db.Column(
        "metadata",
        db.JSON,
        nullable=True,
    )

    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        index=True,
    )

    event_hash = db.Column(
        db.String(64),
        nullable=True,
        index=True,
    )

    hash_version = db.Column(
        db.String(32),
        nullable=True,
    )

    actor = db.relationship(
        "User",
        foreign_keys=[actor_id],
    )

    admin = db.relationship(
        "User",
        foreign_keys=[admin_id],
    )

    submission = db.relationship(
        "VerificationSubmission",
    )

    def to_dict(self):
        return {
            "id": self.id,
            "actor_id": self.actor_id,
            "actor_role": self.actor_role,
            "admin_id": self.admin_id,
            "submission_id": self.submission_id,
            "event_type": self.event_type,
            "resource_type": self.resource_type,
            "resource_id": self.resource_id,
            "metadata": self.event_metadata,
            "created_at": self.created_at.isoformat(),
            "event_hash": self.event_hash,
            "hash_version": self.hash_version,
        }
