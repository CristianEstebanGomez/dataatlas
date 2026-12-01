from __future__ import annotations

import threading
from typing import Annotated

from fastapi import FastAPI, Header, HTTPException, Query, Request, Response
from prometheus_fastapi_instrumentator import Instrumentator

from app.config import get_settings
from app.models import (
    BenchmarkResponse,
    CatalogResponse,
    CompareIndicatorsResponse,
    CopilotAskRequest,
    CopilotAskResponse,
    CopilotStatusResponse,
    GeoJsonResponse,
    IndicatorSummaryResponse,
    IngestionSyncRequest,
    IngestionSyncResponse,
    RegionCompareRequest,
    RegionCompareResponse,
    RegressionExplainRequest,
    RegressionExplainResponse,
    ScopeType,
    SqlQueryRequest,
    SqlQueryResponse,
    SqlVerifyResponse,
)
from app.services.data_store import DataStoreService
from app.services.nl2sql_service import Nl2SqlService
from app.services.regional_ai import RegionalAiService
from app.services.sql_sandbox import SqlValidationError, execute_sandboxed_duckdb, validate_safe_sql

settings = get_settings()
store = DataStoreService(settings)
nl2sql_service = Nl2SqlService(settings, store)
regional_ai_service = RegionalAiService(settings, store, nl2sql_service)

_SQL_SEMAPHORE = threading.BoundedSemaphore(6)
_SYNC_SEMAPHORE = threading.BoundedSemaphore(1)
_INDICATOR_PATTERN = r"^[a-z0-9_]{3,48}$"
_EXPORT_FMT_PATTERN = r"^(csv|json|xlsx)$"

app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    description="DuckDB, Polars, INE/Eurostat ingestion, sqlglot sandbox, OpenPyXL export, and NL-to-SQL engine.",
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next) -> Response:  # type: ignore[no-untyped-def]
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    if request.url.path.startswith("/engine/agent") or request.url.path.startswith("/engine/query"):
        response.headers["Cache-Control"] = "no-store"
    return response


Instrumentator().instrument(app).expose(app, endpoint="/metrics", include_in_schema=False)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "UP", "service": "dataatlas-engine"}


@app.get("/engine/catalog", response_model=CatalogResponse)
def get_catalog() -> CatalogResponse:
    return store.get_catalog()


@app.get("/engine/indicators", response_model=IndicatorSummaryResponse)
def get_indicators(
    scope: Annotated[ScopeType, Query()] = "spain_ccaa",
    indicator: str = Query(default="avg_annual_salary_eur", pattern=_INDICATOR_PATTERN),
    year: int | None = Query(default=None, ge=2018, le=2026),
    regions: str | None = Query(default=None, max_length=200),
) -> IndicatorSummaryResponse:
    region_list = [r.strip().upper() for r in regions.split(",") if r.strip()] if regions else None
    try:
        return store.get_indicator_summary(scope=scope, indicator=indicator, year=year, regions=region_list)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/engine/compare", response_model=CompareIndicatorsResponse)
def compare_indicators(
    scope: Annotated[ScopeType, Query()] = "spain_ccaa",
    x_indicator: str = Query(default="avg_annual_salary_eur", pattern=_INDICATOR_PATTERN),
    y_indicator: str = Query(default="house_price_index", pattern=_INDICATOR_PATTERN),
    year: int | None = Query(default=None, ge=2018, le=2026),
) -> CompareIndicatorsResponse:
    try:
        return store.compare_indicators(scope=scope, x_indicator=x_indicator, y_indicator=y_indicator, year=year)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/engine/geojson", response_model=GeoJsonResponse)
def get_geojson(
    scope: Annotated[ScopeType, Query()] = "spain_ccaa",
    indicator: str = Query(default="avg_annual_salary_eur", pattern=_INDICATOR_PATTERN),
    year: int | None = Query(default=None, ge=2018, le=2026),
) -> GeoJsonResponse:
    try:
        return store.get_enriched_geojson(scope=scope, indicator=indicator, year=year)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/engine/benchmark", response_model=BenchmarkResponse)
def run_benchmark(
    scope: Annotated[ScopeType, Query()] = "spain_ccaa",
    iterations: int = Query(default=8, ge=2, le=30),
) -> BenchmarkResponse:
    return store.run_benchmark(scope=scope, iterations=iterations)


