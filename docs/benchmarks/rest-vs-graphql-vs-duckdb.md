# DataAtlas Load Benchmark: REST vs GraphQL `@BatchMapping` vs PostGIS vs DuckDB

Executed locally against the full containerized Docker Compose stack (`frontend` Nginx -> `backend-java` Spring Boot 3.5 / Java 21 -> `postgis` 16-3.5 / `redis` 7 / `engine-python` FastAPI + Polars + DuckDB) using [`tests/k6/rest-vs-graphql-vs-duckdb.js`](../../tests/k6/rest-vs-graphql-vs-duckdb.js).

## Scenario & Configuration

- **Tool:** `grafana/k6:latest`
- **Concurrency:** `8` Virtual Users (`vus`), `15s` sustained run (`344` complete iterations, `1047` HTTP requests, `68.26 req/s`)
- **Workloads per iteration:**
  1. `GET /api/v1/indicators?scope=spain_ccaa&indicator=avg_annual_salary_eur` (Java Gateway -> FastAPI/Polars REST summary)
  2. `POST /graphql` (`regions(scope: "spain_ccaa")` with `@BatchMapping` nested `latestMetrics`)
  3. `GET /api/v1/geo/lookup?lat=40.42&lon=-3.70` (PostGIS `ST_Contains` spatial point-in-polygon lookup)
  4. `POST /api/v1/query/sql` (`__VU === 1 && __ITER < 15`, respecting the 25 req/min compute rate-limit bucket, executing `sqlglot` AST + DuckDB sandbox query)

## Measured Results

| Metric | Avg | Median (p50) | p90 | p95 | Max | Status |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **PostGIS `ST_Contains` (`/api/v1/geo/lookup`)** | `6.19 ms` | `4.97 ms` | `9.19 ms` | `12.16 ms` | `41.09 ms` | `200 OK` |
| **REST Indicators (`/api/v1/indicators`)** | `16.58 ms` | `9.71 ms` | `21.40 ms` | `26.22 ms` | `229.31 ms` | `200 OK` |
| **GraphQL `regions` + `@BatchMapping` (`/graphql`)** | `30.52 ms` | `21.84 ms` | `40.38 ms` | `55.32 ms` | `285.98 ms` | `200 OK` |
| **DuckDB SQL Sandbox (`/api/v1/query/sql`)** | `38.08 ms` | `22.81 ms` | `28.98 ms` | `96.94 ms` | `252.69 ms` | `200 OK` |
| **Overall HTTP Duration** | **`18.05 ms`** | **`10.79 ms`** | **`29.29 ms`** | **`37.36 ms`** | **`285.97 ms`** | **PASS (`< 250ms`)** |

- **Checks Succeeded:** `100.00%` (`1047 / 1047`)
- **Failed Requests:** `0.00%` (`0 / 1047`, threshold `< 2%`)
- **Network Throughput:** `4.1 MB` received (`264 kB/s`), `208 kB` sent (`14 kB/s`)

## Engineering Takeaways Observed During Testing

1. **GraphQL Rate-Limit Classification:** An initial `k6` run surfaced `429 RATE_LIMIT_EXCEEDED` on anonymous `POST /graphql` queries because `RateLimitFilter` mapped every `POST` to the strict `45 req/min` write bucket. Classifying unauthenticated `/graphql` calls into the `read` bucket (while GraphQL mutations stay guarded by `@PreAuthorize("isAuthenticated()")`) brought error rate from `26.53%` down to `0.00%`.
2. **Coherent Indicator Cache + DuckDB Concurrency:** Pre-materialized Apache Arrow tables + `_DUCKDB_LOCK` isolation in Python combined with coherent summary caching cut GraphQL `@BatchMapping` `p95` from `452.79 ms` down to `55.32 ms` and overall `p95` from `192.44 ms` to `37.36 ms`.
3. **Reproduce Locally:**
   ```bash
   docker compose up -d --wait
   docker run --rm -i --add-host=host.docker.internal:host-gateway \
     -v "$(pwd)/tests/k6:/scripts:ro" grafana/k6 run /scripts/rest-vs-graphql-vs-duckdb.js
   ```
