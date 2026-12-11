import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.core.config import Settings
from app.main import create_app

TEST_KEY = "test-internal-key-0123456789abcdef"


@pytest.fixture
def settings() -> Settings:
    return Settings(internal_key=SecretStr(TEST_KEY), allowed_origins="https://crux.example")


@pytest.fixture
def client(settings: Settings) -> TestClient:
    return TestClient(create_app(settings))
