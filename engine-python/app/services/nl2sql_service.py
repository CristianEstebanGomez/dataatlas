from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
from datetime import UTC, datetime
from typing import Any

import httpx

from app.config import Settings
from app.models import (
    ChartSuggestion,
    CopilotAskRequest,
    CopilotAskResponse,
    CopilotStatusResponse,
    ScopeType,
)
from app.services.data_store import DataStoreService
from app.services.regions import strip_accents
from app.services.sql_sandbox import SqlValidationError, execute_sandboxed_duckdb

logger = logging.getLogger(__name__)

FREE_MODEL_PRESETS: list[str] = [
    "openrouter/free",
    "meta-llama/llama-3.3-70b-instruct:free",
    "deepseek/deepseek-r1-0528:free",
    "google/gemma-3-27b-it:free",
    "qwen/qwen3-coder:free",
]

PRIVACY_NOTICE = (
    "Free-tier LLM providers may log prompts for evaluation. Only public statistical table schemas "
    "and aggregate query results are ever sent—never private user data or local credentials."
)

ALLOWED_SCHEMA_DOC: dict[str, list[str]] = {
    "spain_ccaa_metrics": [
        "region_code",
        "region_name",
        "year",
        "avg_annual_salary_eur",
        "house_price_index",
        "unemployment_rate_pct",
        "gdp_per_capita_eur",
        "cpi_index",
        "population",
        "housing_effort_ratio",
    ],
    "europe_macro_metrics": [
        "region_code",
        "region_name",
        "year",
        "unemployment_rate_pct",
        "house_price_index",
        "gdp_per_capita_eur",
        "gdp_per_capita_usd",
    ],
    "dataset_catalog": ["dataset_id", "title", "scope", "publisher", "row_count", "min_year", "max_year"],
}


def _atlas_selection(question: str, scope: ScopeType) -> tuple[str, str] | None:
    match = re.fullmatch(r"Atlas ([a-z_]+) (201[89]|202[0-6]) ([A-Z0-9]{2,4})(?: ([A-Z0-9]{2,4}))?", question)
    table = "europe_macro_metrics" if scope == "europe" else "spain_ccaa_metrics"
    if not match or match[1] not in ALLOWED_SCHEMA_DOC[table][3:]:
        return None
    metric, year, first, second = match.groups()
    codes = ", ".join(f"'{code}'" for code in (first, second) if code)
    sql = (
        f"SELECT region_code, region_name, year, {metric} FROM {table} "
        f"WHERE year = {int(year)} AND region_code IN ({codes}) AND {metric} IS NOT NULL LIMIT 2"
    )
    return sql, metric


