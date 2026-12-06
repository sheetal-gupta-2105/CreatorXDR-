
import re

import click

from flask import Flask, jsonify, request
from flask_cors import CORS
from werkzeug.exceptions import RequestEntityTooLarge
from werkzeug.middleware.proxy_fix import ProxyFix

from app.config import Config
from app.extensions import db, migrate, jwt, limiter


from app.models import (
    User,
    EmailVerification,
    VerificationSubmission,
    VerificationReview,
    IdentityFingerprint,
    OCRResult,
    AdminAuditLog,
    MerkleBatch,
    MerkleBatchLeaf,
    UrlScan,
)

from app.routes import (
    health_bp,
    auth_bp,
    verification_bp,
    admin_verification_bp,
    admin_blockchain_bp,
    threats_bp,
    audit_bp,
    url_scans_bp,
)

from app.services.auth_service import (
    _ensure_utc,
    hash_password,
    is_access_jti_revoked,
)


def create_app(test_config=None):
    app = Flask(__name__)

    app.config.from_object(Config)

    if test_config:
        app.config.update(test_config)
        if test_config.get("TESTING") and "RATELIMIT_ENABLED" not in test_config:
            app.config["RATELIMIT_ENABLED"] = False

    if not app.config.get("SQLALCHEMY_DATABASE_URI"):
        raise RuntimeError("DATABASE_URL is not configured")

    if not app.config.get("JWT_SECRET_KEY"):
        raise RuntimeError("JWT_SECRET_KEY is not configured")

    if not app.config.get("DEBUG") and not app.config.get("TESTING"):
        if not app.config.get("AUDIT_HMAC_KEY"):
            raise RuntimeError("AUDIT_HMAC_KEY is not configured")

    # Warn loudly if EMAIL_PROVIDER is console in a production environment
    if not app.config.get("DEBUG") and not app.config.get("TESTING"):
        if app.config.get("EMAIL_PROVIDER") == "console":
            app.logger.warning(
                "CRITICAL WARNING: EMAIL_PROVIDER is set to 'console' in a production environment. "
                "Outgoing emails (verification OTPs, password resets, review decisions) will only be printed to server logs "
                "and will not be delivered to users. Configure an SMTP or transactional email provider for production."
            )

    # Initialize extensions
    db.init_app(app)
    migrate.init_app(app, db)
    jwt.init_app(app)

    @jwt.token_in_blocklist_loader
    def check_if_token_revoked(_jwt_header, jwt_payload):
        jti = jwt_payload.get("jti")
        token_type = jwt_payload.get("type")

        if token_type == "access" and jti and is_access_jti_revoked(jti):
            return True

        user_id = jwt_payload.get("sub")
        if user_id:
            user = db.session.get(User, user_id)
            if user and user.tokens_valid_after:
                valid_after = _ensure_utc(user.tokens_valid_after)
                issued_at_ms = jwt_payload.get("issued_at_ms")
                if issued_at_ms is not None:
                    if int(issued_at_ms) < int(valid_after.timestamp() * 1000):
                        return True
                else:
                    iat = int(jwt_payload.get("iat", 0))
                    if iat <= int(valid_after.timestamp()):
                        return True

        return False

    @jwt.revoked_token_loader
    def revoked_token_callback(_jwt_header, _jwt_payload):
        return jsonify({"error": "Token has been revoked."}), 401

    @jwt.user_lookup_loader
    def user_lookup_callback(_jwt_header, jwt_data):
        identity = jwt_data.get("sub")
        user = db.session.get(User, identity)
        if not user or user.account_status != "ACTIVE":
            return None
        return user

    @jwt.user_lookup_error_loader
    def user_lookup_error_callback(_jwt_header, _jwt_data):
        return jsonify({"error": "Account is unavailable."}), 401

    # Configure ProxyFix if trusted proxies are present
    trusted_proxies = app.config.get("TRUSTED_PROXY_COUNT", 0)
    if trusted_proxies > 0:
        app.wsgi_app = ProxyFix(
            app.wsgi_app,
            x_for=trusted_proxies,
            x_proto=trusted_proxies,
            x_host=trusted_proxies,
            x_port=trusted_proxies,
            x_prefix=trusted_proxies,
        )

    # Configure Limiter.
    # Flask-Limiter's init_app() mutates instance-level runtime state on the module-level
    # singleton (e.g. _storage_dead, _storage, _limiter, _in_memory_fallback, and
    # limit_manager._default_limits). In multi-app test sessions, stale state from an
    # earlier create_app() call leaks into subsequent apps, so we reset those internal
    # attributes before re-initializing against the new app's config.
    limiter.enabled = bool(app.config.get("RATELIMIT_ENABLED", True))
    limiter._storage_dead = False
    limiter._storage = None
    limiter._limiter = None
    limiter._in_memory_fallback = []
    limiter.limit_manager._default_limits = []
    limiter.limit_manager._application_limits = []
    limiter.initialized = False
    limiter.init_app(app)

    # Register custom 429 error handler
    @app.errorhandler(429)
    def ratelimit_handler(e):
        app.logger.warning(
            "Rate limit exceeded on %s %s from IP %s",
            request.method,
            request.path,
            request.remote_addr,
        )
        retry_after = getattr(e, "retry_after", None)
        if retry_after is None:
            # Fallback estimation from description if available
            retry_after = 60

        response = jsonify({
            "error": "Rate limit exceeded. Please try again later.",
            "retry_after": int(retry_after),
        })
        response.status_code = 429
        response.headers["Retry-After"] = str(int(retry_after))
        return response



    # Configure CORS
    CORS(
        app,
        resources={
            r"/api/*": {
                "origins": [app.config["FRONTEND_ORIGIN"]]
            }
        },
        supports_credentials=True,
    )

    # Register health routes
    app.register_blueprint(
        health_bp,
        url_prefix="/api",
    )
        # Register unified audit trail routes
    app.register_blueprint(
        audit_bp,
        url_prefix="/api/audit",
    )
    # Register authentication routes
    app.register_blueprint(
        auth_bp,
        url_prefix="/api/auth",
    )

    # Register identity verification routes
    app.register_blueprint(
        verification_bp,
        url_prefix="/api/verification",
    )

    # Register administrator verification routes
    app.register_blueprint(
        admin_verification_bp,
        url_prefix="/api/admin/verification",
    )

    # Register administrator blockchain routes
    app.register_blueprint(
        admin_blockchain_bp,
        url_prefix="/api/admin/blockchain",
    )

    # Register creator threat detection routes
    app.register_blueprint(
        threats_bp,
        url_prefix="/api/threats",
    )

    # Register URL scanner routes
    app.register_blueprint(
        url_scans_bp,
        url_prefix="/api/url-scans",
    )

    # Secure administrator creation command
    @app.cli.command("create-admin")
    def create_admin():
        """Create an administrator account securely."""

        email = click.prompt(
            "Administrator email"
        ).strip().lower()

        if not re.fullmatch(
            r"[^@\s]+@[^@\s]+\.[^@\s]+",
            email,
        ):
            raise click.ClickException(
                "Please enter a valid email address."
            )

        existing_user = User.query.filter_by(
            email=email
        ).first()

        if existing_user:
            raise click.ClickException(
                "An account with this email already exists. "
                "No account was changed."
            )

        password = click.prompt(
            "Administrator password",
            hide_input=True,
            confirmation_prompt=True,
        )

        if len(password) < 12:
            raise click.ClickException(
                "Password must contain at least 12 characters."
            )

        admin = User(
            email=email,
            password_hash=hash_password(password),
            role="ADMIN",
            email_verified=True,
            account_status="ACTIVE",
        )

        try:
            db.session.add(admin)
            db.session.commit()

        except Exception:
            db.session.rollback()

            raise click.ClickException(
                "Administrator account could not be created."
            )

        click.echo(
            f"Administrator account created for {email}."
        )

    @app.cli.command("cleanup-threat-images")
    @click.option(
        "--dry-run",
        is_flag=True,
        default=False,
        help="Report eligible expired and orphaned threat images without deleting.",
    )
    @click.option(
        "--retention-days",
        type=int,
        default=None,
        help="Override RETENTION_THREAT_IMAGE_DAYS.",
    )
    def cleanup_threat_images_command(dry_run, retention_days):
        """Safely clean up expired resolved and orphaned threat profile images."""
        from app.services.threat_detection.image_retention import cleanup_threat_images

        days = (
            retention_days
            if retention_days is not None
            else app.config.get("RETENTION_THREAT_IMAGE_DAYS", 90)
        )
        try:
            summary = cleanup_threat_images(
                storage_path=app.config["PROFILE_IMAGE_STORAGE_PATH"],
                retention_days=days,
                dry_run=dry_run,
            )
        except ValueError as exc:
            raise click.ClickException(str(exc)) from exc
        click.echo(
            f"Threat image cleanup ({'DRY RUN' if dry_run else 'APPLIED'}): "
            f"expired_cleared={summary['expired_cleared']}, "
            f"orphans_deleted={summary['orphans_deleted']}, "
            f"missing_files={summary['missing_files']}, "
            f"skipped={summary['skipped']}"
        )

    @app.cli.command("cleanup-identity-documents")
    @click.option(
        "--dry-run",
        is_flag=True,
        default=False,
        help="Report eligible expired and orphaned identity documents without deleting.",
    )
    @click.option("--draft-days", type=int, default=None, help="Override RETENTION_DRAFT_DAYS.")
    @click.option("--quarantined-days", type=int, default=None, help="Override RETENTION_QUARANTINED_DAYS.")
    @click.option("--rejected-days", type=int, default=None, help="Override RETENTION_REJECTED_DAYS.")
    @click.option("--approved-days", type=int, default=None, help="Override RETENTION_APPROVED_DAYS.")
    def cleanup_identity_documents_command(
        dry_run,
        draft_days,
        quarantined_days,
        rejected_days,
        approved_days,
    ):
        """Safely clean up expired and orphaned identity verification documents."""
        from app.services.document_retention import cleanup_identity_documents

        try:
            summary = cleanup_identity_documents(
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
        except ValueError as exc:
            raise click.ClickException(str(exc)) from exc

        click.echo(
            f"Identity document cleanup ({'DRY RUN' if dry_run else 'APPLIED'}): "
            f"expired_deleted={summary['expired_deleted']}, "
            f"orphans_deleted={summary['orphans_deleted']}, "
            f"missing_files={summary['missing_files']}, "
            f"skipped={summary['skipped']}"
        )

    @app.cli.command("cleanup-url-scans")
    @click.option(
        "--dry-run",
        is_flag=True,
        default=False,
        help="Report eligible expired URL scan records without deleting.",
    )
    @click.option(
        "--retention-days",
        type=int,
        default=None,
        help="Override URLSCAN_RETENTION_DAYS.",
    )
    def cleanup_url_scans_command(dry_run, retention_days):
        """Safely clean up expired URL scan records."""
        from app.services.url_scanner.retention import cleanup_url_scans

        days = (
            retention_days
            if retention_days is not None
            else app.config.get("URLSCAN_RETENTION_DAYS", 90)
        )
        try:
            summary = cleanup_url_scans(
                retention_days=days,
                dry_run=dry_run,
            )
        except ValueError as exc:
            raise click.ClickException(str(exc)) from exc

        click.echo(
            f"URL scan cleanup ({'DRY RUN' if dry_run else 'APPLIED'}): "
            f"eligible={summary['eligible']}, "
            f"deleted={summary['deleted']}, "
            f"retention_days={summary['retention_days']}"
        )

    # Handle oversized document uploads
    @app.errorhandler(RequestEntityTooLarge)
    def handle_large_upload(error):
        return jsonify({
            "error": (
                "Request is too large. "
                "Maximum document size is 5 MB."
            )
        }), 413

    return app
