from functools import lru_cache

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration, read from environment variables (and `.env` in development)."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    internal_key: SecretStr = Field(
        min_length=32,
        description="Shared secret; the web BFF sends it as X-Internal-Key.",
    )
    allowed_origins: str = Field(
        default="",
        description="Comma-separated CORS origins, e.g. https://crux.vercel.app",
    )

    @field_validator("internal_key", mode="before")
    @classmethod
    def _strip_key(cls, v: object) -> object:
        # Dashboards often keep a pasted trailing newline/space; HTTP clients strip header values.
        return v.strip() if isinstance(v, str) else v

    @property
    def cors_origins(self) -> list[str]:
        # Browsers send Origin without a trailing slash; tolerate "https://x.app/" in config.
        return [o.strip().rstrip("/") for o in self.allowed_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()  # values come from the environment
