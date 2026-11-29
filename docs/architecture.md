# DataAtlas — Architecture & ADRs

```mermaid
flowchart LR
    UI["Angular 21 Studio\nMapLibre GL · ECharts · Signals · Apollo"]
    GW["Spring Boot 3.5 Gateway (Java 21)\nREST · GraphQL + BatchMapping · Demo JWT · RateLimit"]
    PY["FastAPI Data Engine (Python 3.12)\nDuckDB · Polars · sqlglot · OpenPyXL · OpenRouter :free"]
    PG[("PostGIS 16-3.5 (ARM64/AMD64)\nRegions Geometries · Saved Reports · Sync Runs")]
    RD[("Redis 7\nRate Limits · GeoJSON/Query Cache · Copilot Quota")]
    LGTM["Grafana OTel LGTM\nPrometheus · Loki · Tempo"]

    UI <-->|"REST / GraphQL"| GW
    GW <-->|"HTTP + Circuit Breaker"| PY
    GW <-->|"JDBC + Spatial ST_Contains"| PG
    GW <--> RD
    PY <-->|"Parquet Lake"| PY
    PY <--> RD
    GW -.->|"OTLP /metrics"| LGTM
    PY -.->|"OTLP /metrics"| LGTM
```

## Key Architectural Decision Records (ADRs)

### ADR-001: Multi-Arch PostGIS (`imresamu/postgis:16-3.5-alpine`) + Local Parquet Lake
- **Context:** We need authentic PostGIS spatial capabilities (`GEOMETRY(MultiPolygon, 4326)`, `GIST` index, `ST_Contains`, `ST_Area`) AND fast columnar analytical aggregations without forcing QEMU emulation on ARM64 free-tier servers (e.g. Oracle Always Free A1.Flex).
- **Decision:** Run `imresamu/postgis:16-3.5-alpine` (`linux/amd64` + `linux/arm64`) for geometries, saved reports, and audit lineage, paired with Polars/DuckDB over local Parquet snapshots (`spain_ccaa_metrics.parquet`, `europe_macro_metrics.parquet`) for sub-millisecond analytical scans and guaranteed offline resilience.

### ADR-002: Dual-Layer SQL Sandbox (`sqlglot` AST + Locked DuckDB)
- **Context:** DuckDB's `read_only=True` flag does not disable filesystem table functions (`read_text`, `read_parquet`, `glob`) or runtime `SET enable_external_access = true`.
- **Decision:** Parse every SQL query through `sqlglot` AST allowlisting only `SELECT` over curated views (`spain_ccaa_metrics`, `europe_macro_metrics`, `dataset_catalog`), rejecting table functions, system tables, multi-statements, and setting `SET enable_external_access = false; SET lock_configuration = true;` in DuckDB before executing any user/LLM query.

### ADR-003: Self-Contained Dark Vector Choropleth via GISCO GeoJSON in MapLibre
- **Context:** Relying on third-party raster tile APIs introduces API-key leakage risk, rate limits, and third-party CSP exceptions.
- **Decision:** Render European Commission GISCO NUTS-2/NUTS-0 GeoJSON polygons directly in **MapLibre GL JS** using a local dark vector background style—zero external map keys required, crisp dark theme alignment, and instant offline/E2E rendering.
