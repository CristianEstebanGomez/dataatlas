from __future__ import annotations

import json
import logging
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

import httpx
import polars as pl

from app.services.regions import EUROPE_COUNTRIES, SPAIN_CCAA, match_ine_region

logger = logging.getLogger(__name__)

# Strict SSRF-pinned allowlist of official HTTPS open-data endpoints
_ALLOWED_HOSTS: frozenset[str] = frozenset(
    {
        "servicios.ine.es",
        "ec.europa.eu",
        "gisco-services.ec.europa.eu",
        "api.worldbank.org",
    }
)

INE_IPV_URL = "https://servicios.ine.es/wstempus/js/ES/DATOS_TABLA/80271?nult=10"
INE_SALARY_URL = "https://servicios.ine.es/wstempus/js/ES/DATOS_TABLA/28191?nult=10"
INE_EPA_URL = "https://servicios.ine.es/wstempus/js/ES/DATOS_TABLA/14506?nult=36"
INE_IPC_URL = "https://servicios.ine.es/wstempus/js/ES/DATOS_TABLA/76136?nult=96"

EUROSTAT_REG_GDP_URL = (
    "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/nama_10r_2gdp"
    "?unit=EUR_HAB&sinceTimePeriod=2018"
)
EUROSTAT_REG_POP_URL = (
    "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/demo_r_pjangrp3"
    "?sex=T&age=TOTAL&sinceTimePeriod=2018"
)
EUROSTAT_REG_UNEMP_URL = (
    "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/lfst_r_lfu3rt"
    "?sex=T&age=Y15-74&unit=PC&sinceTimePeriod=2018"
)
EUROSTAT_EU_UNEMP_URL = (
    "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/une_rt_a"
    "?sex=T&age=Y15-74&unit=PC_ACT&sinceTimePeriod=2018"
)
EUROSTAT_EU_HPI_URL = (
    "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hpi_a"
    "?purchase=TOTAL&unit=I15_A_AVG&sinceTimePeriod=2018"
)
EUROSTAT_EU_GDP_URL = (
    "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/nama_10_pc"
    "?na_item=B1GQ&unit=CP_EUR_HAB&sinceTimePeriod=2018"
)

WB_COUNTRIES = ";".join(str(m["wb"]) for m in EUROPE_COUNTRIES.values())
WORLDBANK_GDP_URL = (
    f"https://api.worldbank.org/v2/country/{WB_COUNTRIES}/indicator/NY.GDP.PCAP.CD"
    "?format=json&per_page=500&date=2018:2025"
)

GISCO_LEVL2_URL = "https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_RG_20M_2021_4326_LEVL_2.geojson"
GISCO_LEVL0_URL = "https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_RG_20M_2021_4326_LEVL_0.geojson"


def _safe_get_json(client: httpx.Client, url: str) -> Any:
    parsed = httpx.URL(url)
    if parsed.scheme != "https" or parsed.host not in _ALLOWED_HOSTS:
        raise ValueError(f"Blocked unapproved upstream host: {parsed.host}")
    resp = client.get(url)
    resp.raise_for_status()
    if len(resp.content) > 15_000_000:
        raise ValueError(f"Upstream response exceeded 15 MB safety ceiling: {url}")
    return resp.json()


def _parse_ine_series_annual(
    raw_series: list[dict[str, Any]],
    filter_fn: Any,
    agg: str = "mean",
) -> dict[tuple[str, int], float]:
    buckets: dict[tuple[str, int], list[float]] = defaultdict(list)
    for row in raw_series:
        nombre = str(row.get("Nombre", "")).strip()
        if not filter_fn(nombre.lower()):
            continue
        matched = match_ine_region(nombre)
        if not matched:
            continue
        code, _ = matched
        for pt in row.get("Data", []) or []:
            val = pt.get("Valor")
            year = pt.get("Anyo")
            if val is None or year is None or pt.get("Secreto"):
                continue
            y = int(year)
            if 2018 <= y <= 2026:
                buckets[(code, y)].append(float(val))

    out: dict[tuple[str, int], float] = {}
    for key, vals in buckets.items():
        if vals:
            out[key] = round(sum(vals) / len(vals), 2) if agg == "mean" else round(vals[0], 2)
    return out


