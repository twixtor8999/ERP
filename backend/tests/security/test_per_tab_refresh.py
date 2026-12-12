"""Per-tab refresh cookies: each tab restores its own login; refresh rotation holds across refreshes."""

from typing import Any

from fastapi.testclient import TestClient

from app.core.config import settings
from app.core.security import decode_token
from tests.security.test_login_backdoor_and_bruteforce import (  # noqa: F401  (fixture import)
    OWNER_PHONE,
    OWNER_REAL_PASSWORD,
    STAFF_PASSWORD,
    STAFF_PHONE,
    seeded,
)

TAB_A = "tabAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
TAB_B = "tabBBBBBBBBBBBBBBBBBBBBBBBBBBBBB"


def _cookie_name(tab: str | None) -> str:
    return f"{settings.REFRESH_COOKIE_NAME}_{tab}" if tab else settings.REFRESH_COOKIE_NAME


def _login(client: TestClient, phone: str, password: str, tab: str | None) -> str:
    client.cookies.clear()
    res = client.post("/api/v1/auth/login", json={"phone": phone, "password": password},
                      headers={"X-Tab-Id": tab} if tab else {})
    assert res.status_code == 200, res.text
    value = res.cookies.get(_cookie_name(tab))
    assert value, f"no refresh cookie {_cookie_name(tab)}"
    return value


def _refresh(client: TestClient, tab: str | None, cookie_value: str):
    client.cookies.clear()
    headers = {"Cookie": f"{_cookie_name(tab)}={cookie_value}"}
    if tab:
        headers["X-Tab-Id"] = tab
    return client.post("/api/v1/auth/refresh", headers=headers)


def test_each_tab_restores_its_own_user(client: TestClient, seeded: dict[str, Any]):
    cookie_a = _login(client, STAFF_PHONE, STAFF_PASSWORD, TAB_A)
    cookie_b = _login(client, OWNER_PHONE, OWNER_REAL_PASSWORD, TAB_B)

    res_a = _refresh(client, TAB_A, cookie_a)
    res_b = _refresh(client, TAB_B, cookie_b)
    assert res_a.status_code == 200 and res_b.status_code == 200
    assert decode_token(res_a.json()["access_token"])["sub"] == seeded["staff"].id
    assert decode_token(res_b.json()["access_token"])["sub"] == seeded["owner"].id
    # A tab without its own cookie gets nothing, even though other tabs are logged in
    assert _refresh(client, "tabCCCCCCCCCCCCCCCCCCCCCCCCCCCCC", "").status_code == 401


def test_refresh_works_repeatedly_and_old_cookie_is_rejected(client: TestClient, seeded: dict[str, Any]):
    first = _login(client, STAFF_PHONE, STAFF_PASSWORD, TAB_A)
    r1 = _refresh(client, TAB_A, first)
    assert r1.status_code == 200
    second = r1.cookies.get(_cookie_name(TAB_A))
    r2 = _refresh(client, TAB_A, second)
    assert r2.status_code == 200, r2.text  # used to fail: rotated id was looked up as the session id
    third = r2.cookies.get(_cookie_name(TAB_A))
    assert third and third != second
    # Replaying an already-rotated refresh token is refused (enforced in the database)
    assert _refresh(client, TAB_A, first).status_code == 401
    assert _refresh(client, TAB_A, second).status_code == 401


def test_without_tab_header_legacy_cookie_still_works(client: TestClient, seeded: dict[str, Any]):
    legacy = _login(client, STAFF_PHONE, STAFF_PASSWORD, None)
    assert _refresh(client, None, legacy).status_code == 200


def test_logout_deletes_only_this_tabs_cookie(client: TestClient, seeded: dict[str, Any]):
    _login(client, STAFF_PHONE, STAFF_PASSWORD, TAB_A)
    client.cookies.clear()
    login = client.post("/api/v1/auth/login", json={"phone": STAFF_PHONE, "password": STAFF_PASSWORD},
                        headers={"X-Tab-Id": TAB_A})
    token = login.json()["access_token"]
    client.cookies.clear()
    res = client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {token}", "X-Tab-Id": TAB_A})
    assert res.status_code == 200
    set_cookies = res.headers.get_list("set-cookie")
    assert any(c.startswith(f"{_cookie_name(TAB_A)}=") for c in set_cookies)
    assert not any(c.startswith(f"{_cookie_name(TAB_B)}=") for c in set_cookies)
