# DataAtlas — Functional & Technical Specification

## 1. Purpose
DataAtlas is a public data & geospatial intelligence studio built around official European and Spanish open datasets (**INE Spain**, **Eurostat**, **World Bank**, and **EC GISCO borders**). Visitors can inspect regional indicators across **19 Spanish Autonomous Communities (NUTS-2)** and **European countries (NUTS-0)**, correlate socio-economic variables, query curated Parquet views via a hardened **AI Natural-Language-to-SQL (DuckDB + sqlglot)** studio, benchmark DuckDB vs Polars and REST vs GraphQL, and export clean **CSV / JSON / Excel (.xlsx)** reports—while guaranteeing instant deterministic startup from local pre-ingested Parquet & GeoJSON snapshots.

## 2. Core User Flows
1. **Interactive Spatial Atlas (`/atlas`)**
   - Switch between `spain_ccaa` (19 Spanish CCAA `ES11..ES70` + `ES00`) and `europe` (EU/EEA countries).
   - Select any indicator (`avg_annual_salary_eur`, `house_price_index`, `unemployment_rate_pct`, `gdp_per_capita_eur`, `cpi_index`, `population`, `housing_effort_ratio`) and year (`2018–2025`).
   - Explore the **MapLibre GL JS** dark vector choropleth map, click regions to inspect spatial metrics & PostGIS `ST_Contains` lookup metadata, view regional ranking bars & historical trends in **ECharts**, and export `.csv` / `.json` / `.xlsx`.
2. **Chart Builder & Saved Reports (`/builder`)**
   - Plot any indicator pair (`X` vs `Y`) across regions with Pearson correlation `r`, regional quadrant tags, and time-series overlay.
   - Persist and manage custom reports in PostgreSQL/PostGIS using 1-Click Demo JWT authentication (`REST` + `GraphQL` mutations).
3. **AI NL→SQL & Safe DuckDB Sandbox (`/sql-copilot`)**
   - Ask analytical questions in Spanish or English via **OpenRouter `:free` / BYOK** or deterministic zero-key translator.
   - Inspect, tweak, and run `SELECT`-only SQL safely against curated Parquet views (`spain_ccaa_metrics`, `europe_macro_metrics`, `dataset_catalog`).
4. **Catalog, Sync & Performance Lab (`/datasets`)**
   - Inspect data lineage, run SSRF-pinned live synchronization (`INE` / `Eurostat` / `World Bank`), benchmark **DuckDB SQL vs Polars** execution timings, and link to Swagger UI, GraphiQL, and Grafana LGTM.

## 3. Non-Functional & Security Requirements
- **Strict SQL Sandbox:** All custom & AI-generated SQL passes `sqlglot` AST verification (`SELECT` only, approved table allowlist, no file/HTTP/pragma table functions, `LIMIT <= 200`), executes inside DuckDB with `enable_external_access = false`, `lock_configuration = true`, `memory_limit = '256MB'`, and bounded execution timeout.
- **CSV / Excel Formula Injection Protection (CWE-1236):** Prefix neutralization for string values starting with `=`, `+`, `-`, `@`, `\t`, `\r`.
- **SSRF Pinning:** Live upstream sync calls only hardcoded HTTPS official endpoints (`servicios.ine.es`, `ec.europa.eu`, `gisco-services.ec.europa.eu`, `api.worldbank.org`).
- **Overload Protection:** Edge Nginx `limit_req`, Spring Boot Redis sliding-window `RateLimitFilter` (`429 Retry-After`), Python concurrency semaphores on SQL/DuckDB/Sync, non-root containers, and strict `mem_limit`/`pids_limit`.
