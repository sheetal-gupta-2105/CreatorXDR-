from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import get_jwt_identity, jwt_required

from app.extensions import db, limiter
from app.extensions.limiter import get_user_or_ip
from app.models.url_scan import UrlScan
from app.models.user import User
from app.services.audit_service import record_audit_event_safe
from app.services.url_scanner.analyzer import (
    UrlValidationError,
    analyze_url,
    load_urlscan_config,
)

url_scans_bp = Blueprint("url_scans", __name__)


def _get_active_user() -> User | None:
    user_id = get_jwt_identity()
    if not user_id:
        return None
    user = db.session.get(User, user_id)
    if (
        not user
        or user.account_status != "ACTIVE"
        or not user.email_verified
        or user.role not in {"CREATOR", "ADMIN"}
    ):
        return None
    return user


@url_scans_bp.post("")
@limiter.limit(
    lambda: current_app.config.get("RATELIMIT_URL_SCAN", "30 per minute"),
    key_func=get_user_or_ip,
)
@jwt_required()
def create_url_scan():
    user = _get_active_user()
    if not user:
        return jsonify({"error": "Active verified account access is required."}), 403

    data = request.get_json(silent=True)
    if not isinstance(data, dict) or "url" not in data:
        return jsonify({"error": "A valid URL is required."}), 400

    cfg = load_urlscan_config(current_app.config)
    try:
        analysis = analyze_url(data.get("url"), cfg)
    except UrlValidationError as exc:
        return jsonify({"error": exc.message}), exc.status_code

    scan = UrlScan(
        user_id=user.id,
        scheme=analysis.scheme,
        host=analysis.host,
        path=analysis.path,
        path_truncated=analysis.path_truncated,
        risk_level=analysis.risk_level,
        risk_score=analysis.risk_score,
        signals=analysis.signals,
        known_bad=analysis.known_bad,
        needs_review=analysis.needs_review,
        limited_confidence=analysis.limited_confidence,
        query_ignored=analysis.query_ignored,
        credentials_ignored=analysis.credentials_ignored,
    )
    db.session.add(scan)
    db.session.flush()

    record_audit_event_safe(
        actor_id=user.id,
        actor_role="CREATOR" if user.role == "CREATOR" else user.role,
        event_type="URL_SCANNED",
        resource_type="URL_SCAN",
        resource_id=scan.id,
        metadata={
            "risk_level": scan.risk_level,
            "risk_score": scan.risk_score,
            "signal_count": len(scan.signals),
        },
    )

    db.session.commit()
    return jsonify(scan.to_dict()), 201


@url_scans_bp.get("")
@limiter.limit(
    lambda: current_app.config.get("RATELIMIT_URL_SCAN_READ", "60 per minute"),
    key_func=get_user_or_ip,
)
@jwt_required()
def list_url_scans():
    user = _get_active_user()
    if not user:
        return jsonify({"error": "Active verified account access is required."}), 403

    try:
        limit = int(request.args.get("limit", 20))
        offset = int(request.args.get("offset", 0))
    except (TypeError, ValueError):
        return jsonify({"error": "Invalid pagination parameters."}), 400

    if limit < 1 or limit > 50 or offset < 0:
        return jsonify({
            "error": "Limit must be 1-50 and offset cannot be negative."
        }), 400

    query = UrlScan.query.filter(UrlScan.user_id == user.id)
    total = query.count()
    rows = (
        query.order_by(UrlScan.created_at.desc(), UrlScan.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )

    return jsonify({
        "items": [row.to_dict() for row in rows],
        "total": total,
        "limit": limit,
        "offset": offset,
    }), 200
