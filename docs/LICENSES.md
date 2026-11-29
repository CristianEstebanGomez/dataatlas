# Open Source Licenses & Data Attribution — DataAtlas

All original source code authored in this repository is released under the **MIT License**.

## Software Dependencies & Licenses

| Component | Stack | License | Role in DataAtlas |
| --- | --- | --- | --- |
| Angular 21 & Angular CDK | Frontend | MIT | SPA framework, Signals UI architecture |
| MapLibre GL JS | Frontend | BSD-3-Clause | WebGL vector choropleth map rendering |
| Apache ECharts | Frontend | Apache-2.0 | Multi-series charts, scatter & heatmap visualization |
| Apollo Angular | Frontend | MIT | GraphQL client with normalized cache |
| Tailwind CSS | Frontend | MIT | Utility styling and responsive layout |
| Spring Boot / Security / GraphQL / Flyway | Backend Java | Apache-2.0 | REST/GraphQL API gateway, Demo JWT, migrations |
| Resilience4j | Backend Java | Apache-2.0 | Circuit breaker guarding Python analytical engine |
| PostGIS Container (`imresamu/postgis:16-3.5-alpine`) | Infrastructure | PostgreSQL + GPL-2.0 (external DB container) | Spatial storage (`ST_Contains`, `ST_Area`) over JDBC |
| FastAPI / Pydantic / Uvicorn | Engine Python | MIT / BSD-3 | Analytical & ingestion microservice |
| DuckDB | Engine Python | MIT | Embedded vectorized SQL engine over Parquet |
| Polars | Engine Python | MIT | Zero-copy DataFrame ingestion & benchmark baseline |
| sqlglot | Engine Python | MIT | Strict SQL AST parsing & sandbox validation |
| OpenPyXL | Engine Python | MIT | Formatted `.xlsx` Excel workbook export |
| PyArrow | Engine Python | Apache-2.0 | Parquet columnar persistence |
| httpx | Engine Python | BSD-3-Clause | Async/sync HTTP client for INE, Eurostat, World Bank & OpenRouter |
| grafana/docker-otel-lgtm | Observability | Apache-2.0 | OpenTelemetry metrics, logs, traces & Grafana dashboards |

## Public Open Data Attribution

- **INE (Instituto Nacional de Estadística, España)** — Operations `IPV (80271)`, `EAES (28191)`, `EPA (14506)`, `IPC (76136)` via `servicios.ine.es/wstempus/js/ES/`. Public reuse with attribution (`© INE`).
- **Eurostat (European Commission)** — Datasets `lfst_r_lfu3rt`, `nama_10r_2gdp`, `demo_r_pjangrp3`, `une_rt_a`, `prc_hpi_a` via Dissemination JSON-stat API v1.0.
- **GISCO Administrative Units (Eurostat / © EuroGeographics)** — Vector boundaries `NUTS_RG_20M_2021_4326_LEVL_2.geojson` and `LEVL_0.geojson` under Eurostat GISCO reuse terms.
- **World Bank Open Data** — Indicator `NY.GDP.PCAP.CD` under CC-BY-4.0.
