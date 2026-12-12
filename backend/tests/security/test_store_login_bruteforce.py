"""Customer store login has the same brute-force protection as staff login."""

from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.v1.endpoints.auth import LOGIN_MAX_FAILED_ATTEMPTS
from app.core.limiter import limiter
from app.core.security import hash_password
from app.database.base import generate_uuid
from app.models import Organization, User

PHONE = "9811122233"
PASSWORD = "Shop-Pass-2026!"
URL = "/api/v1/store/auth/login"


@pytest.fixture
def customer_user(db_session: Session) -> dict[str, Any]:
    org = Organization(id=generate_uuid(), name="Store Org", legal_name="Store Org", organization_code="STORE-ORG",
                       email="store@example.com", phone="+91 9000000000", is_active=True)
    db_session.add(org)
    db_session.flush()
    user = User(id=generate_uuid(), organization_id=org.id, full_name="Shop Owner", phone=PHONE,
                email="shop@example.com", password_hash=hash_password(PASSWORD), is_active=True)
    db_session.add(user)
    db_session.commit()
    return {"user": user}


def test_store_account_locks_after_max_failures(client: TestClient, customer_user: dict[str, Any]):
    for _ in range(LOGIN_MAX_FAILED_ATTEMPTS):
        assert client.post(URL, json={"phone": PHONE, "password": "wrong"}).status_code == 401
    locked = client.post(URL, json={"phone": PHONE, "password": PASSWORD})
    assert locked.status_code == 429


def test_store_login_is_ip_rate_limited(client: TestClient, customer_user: dict[str, Any]):
    limiter.reset()
    limiter.enabled = True
    try:
        codes = [client.post(URL, json={"phone": "9800000000", "password": "x"}).status_code for _ in range(16)]
    finally:
        limiter.enabled = False
        limiter.reset()
    assert 429 in codes