def _extract_jsonstat_matrix(
    payload: dict[str, Any],
    allowed_geos: set[str],
) -> dict[tuple[str, int], float]:
    ids: list[str] = payload.get("id", [])
    sizes: list[int] = payload.get("size", [])
    dims = payload.get("dimension", {})
    values = payload.get("value", {})
    if not ids or not sizes or not values or "geo" not in dims or "time" not in dims:
        return {}

    strides = [1] * len(sizes)
    for idx in range(len(sizes) - 2, -1, -1):
        strides[idx] = strides[idx + 1] * sizes[idx + 1]

    geo_dim_idx = ids.index("geo")
    time_dim_idx = ids.index("time")
    geo_map: dict[str, int] = dims["geo"]["category"]["index"]
    time_map: dict[str, int] = dims["time"]["category"]["index"]

    out: dict[tuple[str, int], float] = {}
    for geo, g_pos in geo_map.items():
        if geo not in allowed_geos:
            continue
        for t_str, t_pos in time_map.items():
            if not str(t_str).isdigit():
                continue
            y = int(t_str)
            if not (2018 <= y <= 2026):
                continue
            flat_idx = g_pos * strides[geo_dim_idx] + t_pos * strides[time_dim_idx]
            raw_val = values[flat_idx] if isinstance(values, list) else values.get(str(flat_idx))
            if raw_val is not None:
                out[(geo, y)] = round(float(raw_val), 2)
    return out


def _parse_worldbank_gdp(payload: Any) -> dict[tuple[str, int], float]:
    if not isinstance(payload, list) or len(payload) < 2 or not isinstance(payload[1], list):
        return {}
    wb_to_eu = {str(meta["wb"]): code for code, meta in EUROPE_COUNTRIES.items()}
    out: dict[tuple[str, int], float] = {}
    for row in payload[1]:
        iso3 = str(row.get("countryiso3code") or row.get("country", {}).get("id") or "")
        eu_code = wb_to_eu.get(iso3)
        val = row.get("value")
        date_str = str(row.get("date", ""))
        if eu_code and val is not None and date_str.isdigit():
            out[(eu_code, int(date_str))] = round(float(val), 2)
    return out


