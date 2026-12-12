"""Issue 13: expense Cash/Credit balances, persisted approval, approved state in the list."""

import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from app.api.v1.endpoints.admin_modules import (
    _get_or_create_expense_category,
    approve_admin_expense,
    get_admin_expense_summary,
    list_admin_expenses,
)
from app.core.security import hash_password
from app.models import Expense, User
from tests.test_crm_admin_order_sync import _make_user, _seed_crm_order_env

D = date(2026, 12, 10)


def _exp(db: Session, ids: dict, day: date, amt: str, mode: str, status: str) -> str:
    eid = str(uuid.uuid4())
    db.add(Expense(
        id=eid, organization_id=ids["org_id"], branch_id=ids["b1_id"],
        category_id=_get_or_create_expense_category(db, ids["org_id"], "Office Expenses").id,
        expense_number=f"EXP-{eid[:6]}", expense_date=day, amount=Decimal(amt), total_amount=Decimal(amt),
        paid_to="X", description=f"[MODE:{mode}] [CAT:Office Expenses] test", status=status,
    ))
    return eid


def test_summary_opening_total_closing_and_approval(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    user = _make_user(ids["org_id"], ids["b1_id"])
    db_session.add(User(id=user.user_id, organization_id=ids["org_id"], email=f"a{user.user_id[:6]}@x.in", phone="9000011111",
                        full_name="Owner Admin", password_hash=hash_password("x" * 12), is_active=True))
    _exp(db_session, ids, date(2026, 12, 8), "300", "Credit", "PENDING")   # carried into opening
    _exp(db_session, ids, date(2026, 12, 8), "999", "Cash", "APPROVED")    # settled earlier: not in opening
    pending_credit = _exp(db_session, ids, D, "500", "credit", "PENDING")  # lower-case mode still Credit
    _exp(db_session, ids, D, "200", "Bank", "APPROVED")                    # non-cash -> Credit
    _exp(db_session, ids, D, "150", "Cash", "APPROVED")
    _exp(db_session, ids, D, "50", "Cash", "PENDING")
    db_session.commit()

    s = get_admin_expense_summary(date_from=D, date_to=D, x_branch_id=None, current_user=user, db=db_session)
    assert s["credit"] == {"opening": 300.0, "today": 700.0, "total": 1000.0, "approved": 200.0, "closing": 800.0}
    assert s["cash"] == {"opening": 0.0, "today": 200.0, "total": 200.0, "approved": 150.0, "closing": 50.0}
    assert s["total"]["closing"] == 850.0

    out = approve_admin_expense(expense_id=pending_credit, current_user=user, db=db_session)
    assert out["approved_by"] == "Owner Admin"
    s2 = get_admin_expense_summary(date_from=D, date_to=D, x_branch_id=None, current_user=user, db=db_session)
    assert s2["credit"]["closing"] == 300.0

    rows = {r["id"]: r for r in list_admin_expenses(date_from=None, date_to=None, x_branch_id=None, current_user=user, db=db_session)}
    assert rows[pending_credit]["approved_by"] == "Owner Admin" and rows[pending_credit]["payment_type"] == "Credit"
    assert all(r["approved_by"] is None for r in rows.values() if r["status"] == "PENDING")
