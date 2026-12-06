from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import CheckConstraint, Index, text

from app.extensions import db
from app.services.url_scanner.analyzer import DISCLAIMER_TEXT, explain_signals


def utc_now():
    return datetime.now(timezone.utc)


class UrlScan(db.Model):
    __tablename__ = "url_scans"

    __table_args__ = (
        CheckConstraint(
            "risk_level IN ('LOW', 'MEDIUM', 'HIGH')",
            name="ck_url_scans_risk_level",
        ),
        CheckConstraint(
            "risk_score >= 0 AND risk_score <= 100",
            name="ck_url_scans_risk_score",
        ),
        Index("ix_url_scans_user_created", "user_id", "created_at"),
    )

    id = db.Column(
        db.String(36),
        primary_key=True,
        default=lambda: str(uuid4()),
    )

    user_id = db.Column(
        db.String(36),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    scheme = db.Column(db.String(16), nullable=False)
    host = db.Column(db.String(255), nullable=False)
    path = db.Column(db.String(512), nullable=False, default="")
    path_truncated = db.Column(db.Boolean, nullable=False, default=False)

    risk_level = db.Column(db.String(16), nullable=False)
    risk_score = db.Column(db.Integer, nullable=False)
    signals = db.Column(db.JSON, nullable=False, default=list)

    known_bad = db.Column(db.Boolean, nullable=False, default=False)
    needs_review = db.Column(db.Boolean, nullable=False, default=False)
    limited_confidence = db.Column(
        db.Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
    )
    query_ignored = db.Column(db.Boolean, nullable=False, default=False)
    credentials_ignored = db.Column(db.Boolean, nullable=False, default=False)

    created_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=utc_now,
    )

    user = db.relationship("User", backref=db.backref("url_scans", lazy="dynamic"))

    @property
    def normalized_url(self) -> str:
        display_host = f"[{self.host}]" if ":" in self.host else self.host
        return f"{self.scheme}://{display_host}{self.path or ''}"

    def to_dict(self) -> dict:
        codes = list(self.signals or [])
        return {
            "id": self.id,
            "normalized_url": self.normalized_url,
            "path_truncated": bool(self.path_truncated),
            "risk_level": self.risk_level,
            "risk_score": self.risk_score,
            "signals": explain_signals(codes),
            "known_bad": bool(self.known_bad),
            "needs_review": bool(self.needs_review),
            "limited_confidence": bool(self.limited_confidence),
            "disclaimer": DISCLAIMER_TEXT,
            "query_ignored": bool(self.query_ignored),
            "credentials_ignored": bool(self.credentials_ignored),
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }
