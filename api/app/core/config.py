import json
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

API_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=API_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Folio API"
    environment: str = "development"
    log_level: str = "INFO"
    cors_origins: str = "http://localhost:5173,http://localhost:3000"

    database_url: str = "postgresql+asyncpg://folio:folio@localhost:5432/folio"
    database_echo: bool = False
    # NullPool evita compartilhar conexões entre event loops (útil em testes/workers).
    database_null_pool: bool = False

    redis_url: str = "redis://localhost:6379/0"

    s3_endpoint_url: str = "http://localhost:9000"
    s3_public_endpoint_url: str | None = None
    s3_access_key: str = "folio"
    s3_secret_key: str = "folio-secret"  # noqa: S105
    s3_bucket: str = "folio-documents"
    s3_region: str = "us-east-1"
    presigned_url_expires_seconds: int = Field(default=300, ge=1, le=7 * 24 * 3600)

    max_upload_bytes: int = Field(default=20 * 1024 * 1024, gt=0)

    jwt_secret: str = "change-me-in-production-please-use-a-long-random-secret"  # noqa: S105
    jwt_algorithm: str = "HS256"
    jwt_expires_minutes: int = Field(default=60, gt=0)

    seed_admin_name: str = "Administrador"
    seed_admin_email: str = "admin@folio.local"
    seed_admin_password: str = "ChangeMe123!"  # noqa: S105

    embedding_provider: Literal["fastembed", "deterministic"] = "fastembed"
    embedding_model: str = "intfloat/multilingual-e5-small"
    embedding_dimensions: int = Field(default=384, ge=1)
    fastembed_cache_path: str | None = None

    chunk_target_size: int = Field(default=700, ge=100, le=8000)
    chunk_overlap: int = Field(default=100, ge=0, le=2000)

    webhook_timeout_seconds: float = Field(default=5.0, gt=0)
    webhook_max_retries: int = Field(default=3, ge=1, le=5)
    webhook_retry_backoff_seconds: float = Field(default=0.5, ge=0)
    webhook_allow_private_urls: bool = False
    alert_cooldown_hours: int = Field(default=24, ge=1)

    health_check_timeout_seconds: float = 3.0

    @property
    def cors_origin_list(self) -> list[str]:
        raw = self.cors_origins.strip()
        if not raw:
            return []
        if raw.startswith("["):
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                return [str(item).strip() for item in parsed if str(item).strip()]
        return [origin.strip() for origin in raw.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
