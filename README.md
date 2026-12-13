# DataAtlas — Public Data, Spatial Intelligence & DuckDB Studio

**[Open the live app ↗](https://dataatlas.34-175-61-238.sslip.io/atlas)**

Open the app and try its AI assistant without an account. [Reviewer sign-in](https://dataatlas.34-175-61-238.sslip.io/_preview/login) is available for restricted features.

Compare wages, employment and housing prices across Spanish regions and European countries using public statistics.

## What to try

Select Madrid on the map and choose Cataluña in **Comparar con**. The atlas shows the signed difference and both time series. Change the year, export CSV or Excel, or ask a question about the current selection. The source page links to the original tables and shows the date of the bundled data.

### Reading the numbers

- The atlas ships with historical snapshots. Coverage changes with the measure and year. Missing observations stay blank. The 2024 salary series covers 17 of 19 territories, excluding Ceuta and Melilla. Treat current-year aggregates as provisional.
- Spain uses its national observation when available. The European reference is the simple mean of reporting countries in this sample (up to 16), not an official EU aggregate.
- The relative housing index is the house price index divided by annual pay and multiplied by 10,000. It does not measure rent or mortgage payments as a share of income.
- The chart requests all annual series once with `regions=ALL`. Switching territory or comparison partner reuses the loaded series. The optional geographic point lookup still runs on a map click.
- For map questions DuckDB selects the requested observations before the model explains them. The assistant checks query rows against the selected year, territory and indicator before showing an answer. When the AI quota is unavailable, the local DuckDB query is labelled separately. Check the underlying figures before relying on model-generated explanations.

## How it works

**Angular and MapLibre** draw the map and link a region selection to the **ECharts** time series. **Spring Boot** serves the public API and uses **PostGIS** for point-in-region queries. **FastAPI, DuckDB and Polars** query the public datasets in Parquet. The question-to-SQL assistant runs queries through a read-only SQL validator.

[Run locally](#quickstart-docker-compose) · [Production deployment](docs/release.md)

---

## Architecture

```mermaid
flowchart LR
    UI["Angular 21 Studio\nMapLibre GL Choropleth · ECharts · Apollo"]
    GW["Spring Boot 4.1 Gateway (Java 21)\nREST · GraphQL @BatchMapping · Demo JWT · RateLimit"]
    PY["FastAPI Engine (Python 3.12)\nDuckDB · Polars · sqlglot AST · OpenPyXL · OpenRouter :free"]
    PG[("PostGIS 16-3.5 (ARM64/AMD64)\nST_Contains Spatial · Saved Reports · Ingestion Audit")]
    RD[("Redis 7\nRate Limiting · Query Cache · Daily Quotas")]

    UI <-->|"REST / GraphQL"| GW
    GW <-->|"HTTP + Resilience4j"| PY
    GW <-->|"JDBC + Spatial GIST"| PG
    GW <--> RD
    PY <--> RD
```

See [Functional Spec](docs/SPEC.md), [Architecture & ADRs](docs/architecture.md), [Security Policy](SECURITY.md), [Zero-Cost Deploy Guide](docs/deploy-free.md), and [Open Source Licenses](docs/LICENSES.md).

---

## Key Capabilities

- **Interactive Vector Choropleth Atlas (`/atlas`)**: MapLibre GL JS rendering EC GISCO NUTS-2 (`19` Spanish territories) and NUTS-0 (`16` European countries) over official salaries (`INE EAES`), housing prices (`INE IPV` / `Eurostat prc_hpi_a`), unemployment (`INE EPA` / `Eurostat une_rt_a`), GDP per capita (`Eurostat` / `World Bank`), CPI, population, and computed **relative housing index**.
- **PostGIS Spatial Queries (`/api/v1/geo/lookup`)**: Coordinate clicks trigger real **PostGIS `ST_Contains(geom_postgis, ST_SetSRID(ST_Point(lon, lat), 4326))`** + `ST_Area` queries backed by GIST spatial indexes.
- **Dynamic Correlation & Chart Builder (`/builder`)**: Interactive scatter/bar analysis with computed **Pearson `r`**, regression slope, regional quadrants, and Demo JWT PostgreSQL report persistence.
- **AI NL→SQL & Zero-Trust DuckDB Studio (`/sql-copilot`)**: Bilingual ES/EN translator (`OpenRouter :free` / BYOK + deterministic fallback) feeding **dual-layer sandboxed DuckDB**:
  - `sqlglot` AST allowlisting (single `SELECT` over curated views, zero file/HTTP table functions, `LIMIT <= 200`).
  - Locked DuckDB (`enable_external_access = false`, `lock_configuration = true`, `256MB` cap, `3s` timeout).
- **CSV / JSON / Excel `.xlsx` Exports**: Real `openpyxl` workbook generation with **CWE-1236** spreadsheet formula injection escaping.
- **Engine & Protocol Benchmarks (`/datasets`)**: Reproducible **DuckDB vs Polars** Parquet micro-benchmarks + `k6` REST vs GraphQL vs PostGIS load testing in [`docs/benchmarks/rest-vs-graphql-vs-duckdb.md`](docs/benchmarks/rest-vs-graphql-vs-duckdb.md).

---

## Quickstart (Docker Compose)

```bash
cp .env.example .env
docker compose up --build -d
```

Optional OpenTelemetry LGTM stack (`Grafana` at `http://localhost:3000`):
```bash
docker compose --profile obs up -d
```

Zero-cost production overlay (Oracle Cloud Always Free ARM64 + Caddy HTTPS):
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up --build -d
```

Endpoints:
- **DataAtlas Studio:** `http://localhost:4200`
- **Spring Boot Swagger UI:** `http://localhost:8080/swagger-ui.html`
- **GraphiQL Explorer:** `http://localhost:8080/graphiql`
- **FastAPI Docs:** `http://localhost:8001/docs`

---

## Verified Screenshots

- Spatial Atlas & MapLibre: [`docs/screenshots/atlas.png`](docs/screenshots/atlas.png)
- Correlation Builder & Saved Reports: [`docs/screenshots/builder.png`](docs/screenshots/builder.png)
- NL→SQL Studio & Injection Guard: [`docs/screenshots/copilot.png`](docs/screenshots/copilot.png)
- Mobile Responsive (390px): [`docs/screenshots/mobile.png`](docs/screenshots/mobile.png)

## License

Original source code is licensed under the **MIT License**. See [docs/LICENSES.md](docs/LICENSES.md) for software and open-data attribution (`INE España`, `Eurostat`, `GISCO`, `World Bank`).
