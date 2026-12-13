from __future__ import annotations

import csv
import io
import json
import math
import threading
import time
from copy import deepcopy
from typing import Any

import duckdb
import openpyxl
import polars as pl
import pyarrow as pa
import redis
from openpyxl.styles import Font, PatternFill

from app.config import Settings
from app.models import (
    BenchmarkEngineStat,
    BenchmarkResponse,
    CatalogResponse,
    CompareIndicatorsResponse,
    CorrelationPoint,
    DatasetCatalogItem,
    DataSource,
    GeoJsonResponse,
    IndicatorDefinition,
    IndicatorPoint,
    IndicatorSummaryResponse,
    IngestionSyncResponse,
    ScopeType,
)
from app.services.ingest_pipeline import run_full_ingestion
from app.services.sql_sandbox import _DUCKDB_LOCK

INDICATOR_DEFINITIONS: list[IndicatorDefinition] = [
    IndicatorDefinition(
        key="avg_annual_salary_eur",
        label="Salario Medio Anual",
        unit="EUR",
        scope="spain_ccaa",
        source="INE EAES (Tabla 28191)",
        description="Ganancia bruta anual media por trabajador (ambos sexos) por Comunidad Autónoma.",
        min_year=2018,
        max_year=2024,
        higher_is_better=True,
    ),
    IndicatorDefinition(
        key="house_price_index",
        label="Índice Precio Vivienda (IPV)",
        unit="Índice",
        scope="spain_ccaa",
        source="INE IPV (Tabla 80271)",
        description="Índice general de precios de la vivienda media anual (base 2025=100).",
        min_year=2018,
        max_year=2025,
        higher_is_better=False,
    ),
    IndicatorDefinition(
        key="unemployment_rate_pct",
        label="Tasa de Paro (EPA)",
        unit="%",
        scope="spain_ccaa",
        source="INE EPA (Tabla 14506)",
        description="Porcentaje de población activa desempleada (media anual de trimestres).",
        min_year=2018,
        max_year=2026,
        higher_is_better=False,
    ),
    IndicatorDefinition(
        key="gdp_per_capita_eur",
        label="PIB per Cápita Regional",
        unit="EUR",
        scope="spain_ccaa",
        source="Eurostat (nama_10r_2gdp)",
        description="Producto Interior Bruto regional a precios corrientes por habitante.",
        min_year=2018,
        max_year=2024,
        higher_is_better=True,
    ),
    IndicatorDefinition(
        key="cpi_index",
        label="Índice de Precios (IPC)",
        unit="Índice",
        scope="spain_ccaa",
        source="INE IPC (Tabla 76136)",
        description="Índice general de precios al consumo medio anual por Comunidad Autónoma.",
        min_year=2018,
        max_year=2026,
        higher_is_better=False,
    ),
    IndicatorDefinition(
        key="population",
        label="Población Residente",
        unit="Hab.",
        scope="spain_ccaa",
        source="Eurostat (demo_r_pjangrp3)",
        description="Población total residente a 1 de enero por Comunidad Autónoma.",
        min_year=2018,
        max_year=2025,
        higher_is_better=True,
    ),
    IndicatorDefinition(
        key="housing_effort_ratio",
        label="Índice relativo IPV / salario",
        unit="puntos",
        scope="spain_ccaa",
        source="Calculado (IPV / Salario * 10k)",
        description="Índice sintético de presión inmobiliaria respecto al salario medio regional.",
        min_year=2018,
        max_year=2024,
        higher_is_better=False,
    ),
    IndicatorDefinition(
        key="unemployment_rate_pct",
        label="Tasa de paro",
        unit="%",
        scope="europe",
        source="Eurostat (une_rt_a)",
        description="Annual harmonized unemployment rate (% of active population, ages 15-74).",
        min_year=2018,
        max_year=2025,
        higher_is_better=False,
    ),
    IndicatorDefinition(
        key="house_price_index",
        label="Precio de la vivienda (2015 = 100)",
        unit="Índice",
        scope="europe",
        source="Eurostat (prc_hpi_a)",
        description="Annual average nominal house price index across EU member states.",
        min_year=2018,
        max_year=2025,
        higher_is_better=False,
    ),
    IndicatorDefinition(
        key="gdp_per_capita_eur",
        label="PIB por habitante",
        unit="EUR",
        scope="europe",
        source="Eurostat (nama_10_pc)",
        description="Gross domestic product at market prices in current euros per inhabitant.",
        min_year=2018,
        max_year=2025,
        higher_is_better=True,
    ),
    IndicatorDefinition(
        key="gdp_per_capita_usd",
        label="PIB por habitante",
        unit="USD",
        scope="europe",
        source="World Bank (NY.GDP.PCAP.CD)",
        description="Gross domestic product per capita in current international US dollars.",
        min_year=2018,
        max_year=2025,
        higher_is_better=True,
    ),
]

