"""Application entry point for AI Smart Bazar Enterprise ERP."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from app.api.v1.router import api_router
from app.core.config import settings
from app.core.constants import Environment
from app.core.exceptions import register_exception_handlers
from app.core.limiter import limiter
from app.core.logging import logger, setup_logging
from app.core.middleware import RequestContextMiddleware


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Lifespan context handling startup and graceful shutdown sequences."""
    # Startup
    setup_logging(settings.LOG_LEVEL)
    logger.info(
        f"Starting {settings.APP_NAME} in '{settings.APP_ENV}' environment",
        extra={"version": "0.1.0", "env": settings.APP_ENV},
    )
    try:
        from sqlalchemy import text
        from app.core.realtime_models import RealtimeEventRecord
        from app.core.websocket_manager import ws_manager
        from app.database.base import Base
        from app.database.session import engine

        Base.metadata.create_all(bind=engine, tables=[RealtimeEventRecord.__table__], checkfirst=True)
        with engine.begin() as conn:
            dialect = conn.dialect.name
            if dialect == "postgresql":
                conn.execute(text("ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS opening_quantity NUMERIC(14, 4)"))
                conn.execute(text("ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS closing_quantity NUMERIC(14, 4)"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_orders_org_branch_date ON orders (organization_id, branch_id, order_date)"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_orders_org_status ON orders (organization_id, status)"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_order_items_order_variant ON order_items (order_id, product_variant_id)"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_customers_org_active ON customers (organization_id, is_active)"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_expenses_org_date ON expenses (organization_id, expense_date)"))
                conn.execute(text("CREATE INDEX IF NOT EXISTS ix_delivery_trips_org_date ON delivery_trips (organization_id, trip_date)"))
            elif dialect == "sqlite":
                cols = {row[1] for row in conn.execute(text("PRAGMA table_info(stock_movements)")).fetchall()}
                if "opening_quantity" not in cols:
                    conn.execute(text("ALTER TABLE stock_movements ADD COLUMN opening_quantity NUMERIC(14, 4)"))
                if "closing_quantity" not in cols:
                    conn.execute(text("ALTER TABLE stock_movements ADD COLUMN closing_quantity NUMERIC(14, 4)"))
    except Exception as exc:
        logger.warning(f"Startup schema column check skipped: {exc}")
    try:
        from app.core.websocket_manager import ws_manager

        ws_manager.start_relay_loop()
    except Exception as exc:
        logger.warning(f"Cross-worker WebSocket relay loop skipped: {exc}")
    yield
    # Shutdown
    try:
        from app.core.websocket_manager import ws_manager

        await ws_manager.stop_relay_loop()
    except Exception:
        pass
    logger.info(f"Shutting down {settings.APP_NAME} cleanly")


is_prod = settings.APP_ENV == Environment.PRODUCTION
app = FastAPI(
    title=settings.APP_NAME,
    description="Enterprise Multi-Branch ERP Web API for Siddeshwar Enterprises",
    version="0.1.0",
    docs_url=None if is_prod else "/docs",
    redoc_url=None if is_prod else "/redoc",
    openapi_url=None if is_prod else "/openapi.json",
    lifespan=lifespan,
)

# Attach rate limiter state
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)  # type: ignore[arg-type]

# Custom context middleware (request ID, execution timer, branch context)
app.add_middleware(RequestContextMiddleware)

# Compress large JSON responses (>1 KB) over the network
app.add_middleware(GZipMiddleware, minimum_size=1000)

# Cross-Origin Resource Sharing (CORS)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Request-ID", "X-Process-Time-Ms"],
    max_age=86400,
)

# Register Centralized Exception Handlers
register_exception_handlers(app)

# Mount Versioned API Router
app.include_router(api_router, prefix=settings.API_V1_PREFIX)


@app.get("/", include_in_schema=False)
async def root() -> dict[str, Any]:
    return {
        "app": settings.APP_NAME,
        "organization": "Siddeshwar Enterprises",
        "version": "0.1.0",
        "docs": "/docs",
        "health": f"{settings.API_V1_PREFIX}/health",
    }


# Outer ASGI wrapper ensuring CORSMiddleware also wraps Starlette's ServerErrorMiddleware
# so even unhandled HTTP 500 responses include Access-Control-Allow-Origin headers.
asgi_app = CORSMiddleware(
    app,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Request-ID", "X-Process-Time-Ms"],
)
