
from datetime import datetime

from flask import Blueprint, current_app, jsonify, request
from flask_jwt_extended import jwt_required, get_jwt_identity

from app.extensions import db, limiter
from app.extensions.limiter import get_user_or_ip
from app.models.user import User
from app.models.admin_audit import AdminAuditLog


audit_bp = Blueprint("audit", __name__)


def _get_authenticated_user():
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)

    if (
        not user
        or user.account_status != "ACTIVE"
        or not user.email_verified
        or user.role not in {"ADMIN", "CREATOR"}
    ):
        return None

    return user


def _parse_datetime(value):
    if not value:
        return None

    try:
        parsed = datetime.fromisoformat(
            value.replace("Z", "+00:00")
        )

        if parsed.tzinfo is None:
            raise ValueError

        return parsed

    except (ValueError, AttributeError):
        raise ValueError("Invalid date format. Use ISO 8601.")


@audit_bp.get("/events")
@limiter.limit(
    lambda: current_app.config.get("RATELIMIT_AUDIT_EVENTS", "60 per minute"),
    key_func=get_user_or_ip,
)
@jwt_required()
def list_audit_events():
    user = _get_authenticated_user()

    if not user:
        return jsonify({
            "error": "Active verified account access is required."
        }), 403

    try:
        limit = int(request.args.get("limit", 25))
        offset = int(request.args.get("offset", 0))
    except (TypeError, ValueError):
        return jsonify({
            "error": "Invalid pagination parameters."
        }), 400

    if limit < 1 or limit > 100 or offset < 0:
        return jsonify({
            "error": "Limit must be 1-100 and offset cannot be negative."
        }), 400

    query = AdminAuditLog.query

    # Creators can only access their own audit events.
    if user.role == "CREATOR":
        query = query.filter(
            AdminAuditLog.actor_id == user.id
        )

    # Administrators can optionally filter by actor.
    actor_id = request.args.get("actor_id")

    if actor_id and user.role == "ADMIN":
        query = query.filter(
            AdminAuditLog.actor_id == actor_id
        )

    event_type = request.args.get("event_type")
    if event_type:
        query = query.filter(
            AdminAuditLog.event_type == event_type.strip().upper()
        )

    resource_type = request.args.get("resource_type")
    if resource_type:
        query = query.filter(
            AdminAuditLog.resource_type == resource_type.strip().upper()
        )

    try:
        start_date = _parse_datetime(request.args.get("from"))
        end_date = _parse_datetime(request.args.get("to"))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    if start_date and end_date and start_date > end_date:
        return jsonify({
            "error": "The start date cannot be later than the end date."
        }), 400

    if start_date:
        query = query.filter(
            AdminAuditLog.created_at >= start_date
        )

    if end_date:
        query = query.filter(
            AdminAuditLog.created_at <= end_date
        )

    total = query.count()

    events = (
        query
        .order_by(
            AdminAuditLog.created_at.desc(),
            AdminAuditLog.id.desc(),
        )
        .offset(offset)
        .limit(limit)
        .all()
    )

    return jsonify({
        "total": total,
        "limit": limit,
        "offset": offset,
        "audit_events": [
            event.to_dict()
            for event in events
        ],
    }), 200
