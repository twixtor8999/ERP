"""Regression tests for the Dec 2026 login hardening.

1. Owner-account fallback passwords (admin / admin123 / 123456 / admin@123 / Vijay@123) are gone.
2. The hardcoded "Pushpa Patil" demo account can no longer be auto-created or unlocked.
3. Brute-force protection:
   a. Account lockout is stored in the database (shared by all workers), so it holds even when
      the attacker rotates IP addresses.
   b. The IP rate limiter can no longer be dodged with a forged X-Forwarded-For header.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session
from starlette.requests import Request

from app.api.v1.endpoints.auth import (
    LOGIN_FAILED_ACTION,
    LOGIN_LOCKOUT_WINDOW_MINUTES,
    LOGIN_MAX_FAILED_ATTEMPTS,
)
from app.core.limiter import get_real_client_ip, limiter
from app.core.security import hash_password, verify_password
from app.database.base import generate_uuid
from app.database.seed import seed_permissions, seed_system_roles
from app.main import app
from app.models import AuditLog, Branch, Employee, Organization, User, UserRoleAssignment

OWNER_PHONE = "9739396236"
OWNER_REAL_PASSWORD = "Owner-Real-Pass-2026!"
DEMO_PHONE = "9663447859"
STAFF_PHONE = "9822000011"
STAFF_PASSWORD = "Staff-Pass-2026!"
LEGACY_OWNER_BACKDOOR_PASSWORDS = ("Vijay@123", "admin123", "123456", "admin", "admin@123")


@pytest.fixture
def seeded(db_session: Session) -> dict[str, Any]:
    perm_map = seed_permissions(db_session)
    role_map = seed_system_roles(db_session, perm_map)

    org = Organization(
        id=generate_uuid(),
        name="Siddeshwar Enterprises",
        legal_name="Siddeshwar Enterprises Pvt Ltd",
        organization_code="SIDD-ENT",
        email="info@siddeshwar.in",
        phone="+91 9999999999",
        is_active=True,
    )
    db_session.add(org)
    db_session.flush()
    branch = Branch(
        id=generate_uuid(),
        organization_id=org.id,
        branch_code="HQ",
        branch_name="Headquarters",
        branch_type="HEADQUARTERS",
        phone="+91 80 11111111",
        email="hq@siddeshwar.in",
        is_active=True,
    )
    db_session.add(branch)
    db_session.flush()

    owner = User(
        id=generate_uuid(),
        organization_id=org.id,
        email="owner@siddeshwar.in",
        phone=OWNER_PHONE,
        password_hash=hash_password(OWNER_REAL_PASSWORD),
        full_name="Business Owner",
        is_active=True,
        is_verified=True,
        approval_status="APPROVED",
    )
    staff = User(
        id=generate_uuid(),
        organization_id=org.id,
        email="staff@siddeshwar.in",
        phone=STAFF_PHONE,
        password_hash=hash_password(STAFF_PASSWORD),
        full_name="Staff Member",
        is_active=True,
        is_verified=True,
        approval_status="APPROVED",
    )
    db_session.add_all([owner, staff])
    db_session.flush()
    db_session.add_all(
        [
            UserRoleAssignment(
                id=generate_uuid(),
                user_id=owner.id,
                role_id=role_map["business_owner"].id,
                organization_id=org.id,
                branch_id=None,
                is_primary=True,
                is_active=True,
                status="ACTIVE",
            ),
            UserRoleAssignment(
                id=generate_uuid(),
                user_id=staff.id,
                role_id=role_map["cashier"].id,
                organization_id=org.id,
                branch_id=branch.id,
                is_primary=True,
                is_active=True,
                status="ACTIVE",
            ),
        ]
    )
    db_session.commit()
    return {"org": org, "branch": branch, "owner": owner, "staff": staff, "role_map": role_map}


def _login(client: TestClient, phone: str, password: str, headers: dict[str, str] | None = None):
    return client.post("/api/v1/auth/login", json={"phone": phone, "password": password}, headers=headers or {})


def _failed_count(db: Session, user_id: str) -> int:
    db.expire_all()
    return db.scalar(
        select(func.count(AuditLog.id)).where(AuditLog.user_id == user_id, AuditLog.action == LOGIN_FAILED_ACTION)
    )


# ---------------------------------------------------------------------------
# 1. Owner backdoor
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("backdoor_password", LEGACY_OWNER_BACKDOOR_PASSWORDS)
def test_owner_legacy_fallback_passwords_are_rejected(
    client: TestClient, db_session: Session, seeded: dict[str, Any], backdoor_password: str
):
    resp = _login(client, OWNER_PHONE, backdoor_password)
    assert resp.status_code == 401
    assert "access_token" not in resp.json()

    # The owner's real password must NOT have been overwritten with the guessed one.
    db_session.expire_all()
    owner = db_session.get(User, seeded["owner"].id)
    assert verify_password(OWNER_REAL_PASSWORD, owner.password_hash)
    assert not verify_password(backdoor_password, owner.password_hash)


def test_owner_backdoor_rejected_for_all_phone_formats(client: TestClient, seeded: dict[str, Any]):
    for fmt in (OWNER_PHONE, f"+91{OWNER_PHONE}", f"+91 {OWNER_PHONE}", f"0{OWNER_PHONE}", f"91{OWNER_PHONE}"):
        assert _login(client, fmt, "admin123").status_code == 401


def test_owner_real_password_still_logs_in_as_super_admin(client: TestClient, seeded: dict[str, Any]):
    resp = _login(client, OWNER_PHONE, OWNER_REAL_PASSWORD)
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["access_token"]
    assert data["user"]["role"] == "Super Admin"


def test_super_admin_not_granted_from_typed_identifier(
    client: TestClient, db_session: Session, seeded: dict[str, Any]
):
    """An employee record carrying the owner's phone must not hand another account Super Admin."""
    db_session.add(
        Employee(
            id=generate_uuid(),
            organization_id=seeded["org"].id,
            branch_id=seeded["branch"].id,
            user_id=seeded["staff"].id,
            employee_code="EMP-T1",
            first_name="Staff",
            last_name="Member",
            phone=f"0{OWNER_PHONE}",
            status="ACTIVE",
            salary_type="MONTHLY",
            is_active=True,
        )
    )
    # Remove the real owner so the login lookup falls through to the employee phone match.
    db_session.execute(update(User).where(User.id == seeded["owner"].id).values(phone="0000000000"))
    db_session.commit()

    resp = _login(client, OWNER_PHONE, STAFF_PASSWORD)
    assert resp.status_code == 200, resp.text
    assert resp.json()["user"]["email"] == "staff@siddeshwar.in"
    assert resp.json()["user"]["role"] != "Super Admin"


