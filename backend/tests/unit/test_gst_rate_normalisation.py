"""GST rate normalisation: both stored formats (0.05 and 5.0) must read as 5%."""

from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from app.api.v1.endpoints.admin_modules import _resolve_tax_config_id
from app.database.base import generate_uuid
from app.models import Organization, ProductTaxConfiguration
from app.utils.gst import gst_fraction, gst_percent, gst_rate_lookup_values


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (Decimal("0.05"), 5.0),  # fraction (admin UI)
        (Decimal("5.0000"), 5.0),  # percent (legacy seed)
        (Decimal("0.18"), 18.0),
        (18, 18.0),
        (Decimal("0.28"), 28.0),
        (Decimal("0.40"), 40.0),
        (3, 3.0),
        (500, 5.0),  # legacy double-multiplied display value
        (1800, 18.0),
        (0, 0.0),
        (None, 0.0),
        ("", 0.0),
        ("abc", 0.0),
        (-5, 0.0),
    ],
)
def test_gst_percent(raw, expected):
    assert gst_percent(raw) == expected


def test_gst_fraction_and_lookup_values():
    assert gst_fraction(Decimal("5.0")) == Decimal("0.0500")
    assert gst_fraction(Decimal("0.18")) == Decimal("0.1800")
    assert gst_rate_lookup_values(5) == [Decimal("0.0500"), Decimal("5.0000")]


def test_resolve_tax_config_reuses_legacy_percent_row(db_session: Session):
    """A SKU saved with GST 5% must reuse an existing legacy row stored as 5.0, not create a duplicate."""
    org = Organization(
        id=generate_uuid(),
        name="Org",
        legal_name="Org Pvt Ltd",
        organization_code="ORG",
        email="o@o.in",
        phone="9999999999",
        is_active=True,
    )
    db_session.add(org)
    db_session.flush()
    legacy = ProductTaxConfiguration(
        id=generate_uuid(),
        organization_id=org.id,
        hsn_sac_code="1905",
        tax_rate=Decimal("5.0000"),
        cgst_rate=Decimal("2.5000"),
        sgst_rate=Decimal("2.5000"),
        igst_rate=Decimal("5.0000"),
        description="Legacy 5%",
    )
    db_session.add(legacy)
    db_session.commit()

    assert _resolve_tax_config_id(db_session, org.id, None, Decimal("5"), "1905") == legacy.id
    assert _resolve_tax_config_id(db_session, org.id, None, Decimal("0.05"), None) == legacy.id
