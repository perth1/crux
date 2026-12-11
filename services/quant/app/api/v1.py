from fastapi import APIRouter, Depends

from app.core.security import require_internal_key

# Every /v1 endpoint requires the internal key.
router = APIRouter(prefix="/v1", dependencies=[Depends(require_internal_key)])


@router.get("/ping", tags=["health"])
def ping() -> dict[str, str]:
    """Authenticated probe — confirms the web and quant services share the same key."""
    return {"status": "ok"}
