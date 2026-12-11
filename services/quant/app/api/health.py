from fastapi import APIRouter

router = APIRouter(tags=["health"])


@router.get("/health")
def health() -> dict[str, str]:
    """Public liveness probe (used by Railway and the web /api/health check)."""
    return {"status": "ok"}
