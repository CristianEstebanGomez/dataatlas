from __future__ import annotations

import json
import logging
import time
from typing import Any

import httpx
import polars as pl

from app.config import Settings
from app.models import (
    OutlierRegionItem,
    RegionCompareRequest,
    RegionCompareResponse,
    RegionScorecardItem,
    RegressionExplainRequest,
    RegressionExplainResponse,
)
from app.services.data_store import INDICATOR_DEFINITIONS, DataStoreService
from app.services.nl2sql_service import Nl2SqlService

logger = logging.getLogger(__name__)


class RegionalAiService:
    """Grounded AI Regional Economist and OLS Regression Outlier Analyst."""

    def __init__(self, settings: Settings, store: DataStoreService, copilot: Nl2SqlService) -> None:
        self.settings = settings
        self.store = store
        self.copilot = copilot

    def compare_regions(
        self,
        req: RegionCompareRequest,
        byok_key: str | None = None,
        client_id: str | None = None,
    ) -> RegionCompareResponse:
        t0 = time.perf_counter()
        df = self.store.get_frame(req.scope)
        code_a = req.region_a.strip().upper()
        code_b = req.region_b.strip().upper()

        row_a, name_a, year_used = self._latest_region_row(df, code_a, req.year)
        row_b, name_b, year_b = self._latest_region_row(df, code_b, req.year or year_used)
        eff_year = min(year_used, year_b)

        # Align both regions on eff_year when possible
        aligned_a = df.filter((pl.col("region_code") == code_a) & (pl.col("year") == eff_year)).to_dicts()
        aligned_b = df.filter((pl.col("region_code") == code_b) & (pl.col("year") == eff_year)).to_dicts()
        if aligned_a:
            row_a = aligned_a[0]
        if aligned_b:
            row_b = aligned_b[0]

        defs = [d for d in INDICATOR_DEFINITIONS if d.scope == req.scope]
        scorecards: list[RegionScorecardItem] = []
        wins_a = 0
        wins_b = 0

        for d in defs:
            va = row_a.get(d.key)
            vb = row_b.get(d.key)
            if va is None or vb is None:
                continue
            fa = round(float(va), 2)
            fb = round(float(vb), 2)
            delta_pct = round(((fa - fb) / fb) * 100.0, 2) if fb != 0 else None
            if fa == fb:
                leader = "Tie"
            elif (fa > fb and d.higher_is_better) or (fa < fb and not d.higher_is_better):
                leader = name_a
                wins_a += 1
            else:
                leader = name_b
                wins_b += 1

            scorecards.append(
                RegionScorecardItem(
                    indicator=d.key,
                    label=d.label,
                    unit=d.unit,
                    value_a=fa,
                    value_b=fb,
                    delta_pct=delta_pct,
                    leader=leader,
                )
            )

        lead_name = name_a if wins_a >= wins_b else name_b
        headline = f"{name_a} vs {name_b} ({eff_year}) — {lead_name} leads {max(wins_a, wins_b)}/{len(scorecards)} KPIs"
        top_gaps = sorted(
            [s for s in scorecards if s.delta_pct is not None],
            key=lambda s: abs(s.delta_pct or 0.0),
            reverse=True,
        )[:2]
        gap_notes = "; ".join(
            f"{g.label}: {name_a} {g.value_a} vs {name_b} {g.value_b} {g.unit} ({g.delta_pct:+.1f}%)"
            for g in top_gaps
        )
        analysis = (
            f"Structural comparison across {len(scorecards)} verified indicators for {eff_year}: "
            f"{gap_notes or 'balanced regional profiles'}. "
            f"{name_a} holds advantages in {wins_a} indicator(s), while {name_b} leads {wins_b}."
        )
        if req.question:
            analysis = f"Query: \"{req.question.strip()}\" — {analysis}"

        takeaway = (
            f"Prioritize converging housing affordability and labor efficiency relative to {lead_name} benchmark."
        )

        provider_mode: str = "deterministic-economist"
        model_used = "regional-economist-polars-v1"
        llm_res = self._try_llm_synthesis(
            system=(
                "You are a European & Spanish macroeconomic policy analyst. Return strict JSON with keys "
                "'headline', 'analysis', 'takeaway' grounded strictly in the provided scorecard."
            ),
            payload={
                "task": "compare_regions",
                "year": eff_year,
                "region_a": name_a,
                "region_b": name_b,
                "question": req.question,
                "scorecards": [s.model_dump() for s in scorecards],
            },
            requested_model=req.model,
            byok_key=byok_key,
            client_id=client_id,
        )
        if llm_res is not None:
            parsed, provider_mode, model_used = llm_res
            headline = str(parsed.get("headline") or headline)[:140]
            analysis = str(parsed.get("analysis") or analysis)[:600]
            takeaway = str(parsed.get("takeaway") or takeaway)[:280]

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return RegionCompareResponse(
            scope=req.scope,
            region_a_code=code_a,
            region_a_name=name_a,
            region_b_code=code_b,
            region_b_name=name_b,
            year=eff_year,
            headline=headline,
            analysis=analysis,
            scorecards=scorecards,
            takeaway=takeaway,
            provider_mode=provider_mode,  # type: ignore[arg-type]
            model=model_used,
            compute_ms=elapsed_ms,
        )

    def explain_regression(
        self,
        req: RegressionExplainRequest,
        byok_key: str | None = None,
        client_id: str | None = None,
    ) -> RegressionExplainResponse:
        t0 = time.perf_counter()
        cmp = self.store.compare_indicators(req.scope, req.x_indicator, req.y_indicator, year=req.year)
        pts = cmp.points
        if len(pts) < 3:
            raise ValueError("Need at least 3 paired regions to compute OLS residuals.")

        mean_x = sum(p.x_value for p in pts) / len(pts)
        mean_y = sum(p.y_value for p in pts) / len(pts)
        slope = cmp.slope if cmp.slope is not None else 0.0
        intercept = mean_y - slope * mean_x
        r_sq = round((cmp.pearson_r or 0.0) ** 2, 3)

        residuals: list[OutlierRegionItem] = []
        for p in pts:
            pred = intercept + slope * p.x_value
            res = p.y_value - pred
            residuals.append(
                OutlierRegionItem(
                    region_code=p.region_code,
                    region_name=p.region_name,
                    x_value=p.x_value,
                    y_value=p.y_value,
                    predicted_y=round(pred, 2),
                    residual=round(res, 2),
                    status="above-trend" if res >= 0 else "below-trend",
                )
            )

        above = sorted([r for r in residuals if r.residual >= 0], key=lambda r: r.residual, reverse=True)[:2]
        below = sorted([r for r in residuals if r.residual < 0], key=lambda r: r.residual)[:2]
        outliers = [*above, *below]

        r_val = cmp.pearson_r or 0.0
        strength = "strong" if abs(r_val) >= 0.7 else ("moderate" if abs(r_val) >= 0.4 else "weak")
        direction = "positive" if r_val >= 0 else "negative"
        headline = f"{strength.title()} {direction} fit ({cmp.x_label} vs {cmp.y_label}, R²={r_sq:.2f})"

        pos_txt = (
            ", ".join(f"{o.region_name} (+{o.residual:.2f})" for o in above) if above else "none above expectation"
        )
        neg_txt = (
            ", ".join(f"{o.region_name} ({o.residual:.2f})" for o in below) if below else "none below expectation"
        )
        analysis = (
            f"OLS regression across {len(pts)} regions in {cmp.year} shows r={r_val:.3f} (slope={slope:.4f}). "
            f"Highest positive residuals above trendline: {pos_txt}; sharpest negative deviations: {neg_txt}."
        )
        if req.question:
            analysis = f"Focus: \"{req.question.strip()}\" — {analysis}"

        top_out = outliers[0].region_name if outliers else "Top outlier"
        takeaway = (
            f"Inspect {top_out} locally for structural cost-of-living, tourism, or industrial concentration effects."
        )

        provider_mode: str = "deterministic-economist"
        model_used = "ols-residual-analyst-v1"
        llm_res = self._try_llm_synthesis(
            system=(
                "You are a quantitative econometric analyst. Return strict JSON with keys "
                "'headline', 'analysis', 'takeaway' explaining the OLS residuals without inventing numbers."
            ),
            payload={
                "task": "explain_regression",
                "x_label": cmp.x_label,
                "y_label": cmp.y_label,
                "year": cmp.year,
                "pearson_r": r_val,
                "r_squared": r_sq,
                "question": req.question,
                "outliers": [o.model_dump() for o in outliers],
            },
            requested_model=req.model,
            byok_key=byok_key,
            client_id=client_id,
        )
        if llm_res is not None:
            parsed, provider_mode, model_used = llm_res
            headline = str(parsed.get("headline") or headline)[:140]
            analysis = str(parsed.get("analysis") or analysis)[:600]
            takeaway = str(parsed.get("takeaway") or takeaway)[:280]

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return RegressionExplainResponse(
            scope=req.scope,
            x_label=cmp.x_label,
            y_label=cmp.y_label,
            year=cmp.year,
            pearson_r=cmp.pearson_r,
            r_squared=r_sq,
            slope=cmp.slope,
            headline=headline,
            analysis=analysis,
            outliers=outliers,
            takeaway=takeaway,
            provider_mode=provider_mode,  # type: ignore[arg-type]
            model=model_used,
            compute_ms=elapsed_ms,
        )

    def _latest_region_row(
        self, df: pl.DataFrame, region_code: str, target_year: int | None
    ) -> tuple[dict[str, Any], str, int]:
        sub = df.filter(pl.col("region_code") == region_code).sort("year", descending=True)
        if sub.height == 0:
            raise ValueError(f"Unknown region code '{region_code}'.")
        if target_year is not None:
            exact = sub.filter(pl.col("year") == target_year)
            if exact.height > 0:
                row = exact.to_dicts()[0]
                return row, str(row["region_name"]), int(row["year"])
        # Pick most recent year with good metric coverage (>= 3 non-null numeric metrics)
        for cand in sub.to_dicts():
            non_null_metrics = sum(
                1 for k, v in cand.items() if k not in ("region_code", "region_name", "year") and v is not None
            )
            if non_null_metrics >= 3:
                return cand, str(cand["region_name"]), int(cand["year"])
        row = sub.to_dicts()[0]
        return row, str(row["region_name"]), int(row["year"])

    def _try_llm_synthesis(
        self,
        system: str,
        payload: dict[str, Any],
        requested_model: str | None,
        byok_key: str | None,
        client_id: str | None,
    ) -> tuple[dict[str, Any], str, str] | None:
        has_byok = bool(byok_key and byok_key.strip())
        api_key = (byok_key or "").strip() or self.settings.openrouter_api_key.strip()
        if not api_key:
            return None
        if not has_byok:
            allowed, _ = self.copilot._consume_quota(client_id or "anonymous")
            if not allowed:
                return None

        model = self.copilot._resolve_model(requested_model, has_byok)
        mode = "openrouter-byok" if has_byok else "openrouter-server"
        try:
            with httpx.Client(timeout=8.0) as client:
                resp = client.post(
                    "https://openrouter.ai/api/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "HTTP-Referer": self.settings.openrouter_site_url,
                        "X-Title": self.settings.openrouter_app_name,
                    },
                    json={
                        "model": model,
                        "temperature": 0.15,
                        "max_tokens": 350,
                        "messages": [
                            {"role": "system", "content": system},
                            {"role": "user", "content": json.dumps(payload)},
                        ],
                    },
                )
                resp.raise_for_status()
                content = str(resp.json()["choices"][0]["message"]["content"]).strip()
                if content.startswith("```"):
                    content = content.strip("`").replace("json\n", "", 1).strip()
                return json.loads(content), mode, model
        except Exception as exc:
            logger.debug("RegionalAi OpenRouter fallback cleanly triggered: %s", exc)
            return None
