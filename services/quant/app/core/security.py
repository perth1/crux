import hmac
from typing import Annotated

from fastapi import Depends, Header

from app.core.config import Settings, get_settings
from app.core.errors import ApiError


def require_internal_key(
    settings: Annotated[Settings, Depends(get_settings)],
    x_internal_key: Annotated[str | None, Header()] = None,
) -> None:
    """Only the Next.js BFF holds the key (PLAN.md §10). Constant-time comparison."""
    expected = settings.internal_key.get_secret_value()
    if x_internal_key is None or not hmac.compare_digest(
        x_internal_key.encode(), expected.encode()
    ):
        raise ApiError(401, "UNAUTHORIZED", "missing or invalid X-Internal-Key")
