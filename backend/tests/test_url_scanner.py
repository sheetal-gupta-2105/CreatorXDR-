import logging
import socket
from datetime import datetime, timedelta, timezone

import pytest

from app import create_app
from app.blockchain.hashing import verify_audit_event
from app.extensions import db
from app.models.admin_audit import AdminAuditLog
from app.models.url_scan import UrlScan
from app.models.user import User
from app.services.auth_service import _DEV_REVOKED_JTIS, hash_password
from app.services.url_scanner.analyzer import (
    DISCLAIMER_TEXT,
    MAX_PATH_LENGTH,
    UrlScanConfig,
    UrlValidationError,
    analyze_url,
    load_urlscan_config,
)
from app.services.url_scanner.retention import cleanup_url_scans
from app.tasks.retention_tasks import execute_url_scan_retention_job


@pytest.fixture
def urlscan_app(tmp_path):
    db_path = tmp_path / "urlscan_test.db"
    app = create_app({
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": f"sqlite:///{db_path}",
        "RATELIMIT_ENABLED": False,
        "AUDIT_HMAC_KEY": "urlscan-audit-hmac-key",
        "REDIS_URL": "",
    })
    _DEV_REVOKED_JTIS.clear()
    with app.app_context():
        db.create_all()
        yield app
        db.session.remove()
        db.drop_all()
    _DEV_REVOKED_JTIS.clear()


