"""Issue 6: trip rent / diesel / toll must persist on the trip and sync into Expenses exactly once."""

import uuid
from datetime import date
from decimal import Decimal

import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.endpoints.admin_modules import (
    CompleteTripPayload,
    TripExpensesPayload,
    complete_admin_trip,
    save_admin_trip_expenses,
)
from app.models import DeliveryTrip, Expense, Vehicle
from tests.test_crm_admin_order_sync import _make_user, _seed_crm_order_env


def _seed_trip(db: Session) -> tuple[dict[str, str], DeliveryTrip]:
    ids = _seed_crm_order_env(db)
    veh = Vehicle(
        id=str(uuid.uuid4()), organization_id=ids["org_id"], branch_id=ids["b1_id"],
        vehicle_number="KA37AB1234", model="Ace", make="Tata",
    )
    db.add(veh)
    db.flush()
    trip = DeliveryTrip(
        id=str(uuid.uuid4()), organization_id=ids["org_id"], branch_id=ids["b1_id"], trip_number="TRP-0001",
        vehicle_id=veh.id, trip_date=date(2026, 12, 10), route_name="Gangavathi", start_odometer=1000,
    )
    db.add(trip)
    db.commit()
    return ids, trip


def _trip_expenses(db: Session, trip_id: str) -> dict[str, Decimal]:
    rows = db.scalars(select(Expense).where(Expense.description.like(f"%TRIP-{trip_id}%"))).all()
    out: dict[str, Decimal] = {}
    for e in rows:
        assert e.category_id, "expense must carry a category (NOT NULL in Postgres)"
        key = "FUEL" if f"TRIP-{trip_id}-FUEL]" in e.description else "TOLL" if f"TRIP-{trip_id}-TOLL]" in e.description else "RENT"
        assert key not in out, f"duplicate {key} expense"
        out[key] = e.total_amount
    return out


def test_save_then_close_trip_persists_costs_and_syncs_expenses_once(db_session: Session):
    ids, trip = _seed_trip(db_session)
    user = _make_user(ids["org_id"], ids["b1_id"])

    save_admin_trip_expenses(
        trip_id=trip.id,
        payload=TripExpensesPayload(fuel_expense=Decimal("990"), toll_expense=Decimal("45"), driver_allowance=Decimal("1400"), end_odometer=1100),
        current_user=user, db=db_session,
    )
    assert _trip_expenses(db_session, trip.id) == {"FUEL": Decimal("990.00"), "TOLL": Decimal("45.00"), "RENT": Decimal("1400.00")}

    # Closing with corrected values updates the same rows (no duplicates); zero toll removes its expense
    complete_admin_trip(
        trip_id=trip.id,
        payload=CompleteTripPayload(fuel_expense=Decimal("1200"), toll_expense=Decimal("0"), driver_allowance=Decimal("1400"), end_odometer=1120),
        current_user=user, db=db_session,
    )
    db_session.expire_all()
    t = db_session.get(DeliveryTrip, trip.id)
    assert (t.status, t.fuel_expense, t.toll_expense, t.driver_allowance, t.end_odometer) == (
        "COMPLETED", Decimal("1200.00"), Decimal("0.00"), Decimal("1400.00"), 1120,
    )
    assert _trip_expenses(db_session, trip.id) == {"FUEL": Decimal("1200.00"), "RENT": Decimal("1400.00")}


def test_trip_rejects_end_km_below_start_km(db_session: Session):
    ids, trip = _seed_trip(db_session)
    with pytest.raises(HTTPException) as exc:
        save_admin_trip_expenses(
            trip_id=trip.id, payload=TripExpensesPayload(end_odometer=900),
            current_user=_make_user(ids["org_id"], ids["b1_id"]), db=db_session,
        )
    assert exc.value.status_code == 400


def test_trip_expense_endpoints_are_org_scoped(db_session: Session):
    _, trip = _seed_trip(db_session)
    other = _seed_crm_order_env(db_session)
    with pytest.raises(HTTPException) as exc:
        save_admin_trip_expenses(
            trip_id=trip.id, payload=TripExpensesPayload(fuel_expense=Decimal("10")),
            current_user=_make_user(other["org_id"], other["b1_id"]), db=db_session,
        )
    assert exc.value.status_code == 404
