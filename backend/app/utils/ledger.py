"""Customer Udhaar (credit) ledger: keep Customer.current_balance in step with invoice outstanding.

Invariant: whenever an invoice is created, its balance_amount is added to the customer's
current_balance (quick order, POS). Every later change to an invoice's outstanding amount must
therefore move the customer balance by the same delta — use set_invoice_outstanding for that,
never assign Invoice.balance_amount directly.
"""

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.billing.models import Invoice
from app.modules.customers.models import Customer

ZERO = Decimal("0.00")


def _money(value: Decimal | float | int | str | None) -> Decimal:
    return Decimal(str(value or 0)).quantize(Decimal("0.01"))


def invoice_payment_status(balance: Decimal, paid: Decimal) -> str:
    if balance <= ZERO:
        return "PAID"
    return "PARTIAL" if paid > ZERO else "UNPAID"


def set_invoice_outstanding(db: Session, invoice: Invoice, new_outstanding: Decimal) -> Decimal:
    """Set the invoice's unpaid amount and move the customer's balance by the same delta.

    Returns the delta applied. Idempotent: setting the same value twice changes nothing.
    """
    new_outstanding = max(ZERO, _money(new_outstanding))
    delta = new_outstanding - _money(invoice.balance_amount)
    if delta != ZERO and invoice.customer_id:
        customer = db.scalar(
            select(Customer)
            .where(Customer.id == invoice.customer_id, Customer.organization_id == invoice.organization_id)
            .with_for_update()
        )
        if customer is not None:
            customer.current_balance = _money(customer.current_balance) + delta
    invoice.balance_amount = new_outstanding
    invoice.payment_status = invoice_payment_status(new_outstanding, _money(invoice.paid_amount))
    return delta


def settle_invoice(
    db: Session,
    invoice: Invoice,
    *,
    returned_value: Decimal = ZERO,
    collected: Decimal = ZERO,
) -> Decimal:
    """Apply goods returned and money collected (e.g. at delivery) to an invoice.

    Collected money is capped at what is still payable; returns the delta applied to the balance.
    """
    payable = max(ZERO, _money(invoice.total_amount) - _money(returned_value) - _money(invoice.paid_amount))
    applied = min(max(ZERO, _money(collected)), payable)
    invoice.paid_amount = _money(invoice.paid_amount) + applied
    return set_invoice_outstanding(db, invoice, payable - applied)
