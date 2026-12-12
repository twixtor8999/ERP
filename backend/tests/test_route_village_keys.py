"""Issue 12: village keys unique per route and limited to V1..VN; routes can be corrected on old customers."""

import uuid

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.api.v1.endpoints import admin_modules
from app.api.v1.endpoints.admin_modules import (
    CustomerRoutePayload,
    RenameRoutePayload,
    RouteVillageKeysPayload,
    list_admin_customers,
    rename_customer_route,
    save_route_village_keys,
    update_customer_route,
)
from app.models import Customer, CustomerAddress
from tests.test_crm_admin_order_sync import _make_user, _seed_crm_order_env


@pytest.fixture(autouse=True)
def _fresh_deleted_vault_flag(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(admin_modules, "_DELETED_RECORDS_TABLE_READY", False)


def _cust(db: Session, org_id: str, route: str, village: str, phone: str) -> str:
    cid = str(uuid.uuid4())
    db.add(Customer(id=cid, organization_id=org_id, customer_code=f"C{phone[-4:]}", first_name="Shop", display_name=f"Shop {phone[-4:]}", phone=phone))
    db.add(CustomerAddress(id=str(uuid.uuid4()), customer_id=cid, address_type="shipping", address_line1=village,
                           address_line2=route, landmark=route, city=village, state="Karnataka", postal_code="586101"))
    return cid


@pytest.fixture
def env(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    _cust(db_session, ids["org_id"], "Basavan Bagewadi", "nagaraj honi", "9811100001")
    _cust(db_session, ids["org_id"], "Basavan Bagewadi", "Nandihal (P.H.)", "9811100002")
    _cust(db_session, ids["org_id"], "Muddebihal", "nagaraj honi", "9811100003")
    db_session.commit()
    return ids, _make_user(ids["org_id"], ids["b1_id"])


def _keys(db: Session, user) -> dict[tuple[str, str], str]:
    rows = list_admin_customers(search=None, limit=5000, x_branch_id=None, current_user=user, db=db)
    return {(r["route"], r["village"]): r["village_key"] for r in rows if r["phone"].startswith("98111")}


def test_keys_are_unique_and_bounded_per_route(env, db_session: Session):
    _, user = env
    def save(keys):
        return save_route_village_keys(payload=RouteVillageKeysPayload(route="Basavan Bagewadi", keys=keys), x_branch_id=None, current_user=user, db=db_session)

    with pytest.raises(HTTPException) as dup:
        save({"nagaraj honi": "V2", "Nandihal (P.H.)": "V2"})
    assert dup.value.status_code == 400 and "already given" in dup.value.detail
    with pytest.raises(HTTPException) as over:
        save({"nagaraj honi": "V3"})  # only 2 villages on this route
    assert over.value.status_code == 400

    save({"nagaraj honi": "V2", "Nandihal (P.H.)": "V1"})
    keys = _keys(db_session, user)
    assert keys[("Basavan Bagewadi", "nagaraj honi")] == "V2"
    assert keys[("Basavan Bagewadi", "Nandihal (P.H.)")] == "V1"
    # same village name on another route does NOT borrow this route's key
    assert keys[("Muddebihal", "nagaraj honi")] == "Nil"


def test_rename_route_updates_customers_and_moves_keys(env, db_session: Session):
    _, user = env
    save_route_village_keys(payload=RouteVillageKeysPayload(route="Basavan Bagewadi", keys={"nagaraj honi": "V1"}), x_branch_id=None, current_user=user, db=db_session)
    out = rename_customer_route(payload=RenameRoutePayload(old_name="basavan bagewadi", new_name="Basavana Bagewadi"), x_branch_id=None, current_user=user, db=db_session)
    assert out["customers_updated"] == 2
    db_session.expire_all()
    keys = _keys(db_session, user)
    assert keys[("Basavana Bagewadi", "nagaraj honi")] == "V1"
    assert not any(r == "Basavan Bagewadi" for r, _ in keys)


def test_change_route_on_single_old_customer(env, db_session: Session):
    ids, user = env
    cid = _cust(db_session, ids["org_id"], "Wrong Route", "Kolhar", "9811100009")
    db_session.commit()
    out = update_customer_route(customer_id=cid, payload=CustomerRoutePayload(route="Muddebihal"), current_user=user, db=db_session)
    assert (out["route"], out["village"]) == ("Muddebihal", "Kolhar")

    other = _seed_crm_order_env(db_session)
    with pytest.raises(HTTPException) as exc:
        update_customer_route(customer_id=cid, payload=CustomerRoutePayload(route="X"), current_user=_make_user(other["org_id"], other["b1_id"]), db=db_session)
    assert exc.value.status_code == 404