def run_full_ingestion(
    data_dir: Path,
    scope: str = "all",
    include_geojson: bool = False,
) -> dict[str, Any]:
    """Fetch public datasets from INE, Eurostat, World Bank & GISCO and persist normalized Parquet."""
    data_dir.mkdir(parents=True, exist_ok=True)
    t0 = time.perf_counter()
    details: list[str] = []
    partial = False

    spain_codes = set(SPAIN_CCAA.keys()) | {"ES00"}
    eu_codes = set(EUROPE_COUNTRIES.keys())

    existing_es = _load_existing_map(data_dir / "spain_ccaa_metrics.parquet")
    existing_eu = _load_existing_map(data_dir / "europe_macro_metrics.parquet")

    with httpx.Client(
        timeout=httpx.Timeout(22.0, connect=8.0),
        headers={"User-Agent": "DataAtlas/1.0 (+https://github.com/CristianEstebanGomez/dataatlas)"},
        follow_redirects=False,
    ) as client:
        # 1. INE Spain Regional Indicators
        if scope in {"all", "ine"}:
            try:
                ipv = _parse_ine_series_annual(
                    _safe_get_json(client, INE_IPV_URL),
                    lambda n: "media anual. general." in n,
                )
                for (code, yr), v in ipv.items():
                    existing_es.setdefault((code, yr), {})["house_price_index"] = v
                details.append(f"INE IPV housing: {len(ipv)} pts")
            except (httpx.HTTPError, ValueError) as exc:
                partial = True
                details.append(f"INE IPV fallback: {exc}")

            try:
                sal = _parse_ine_series_annual(
                    _safe_get_json(client, INE_SALARY_URL),
                    lambda n: n.startswith("ambos sexos.") and "dato base. media." in n,
                )
                for (code, yr), v in sal.items():
                    existing_es.setdefault((code, yr), {})["avg_annual_salary_eur"] = v
                details.append(f"INE EAES salary: {len(sal)} pts")
            except (httpx.HTTPError, ValueError) as exc:
                partial = True
                details.append(f"INE EAES fallback: {exc}")

            try:
                epa = _parse_ine_series_annual(
                    _safe_get_json(client, INE_EPA_URL),
                    lambda n: "tasa de paro" in n and "ambos sexos" in n and n.endswith(". total."),
                )
                for (code, yr), v in epa.items():
                    existing_es.setdefault((code, yr), {})["unemployment_rate_pct"] = v
                details.append(f"INE EPA unemployment: {len(epa)} pts")
            except (httpx.HTTPError, ValueError) as exc:
                partial = True
                details.append(f"INE EPA fallback: {exc}")

            try:
                ipc = _parse_ine_series_annual(
                    _safe_get_json(client, INE_IPC_URL),
                    lambda n: ". índice general. índice." in n,
                )
                for (code, yr), v in ipc.items():
                    existing_es.setdefault((code, yr), {})["cpi_index"] = v
                details.append(f"INE IPC CPI: {len(ipc)} pts")
            except (httpx.HTTPError, ValueError) as exc:
                partial = True
                details.append(f"INE IPC fallback: {exc}")

        # 2. Eurostat Regional (ES NUTS2) + National Europe Macro
        if scope in {"all", "eurostat"}:
            try:
                reg_gdp = _extract_jsonstat_matrix(_safe_get_json(client, EUROSTAT_REG_GDP_URL), spain_codes | {"ES"})
                for (code, yr), v in reg_gdp.items():
                    target_code = "ES00" if code == "ES" else code
                    existing_es.setdefault((target_code, yr), {})["gdp_per_capita_eur"] = v
                details.append(f"Eurostat nama_10r_2gdp: {len(reg_gdp)} pts")
            except (httpx.HTTPError, ValueError) as exc:
                partial = True
                details.append(f"Eurostat reg GDP fallback: {exc}")

            try:
                reg_pop = _extract_jsonstat_matrix(_safe_get_json(client, EUROSTAT_REG_POP_URL), spain_codes | {"ES"})
                for (code, yr), v in reg_pop.items():
                    target_code = "ES00" if code == "ES" else code
                    existing_es.setdefault((target_code, yr), {})["population"] = float(int(round(v)))
                details.append(f"Eurostat demo_r_pjangrp3: {len(reg_pop)} pts")
            except (httpx.HTTPError, ValueError) as exc:
                partial = True
                details.append(f"Eurostat reg pop fallback: {exc}")

            try:
                eu_unemp = _extract_jsonstat_matrix(_safe_get_json(client, EUROSTAT_EU_UNEMP_URL), eu_codes)
                for (code, yr), v in eu_unemp.items():
                    existing_eu.setdefault((code, yr), {})["unemployment_rate_pct"] = v
                eu_hpi = _extract_jsonstat_matrix(_safe_get_json(client, EUROSTAT_EU_HPI_URL), eu_codes)
                for (code, yr), v in eu_hpi.items():
                    existing_eu.setdefault((code, yr), {})["house_price_index"] = v
                eu_gdp = _extract_jsonstat_matrix(_safe_get_json(client, EUROSTAT_EU_GDP_URL), eu_codes)
                for (code, yr), v in eu_gdp.items():
                    existing_eu.setdefault((code, yr), {})["gdp_per_capita_eur"] = v
                details.append(f"Eurostat EU macro: unemp={len(eu_unemp)}, hpi={len(eu_hpi)}, gdp={len(eu_gdp)}")
            except (httpx.HTTPError, ValueError) as exc:
                partial = True
                details.append(f"Eurostat EU fallback: {exc}")

        # 3. World Bank USD GDP per capita
        if scope in {"all", "worldbank"}:
            try:
                wb_gdp = _parse_worldbank_gdp(_safe_get_json(client, WORLDBANK_GDP_URL))
                for (code, yr), v in wb_gdp.items():
                    existing_eu.setdefault((code, yr), {})["gdp_per_capita_usd"] = v
                details.append(f"World Bank NY.GDP.PCAP.CD: {len(wb_gdp)} pts")
            except (httpx.HTTPError, ValueError) as exc:
                partial = True
                details.append(f"World Bank fallback: {exc}")

        # 4. GISCO Official GeoJSON Borders (Spain NUTS-2 + EU NUTS-0)
        if include_geojson or not (data_dir / "regions_es_nuts2.geojson").exists():
            try:
                raw_l2 = _safe_get_json(client, GISCO_LEVL2_URL)
                es_features = [
                    {
                        "type": "Feature",
                        "properties": {
                            "region_code": f["properties"]["NUTS_ID"],
                            "region_name": str(
                                SPAIN_CCAA.get(f["properties"]["NUTS_ID"], {}).get(
                                    "name", f["properties"].get("NAME_LATN")
                                )
                            ),
                            "country_code": "ES",
                        },
                        "geometry": f["geometry"],
                    }
                    for f in raw_l2.get("features", [])
                    if f.get("properties", {}).get("NUTS_ID") in SPAIN_CCAA
                ]
                (data_dir / "regions_es_nuts2.geojson").write_text(
                    json.dumps({"type": "FeatureCollection", "features": es_features}),
                    encoding="utf-8",
                )
                details.append(f"GISCO ES NUTS-2 features: {len(es_features)}")
            except (httpx.HTTPError, ValueError) as exc:
                partial = True
                details.append(f"GISCO LEVL_2 fallback: {exc}")

        if include_geojson or not (data_dir / "regions_eu_nuts0.geojson").exists():
            try:
                raw_l0 = _safe_get_json(client, GISCO_LEVL0_URL)
                eu_features = [
                    {
                        "type": "Feature",
                        "properties": {
                            "region_code": f["properties"]["NUTS_ID"],
                            "region_name": str(
                                EUROPE_COUNTRIES.get(f["properties"]["NUTS_ID"], {}).get(
                                    "name", f["properties"].get("NAME_LATN")
                                )
                            ),
                            "country_code": f["properties"]["NUTS_ID"],
                        },
                        "geometry": f["geometry"],
                    }
                    for f in raw_l0.get("features", [])
                    if f.get("properties", {}).get("NUTS_ID") in EUROPE_COUNTRIES
                ]
                (data_dir / "regions_eu_nuts0.geojson").write_text(
                    json.dumps({"type": "FeatureCollection", "features": eu_features}),
                    encoding="utf-8",
                )
                details.append(f"GISCO EU NUTS-0 features: {len(eu_features)}")
            except (httpx.HTTPError, ValueError) as exc:
                partial = True
                details.append(f"GISCO LEVL_0 fallback: {exc}")

    # Materialize tidy pivoted Parquet tables via Polars
    spain_rows = []
    for (code, yr), vals in sorted(existing_es.items()):
        name = "España (Nacional)" if code == "ES00" else str(SPAIN_CCAA.get(code, {}).get("name", code))
        sal = vals.get("avg_annual_salary_eur")
        ipv = vals.get("house_price_index")
        effort = round((ipv / sal) * 10000.0, 2) if (sal and ipv and sal > 0) else None
        spain_rows.append(
            {
                "region_code": code,
                "region_name": name,
                "year": yr,
                "avg_annual_salary_eur": sal,
                "house_price_index": ipv,
                "unemployment_rate_pct": vals.get("unemployment_rate_pct"),
                "gdp_per_capita_eur": vals.get("gdp_per_capita_eur"),
                "cpi_index": vals.get("cpi_index"),
                "population": vals.get("population"),
                "housing_effort_ratio": effort,
            }
        )

    spain_df = pl.DataFrame(
        spain_rows,
        schema={
            "region_code": pl.String,
            "region_name": pl.String,
            "year": pl.Int32,
            "avg_annual_salary_eur": pl.Float64,
            "house_price_index": pl.Float64,
            "unemployment_rate_pct": pl.Float64,
            "gdp_per_capita_eur": pl.Float64,
            "cpi_index": pl.Float64,
            "population": pl.Float64,
            "housing_effort_ratio": pl.Float64,
        },
    )
    spain_df.write_parquet(data_dir / "spain_ccaa_metrics.parquet")

    eu_rows = []
    for (code, yr), vals in sorted(existing_eu.items()):
        name = str(EUROPE_COUNTRIES.get(code, {}).get("name", code))
        eu_rows.append(
            {
                "region_code": code,
                "region_name": name,
                "year": yr,
                "unemployment_rate_pct": vals.get("unemployment_rate_pct"),
                "house_price_index": vals.get("house_price_index"),
                "gdp_per_capita_eur": vals.get("gdp_per_capita_eur"),
                "gdp_per_capita_usd": vals.get("gdp_per_capita_usd"),
            }
        )

    eu_df = pl.DataFrame(
        eu_rows,
        schema={
            "region_code": pl.String,
            "region_name": pl.String,
            "year": pl.Int32,
            "unemployment_rate_pct": pl.Float64,
            "house_price_index": pl.Float64,
            "gdp_per_capita_eur": pl.Float64,
            "gdp_per_capita_usd": pl.Float64,
        },
    )
    eu_df.write_parquet(data_dir / "europe_macro_metrics.parquet")

    synced_at = int(time.time())
    catalog_meta = {
        "synced_at": synced_at,
        "spain_rows": spain_df.height,
        "europe_rows": eu_df.height,
        "spain_year_range": [
            int(spain_df["year"].min() or 2018),
            int(spain_df["year"].max() or 2025),
        ],
        "europe_year_range": [
            int(eu_df["year"].min() or 2018),
            int(eu_df["year"].max() or 2025),
        ],
    }
    (data_dir / "dataset_meta.json").write_text(json.dumps(catalog_meta, indent=2), encoding="utf-8")

    return {
        "dataset": scope,
        "status": "PARTIAL_FALLBACK" if partial else "LIVE_SYNC",
        "spain_rows": spain_df.height,
        "europe_rows": eu_df.height,
        "duration_ms": round((time.perf_counter() - t0) * 1000.0, 2),
        "synced_at": synced_at,
        "details": details,
    }


def _load_existing_map(path: Path) -> dict[tuple[str, int], dict[str, float | None]]:
    out: dict[tuple[str, int], dict[str, float | None]] = {}
    if not path.exists():
        return out
    df = pl.read_parquet(path)
    for row in df.to_dicts():
        key = (str(row["region_code"]), int(row["year"]))
        metrics: dict[str, float | None] = {}
        for k, v in row.items():
            if k not in {"region_code", "region_name", "year"} and v is not None:
                metrics[k] = float(v)
        out[key] = metrics
    return out
