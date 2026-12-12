"""Single source of truth for GST rate normalisation.

`product_tax_configurations.tax_rate` historically holds two formats:
  * fraction  -> 0.05 (written by the admin UI / product create / tax upsert)
  * percent   -> 5.0  (written by the original seed script)

Every reader must go through these helpers so reports never show 500% / 1800%
or 0.05%. GST slabs used by the business are 0, 3, 5, 12, 18, 28 and 40, so a
value strictly between 0 and 1 is always a fraction.
"""

from decimal import Decimal
from typing import Any


def gst_percent(raw: Any) -> float:
    """Return the GST rate as a percentage (5.0 for 5%) from either stored format."""
    try:
        val = float(raw or 0)
    except (TypeError, ValueError):
        return 0.0
    if val < 0:
        return 0.0
    if val > 100:  # legacy double-multiplied value, e.g. 500 -> 5
        val = val / 100.0
    elif val < 1:
        val = val * 100.0
    return round(val, 4)


def gst_fraction(raw: Any) -> Decimal:
    """Return the GST rate as a Decimal fraction (Decimal('0.05') for 5%)."""
    return (Decimal(str(gst_percent(raw))) / Decimal("100")).quantize(Decimal("0.0001"))


def gst_rate_lookup_values(raw: Any) -> list[Decimal]:
    """Both stored representations of a rate, for matching legacy rows in SQL lookups."""
    frac = gst_fraction(raw)
    return [frac, (frac * Decimal("100")).quantize(Decimal("0.0001"))]