def translate_question_to_sql(question: str, scope: ScopeType) -> tuple[str, ChartSuggestion, str, str]:
    """Deterministic zero-key bilingual (ES/EN) NL-to-SQL translator over approved DuckDB views."""
    q = strip_accents(question)
    year_match = re.search(r"\b(201[89]|202[0-6])\b", q)

    selection = _atlas_selection(question, scope)
    if selection:
        return selection[0], "bar", "region_name", selection[1]

    use_eu = scope == "europe" or any(
        k in q
        for k in ("europa", "europe", "eu", "alemania", "francia", "portugal", "italia", "usd", "pais", "country")
    )
    ascending = any(k in q for k in ("menor", "bajo", "barat", "lowest", "cheapest", "min ", "bottom"))

    if use_eu:
        default_year = int(year_match.group(1)) if year_match else 2024
        if any(k in q for k in ("vivienda", "house", "housing", "inmob")):
            metric = "house_price_index"
        elif any(k in q for k in ("paro", "desempleo", "unemployment")):
            metric = "unemployment_rate_pct"
            ascending = ascending or ("mejor" in q or "best" in q)
        elif "usd" in q or "dolar" in q or "world bank" in q:
            metric = "gdp_per_capita_usd"
        else:
            metric = "gdp_per_capita_eur"

        if any(k in q for k in ("evoluc", "trend", "historico", "history", "años", "years")):
            sql = (
                f"SELECT region_name, year, {metric}, gdp_per_capita_eur, unemployment_rate_pct "
                "FROM europe_macro_metrics "
                f"WHERE region_code IN ('ES', 'DE', 'FR', 'IT', 'PT') AND {metric} IS NOT NULL "
                "ORDER BY year ASC, region_name ASC LIMIT 120"
            )
            return sql, "line", "year", metric

        direction = "ASC" if ascending else "DESC"
        sql = (
            f"SELECT region_code, region_name, year, {metric}, unemployment_rate_pct, house_price_index "
            "FROM europe_macro_metrics "
            f"WHERE year = {default_year} AND {metric} IS NOT NULL "
            f"ORDER BY {metric} {direction} LIMIT 20"
        )
        return sql, "bar", "region_name", metric

    # Spain CCAA deterministic query generation
    if any(k in q for k in ("evoluc", "trend", "historico", "history", "2018")):
        is_housing = any(k in q for k in ("viviend", "casa", "ipv", "house"))
        metric = "house_price_index" if is_housing else "avg_annual_salary_eur"
        if any(k in q for k in ("paro", "desemp", "unemp")):
            metric = "unemployment_rate_pct"
        sql = (
            f"SELECT region_name, year, {metric} "
            "FROM spain_ccaa_metrics "
            f"WHERE region_code IN ('ES30', 'ES51', 'ES21', 'ES61', 'ES00') AND {metric} IS NOT NULL "
            "ORDER BY year ASC, region_name ASC LIMIT 120"
        )
        return sql, "line", "year", metric

    if any(k in q for k in ("correl", "relacion", "vs", "frente", "scatter", "esfuerz", "afford")):
        yr = int(year_match.group(1)) if year_match else 2024
        sql = (
            "SELECT region_code, region_name, year, avg_annual_salary_eur, house_price_index, "
            "unemployment_rate_pct, housing_effort_ratio "
            "FROM spain_ccaa_metrics "
            f"WHERE year = {yr} AND region_code <> 'ES00' AND avg_annual_salary_eur IS NOT NULL "
            "ORDER BY housing_effort_ratio DESC LIMIT 25"
        )
        return sql, "scatter", "avg_annual_salary_eur", "house_price_index"

    if any(k in q for k in ("vivienda", "house", "ipv", "alquiler", "inmobili")):
        yr = int(year_match.group(1)) if year_match else 2025
        metric = "house_price_index"
    elif any(k in q for k in ("paro", "desempleo", "empleo", "unemployment")):
        yr = int(year_match.group(1)) if year_match else 2025
        metric = "unemployment_rate_pct"
    elif any(k in q for k in ("pib", "gdp", "riqueza")):
        yr = int(year_match.group(1)) if year_match else 2024
        metric = "gdp_per_capita_eur"
    elif any(k in q for k in ("ipc", "inflacion", "precios", "cpi")):
        yr = int(year_match.group(1)) if year_match else 2025
        metric = "cpi_index"
    elif any(k in q for k in ("poblac", "habitant", "population")):
        yr = int(year_match.group(1)) if year_match else 2024
        metric = "population"
    else:
        yr = int(year_match.group(1)) if year_match else 2024
        metric = "avg_annual_salary_eur"

    direction = "ASC" if ascending else "DESC"
    cols = ["region_code", "region_name", "year", metric]
    for extra in ("avg_annual_salary_eur", "unemployment_rate_pct"):
        if extra not in cols:
            cols.append(extra)
    sql = (
        f"SELECT {', '.join(cols)} "
        "FROM spain_ccaa_metrics "
        f"WHERE year = {yr} AND region_code <> 'ES00' AND {metric} IS NOT NULL "
        f"ORDER BY {metric} {direction} LIMIT 20"
    )
    return sql, "bar", "region_name", metric


