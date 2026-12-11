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
    enable_docs: bool = Field(
        default=False,
        description="Expose /docs, /redoc and /openapi.json. Keep off in production.",
    )
    database_url: SecretStr | None = Field(
        default=None,
        description=(
            "Postgres URL for the crux_ingest role (ingest endpoints only). "
            "Unset: the service runs, /ingest/* answers 503."
        ),
    )

    @field_validator("internal_key", "database_url", mode="before")
    @classmethod
    def _strip_key(cls, v: object) -> object:
        # Dashboards often keep a pasted trailing newline/space; HTTP clients strip header values.
        if isinstance(v, str):
            v = v.strip()
            return v or None
        return v

    @property
    def cors_origins(self) -> list[str]:
        # Browsers send a bare Origin (no quotes, no trailing slash); tolerate both in config.
        raw = self.allowed_origins.split(",")
        origins = (o.strip().strip("\"'").strip().rstrip("/") for o in raw)
        return [o for o in origins if o]


@lru_cache
def get_settings() -> Settings:
    return Settings()  # values come from the environment
