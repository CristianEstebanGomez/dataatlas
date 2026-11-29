from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

ScopeType = Literal["spain_ccaa", "europe"]
DataSource = Literal["live", "snapshot"]
ChartSuggestion = Literal["bar", "line", "scatter", "table"]


class IndicatorDefinition(BaseModel):
    key: str
    label: str
    unit: str
    scope: ScopeType
    source: str
    description: str
    min_year: int
    max_year: int
    higher_is_better: bool = True


class DatasetCatalogItem(BaseModel):
    dataset_id: str
    title: str
    scope: ScopeType
    publisher: str
    license: str
    source_url: str
    row_count: int
    min_year: int
    max_year: int
    last_synced_at: int
    indicators: list[str]


class CatalogResponse(BaseModel):
    datasets: list[DatasetCatalogItem]
    indicators: list[IndicatorDefinition]
    tables: list[str]


class IndicatorPoint(BaseModel):
    region_code: str
    region_name: str
    year: int
    value: float
    yoy_change_pct: float | None = None
    rank: int | None = None


class IndicatorSummaryResponse(BaseModel):
    scope: ScopeType
    indicator: str
    indicator_label: str
    unit: str
    selected_year: int
    available_years: list[int]
    data_source: DataSource
    query_ms: float
    national_or_eu_avg: float | None = None
    min_value: float | None = None
    max_value: float | None = None
    ranking: list[IndicatorPoint]
    series: list[IndicatorPoint]


class CorrelationPoint(BaseModel):
    region_code: str
    region_name: str
    x_value: float
    y_value: float
    quadrant: str


class CompareIndicatorsResponse(BaseModel):
    scope: ScopeType
    x_indicator: str
    x_label: str
    x_unit: str
    y_indicator: str
    y_label: str
    y_unit: str
    year: int
    pearson_r: float | None = None
    slope: float | None = None
    data_source: DataSource
    query_ms: float
    points: list[CorrelationPoint]


class GeoJsonResponse(BaseModel):
    scope: ScopeType
    indicator: str
    indicator_label: str
    unit: str
    year: int
    min_value: float
    max_value: float
    data_source: DataSource
    geojson: dict[str, Any]


class SqlQueryRequest(BaseModel):
    sql: str = Field(min_length=6, max_length=1500)


class SqlQueryResponse(BaseModel):
    validated_sql: str
    columns: list[str]
    rows: list[dict[str, Any]]
    row_count: int
    execution_ms: float
    engine: str = "duckdb"
    safety_checks: list[str]


class BenchmarkEngineStat(BaseModel):
    engine: str
    iterations: int
    avg_ms: float
    min_ms: float
    max_ms: float
    rows_scanned: int
    rows_per_sec: float


class BenchmarkResponse(BaseModel):
    scope: ScopeType
    parquet_bytes: int
    row_count: int
    duckdb: BenchmarkEngineStat
    polars: BenchmarkEngineStat
    speedup_note: str


class CopilotAskRequest(BaseModel):
    question: str = Field(min_length=3, max_length=600)
    scope: ScopeType = "spain_ccaa"
    model: str | None = Field(default=None, max_length=120)


class CopilotAskResponse(BaseModel):
    scope: ScopeType
    provider_mode: Literal["openrouter-server", "openrouter-byok", "deterministic-nl2sql"]
    model: str
    cached: bool = False
    demo_quota_remaining: int | None = None
    answer: str
    generated_sql: str
    columns: list[str]
    rows: list[dict[str, Any]]
    row_count: int
    execution_ms: float
    chart_suggestion: ChartSuggestion
    x_field: str | None = None
    y_field: str | None = None
    fallback_reason: str | None = None


class CopilotStatusResponse(BaseModel):
    openrouter_server_configured: bool
    default_model: str
    free_only_guard_enabled: bool
    demo_daily_limit: int
    demo_remaining_today: int
    free_model_presets: list[str]
    allowed_tables: dict[str, list[str]]
    privacy_notice: str


class IngestionSyncRequest(BaseModel):
    dataset: Literal["all", "ine", "eurostat", "worldbank"] = "all"


class IngestionSyncResponse(BaseModel):
    dataset: str
    status: Literal["LIVE_SYNC", "PARTIAL_FALLBACK"]
    spain_rows: int
    europe_rows: int
    duration_ms: float
    synced_at: int
    details: list[str]
