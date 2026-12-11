from functools import lru_cache

from pydantic import Field, SecretStr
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

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()  # values come from the environment