# ---------------------------------------------------------------------------
# 2. Demo "Pushpa Patil" backdoor
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("password", ("123456", "Pushpa@123"))
def test_demo_account_is_not_auto_created(
    client: TestClient, db_session: Session, seeded: dict[str, Any], password: str
):
    resp = _login(client, DEMO_PHONE, password)
    assert resp.status_code == 401
    db_session.expire_all()
    assert db_session.scalar(select(User).where(User.phone == DEMO_PHONE)) is None
    assert db_session.scalar(select(Employee).where(Employee.phone == DEMO_PHONE)) is None


@pytest.mark.parametrize("password", ("123456", "Pushpa@123"))
def test_deactivated_demo_account_cannot_be_unlocked(
    client: TestClient, db_session: Session, seeded: dict[str, Any], password: str
):
    demo = User(
        id=generate_uuid(),
        organization_id=seeded["org"].id,
        email="pushpa.patil@siddeshwar.com",
        phone=DEMO_PHONE,
        password_hash=hash_password("Something-Else-99"),
        full_name="Pushpa Patil",
        is_active=False,
        is_verified=True,
        approval_status="REJECTED",
    )
    db_session.add(demo)
    db_session.commit()

    resp = _login(client, DEMO_PHONE, password)
    assert resp.status_code == 401
    db_session.expire_all()
    demo = db_session.get(User, demo.id)
    assert demo.is_active is False
    assert demo.approval_status == "REJECTED"
    assert verify_password("Something-Else-99", demo.password_hash)


