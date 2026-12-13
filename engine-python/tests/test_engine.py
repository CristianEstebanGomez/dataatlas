from __future__ import annotations

import io
import json
import uuid

import httpx
import openpyxl
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import app
from app.models import CopilotAskRequest
from app.services.data_store import DataStoreService, sanitize_spreadsheet_cell
from app.services.nl2sql_service import Nl2SqlService, translate_question_to_sql

client = TestClient(app)


def test_health_catalog_indicators_compare_and_geojson() -> None:
    assert client.get("/health").status_code == 200
    assert client.get("/metrics").status_code == 200

    cat = client.get("/engine/catalog")
    assert cat.status_code == 200
    cat_body = cat.json()
    assert len(cat_body["datasets"]) == 2
    assert "spain_ccaa_metrics" in cat_body["tables"]

    ind = client.get("/engine/indicators", params={"scope": "spain_ccaa", "indicator": "avg_annual_salary_eur"})
    assert ind.status_code == 200
    ind_body = ind.json()
    assert ind_body["selected_year"] >= 2023
    assert len(ind_body["ranking"]) >= 17

    cmp_res = client.get(
        "/engine/compare",
        params={"scope": "spain_ccaa", "x_indicator": "avg_annual_salary_eur", "y_indicator": "house_price_index"},
    )
    assert cmp_res.status_code == 200
    cmp_body = cmp_res.json()
    assert len(cmp_body["points"]) >= 15
    assert cmp_body["pearson_r"] is not None

    geo = client.get("/engine/geojson", params={"scope": "spain_ccaa", "indicator": "unemployment_rate_pct"})
    assert geo.status_code == 200
    geo_body = geo.json()
    assert len(geo_body["geojson"]["features"]) == 19
    assert "intensity" in geo_body["geojson"]["features"][0]["properties"]

    bench = client.get("/engine/benchmark", params={"scope": "spain_ccaa", "iterations": 4})
    assert bench.status_code == 200
    bench_body = bench.json()
    assert bench_body["duckdb"]["rows_per_sec"] > 0
    assert bench_body["polars"]["rows_per_sec"] > 0


def test_sql_sandbox_blocks_injection_file_reads_and_mutations() -> None:
    ok_res = client.post(
        "/engine/query/sql",
        json={
            "sql": (
                "SELECT region_name, year, avg_annual_salary_eur "
                "FROM spain_ccaa_metrics WHERE year = 2023 ORDER BY avg_annual_salary_eur DESC LIMIT 5"
            )
        },
    )
    assert ok_res.status_code == 200
    assert ok_res.json()["row_count"] == 5

    malicious_queries = [
        "DROP TABLE spain_ccaa_metrics",
        "SELECT * FROM read_text('/etc/passwd')",
        "SELECT * FROM read_parquet('data/spain_ccaa_metrics.parquet')",
        "SELECT 1; SELECT * FROM spain_ccaa_metrics",
        "SET enable_external_access = true",
        "SELECT * FROM information_schema.tables",
        "SELECT * FROM secret_unknown_table",
        "COPY (SELECT 1) TO '/tmp/x.csv'",
    ]
    for bad_sql in malicious_queries:
        res = client.post("/engine/query/sql", json={"sql": bad_sql})
        assert res.status_code == 400, f"Expected 400 rejection for: {bad_sql}"


def test_csv_json_and_xlsx_exports_and_formula_sanitization() -> None:
    assert sanitize_spreadsheet_cell("=CMD|' /C calc'!A0") == "'=CMD|' /C calc'!A0"
    assert sanitize_spreadsheet_cell("+SUM(A1:A2)") == "'+SUM(A1:A2)"
    assert sanitize_spreadsheet_cell("Madrid") == "Madrid"

    csv_resp = client.get(
        "/engine/export",
        params={"format": "csv", "scope": "spain_ccaa", "indicator": "unemployment_rate_pct"},
    )
    assert csv_resp.status_code == 200
    assert "region_name" in csv_resp.text

    xlsx_resp = client.get(
        "/engine/export",
        params={"format": "xlsx", "scope": "europe", "indicator": "gdp_per_capita_eur"},
    )
    assert xlsx_resp.status_code == 200
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_resp.content))
    ws = wb.active
    assert ws is not None and ws.max_row >= 10


