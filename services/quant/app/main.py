import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import assets, backtest, health, ingest, optimize, risk, v1
from app.core.config import Settings, get_settings
from app.core.errors import register_error_handlers

log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    # The first optimizer call pays for lazy imports (scikit-learn, solver setup); pay it at boot.
    try:
        from app.quant.warmup import warm_up

        warm_up()
    except Exception:  # never block startup on the warm-up
        log.exception("optimizer warm-up failed")
    yield


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()

    app = FastAPI(
        title="Crux Quant Service",
        version="0.1.0",
        description="Stateless quant computations for Crux (PLAN.md §6).",
        docs_url="/docs" if settings.enable_docs else None,
        redoc_url="/redoc" if settings.enable_docs else None,
        openapi_url="/openapi.json" if settings.enable_docs else None,
        lifespan=lifespan,
    )
    app.dependency_overrides[get_settings] = lambda: settings

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type", "X-Internal-Key"],
    )
    register_error_handlers(app)

    app.include_router(health.router)
    app.include_router(v1.router)
    app.include_router(optimize.router)
    app.include_router(risk.router)
    app.include_router(backtest.router)
    app.include_router(assets.router)
    app.include_router(ingest.router)
    return app


app = create_app()