class Nl2SqlService:
    """Natural Language to Sandboxed DuckDB SQL analyst (OpenRouter :free / BYOK + deterministic fallback)."""

    def __init__(
        self,
        settings: Settings,
        store: DataStoreService,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self.settings = settings
        self.store = store
        self._transport = transport
        self._lock = threading.Lock()
        self._mem_cache: dict[str, dict[str, Any]] = {}
        self._mem_quota: dict[str, int] = {}

    def get_status(self, client_id: str | None = None) -> CopilotStatusResponse:
        remaining = self._peek_remaining(client_id or "anonymous")
        return CopilotStatusResponse(
            openrouter_server_configured=bool(self.settings.openrouter_api_key.strip()),
            default_model="openrouter/free",
            free_only_guard_enabled=not self.settings.copilot_allow_paid_server_models,
            demo_daily_limit=self.settings.copilot_demo_daily_limit,
            demo_remaining_today=remaining,
            free_model_presets=FREE_MODEL_PRESETS,
            allowed_tables=ALLOWED_SCHEMA_DOC,
            privacy_notice=PRIVACY_NOTICE,
        )

    def ask(
        self,
        req: CopilotAskRequest,
        byok_key: str | None = None,
        client_id: str | None = None,
    ) -> CopilotAskResponse:
        clean_byok = (byok_key or "").strip()
        server_key = self.settings.openrouter_api_key.strip()
        has_byok = bool(clean_byok)
        has_server = bool(server_key)
        resolved_model = self._resolve_model(req.model, has_byok=has_byok)

        cache_key = self._cache_key(req, resolved_model, has_server)
        if not has_byok:
            cached = self._get_cached(cache_key)
            if cached is not None:
                cached["cached"] = True
                cached["demo_quota_remaining"] = self._peek_remaining(client_id or "anonymous")
                return CopilotAskResponse(**cached)

        det_sql, det_chart, det_x, det_y = translate_question_to_sql(req.question, req.scope)

        if has_byok:
            result = self._ask_openrouter(
                req=req,
                api_key=clean_byok,
                model=resolved_model,
                has_byok=True,
                quota_remaining=self.settings.copilot_demo_daily_limit,
                fallback_sql=det_sql,
                fallback_chart=det_chart,
                fallback_x=det_x,
                fallback_y=det_y,
            )
            return result

        if has_server:
            allowed, remaining = self._consume_quota(client_id or "anonymous")
            if not allowed:
                return self._execute_deterministic(
                    req=req,
                    sql=det_sql,
                    chart=det_chart,
                    x_field=det_x,
                    y_field=det_y,
                    quota_remaining=0,
                    fallback_reason=(
                        "Se ha alcanzado la cuota diaria de IA de DataAtlas. Se ha ejecutado una consulta local."
                    ),
                )
            res = self._ask_openrouter(
                req=req,
                api_key=server_key,
                model=resolved_model,
                has_byok=False,
                quota_remaining=remaining,
                fallback_sql=det_sql,
                fallback_chart=det_chart,
                fallback_x=det_x,
                fallback_y=det_y,
            )
            self._set_cached(cache_key, res.model_dump())
            return res

        det_res = self._execute_deterministic(
            req=req,
            sql=det_sql,
            chart=det_chart,
            x_field=det_x,
            y_field=det_y,
            quota_remaining=self._peek_remaining(client_id or "anonymous"),
            fallback_reason=None,
        )
        self._set_cached(cache_key, det_res.model_dump())
        return det_res

    def _ask_openrouter(
        self,
        req: CopilotAskRequest,
        api_key: str,
        model: str,
        has_byok: bool,
        quota_remaining: int,
        fallback_sql: str,
        fallback_chart: ChartSuggestion,
        fallback_x: str,
        fallback_y: str,
    ) -> CopilotAskResponse:
        system_prompt = (
            "You are DataAtlas SQL Analyst. Generate a single DuckDB SELECT query ONLY using approved tables:\n"
            f"{json.dumps(ALLOWED_SCHEMA_DOC)}\n"
            "Do NOT use file functions (read_csv, read_parquet, glob) or non-SELECT statements. "
            "Respond ONLY with valid JSON containing keys: sql, answer, "
            "chart_suggestion ('bar'|'line'|'scatter'|'table'), x_field, y_field."
        )
        selection = _atlas_selection(req.question, req.scope)
        verified = None
        user_prompt = f"Scope={req.scope}. Question: {req.question}"
        if selection:
            verified = execute_sandboxed_duckdb(selection[0], self.store.get_sql_tables())
            definition = self.store.get_indicator_def(req.scope, selection[1])
            system_prompt = (
                'Responde solo con un objeto JSON con la propiedad "answer". '
                "Describe en español en dos frases los datos observados del indicador y año indicados. "
                "Compara los territorios si hay dos. No inventes causas, porcentajes ni datos externos. "
                "No generes SQL. El índice IPV/salario no representa el porcentaje del salario dedicado a vivienda."
            )
            user_prompt = json.dumps(
                {"indicator": definition.label, "unit": definition.unit, "observations": verified[2]},
                ensure_ascii=False,
            )
        payload = {
            "model": model,
            "temperature": 0.1,
            "max_tokens": 500,
            "response_format": {"type": "json_object"},
            "reasoning": {"enabled": False},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": self.settings.openrouter_site_url,
            "X-Title": self.settings.openrouter_app_name,
        }
        try:
            client_kwargs: dict[str, Any] = {"timeout": httpx.Timeout(22.0, connect=6.0)}
            if self._transport is not None:
                client_kwargs["transport"] = self._transport
            with httpx.Client(**client_kwargs) as client:
                resp = client.post("https://openrouter.ai/api/v1/chat/completions", json=payload, headers=headers)
                if resp.status_code >= 400:
                    return self._execute_deterministic(
                        req=req,
                        sql=fallback_sql,
                        chart=fallback_chart,
                        x_field=fallback_x,
                        y_field=fallback_y,
                        quota_remaining=quota_remaining,
                        fallback_reason=(
                            "El proveedor de IA ha alcanzado su límite de uso. Se ha ejecutado una consulta local."
                            if resp.status_code in (402, 429)
                            else "La IA no está disponible temporalmente. Se ha ejecutado una consulta local."
                        ),
                    )
                raw_text = str(resp.json()["choices"][0]["message"]["content"])
                parsed = _extract_json(raw_text)
                if verified is not None:
                    if not isinstance(parsed.get("answer"), str) or not parsed["answer"].strip():
                        raise ValueError("Missing explanation")
                    safe_sql, cols, rows, elapsed_ms = verified
                else:
                    proposed_sql = str(parsed.get("sql") or fallback_sql)
                    tables = self.store.get_sql_tables()
                    safe_sql, cols, rows, elapsed_ms = execute_sandboxed_duckdb(proposed_sql, tables)
                chart = parsed.get("chart_suggestion", fallback_chart)
                if chart not in {"bar", "line", "scatter", "table"}:
                    chart = fallback_chart
                return CopilotAskResponse(
                    scope=req.scope,
                    provider_mode="openrouter-byok" if has_byok else "openrouter-server",
                    model=str(resp.json().get("model") or model),
                    cached=False,
                    demo_quota_remaining=None if has_byok else quota_remaining,
                    answer=str(parsed.get("answer") or _summarize_rows(rows, safe_sql)),
                    generated_sql=safe_sql,
                    columns=cols,
                    rows=rows,
                    row_count=len(rows),
                    execution_ms=elapsed_ms,
                    chart_suggestion=chart,
                    x_field=parsed.get("x_field") or (cols[0] if cols else None),
                    y_field=parsed.get("y_field") or (cols[-1] if cols else None),
                )
        except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError, SqlValidationError):
            return self._execute_deterministic(
                req=req,
                sql=fallback_sql,
                chart=fallback_chart,
                x_field=fallback_x,
                y_field=fallback_y,
                quota_remaining=quota_remaining,
                fallback_reason="OpenRouter did not return valid query instructions. Local data was used.",
            )

    def _execute_deterministic(
        self,
        req: CopilotAskRequest,
        sql: str,
        chart: ChartSuggestion,
        x_field: str,
        y_field: str,
        quota_remaining: int,
        fallback_reason: str | None,
    ) -> CopilotAskResponse:
        tables = self.store.get_sql_tables()
        safe_sql, cols, rows, elapsed_ms = execute_sandboxed_duckdb(sql, tables)
        return CopilotAskResponse(
            scope=req.scope,
            provider_mode="deterministic-nl2sql",
            model="nl2sql-duckdb-v1",
            cached=False,
            demo_quota_remaining=quota_remaining,
            answer=_summarize_rows(rows, safe_sql),
            generated_sql=safe_sql,
            columns=cols,
            rows=rows,
            row_count=len(rows),
            execution_ms=elapsed_ms,
            chart_suggestion=chart,
            x_field=x_field if x_field in cols else (cols[0] if cols else None),
            y_field=y_field if y_field in cols else (cols[-1] if cols else None),
            fallback_reason=fallback_reason,
        )

    def _resolve_model(self, requested: str | None, has_byok: bool) -> str:
        cand = (requested or "").strip()
        free_ok = has_byok or self.settings.copilot_allow_paid_server_models
        if cand and (free_ok or cand.endswith(":free") or cand == "openrouter/free"):
            return cand
        default_m = self.settings.openrouter_model.strip() or "openrouter/free"
        if free_ok or default_m.endswith(":free") or default_m == "openrouter/free":
            return default_m
        return "openrouter/free"

    def _cache_key(self, req: CopilotAskRequest, model: str, has_server: bool) -> str:
        raw = f"{req.scope}|{req.question.strip().lower()}|{model}|{has_server}".encode()
        digest = hashlib.sha256(raw).hexdigest()[:24]
        return f"da:nl2sql:v1:{digest}"

    def _get_cached(self, key: str) -> dict[str, Any] | None:
        if self.store._redis is not None:
            try:
                raw = self.store._redis.get(key)
                if raw:
                    return json.loads(raw)  # type: ignore[no-any-return]
            except Exception:
                pass
        with self._lock:
            val = self._mem_cache.get(key)
            return dict(val) if val else None

    def _set_cached(self, key: str, value: dict[str, Any]) -> None:
        if self.store._redis is not None:
            try:
                self.store._redis.setex(key, 600, json.dumps(value))
                return
            except Exception:
                pass
        with self._lock:
            self._mem_cache[key] = dict(value)

    def _quota_key(self, client_id: str) -> str:
        today = datetime.now(UTC).strftime("%Y-%m-%d")
        safe = re.sub(r"[^a-zA-Z0-9_.-]", "_", client_id)[:40]
        return f"da:nl2sql:quota:{today}:{safe}"

    def _peek_remaining(self, client_id: str) -> int:
        key = self._quota_key(client_id)
        if self.store._redis is not None:
            try:
                used = int(self.store._redis.get(key) or 0)
                return max(0, self.settings.copilot_demo_daily_limit - used)
            except Exception:
                pass
        with self._lock:
            return max(0, self.settings.copilot_demo_daily_limit - self._mem_quota.get(key, 0))

    def _consume_quota(self, client_id: str) -> tuple[bool, int]:
        key = self._quota_key(client_id)
        limit = self.settings.copilot_demo_daily_limit
        if self.store._redis is not None:
            try:
                used = int(self.store._redis.incr(key))
                if used == 1:
                    self.store._redis.expire(key, 86400)
                if used > limit:
                    return False, 0
                return True, max(0, limit - used)
            except Exception:
                pass
        with self._lock:
            used = self._mem_quota.get(key, 0) + 1
            self._mem_quota[key] = used
            if used > limit:
                return False, 0
            return True, max(0, limit - used)


def _extract_json(raw: str) -> dict[str, Any]:
    cleaned = raw.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.DOTALL).strip()
    return json.loads(cleaned)  # type: ignore[no-any-return]


def _summarize_rows(rows: list[dict[str, Any]], sql: str) -> str:
    if not rows:
        return "Query executed safely in sandboxed DuckDB, returning 0 matching records."
    top = rows[0]
    preview = ", ".join(f"{k}={v}" for k, v in list(top.items())[:4])
    return f"DuckDB executed validated read-only SQL and returned {len(rows)} row(s). Top record: {preview}."