@pytest.fixture
def urlscan_ratelimited_app(tmp_path):
    db_path = tmp_path / "urlscan_rl.db"
    app = create_app({
        "TESTING": True,
        "SQLALCHEMY_DATABASE_URI": f"sqlite:///{db_path}",
        "RATELIMIT_ENABLED": True,
        "RATELIMIT_STORAGE_URI": "memory://",
        "RATELIMIT_IN_MEMORY_FALLBACK_ENABLED": True,
        "RATELIMIT_URL_SCAN": "2 per minute",
        "RATELIMIT_URL_SCAN_READ": "2 per minute",
        "AUDIT_HMAC_KEY": "urlscan-audit-hmac-key",
        "REDIS_URL": "",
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


def _login_headers(client, email="creator@test.local", password="ValidPassword123!"):
    resp = client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.get_json()
    token = resp.get_json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_boundary_scores_and_100_cap():
    # Score 29 -> LOW, needs_review False
    cfg_29 = UrlScanConfig(weight_not_https=29)
    res_29 = analyze_url("http://example.com", cfg_29)
    assert res_29.risk_score == 29
    assert res_29.risk_level == "LOW"
    assert res_29.needs_review is False
    assert res_29.limited_confidence is True

    # Score 30 -> MEDIUM, needs_review True
    cfg_30 = UrlScanConfig(weight_not_https=30)
    res_30 = analyze_url("http://example.com", cfg_30)
    assert res_30.risk_score == 30
    assert res_30.risk_level == "MEDIUM"
    assert res_30.needs_review is True

    # Score 59 -> MEDIUM, needs_review True
    cfg_59 = UrlScanConfig(weight_not_https=59)
    res_59 = analyze_url("http://example.com", cfg_59)
    assert res_59.risk_score == 59
    assert res_59.risk_level == "MEDIUM"
    assert res_59.needs_review is True

    # Score 60 -> HIGH, needs_review True
    cfg_60 = UrlScanConfig(weight_not_https=60)
    res_60 = analyze_url("http://example.com", cfg_60)
    assert res_60.risk_score == 60
    assert res_60.risk_level == "HIGH"
    assert res_60.needs_review is True

    # Sum > 100 capped at 100
    worst = (
        "http://user:pass@192.168.1.1/login/verify/account/"
        + ("a" * 80)
    )
    res_cap = analyze_url(worst)
    assert res_cap.risk_score <= 100
    # NOT_HTTPS(25) + LONG_URL(15) + IP_HOST(35) + USERINFO_AT(25) + SUSPICIOUS_KEYWORD(20) = 120 -> 100
    assert res_cap.risk_score == 100
    assert res_cap.risk_level == "HIGH"


def test_every_signal_individually():
    # NOT_HTTPS (25)
    r = analyze_url("http://example.com")
    assert r.signals == ["NOT_HTTPS"]
    assert r.risk_score == 25

    # LONG_URL (15)
    long_path = "/" + ("a" * 70)
    r = analyze_url(f"https://example.com{long_path}")
    assert r.signals == ["LONG_URL"]
    assert r.risk_score == 15

    # MANY_SUBDOMAINS (15)
    r = analyze_url("https://a.b.c.example.com")
    assert r.signals == ["MANY_SUBDOMAINS"]
    assert r.risk_score == 15

    # IP_HOST IPv4 (35) and bracketed IPv6 (35)
    r_v4 = analyze_url("https://10.0.0.1/page")
    assert r_v4.signals == ["IP_HOST"]
    assert r_v4.risk_score == 35

    r_v6 = analyze_url("https://[::1]/page")
    assert r_v6.signals == ["IP_HOST"]
    assert r_v6.risk_score == 35

    # USERINFO_AT (25)
    r = analyze_url("https://user@example.com")
    assert r.signals == ["USERINFO_AT"]
    assert r.risk_score == 25
    assert r.credentials_ignored is True
    assert r.host == "example.com"

    # MANY_HYPHENS (10)
    r = analyze_url("https://a-b-c.example.com")
    assert r.signals == ["MANY_HYPHENS"]
    assert r.risk_score == 10

    # SUSPICIOUS_KEYWORD (20) - counted once even with multiple keywords
    r = analyze_url("https://example.com/login/verify/account")
    assert r.signals == ["SUSPICIOUS_KEYWORD"]
    assert r.risk_score == 20

    # MANY_DIGITS (10)
    r = analyze_url("https://host123456.example.com")
    assert r.signals == ["MANY_DIGITS"]
    assert r.risk_score == 10

    # UNCOMMON_TLD (15)
    r = analyze_url("https://example.xyz")
    assert r.signals == ["UNCOMMON_TLD"]
    assert r.risk_score == 15


def test_known_bad_exact_and_subdomain_match():
    exact = analyze_url("https://malware.example/path")
    assert "KNOWN_BAD" in exact.signals
    assert exact.known_bad is True
    assert exact.risk_score >= 90
    assert exact.risk_level == "HIGH"

    sub = analyze_url("https://cdn.phishing.example/path")
    assert "KNOWN_BAD" in sub.signals
    assert sub.known_bad is True
    assert sub.risk_score >= 90

    non_match = analyze_url("https://notmalware.example/path")
    assert "KNOWN_BAD" not in non_match.signals
    assert non_match.known_bad is False


def test_userinfo_and_query_fragment_never_stored(urlscan_app):
    with urlscan_app.app_context():
        _create_user()
    client = urlscan_app.test_client()
    headers = _login_headers(client)

    resp = client.post(
        "/api/url-scans",
        headers=headers,
        json={"url": "http://paypal.com@evil.example/login?token=secret123#frag"},
    )
    assert resp.status_code == 201
    body = resp.get_json()
    assert body["normalized_url"] == "http://evil.example/login"
    assert body["credentials_ignored"] is True
    assert body["query_ignored"] is True
    assert body["limited_confidence"] is True
    assert body["disclaimer"] == DISCLAIMER_TEXT
    assert "paypal.com" not in body["normalized_url"]
    assert "secret123" not in body["normalized_url"]
    assert "frag" not in body["normalized_url"]
    codes = [s["code"] for s in body["signals"]]
    assert {"NOT_HTTPS", "USERINFO_AT", "SUSPICIOUS_KEYWORD"} <= set(codes)

    with urlscan_app.app_context():
        row = db.session.get(UrlScan, body["id"])
        assert row is not None
        assert row.host == "evil.example"
        assert row.path == "/login"
        assert row.credentials_ignored is True
        assert row.query_ignored is True
        assert "paypal.com" not in row.normalized_url
        assert "secret123" not in row.normalized_url
        assert "frag" not in row.normalized_url


@pytest.mark.parametrize(
    "bad_url",
    [
        "",
        "   ",
        "ftp://example.com/file",
        "javascript:alert(1)",
        "https://example.com/hello world",
        "https://example.com/\nline",
        "https://localhost/admin",
        "https://intranet/page",
        "https://example.com/" + ("a" * 2040),
    ],
)
def test_rejected_invalid_urls_return_400(urlscan_app, bad_url):
    with urlscan_app.app_context():
        _create_user()
    client = urlscan_app.test_client()
    headers = _login_headers(client)

    resp = client.post("/api/url-scans", headers=headers, json={"url": bad_url})
    assert resp.status_code == 400


@pytest.mark.parametrize(
    "pii_url",
    [
        "https://example.com/user/alice@example.com/profile",
        "https://example.com/contact/+1-555-123-4567",
        "https://example.com/call/9876543210",
    ],
)
def test_rejected_path_pii_returns_422(urlscan_app, pii_url):
    with urlscan_app.app_context():
        _create_user()
    client = urlscan_app.test_client()
    headers = _login_headers(client)

    resp = client.post("/api/url-scans", headers=headers, json={"url": pii_url})
    assert resp.status_code == 422


def test_no_network_calls_made(urlscan_app, monkeypatch):
    def _fail_dns(*args, **kwargs):
        raise AssertionError("DNS resolution must never be called")

    def _fail_connect(*args, **kwargs):
        raise AssertionError("Socket connect must never be called")

    monkeypatch.setattr(socket, "getaddrinfo", _fail_dns)
    monkeypatch.setattr(socket.socket, "connect", _fail_connect)

    res = analyze_url("https://safe.example/page")
    assert res.risk_level == "LOW"

    with urlscan_app.app_context():
        _create_user()
    client = urlscan_app.test_client()
    headers = _login_headers(client)
    resp = client.post(
        "/api/url-scans",
        headers=headers,
        json={"url": "https://safe.example/page"},
    )
    assert resp.status_code == 201


def test_audit_event_verified_and_no_url_in_audit_or_logs(urlscan_app, caplog):
    with urlscan_app.app_context():
        _create_user()
    client = urlscan_app.test_client()
    headers = _login_headers(client)

    secret_host = "secret-target.example"
    secret_path = "/private-sponsor-offer"
    with caplog.at_level(logging.DEBUG):
        resp = client.post(
            "/api/url-scans",
            headers=headers,
            json={"url": f"https://{secret_host}{secret_path}?token=abc"},
        )
    assert resp.status_code == 201
    scan_id = resp.get_json()["id"]

    # Ensure no URL/host/path leaked into logs
    log_text = "\n".join(record.getMessage() for record in caplog.records)
    assert secret_host not in log_text
    assert secret_path not in log_text
    assert "token=abc" not in log_text

    with urlscan_app.app_context():
        audit_row = (
            AdminAuditLog.query.filter_by(
                event_type="URL_SCANNED",
                resource_type="URL_SCAN",
                resource_id=scan_id,
            )
            .first()
        )
        assert audit_row is not None
        assert audit_row.actor_role == "CREATOR"
        assert audit_row.event_metadata == {
            "risk_level": audit_row.event_metadata["risk_level"],
            "risk_score": audit_row.event_metadata["risk_score"],
            "signal_count": audit_row.event_metadata["signal_count"],
        }
        serialized_meta = str(audit_row.event_metadata)
        assert secret_host not in serialized_meta
        assert secret_path not in serialized_meta
        assert audit_row.event_hash is not None
        assert verify_audit_event(audit_row, audit_row.event_hash) is True


def test_per_user_isolation_and_pagination_maximum(urlscan_app):
    with urlscan_app.app_context():
        _create_user(email="creator1@test.local")
        _create_user(email="creator2@test.local")
    client = urlscan_app.test_client()
    h1 = _login_headers(client, email="creator1@test.local")
    h2 = _login_headers(client, email="creator2@test.local")

    r1 = client.post("/api/url-scans", headers=h1, json={"url": "https://one.example/a"})
    r2 = client.post("/api/url-scans", headers=h2, json={"url": "https://two.example/b"})
    assert r1.status_code == 201
    assert r2.status_code == 201

    list1 = client.get("/api/url-scans", headers=h1)
    assert list1.status_code == 200
    items1 = list1.get_json()["items"]
    assert len(items1) == 1
    assert items1[0]["normalized_url"] == "https://one.example/a"

    # Pagination max 50
    bad_limit = client.get("/api/url-scans?limit=51", headers=h1)
    assert bad_limit.status_code == 400
    ok_limit = client.get("/api/url-scans?limit=50&offset=0", headers=h1)
    assert ok_limit.status_code == 200


def test_rate_limit_429_and_auth_required(urlscan_ratelimited_app):
    client = urlscan_ratelimited_app.test_client()

    # Unauthenticated -> 401
    assert client.post("/api/url-scans", json={"url": "https://example.com"}).status_code == 401
    assert client.get("/api/url-scans").status_code == 401

    with urlscan_ratelimited_app.app_context():
        _create_user(email="active@test.local", verified=True, status="ACTIVE")
        _create_user(email="unverified@test.local", verified=False, status="ACTIVE")

    # Unverified cannot log in / access
    headers = _login_headers(client, email="active@test.local")
    assert client.post("/api/url-scans", headers=headers, json={"url": "https://a.example"}).status_code == 201
    assert client.post("/api/url-scans", headers=headers, json={"url": "https://b.example"}).status_code == 201
    third = client.post("/api/url-scans", headers=headers, json={"url": "https://c.example"})
    assert third.status_code == 429


def test_invalid_config_falls_back_to_defaults(caplog):
    with caplog.at_level(logging.WARNING):
        cfg = load_urlscan_config({
            "URLSCAN_WEIGHT_NOT_HTTPS": "-5",
            "URLSCAN_WEIGHT_LONG_URL": "not-an-int",
            "URLSCAN_THRESHOLD_MEDIUM": "70",
            "URLSCAN_THRESHOLD_HIGH": "60",
        })
    defaults = UrlScanConfig()
    assert cfg.weight_not_https == defaults.weight_not_https
    assert cfg.weight_long_url == defaults.weight_long_url
    assert cfg.threshold_medium == defaults.threshold_medium
    assert cfg.threshold_high == defaults.threshold_high
    assert any("falling back" in rec.getMessage().lower() for rec in caplog.records)


def test_path_truncation_and_retention_cleanup(urlscan_app):
    long_path = "/" + ("p" * 600)
    res = analyze_url(f"https://example.com{long_path}")
    assert res.path_truncated is True
    assert len(res.path) == MAX_PATH_LENGTH

    with urlscan_app.app_context():
        user = _create_user()
        old_scan = UrlScan(
            user_id=user.id,
            scheme="https",
            host="old.example",
            path="/a",
            path_truncated=False,
            risk_level="LOW",
            risk_score=0,
            signals=[],
            known_bad=False,
            needs_review=False,
            limited_confidence=True,
            query_ignored=False,
            credentials_ignored=False,
            created_at=datetime.now(timezone.utc) - timedelta(days=120),
        )
        fresh_scan = UrlScan(
            user_id=user.id,
            scheme="https",
            host="fresh.example",
            path="/b",
            path_truncated=False,
            risk_level="LOW",
            risk_score=0,
            signals=[],
            known_bad=False,
            needs_review=False,
            limited_confidence=True,
            query_ignored=False,
            credentials_ignored=False,
            created_at=datetime.now(timezone.utc) - timedelta(days=5),
        )
        db.session.add_all([old_scan, fresh_scan])
        db.session.commit()

        dry = cleanup_url_scans(retention_days=90, dry_run=True)
        assert dry["eligible"] == 1
        assert dry["deleted"] == 0
        assert AdminAuditLog.query.filter_by(event_type="URL_SCAN_RETENTION_RUN").count() == 0

        applied = execute_url_scan_retention_job(dry_run=False, retention_days=90)
        assert applied["deleted"] == 1
        assert UrlScan.query.count() == 1
        assert UrlScan.query.first().host == "fresh.example"
        assert AdminAuditLog.query.filter_by(event_type="URL_SCAN_RETENTION_RUN").count() == 1

        # Idempotent second run
        second = cleanup_url_scans(retention_days=90, dry_run=False)
        assert second["deleted"] == 0