def test_nl2sql_deterministic_and_openrouter_byok_and_quota_guard() -> None:
    nonce = uuid.uuid4().hex[:8]
    det = client.post(
        "/engine/agent/ask",
        json={"question": f"¿Qué comunidades tienen salario más alto en 2023? {nonce}", "scope": "spain_ccaa"},
    )
    assert det.status_code == 200
    det_body = det.json()
    assert det_body["row_count"] >= 5
    assert "SELECT" in det_body["generated_sql"].upper()

    seen_models: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        seen_models.append(body["model"])
        assert body["response_format"] == {"type": "json_object"}
        assert body["reasoning"] == {"enabled": False}
        return httpx.Response(
            200,
            json={
                "model": body["model"],
                "choices": [
                    {
                        "message": {
                            "role": "assistant",
                            "content": json.dumps(
                                {
                                    "sql": (
                                    "SELECT region_name, house_price_index "
                                    "FROM europe_macro_metrics WHERE year = 2024 "
                                    "ORDER BY house_price_index DESC LIMIT 8"
                                ),
                                    "answer": "European house price leaders in 2024 loaded via OpenRouter.",
                                    "chart_suggestion": "bar",
                                    "x_field": "region_name",
                                    "y_field": "house_price_index",
                                }
                            ),
                        }
                    }
                ],
            },
        )

    base = get_settings()
    settings = Settings(
        data_dir=base.data_dir,
        openrouter_api_key="server-free-test",
        copilot_allow_paid_server_models=False,
        copilot_demo_daily_limit=1,
    )
    store = DataStoreService(settings)
    store._redis = None
    svc = Nl2SqlService(settings, store, transport=httpx.MockTransport(handler))

    res1 = svc.ask(
        CopilotAskRequest(question=f"EU house prices 2024 {nonce}", scope="europe", model="openai/gpt-4o"),
        client_id=f"u-{nonce}",
    )
    assert res1.provider_mode == "openrouter-server"
    assert seen_models[0] == "openrouter/free"

    res2 = svc.ask(
        CopilotAskRequest(question=f"Second uncached query exceeds quota {nonce}", scope="europe"),
        client_id=f"u-{nonce}",
    )
    assert res2.provider_mode == "deterministic-nl2sql"
    assert res2.fallback_reason is not None and "cuota diaria" in res2.fallback_reason.lower()


def test_sql_verify_and_regional_ai_compare_and_regression_explain() -> None:
    blocked = client.post("/engine/query/sql/verify", json={"sql": "DROP TABLE spain_ccaa_metrics"})
    assert blocked.status_code == 200
    assert blocked.json()["valid"] is False
    assert blocked.json()["rejection_reason"] is not None

    valid = client.post(
        "/engine/query/sql/verify",
        json={"sql": "SELECT region_name, avg_annual_salary_eur FROM spain_ccaa_metrics WHERE year = 2024"},
    )
    assert valid.status_code == 200
    assert valid.json()["valid"] is True
    assert "LIMIT 100" in valid.json()["sanitized_sql"]

    cmp_ai = client.post(
        "/engine/agent/compare-regions",
        json={
            "scope": "spain_ccaa",
            "region_a": "ES30",
            "region_b": "ES51",
            "question": "Which region has stronger wage vs housing balance?",
        },
    )
    assert cmp_ai.status_code == 200
    cmp_body = cmp_ai.json()
    assert cmp_body["region_a_name"] == "Madrid"
    assert len(cmp_body["scorecards"]) >= 4
    assert cmp_body["headline"]

    reg_ai = client.post(
        "/engine/agent/explain-regression",
        json={
            "scope": "spain_ccaa",
            "x_indicator": "avg_annual_salary_eur",
            "y_indicator": "house_price_index",
            "question": "Which regions over-index on housing price?",
        },
    )
    assert reg_ai.status_code == 200
    reg_body = reg_ai.json()
    assert len(reg_body["outliers"]) >= 2
    assert reg_body["r_squared"] is not None


def test_atlas_all_series_and_missing_salary() -> None:
    params = {"scope": "spain_ccaa", "indicator": "avg_annual_salary_eur", "year": 2024, "regions": "ALL"}
    data = client.get("/engine/indicators", params=params).json()
    codes = {row["region_code"] for row in data["series"] if row["year"] == 2024}
    assert {"ES00", "ES30", "ES51", "ES70"} <= codes
    assert codes == {row["region_code"] for row in data["ranking"]} | {"ES00"}
    assert codes.isdisjoint({"ES63", "ES64"})


def test_atlas_query_keeps_scope_metric_and_year() -> None:
    sql, _, _, metric = translate_question_to_sql(
        "Atlas population 2018 ES21", "spain_ccaa"
    )
    assert metric == "population"
    assert "spain_ccaa_metrics" in sql and "year = 2018" in sql
    sql, _, _, metric = translate_question_to_sql(
        "Atlas gdp_per_capita_usd 2025 DE", "europe"
    )
    assert metric == "gdp_per_capita_usd"
    assert "europe_macro_metrics" in sql and "year = 2025" in sql


def test_atlas_explanation_keeps_verified_rows_when_model_suggests_empty_query() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        prompt = json.loads(json.loads(request.content)["messages"][1]["content"])
        assert {row["region_code"] for row in prompt["observations"]} == {"ES30", "ES51"}
        content = json.dumps({"answer": "Madrid supera a Cataluña.", "sql": "SELECT 1 WHERE FALSE"})
        return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})

    settings = Settings(data_dir=get_settings().data_dir, openrouter_api_key="test", copilot_demo_daily_limit=1)
    store = DataStoreService(settings)
    store._redis = None
    service = Nl2SqlService(settings, store, transport=httpx.MockTransport(handler))
    response = service.ask(CopilotAskRequest(question="Atlas avg_annual_salary_eur 2024 ES30 ES51"))
    assert response.provider_mode == "openrouter-server"
    assert response.row_count == 2
    assert "FALSE" not in response.generated_sql
    local = service.ask(CopilotAskRequest(question="Atlas avg_annual_salary_eur 2024 ES30"))
    assert local.provider_mode == "deterministic-nl2sql"
    assert local.row_count == 1 and local.rows[0]["region_code"] == "ES30"
