# Security & Reliability Policy — DataAtlas

DataAtlas is hardened for unattended public showcase execution:

1. **Zero-Trust DuckDB SQL Sandbox (`sqlglot` + locked runtime):**
   - `POST /engine/query/sql` and `POST /engine/agent/ask` validate generated SQL through `sqlglot` AST inspection: single `SELECT` statement only, strictly allowlisted curated relations (`spain_ccaa_metrics`, `europe_macro_metrics`, `dataset_catalog`), explicit rejection of file/system/network table functions (`read_*`, `glob`, `http_*`, `duckdb_*`, `pragma_*`), and automatic `LIMIT <= 200` cap.
   - DuckDB runs in-memory with `enable_external_access = false`, `lock_configuration = true`, `memory_limit = '256MB'`, `threads = 2`, and semaphore concurrency caps (`_SQL_SEMAPHORE`).

2. **SSRF-Pinned Dataset Ingestion:**
   - Live ingestion (`POST /engine/ingest/sync`) accepts only named dataset selectors (`all`, `ine`, `eurostat`, `worldbank`) mapped to hardcoded HTTPS government/EU endpoints—zero user-supplied URLs or arbitrary redirects to internal hosts.

3. **Spreadsheet Formula Injection Protection (CWE-1236):**
   - Both `.csv` and `.xlsx` exports sanitize string values beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` by escaping/prefixing before serialization.

4. **Multi-Layer Abuse & Overload Protection:**
   - Edge Nginx rate limiting (`cp_compute` on SQL/NL2SQL/Export/Sync + `cp_api` on reads), strict CSP (`default-src 'self'`), and container `no-new-privileges:true` / `mem_limit` / `pids_limit`.
   - Spring Boot Redis-backed sliding-window `RateLimitFilter` returning `429 Too Many Requests` + `Retry-After`.
   - OpenRouter `:free`-only guardrail with server daily demo quota + in-memory-only BYOK (`X-OpenRouter-Key`, `Cache-Control: no-store`, never logged or persisted).
