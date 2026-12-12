"""Issue 7: vehicle ownership type, owner bank details and document uploads persist (org scoped, validated)."""

import pytest
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.api.v1.endpoints.admin_modules import (
    UpsertVehiclePayload,
    VehicleDocumentsPayload,
    create_admin_vehicle,
    get_vehicle_documents,
    list_admin_vehicles,
    save_vehicle_documents,
)
from tests.test_crm_admin_order_sync import _make_user, _seed_crm_order_env

PNG = "data:image/png;base64,iVBORw0KGgo="
PDF = "data:application/pdf;base64,JVBERi0x"


def _create(db: Session, user, **extra) -> str:
    payload = UpsertVehiclePayload(vehicle_number="KA37AB1234", owner_name="Basavaraj", **extra)
    return create_admin_vehicle(payload=payload, x_branch_id=None, current_user=user, db=db)["id"]


def test_vehicle_ownership_and_bank_details_round_trip(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    user = _make_user(ids["org_id"], ids["b1_id"])
    vid = _create(
        db_session, user, ownership_type="rent", account_holder="Basavaraj W", bank_name="SBI",
        account_number="1234 5678 9012", ifsc_code="sbin0001234", upi_id="basu@upi",
    )
    row = next(v for v in list_admin_vehicles(x_branch_id=None, current_user=user, db=db_session) if v["id"] == vid)
    assert (row["ownership_type"], row["account_number"], row["ifsc_code"], row["upi_id"]) == ("RENT", "123456789012", "SBIN0001234", "basu@upi")


@pytest.mark.parametrize("bad", [{"ownership_type": "BORROWED"}, {"ifsc_code": "SBIN123"}, {"account_number": "12AB"}])
def test_vehicle_meta_validation(db_session: Session, bad: dict):
    ids = _seed_crm_order_env(db_session)
    with pytest.raises(HTTPException) as exc:
        _create(db_session, _make_user(ids["org_id"], ids["b1_id"]), **bad)
    assert exc.value.status_code == 400


def test_vehicle_documents_save_replace_remove_and_validate(db_session: Session):
    ids = _seed_crm_order_env(db_session)
    user = _make_user(ids["org_id"], ids["b1_id"])
    vid = _create(db_session, user)

    save_vehicle_documents(vehicle_id=vid, payload=VehicleDocumentsPayload(vehicle_photo=PNG, rc_document=PDF), current_user=user, db=db_session)
    save_vehicle_documents(vehicle_id=vid, payload=VehicleDocumentsPayload(driving_licence=PNG, rc_document=""), current_user=user, db=db_session)
    docs = get_vehicle_documents(vehicle_id=vid, current_user=user, db=db_session)
    assert docs == {"vehicle_photo": PNG, "rc_document": "", "driving_licence": PNG, "id_proof": ""}

    with pytest.raises(HTTPException) as exc:
        save_vehicle_documents(vehicle_id=vid, payload=VehicleDocumentsPayload(id_proof="data:text/html;base64,PHNjcmlwdD4="), current_user=user, db=db_session)
    assert exc.value.status_code == 400

    other = _seed_crm_order_env(db_session)
    with pytest.raises(HTTPException) as exc:
        get_vehicle_documents(vehicle_id=vid, current_user=_make_user(other["org_id"], other["b1_id"]), db=db_session)
    assert exc.value.status_code == 404