# ---------------------------------------------------------------------------
# 3a. Account lockout (database-backed, shared across workers)
# ---------------------------------------------------------------------------


def test_account_locks_after_max_failures_even_with_correct_password(
    client: TestClient, db_session: Session, seeded: dict[str, Any]
):
    for _ in range(LOGIN_MAX_FAILED_ATTEMPTS):
        assert _login(client, STAFF_PHONE, "wrong-password").status_code == 401
    assert _failed_count(db_session, seeded["staff"].id) == LOGIN_MAX_FAILED_ATTEMPTS

    locked = _login(client, STAFF_PHONE, STAFF_PASSWORD)
    assert locked.status_code == 429
    assert "access_token" not in locked.json()


def test_lockout_cannot_be_bypassed_by_rotating_ip_headers(
    client: TestClient, db_session: Session, seeded: dict[str, Any]
):
    for i in range(LOGIN_MAX_FAILED_ATTEMPTS):
        hdrs = {"X-Forwarded-For": f"198.51.100.{i + 1}", "X-Real-IP": f"198.51.100.{i + 1}"}
        assert _login(client, STAFF_PHONE, "wrong-password", hdrs).status_code == 401
    assert _login(client, STAFF_PHONE, STAFF_PASSWORD, {"X-Forwarded-For": "203.0.113.77"}).status_code == 429


def test_lockout_shared_across_workers(client: TestClient, db_session: Session, seeded: dict[str, Any]):
    """Failures written by 'another worker' (straight into the DB) count against this one."""
    for _ in range(LOGIN_MAX_FAILED_ATTEMPTS):
        db_session.add(
            AuditLog(
                id=generate_uuid(),
                organization_id=seeded["org"].id,
                user_id=seeded["staff"].id,
                action=LOGIN_FAILED_ACTION,
                entity_type="user",
                entity_id=seeded["staff"].id,
            )
        )
    db_session.commit()
    assert _login(client, STAFF_PHONE, STAFF_PASSWORD).status_code == 429


def test_lockout_expires_after_window(client: TestClient, db_session: Session, seeded: dict[str, Any]):
    for _ in range(LOGIN_MAX_FAILED_ATTEMPTS):
        _login(client, STAFF_PHONE, "wrong-password")
    assert _login(client, STAFF_PHONE, STAFF_PASSWORD).status_code == 429

    old = datetime.now(UTC) - timedelta(minutes=LOGIN_LOCKOUT_WINDOW_MINUTES + 1)
    db_session.execute(
        update(AuditLog)
        .where(AuditLog.user_id == seeded["staff"].id, AuditLog.action == LOGIN_FAILED_ACTION)
        .values(created_at=old)
    )
    db_session.commit()
    assert _login(client, STAFF_PHONE, STAFF_PASSWORD).status_code == 200


def test_successful_login_resets_failure_counter(client: TestClient, db_session: Session, seeded: dict[str, Any]):
    for _ in range(LOGIN_MAX_FAILED_ATTEMPTS - 1):
        assert _login(client, STAFF_PHONE, "wrong-password").status_code == 401
    assert _login(client, STAFF_PHONE, STAFF_PASSWORD).status_code == 200
    for _ in range(LOGIN_MAX_FAILED_ATTEMPTS - 1):
        assert _login(client, STAFF_PHONE, "wrong-password").status_code == 401
    assert _login(client, STAFF_PHONE, STAFF_PASSWORD).status_code == 200


