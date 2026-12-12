"""Centralized SlowAPI rate limiter instance for application endpoints."""

import ipaddress
import os
import sys

from fastapi import Request
from slowapi import Limiter

from app.core.config import settings

# Disable rate limiting during pytest test runs so suites can execute high-volume test fixtures
_is_test_env = "pytest" in sys.modules or bool(os.getenv("PYTEST_CURRENT_TEST"))


def get_real_client_ip(request: Request) -> str:
    """
    Extract client IP address for rate limiting.
    Safely resolves forwarded headers (X-Forwarded-For, X-Real-IP) ONLY when the
    direct connection originates from a trusted reverse proxy (loopback or private network).
    Direct connections from public IPs do NOT trust forwarded headers to prevent spoofing.
    """
    if not request.client or not request.client.host:
        return "127.0.0.1"

    direct_ip = request.client.host

    try:
        ip_obj = ipaddress.ip_address(direct_ip)
        is_trusted_proxy = ip_obj.is_loopback or ip_obj.is_private
    except ValueError:
        is_trusted_proxy = False

    if is_trusted_proxy:
        forwarded_for = request.headers.get("X-Forwarded-For")
        if forwarded_for:
            # SECURITY: use the RIGHT-MOST valid entry. Each proxy APPENDS the address it received
            # the connection from, so the last entry is the one written by our own edge proxy
            # (Railway). Entries to the left are supplied by the client and can be forged to
            # dodge rate limits (e.g. sending a new fake "X-Forwarded-For: 1.2.3.4" every attempt).
            for candidate in reversed(forwarded_for.split(",")):
                client_ip = candidate.strip()
                if _is_valid_ip(client_ip):
                    return client_ip
        real_ip = (request.headers.get("X-Real-IP") or "").strip()
        if _is_valid_ip(real_ip):
            return real_ip

    return direct_ip


def _is_valid_ip(value: str) -> bool:
    if not value:
        return False
    try:
        ipaddress.ip_address(value)
        return True
    except ValueError:
        return False


limiter = Limiter(
    key_func=get_real_client_ip,
    default_limits=[settings.RATE_LIMIT_DEFAULT],
    enabled=not _is_test_env,
)
