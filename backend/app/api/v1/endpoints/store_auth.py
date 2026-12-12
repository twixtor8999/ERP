"""Customer storefront authentication endpoints."""

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.api.v1.endpoints.auth import (
    LOGIN_LOCKOUT_WINDOW_MINUTES,
    LOGIN_MAX_FAILED_ATTEMPTS,
    _count_recent_failed_logins,
    _record_failed_login,
)
from app.core.config import settings
from app.core.constants import Environment
from app.core.limiter import limiter
from app.core.security import decode_token, revoke_token
from app.database.session import get_db
from app.models import AuthSession, User
from app.modules.customers.dependencies import CustomerAuthContext, get_current_customer
from app.modules.customers.schemas import (
    CustomerAuthResponse,
    CustomerLoginRequest,
    CustomerProfileResponse,
    CustomerRegisterRequest,
)
from app.modules.customers.service import CustomerService, get_default_organization_id

router = APIRouter(prefix="/store/auth", tags=["Storefront Customer Authentication"])

COOKIE_NAME = "customer_session_token"
COOKIE_MAX_AGE = 60 * 60 * 24 * 30  # 30 days persistent browser session


class CustomerChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=6)


def _is_secure_cookie(request: Request) -> bool:
    return settings.APP_ENV == Environment.PRODUCTION or request.url.scheme == "https"


@router.post(
    "/register",
    response_model=CustomerAuthResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register new customer",
)
@limiter.limit("15/minute")
def register_customer(
    req: CustomerRegisterRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> CustomerAuthResponse:
    """Register customer account, create persistent session, and return access token."""
    res = CustomerService.register(db, req)
    response.set_cookie(
        key=COOKIE_NAME,
        value=res.access_token,
        max_age=COOKIE_MAX_AGE,
        httponly=True,
        samesite="lax",
        secure=_is_secure_cookie(request),
    )
    return res


@router.post(
    "/login",
    response_model=CustomerAuthResponse,
    summary="Customer mobile login",
)
@limiter.limit("15/minute")
def login_customer(
    req: CustomerLoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> CustomerAuthResponse:
    """Log in customer with registered mobile number and password, setting persistent session.

    Same brute-force protection as staff login: per-IP rate limit plus an account lockout after
    LOGIN_MAX_FAILED_ATTEMPTS wrong passwords, stored in the database so every worker sees it.
    """
    account = db.scalar(
        select(User).where(User.organization_id == get_default_organization_id(db), User.phone == req.phone)
    )
    if account is not None and _count_recent_failed_logins(db, account.id) >= LOGIN_MAX_FAILED_ATTEMPTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many failed login attempts. Please try again after {LOGIN_LOCKOUT_WINDOW_MINUTES} minutes.",
        )
    try:
        res = CustomerService.login(db, req)
    except HTTPException as exc:
        if exc.status_code == status.HTTP_401_UNAUTHORIZED and account is not None:
            _record_failed_login(db, account, request)
        raise
    response.set_cookie(
        key=COOKIE_NAME,
        value=res.access_token,
        max_age=COOKIE_MAX_AGE,
        httponly=True,
        samesite="lax",
        secure=_is_secure_cookie(request),
    )
    return res


@router.get(
    "/me",
    response_model=CustomerProfileResponse,
    summary="Get current customer profile",
)
def get_current_customer_profile(
    ctx: CustomerAuthContext = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> CustomerProfileResponse:
    """Retrieve verified profile information for the authenticated customer."""
    return CustomerService.get_profile(db, ctx.customer_id)


@router.post(
    "/change-password",
    summary="Change customer password",
)
@limiter.limit("15/minute")
def change_customer_password(
    req: CustomerChangePasswordRequest,
    request: Request,
    response: Response,
    ctx: CustomerAuthContext = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Change password, invalidate all existing customer sessions, and set refreshed session cookie."""
    new_token = CustomerService.change_password(db, ctx.user_id, req.current_password, req.new_password)
    response.set_cookie(
        key=COOKIE_NAME,
        value=new_token,
        max_age=COOKIE_MAX_AGE,
        httponly=True,
        samesite="lax",
        secure=_is_secure_cookie(request),
    )
    return {"message": "Password changed successfully. Existing sessions have been invalidated."}


@router.post(
    "/logout",
    summary="Customer logout",
)
def logout_customer(
    request: Request,
    response: Response,
    ctx: CustomerAuthContext = Depends(get_current_customer),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Revoke customer session and clear persistent browser session cookie."""
    token = None
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.startswith("Bearer "):
        token = auth_header.replace("Bearer ", "").strip()
    elif COOKIE_NAME in request.cookies:
        token = request.cookies.get(COOKIE_NAME)

    if token:
        try:
            payload = decode_token(token)
            jti = payload.get("jti")
            session_id = payload.get("session_id")
            if jti:
                revoke_token(jti)
            if session_id:
                db.execute(
                    update(AuthSession)
                    .where(AuthSession.id == session_id)
                    .values(is_revoked=True, status="REVOKED")
                )
                db.commit()
        except Exception:
            pass

    response.delete_cookie(key=COOKIE_NAME)
    return {"message": "Logged out successfully."}