def test_one_locked_account_does_not_lock_others(client: TestClient, seeded: dict[str, Any]):
    for _ in range(LOGIN_MAX_FAILED_ATTEMPTS):
        _login(client, STAFF_PHONE, "wrong-password")
    assert _login(client, STAFF_PHONE, STAFF_PASSWORD).status_code == 429
    assert _login(client, OWNER_PHONE, OWNER_REAL_PASSWORD).status_code == 200


def test_wrong_password_on_deactivated_account_reveals_nothing(
    client: TestClient, db_session: Session, seeded: dict[str, Any]
):
    db_session.execute(update(User).where(User.id == seeded["staff"].id).values(is_active=False))
    db_session.commit()
    wrong = _login(client, STAFF_PHONE, "wrong-password")
    unknown = _login(client, "9000000000", "wrong-password")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()
    # Correct password still gets the clear "deactivated" message.
    right = _login(client, STAFF_PHONE, STAFF_PASSWORD)
    assert right.status_code == 401
    assert "deactivated" in right.text.lower()


# ---------------------------------------------------------------------------
# 3b. IP rate limiter: forged X-Forwarded-For
# ---------------------------------------------------------------------------


def _req(direct_ip: str, headers: dict[str, str]) -> Request:
    scope = {
        "type": "http",
        "method": "POST",
        "path": "/",
        "headers": [(k.lower().encode(), v.encode()) for k, v in headers.items()],
        "client": (direct_ip, 1234),
    }
    return Request(scope)


def test_client_ip_uses_rightmost_forwarded_entry_from_proxy():
    # Attacker sends a fake XFF; Railway's proxy (private IP) appends the real client address.
    req = _req("10.0.0.5", {"X-Forwarded-For": "1.2.3.4, 203.0.113.9"})
    assert get_real_client_ip(req) == "203.0.113.9"


def test_client_ip_single_forwarded_entry():
    assert get_real_client_ip(_req("10.0.0.5", {"X-Forwarded-For": "203.0.113.9"})) == "203.0.113.9"


def test_client_ip_skips_garbage_entries():
    req = _req("10.0.0.5", {"X-Forwarded-For": "203.0.113.9, not-an-ip"})
    assert get_real_client_ip(req) == "203.0.113.9"


def test_public_direct_connection_ignores_forwarded_headers():
    # 49.36.x.x is a real public (Indian ISP) address: forwarded headers from it are not trusted.
    req = _req("49.36.10.20", {"X-Forwarded-For": "1.2.3.4", "X-Real-IP": "5.6.7.8"})
    assert get_real_client_ip(req) == "49.36.10.20"


def test_x_real_ip_fallback_and_validation():
    assert get_real_client_ip(_req("10.0.0.5", {"X-Real-IP": "203.0.113.9"})) == "203.0.113.9"
    assert get_real_client_ip(_req("10.0.0.5", {"X-Real-IP": "garbage"})) == "10.0.0.5"


def test_rate_limit_not_bypassed_by_rotating_forged_xff(db_session: Session, seeded: dict[str, Any]):
    """End-to-end: requests arrive via a private proxy; attacker rotates the left-most XFF entry."""
    from app.database.session import get_db

    app.dependency_overrides[get_db] = lambda: (yield db_session)
    limiter.reset()
    limiter.enabled = True
    try:
        with TestClient(app, client=("10.0.0.5", 5555)) as c:
            codes = []
            for i in range(16):
                hdrs = {"X-Forwarded-For": f"198.51.100.{i + 1}, 203.0.113.9"}
                codes.append(_login(c, "9000000000", "wrong-password", hdrs).status_code)
        assert codes[:15] == [401] * 15
        assert codes[15] == 429
    finally:
        limiter.enabled = False
        limiter.reset()
        app.dependency_overrides.pop(get_db, None)
