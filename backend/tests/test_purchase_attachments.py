"""Issue 8: vendor invoice files attached to a purchase are stored and can be previewed (org scoped, validated)."""

from decimal import Decimal

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.api.v1.endpoints.admin_modules import (
    PurchaseAttachmentsPayload,
    PurchaseLinePayload,
    ReceivePurchasePayload,
    get_purchase_attachments,
    receive_purchase_stock,
    save_purchase_attachments,
)
from tests.test_crm_admin_order_sync import _make_user, _seed_crm_order_env

PDF = "data:application/pdf;base64,JVBERi0x"
JPG = "data:image/jpeg;base64,/9j/AAAA"


def _receive(db: Session, user, sku_name: str) -> None:
    import uuid

    from app.models import Supplier

    db.add(Supplier(id=str(uuid.uuid4()), organization_id=user.organization_id, supplier_code="SUP-1", company_name="Shree Traders", phone="9999900000"))
    db.flush()
    receive_purchase_stock(
        payload=ReceivePurchasePayload(
            invoice_no="INV-6204", vendor_name="Shree Traders",
            items=[PurchaseLinePayload(sku_name=sku_name, qty=Decimal("5"), cost_price=Decimal("20"), tax_rate=Decimal("5"))],
        ),
        x_branch_id=None, current_user=user, db=db,
    )


def test_attach_by_invoice_number_then_view_by_id(db_session: Session):
    from sqlalchemy import select

    from app.models import Product, ProductVariant

    ids = _seed_crm_order_env(db_session)
    user = _make_user(ids["org_id"], ids["b1_id"])
    sku_name = db_session.scalar(
        select(Product.name).join(ProductVariant, ProductVariant.product_id == Product.id).where(ProductVariant.id == ids["var_id"])
    )
    _receive(db_session, user, sku_name)

    saved = save_purchase_attachments(
        purchase_id="inv-6204",  # case-insensitive invoice number, as the New Purchase screen sends it
        payload=PurchaseAttachmentsPayload(files=[{"name": "bill.pdf", "data": PDF}, {"name": "page2.jpg", "data": JPG}]),
        current_user=user, db=db_session,
    )
    got = get_purchase_attachments(purchase_id=saved["purchase_id"], current_user=user, db=db_session)
    assert [f["name"] for f in got["files"]] == ["bill.pdf", "page2.jpg"]

    with pytest.raises(HTTPException) as exc:
        save_purchase_attachments(
            purchase_id=saved["purchase_id"],
            payload=PurchaseAttachmentsPayload(files=[{"name": "x.html", "data": "data:text/html;base64,PGI+"}]),
            current_user=user, db=db_session,
        )
    assert exc.value.status_code == 400

    other = _seed_crm_order_env(db_session)
    with pytest.raises(HTTPException) as exc:
        get_purchase_attachments(purchase_id=saved["purchase_id"], current_user=_make_user(other["org_id"], other["b1_id"]), db=db_session)
    assert exc.value.status_code == 404


def test_attachment_count_is_capped():
    with pytest.raises(ValidationError):
        PurchaseAttachmentsPayload(files=[{"name": f"{i}.pdf", "data": PDF} for i in range(6)])