_INDICATOR_MAP: dict[tuple[ScopeType, str], IndicatorDefinition] = {
    (item.scope, item.key): item for item in INDICATOR_DEFINITIONS
}

_FORMULA_PREFIXES: tuple[str, ...] = ("=", "+", "-", "@", "\t", "\r")


def sanitize_spreadsheet_cell(value: Any) -> Any:
    """Neutralize spreadsheet formula injection (CWE-1236) for exported string values."""
    if isinstance(value, str) and value.startswith(_FORMULA_PREFIXES):
        return "'" + value
    return value


class DataStoreService:
    """In-memory + Redis cached Polars/DuckDB analytics service backed by Parquet & GISCO GeoJSON."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._lock = threading.Lock()
        self._redis: redis.Redis | None = None
        self._spain_df: pl.DataFrame | None = None
        self._europe_df: pl.DataFrame | None = None
        self._arrow_tables: dict[str, pa.Table] | None = None
        self._es_geo: dict[str, Any] | None = None
        self._eu_geo: dict[str, Any] | None = None
        self._meta: dict[str, Any] | None = None
        self._summary_cache: dict[tuple[str, str, int | None, tuple[str, ...] | None], IndicatorSummaryResponse] = {}
        try:
            client = redis.Redis(
                host=settings.redis_host,
                port=settings.redis_port,
                decode_responses=True,
                socket_timeout=1.0,
            )
            client.ping()
            self._redis = client
        except Exception:
            self._redis = None

    def _ensure_loaded(self) -> None:
        with self._lock:
            if self._spain_df is None:
                self._spain_df = pl.read_parquet(self.settings.data_dir / "spain_ccaa_metrics.parquet")
            if self._europe_df is None:
                self._europe_df = pl.read_parquet(self.settings.data_dir / "europe_macro_metrics.parquet")
            if self._es_geo is None:
                es_text = (self.settings.data_dir / "regions_es_nuts2.geojson").read_text(encoding="utf-8")
                self._es_geo = json.loads(es_text)
            if self._eu_geo is None:
                eu_text = (self.settings.data_dir / "regions_eu_nuts0.geojson").read_text(encoding="utf-8")
                self._eu_geo = json.loads(eu_text)
            if self._meta is None:
                meta_path = self.settings.data_dir / "dataset_meta.json"
                self._meta = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}

    def invalidate_cache(self) -> None:
        with self._lock:
            self._spain_df = None
            self._europe_df = None
            self._arrow_tables = None
            self._meta = None
            self._summary_cache.clear()

    def get_sql_tables(self) -> dict[str, pa.Table]:
        self._ensure_loaded()
        with self._lock:
            if self._arrow_tables is not None:
                return self._arrow_tables
        assert self._spain_df is not None and self._europe_df is not None
        cat_rows = [d.model_dump() for d in self.get_catalog().datasets]
        for row in cat_rows:
            row["indicators"] = ", ".join(row["indicators"])
        arrow_map: dict[str, pa.Table] = {
            "spain_ccaa_metrics": self._spain_df.to_arrow(),
            "europe_macro_metrics": self._europe_df.to_arrow(),
            "dataset_catalog": pl.DataFrame(cat_rows).to_arrow(),
        }
        with self._lock:
            self._arrow_tables = arrow_map
        return arrow_map

    def get_frame(self, scope: ScopeType) -> pl.DataFrame:
        self._ensure_loaded()
        return self._spain_df if scope == "spain_ccaa" else self._europe_df  # type: ignore[return-value]

    def get_indicator_def(self, scope: ScopeType, indicator: str) -> IndicatorDefinition:
        defn = _INDICATOR_MAP.get((scope, indicator))
        if not defn:
            valid = [d.key for d in INDICATOR_DEFINITIONS if d.scope == scope]
            raise ValueError(f"Unsupported indicator '{indicator}' for scope '{scope}'. Valid: {', '.join(valid)}")
        return defn

    def get_catalog(self) -> CatalogResponse:
        self._ensure_loaded()
        assert self._spain_df is not None and self._europe_df is not None
        meta = self._meta or {}
        synced_at = int(meta.get("synced_at", int(time.time())))

        datasets = [
            DatasetCatalogItem(
                dataset_id="ine_eurostat_spain_ccaa",
                title="España Comunidades Autónomas — Salarios, Vivienda, Empleo, PIB y Demografía",
                scope="spain_ccaa",
                publisher="INE España + Eurostat",
                license="CC-BY-4.0 / INE Open Data",
                source_url="https://servicios.ine.es/wstempus/js/ES/",
                row_count=self._spain_df.height,
                min_year=int(self._spain_df["year"].min() or 2018),
                max_year=int(self._spain_df["year"].max() or 2026),
                last_synced_at=synced_at,
                indicators=[d.key for d in INDICATOR_DEFINITIONS if d.scope == "spain_ccaa"],
            ),
            DatasetCatalogItem(
                dataset_id="eurostat_wb_europe_macro",
                title="Europa Macro & Vivienda — PIB, Paro y Precios de Vivienda UE",
                scope="europe",
                publisher="Eurostat + World Bank Open Data",
                license="CC-BY-4.0 / European Commission Open Data",
                source_url="https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/",
                row_count=self._europe_df.height,
                min_year=int(self._europe_df["year"].min() or 2018),
                max_year=int(self._europe_df["year"].max() or 2025),
                last_synced_at=synced_at,
                indicators=[d.key for d in INDICATOR_DEFINITIONS if d.scope == "europe"],
            ),
        ]
        return CatalogResponse(
            datasets=datasets,
            indicators=INDICATOR_DEFINITIONS,
            tables=["spain_ccaa_metrics", "europe_macro_metrics", "dataset_catalog"],
        )

    def get_indicator_summary(
        self,
        scope: ScopeType,
        indicator: str,
        year: int | None = None,
        regions: list[str] | None = None,
    ) -> IndicatorSummaryResponse:
        defn = self.get_indicator_def(scope, indicator)
        cache_key = (scope, indicator, year, tuple(regions) if regions else None)
        with self._lock:
            cached = self._summary_cache.get(cache_key)
        if cached is not None:
            return cached
        t0 = time.perf_counter()
        df = self.get_frame(scope)

        non_null = df.filter(pl.col(indicator).is_not_null())
        available_years = sorted({int(y) for y in non_null["year"].to_list()})
        if not available_years:
            raise ValueError(f"No observations available for {scope}.{indicator}.")

        selected_year = year if (year is not None and year in available_years) else available_years[-1]
        # Prefer year with >= 5 distinct regions if default was chosen and latest only had sparse coverage
        if year is None:
            for cand_yr in reversed(available_years):
                cnt = non_null.filter(pl.col("year") == cand_yr).height
                if cnt >= 5:
                    selected_year = cand_yr
                    break

        year_df = non_null.filter(pl.col("year") == selected_year)
        prev_df = non_null.filter(pl.col("year") == (selected_year - 1))
        prev_map = {str(r["region_code"]): float(r[indicator]) for r in prev_df.to_dicts()}

        # National/EU reference avg
        nat_row = year_df.filter(pl.col("region_code") == "ES00")
        regional_only = year_df.filter(pl.col("region_code") != "ES00")
        if nat_row.height > 0:
            nat_avg = round(float(nat_row[indicator][0]), 2)
        else:
            mean_val = regional_only[indicator].mean()
            nat_avg = round(float(mean_val), 2) if mean_val is not None else None

        sorted_reg = regional_only.sort(indicator, descending=defn.higher_is_better)
        ranking: list[IndicatorPoint] = []
        for idx, row in enumerate(sorted_reg.to_dicts(), start=1):
            code = str(row["region_code"])
            val = float(row[indicator])
            prev_val = prev_map.get(code)
            yoy = round(((val - prev_val) / prev_val) * 100.0, 2) if (prev_val and prev_val != 0) else None
            ranking.append(
                IndicatorPoint(
                    region_code=code,
                    region_name=str(row["region_name"]),
                    year=selected_year,
                    value=round(val, 2),
                    yoy_change_pct=yoy,
                    rank=idx,
                )
            )

        target_codes = regions if regions else [r.region_code for r in ranking[:5]]
        if scope == "spain_ccaa" and "ES00" not in target_codes:
            target_codes = [*target_codes[:4], "ES00"]
        # Small annual tables: let the atlas switch regions without another request.
        if regions == ["ALL"]:
            target_codes = non_null["region_code"].unique().to_list()
        series_df = non_null.filter(pl.col("region_code").is_in(target_codes)).sort(["region_code", "year"])
        series = [
            IndicatorPoint(
                region_code=str(r["region_code"]),
                region_name=str(r["region_name"]),
                year=int(r["year"]),
                value=round(float(r[indicator]), 2),
            )
            for r in series_df.to_dicts()
        ]

        vals_list = [p.value for p in ranking]
        query_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        result = IndicatorSummaryResponse(
            scope=scope,
            indicator=indicator,
            indicator_label=defn.label,
            unit=defn.unit,
            selected_year=selected_year,
            available_years=available_years,
            data_source=self._effective_source(),
            query_ms=query_ms,
            national_or_eu_avg=nat_avg,
            min_value=min(vals_list) if vals_list else None,
            max_value=max(vals_list) if vals_list else None,
            ranking=ranking,
            series=series,
        )
        with self._lock:
            if len(self._summary_cache) < 512:
                self._summary_cache[cache_key] = result
        return result

    def compare_indicators(
        self,
        scope: ScopeType,
        x_indicator: str,
        y_indicator: str,
        year: int | None = None,
    ) -> CompareIndicatorsResponse:
        x_def = self.get_indicator_def(scope, x_indicator)
        y_def = self.get_indicator_def(scope, y_indicator)
        t0 = time.perf_counter()
        df = self.get_frame(scope).filter(
            (pl.col("region_code") != "ES00")
            & pl.col(x_indicator).is_not_null()
            & pl.col(y_indicator).is_not_null()
        )
        years = sorted({int(y) for y in df["year"].to_list()})
        if not years:
            raise ValueError(f"No overlapping year for {x_indicator} vs {y_indicator} in {scope}.")

        sel_year = year if (year is not None and year in years) else years[-1]
        sub = df.filter(pl.col("year") == sel_year).sort("region_name")
        rows = sub.to_dicts()
        xs = [float(r[x_indicator]) for r in rows]
        ys = [float(r[y_indicator]) for r in rows]

        mean_x = sum(xs) / len(xs)
        mean_y = sum(ys) / len(ys)
        pearson_r, slope = _pearson_and_slope(xs, ys)

        points: list[CorrelationPoint] = []
        for r in rows:
            xv = float(r[x_indicator])
            yv = float(r[y_indicator])
            x_tag = "Alto X" if xv >= mean_x else "Bajo X"
            y_tag = "Alto Y" if yv >= mean_y else "Bajo Y"
            points.append(
                CorrelationPoint(
                    region_code=str(r["region_code"]),
                    region_name=str(r["region_name"]),
                    x_value=round(xv, 2),
                    y_value=round(yv, 2),
                    quadrant=f"{x_tag} · {y_tag}",
                )
            )

        return CompareIndicatorsResponse(
            scope=scope,
            x_indicator=x_indicator,
            x_label=x_def.label,
            x_unit=x_def.unit,
            y_indicator=y_indicator,
            y_label=y_def.label,
            y_unit=y_def.unit,
            year=sel_year,
            pearson_r=pearson_r,
            slope=slope,
            data_source=self._effective_source(),
            query_ms=round((time.perf_counter() - t0) * 1000.0, 2),
            points=points,
        )

    def get_enriched_geojson(
        self,
        scope: ScopeType,
        indicator: str,
        year: int | None = None,
    ) -> GeoJsonResponse:
        summary = self.get_indicator_summary(scope, indicator, year=year)
        base_geo = deepcopy(self._es_geo if scope == "spain_ccaa" else self._eu_geo)
        assert base_geo is not None

        by_code = {pt.region_code: pt for pt in summary.ranking}
        min_v = summary.min_value if summary.min_value is not None else 0.0
        max_v = summary.max_value if summary.max_value is not None else 1.0
        span = max(max_v - min_v, 1e-9)

        for feat in base_geo.get("features", []):
            props = feat.setdefault("properties", {})
            code = str(props.get("region_code", ""))
            pt = by_code.get(code)
            if pt:
                props["value"] = pt.value
                props["rank"] = pt.rank
                props["yoy_change_pct"] = pt.yoy_change_pct
                props["intensity"] = round((pt.value - min_v) / span, 3)
            else:
                props["value"] = None
                props["rank"] = None
                props["yoy_change_pct"] = None
                props["intensity"] = 0.0
            props["unit"] = summary.unit
            props["indicator"] = summary.indicator
            props["year"] = summary.selected_year

        return GeoJsonResponse(
            scope=scope,
            indicator=summary.indicator,
            indicator_label=summary.indicator_label,
            unit=summary.unit,
            year=summary.selected_year,
            min_value=min_v,
            max_value=max_v,
            data_source=summary.data_source,
            geojson=base_geo,
        )

    def run_benchmark(self, scope: ScopeType, iterations: int = 8) -> BenchmarkResponse:
        self._ensure_loaded()
        file_name = "spain_ccaa_metrics.parquet" if scope == "spain_ccaa" else "europe_macro_metrics.parquet"
        parquet_path = self.settings.data_dir / file_name
        df = self.get_frame(scope)
        num_col = "unemployment_rate_pct"
        metric_col2 = "house_price_index"

        # 1. Polars analytical aggregation
        pl_times: list[float] = []
        for _ in range(iterations):
            t0 = time.perf_counter()
            _ = (
                df.filter(pl.col(num_col).is_not_null())
                .group_by("region_code")
                .agg(
                    [
                        pl.col(num_col).mean().alias("avg_primary"),
                        pl.col(metric_col2).max().alias("peak_secondary"),
                        pl.len().alias("n"),
                    ]
                )
                .sort("avg_primary", descending=True)
            )
            pl_times.append((time.perf_counter() - t0) * 1000.0)

        # 2. DuckDB vectorized SQL aggregation over Arrow-backed relation
        dk_times: list[float] = []
        arrow_tbl = df.to_arrow()
        with _DUCKDB_LOCK:
            con = duckdb.connect(":memory:")
            try:
                con.execute("SET threads = 1;")
                con.register("tbl", arrow_tbl)
                for _ in range(iterations):
                    t0 = time.perf_counter()
                    con.execute(
                        f"""
                        SELECT region_code,
                               AVG({num_col}) AS avg_primary,
                               MAX({metric_col2}) AS peak_secondary,
                               COUNT(*) AS n
                        FROM tbl
                        WHERE {num_col} IS NOT NULL
                        GROUP BY region_code
                        ORDER BY avg_primary DESC
                        """
                    ).fetchall()
                    dk_times.append((time.perf_counter() - t0) * 1000.0)
            finally:
                con.close()

        dk_avg = max(sum(dk_times) / len(dk_times), 0.01)
        pl_avg = max(sum(pl_times) / len(pl_times), 0.01)
        total_scanned = df.height * iterations
        return BenchmarkResponse(
            scope=scope,
            parquet_bytes=parquet_path.stat().st_size,
            row_count=df.height,
            duckdb=BenchmarkEngineStat(
                engine="duckdb",
                iterations=iterations,
                avg_ms=round(dk_avg, 3),
                min_ms=round(min(dk_times), 3),
                max_ms=round(max(dk_times), 3),
                rows_scanned=df.height,
                rows_per_sec=round((df.height / dk_avg) * 1000.0, 1),
            ),
            polars=BenchmarkEngineStat(
                engine="polars",
                iterations=iterations,
                avg_ms=round(pl_avg, 3),
                min_ms=round(min(pl_times), 3),
                max_ms=round(max(pl_times), 3),
                rows_scanned=df.height,
                rows_per_sec=round((df.height / pl_avg) * 1000.0, 1),
            ),
            speedup_note=(
                f"Both columnar engines scanned {total_scanned} rows across {iterations} passes in "
                f"{pl_avg:.2f}ms (Polars) vs {dk_avg:.2f}ms (DuckDB SQL)."
            ),
        )

    def export_data(
        self,
        fmt: str,
        scope: ScopeType,
        indicator: str,
        year: int | None = None,
        regions: list[str] | None = None,
    ) -> tuple[bytes, str, str]:
        summary = self.get_indicator_summary(scope, indicator, year=year, regions=regions)
        rows = [
            {
                "scope": scope,
                "indicator": summary.indicator_label,
                "unit": summary.unit,
                "year": pt.year,
                "rank": pt.rank,
                "region_code": sanitize_spreadsheet_cell(pt.region_code),
                "region_name": sanitize_spreadsheet_cell(pt.region_name),
                "value": pt.value,
                "yoy_change_pct": pt.yoy_change_pct,
            }
            for pt in summary.ranking
        ]
        base_name = f"dataatlas_{scope}_{indicator}_{summary.selected_year}"

        if fmt == "json":
            payload = json.dumps(
                {
                    "scope": scope,
                    "indicator": indicator,
                    "year": summary.selected_year,
                    "unit": summary.unit,
                    "data_source": summary.data_source,
                    "rows": rows,
                },
                indent=2,
                ensure_ascii=False,
            ).encode("utf-8")
            return payload, "application/json", f"{base_name}.json"

        if fmt == "csv":
            buf = io.StringIO()
            fieldnames = list(rows[0].keys()) if rows else ["region_code", "region_name", "value"]
            writer = csv.DictWriter(buf, fieldnames=fieldnames)
            writer.writeheader()
            for r in rows:
                writer.writerow(r)
            return buf.getvalue().encode("utf-8-sig"), "text/csv; charset=utf-8", f"{base_name}.csv"

        if fmt == "xlsx":
            wb = openpyxl.Workbook()
            ws = wb.active
            assert ws is not None
            ws.title = "DataAtlas Export"
            headers = list(rows[0].keys()) if rows else ["region_code", "region_name", "value"]
            ws.append(headers)
            header_fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
            header_font = Font(color="FFFFFF", bold=True)
            for cell in ws[1]:
                cell.fill = header_fill
                cell.font = header_font
            for r in rows:
                ws.append([r[h] for h in headers])
            for col in ws.columns:
                max_len = max(len(str(c.value or "")) for c in col)
                ws.column_dimensions[col[0].column_letter].width = min(38, max(12, max_len + 3))
            out_bytes = io.BytesIO()
            wb.save(out_bytes)
            return (
                out_bytes.getvalue(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                f"{base_name}.xlsx",
            )

        raise ValueError(f"Unsupported export format '{fmt}'. Use csv, json, or xlsx.")

    def sync_live(self, dataset: str = "all") -> IngestionSyncResponse:
        res = run_full_ingestion(self.settings.data_dir, scope=dataset, include_geojson=False)
        self.invalidate_cache()
        self._ensure_loaded()
        return IngestionSyncResponse(**res)

    def _effective_source(self) -> DataSource:
        return "live" if self.settings.data_mode != "snapshot" else "snapshot"


def _pearson_and_slope(xs: list[float], ys: list[float]) -> tuple[float | None, float | None]:
    n = len(xs)
    if n < 2:
        return None, None
    mx = sum(xs) / n
    my = sum(ys) / n
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys, strict=True))
    dx2 = sum((x - mx) ** 2 for x in xs)
    dy2 = sum((y - my) ** 2 for y in ys)
    if dx2 <= 1e-12 or dy2 <= 1e-12:
        return None, None
    r = num / math.sqrt(dx2 * dy2)
    slope = num / dx2
    return round(r, 4), round(slope, 4)
