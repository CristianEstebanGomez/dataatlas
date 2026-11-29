from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "DataAtlas Analytics & SQL Engine"
    data_dir: Path = Path(__file__).resolve().parent.parent / "data"
    redis_host: str = "localhost"
    redis_port: int = 6379
    data_mode: str = "hybrid"

    openrouter_api_key: str = ""
    openrouter_model: str = "openrouter/free"
    openrouter_site_url: str = "https://github.com/CristianEstebanGomez/dataatlas"
    openrouter_app_name: str = "DataAtlas Civic Intelligence"
    copilot_demo_daily_limit: int = 20
    copilot_allow_paid_server_models: bool = False


@lru_cache
def get_settings() -> Settings:
    return Settings()
