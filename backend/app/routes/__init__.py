from app.routes.threats import threats_bp
from app.routes.health import health_bp
from app.routes.auth import auth_bp
from app.routes.verification import verification_bp
from app.routes.admin_verification import admin_verification_bp
from app.routes.admin_blockchain import admin_blockchain_bp
from app.routes.audit import audit_bp
from app.routes.url_scans import url_scans_bp

__all__ = [
    "health_bp",
    "auth_bp",
    "verification_bp",
    "admin_verification_bp",
    "admin_blockchain_bp",
    "threats_bp",
    "audit_bp",
    "url_scans_bp",
]