@app.post("/engine/query/sql", response_model=SqlQueryResponse)
def execute_sql(req: SqlQueryRequest) -> SqlQueryResponse:
    if not _SQL_SEMAPHORE.acquire(timeout=2.0):
        raise HTTPException(status_code=429, detail="SQL sandbox busy; please retry shortly.")
    try:
        tables = store.get_sql_tables()
        safe_sql, cols, rows, elapsed_ms = execute_sandboxed_duckdb(req.sql, tables)
        return SqlQueryResponse(
            validated_sql=safe_sql,
            columns=cols,
            rows=rows,
            row_count=len(rows),
            execution_ms=elapsed_ms,
            engine="duckdb",
            safety_checks=[
                "sqlglot AST single-SELECT verified",
                "Approved Parquet views only",
                "DuckDB external access disabled & locked",
                "Row cap <= 200 & 3s timeout enforced",
            ],
        )
    except SqlValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"DuckDB execution error: {exc}") from exc
    finally:
        _SQL_SEMAPHORE.release()


@app.get("/engine/agent/status", response_model=CopilotStatusResponse)
def agent_status(x_client_id: str | None = Header(default=None)) -> CopilotStatusResponse:
    return nl2sql_service.get_status(client_id=x_client_id)


@app.post("/engine/agent/ask", response_model=CopilotAskResponse)
def agent_ask(
    req: CopilotAskRequest,
    x_openrouter_key: str | None = Header(default=None),
    x_client_id: str | None = Header(default=None),
) -> CopilotAskResponse:
    if not _SQL_SEMAPHORE.acquire(timeout=2.0):
        raise HTTPException(status_code=429, detail="AI SQL analyst queue busy; please retry shortly.")
    try:
        return nl2sql_service.ask(req=req, byok_key=x_openrouter_key, client_id=x_client_id)
    finally:
        _SQL_SEMAPHORE.release()


@app.get("/engine/export")
def export_dataset(
    format: str = Query(default="csv", pattern=_EXPORT_FMT_PATTERN),
    scope: Annotated[ScopeType, Query()] = "spain_ccaa",
    indicator: str = Query(default="avg_annual_salary_eur", pattern=_INDICATOR_PATTERN),
    year: int | None = Query(default=None, ge=2018, le=2026),
) -> Response:
    try:
        content, media_type, filename = store.export_data(fmt=format, scope=scope, indicator=indicator, year=year)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.post("/engine/ingest/sync", response_model=IngestionSyncResponse)
def ingest_sync(req: IngestionSyncRequest) -> IngestionSyncResponse:
    if not _SYNC_SEMAPHORE.acquire(blocking=False):
        raise HTTPException(status_code=429, detail="Dataset ingestion already running.")
    try:
        return store.sync_live(dataset=req.dataset)
    finally:
        _SYNC_SEMAPHORE.release()


@app.post("/engine/query/sql/verify", response_model=SqlVerifyResponse)
def verify_sql(req: SqlQueryRequest) -> SqlVerifyResponse:
    checks = [
        "sqlglot AST single-SELECT inspect",
        "Approved Parquet views only",
        "No DML/DDL/file functions",
    ]
    try:
        sanitized = validate_safe_sql(req.sql)
        return SqlVerifyResponse(valid=True, sanitized_sql=sanitized, checks=checks)
    except SqlValidationError as exc:
        return SqlVerifyResponse(valid=False, rejection_reason=str(exc), checks=checks)


@app.post("/engine/agent/compare-regions", response_model=RegionCompareResponse)
def compare_regions_ai(
    req: RegionCompareRequest,
    x_openrouter_key: str | None = Header(default=None),
    x_client_id: str | None = Header(default=None),
) -> RegionCompareResponse:
    if not _SQL_SEMAPHORE.acquire(timeout=2.0):
        raise HTTPException(status_code=429, detail="AI analyst queue busy; please retry shortly.")
    try:
        return regional_ai_service.compare_regions(req=req, byok_key=x_openrouter_key, client_id=x_client_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    finally:
        _SQL_SEMAPHORE.release()


@app.post("/engine/agent/explain-regression", response_model=RegressionExplainResponse)
def explain_regression_ai(
    req: RegressionExplainRequest,
    x_openrouter_key: str | None = Header(default=None),
    x_client_id: str | None = Header(default=None),
) -> RegressionExplainResponse:
    if not _SQL_SEMAPHORE.acquire(timeout=2.0):
        raise HTTPException(status_code=429, detail="AI analyst queue busy; please retry shortly.")
    try:
        return regional_ai_service.explain_regression(req=req, byok_key=x_openrouter_key, client_id=x_client_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    finally:
        _SQL_SEMAPHORE.release()
