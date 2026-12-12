"""Issue 11: customer export columns; phone only in N Export; last order from one grouped query."""

import uuid
from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from app.api.v1.endpoints import admin_modules
from app.api.v1.endpoints.admin_modules import CUSTOMER_EXPORT_COLUMNS, export_admin_customers
from app.models import Order
from tests.test_crm_admin_order_sync import _make_user, _seed_crm_order_env


@pytest.fixture(autouse=True)
def _fresh_deleted_vault_flag(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(admin_modules, "_DELETED_RECORDS_TABLE_READY", False)


def _order(db: Session, ids: dict, day: date, total: str, status: str = "CONFIRMED") -> None:
    db.add(Order(
        id=str(uuid.uuid4()), organization_id=ids["org_id"], branch_id=ids["b1_id"], customer_id=ids["cust1_id"],
        order_number=f"ORD-{uuid.uuid4().hex[:6]}", order_date=day, status=status, order_type="TELECALLER_CRM",
        subtotal=Decimal(total), total_amount=Decimal(total),
    ))


def test_standard_export_has_exact_columns_and_no_phone(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    _order(db_session, ids, date(2026, 12, 1), "500")
    _order(db_session, ids, date(2026, 12, 5), "750")
    _order(db_session, ids, date(2026, 12, 9), "999", status="CANCELLED")  # ignored
    db_session.commit()

    out = export_admin_customers(include_phone=False, x_branch_id=None, current_user=_make_user(ids["org_id"], ids["b1_id"]), db=db_session)
    assert out["headers"] == CUSTOMER_EXPORT_COLUMNS
    assert "Phone" not in out["headers"]
    flat = [str(v) for r in out["rows"] for v in r]
    assert not any("98765000" in v for v in flat), "phone numbers must not leak into the standard export"

    row = dict(zip(out["headers"], out["rows"][out["ids"].index(ids["cust1_id"])]))
    assert (row["customer code"], row["Last Order date"], row["Last Order Total"]) == ("C1", "2026-12-05", 750.0)


def test_n_export_adds_phone_after_customer_name(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    out = export_admin_customers(include_phone=True, x_branch_id=None, current_user=_make_user(ids["org_id"], ids["b1_id"]), db=db_session)
    h = out["headers"]
    assert h.index("Phone") == h.index("Customer Name") + 1
    row = dict(zip(h, out["rows"][out["ids"].index(ids["cust1_id"])]))
    assert row["Phone"] == "9876500001"
