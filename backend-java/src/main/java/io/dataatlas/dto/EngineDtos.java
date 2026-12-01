package io.dataatlas.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;
import java.util.Map;

public final class EngineDtos {
    private EngineDtos() {}

    public record IndicatorDefinition(
            String key,
            String label,
            String unit,
            String scope,
            String source,
            String description,
            @JsonProperty("min_year") int minYear,
            @JsonProperty("max_year") int maxYear,
            @JsonProperty("higher_is_better") boolean higherIsBetter
    ) {}

    public record DatasetCatalogItem(
            @JsonProperty("dataset_id") String datasetId,
            String title,
            String scope,
            String publisher,
            String license,
            @JsonProperty("source_url") String sourceUrl,
            @JsonProperty("row_count") int rowCount,
            @JsonProperty("min_year") int minYear,
            @JsonProperty("max_year") int maxYear,
            @JsonProperty("last_synced_at") long lastSyncedAt,
            List<String> indicators
    ) {}

    public record CatalogResponse(
            List<DatasetCatalogItem> datasets,
            List<IndicatorDefinition> indicators,
            List<String> tables
    ) {}

    public record IndicatorPoint(
            @JsonProperty("region_code") String regionCode,
            @JsonProperty("region_name") String regionName,
            int year,
            double value,
            @JsonProperty("yoy_change_pct") Double yoyChangePct,
            Integer rank
    ) {}

    public record IndicatorSummaryResponse(
            String scope,
            String indicator,
            @JsonProperty("indicator_label") String indicatorLabel,
            String unit,
            @JsonProperty("selected_year") int selectedYear,
            @JsonProperty("available_years") List<Integer> availableYears,
            @JsonProperty("data_source") String dataSource,
            @JsonProperty("query_ms") double queryMs,
            @JsonProperty("national_or_eu_avg") Double nationalOrEuAvg,
            @JsonProperty("min_value") Double minValue,
            @JsonProperty("max_value") Double maxValue,
            List<IndicatorPoint> ranking,
            List<IndicatorPoint> series
    ) {}

    public record CorrelationPoint(
            @JsonProperty("region_code") String regionCode,
            @JsonProperty("region_name") String regionName,
            @JsonProperty("x_value") double xValue,
            @JsonProperty("y_value") double yValue,
            String quadrant
    ) {}

    public record CompareIndicatorsResponse(
            String scope,
            @JsonProperty("x_indicator") String xIndicator,
            @JsonProperty("x_label") String xLabel,
            @JsonProperty("x_unit") String xUnit,
            @JsonProperty("y_indicator") String yIndicator,
            @JsonProperty("y_label") String yLabel,
            @JsonProperty("y_unit") String yUnit,
            int year,
            @JsonProperty("pearson_r") Double pearsonR,
            Double slope,
            @JsonProperty("data_source") String dataSource,
            @JsonProperty("query_ms") double queryMs,
            List<CorrelationPoint> points
    ) {}

    public record GeoJsonResponse(
            String scope,
            String indicator,
            @JsonProperty("indicator_label") String indicatorLabel,
            String unit,
            int year,
            @JsonProperty("min_value") double minValue,
            @JsonProperty("max_value") double maxValue,
            @JsonProperty("data_source") String dataSource,
            Map<String, Object> geojson
    ) {}

    public record SqlQueryRequest(String sql) {}

    public record SqlQueryResponse(
            @JsonProperty("validated_sql") String validatedSql,
            List<String> columns,
            List<Map<String, Object>> rows,
            @JsonProperty("row_count") int rowCount,
            @JsonProperty("execution_ms") double executionMs,
            String engine,
            @JsonProperty("safety_checks") List<String> safetyChecks
    ) {}

    public record BenchmarkEngineStat(
            String engine,
            int iterations,
            @JsonProperty("avg_ms") double avgMs,
            @JsonProperty("min_ms") double minMs,
            @JsonProperty("max_ms") double maxMs,
            @JsonProperty("rows_scanned") int rowsScanned,
            @JsonProperty("rows_per_sec") double rowsPerSec
    ) {}

    public record BenchmarkResponse(
            String scope,
            @JsonProperty("parquet_bytes") long parquetBytes,
            @JsonProperty("row_count") int rowCount,
            BenchmarkEngineStat duckdb,
            BenchmarkEngineStat polars,
            @JsonProperty("speedup_note") String speedupNote
    ) {}

    public record CopilotAskPayload(
            String question,
            String scope,
            String model
    ) {}

    public record CopilotAskResponse(
            String scope,
            @JsonProperty("provider_mode") String providerMode,
            String model,
            boolean cached,
            @JsonProperty("demo_quota_remaining") Integer demoQuotaRemaining,
            String answer,
            @JsonProperty("generated_sql") String generatedSql,
            List<String> columns,
            List<Map<String, Object>> rows,
            @JsonProperty("row_count") int rowCount,
            @JsonProperty("execution_ms") double executionMs,
            @JsonProperty("chart_suggestion") String chartSuggestion,
            @JsonProperty("x_field") String xField,
            @JsonProperty("y_field") String yField,
            @JsonProperty("fallback_reason") String fallbackReason
    ) {}

    public record CopilotStatusResponse(
            @JsonProperty("openrouter_server_configured") boolean openrouterServerConfigured,
            @JsonProperty("default_model") String defaultModel,
            @JsonProperty("free_only_guard_enabled") boolean freeOnlyGuardEnabled,
            @JsonProperty("demo_daily_limit") int demoDailyLimit,
            @JsonProperty("demo_remaining_today") int demoRemainingToday,
            @JsonProperty("free_model_presets") List<String> freeModelPresets,
            @JsonProperty("allowed_tables") Map<String, List<String>> allowedTables,
            @JsonProperty("privacy_notice") String privacyNotice
    ) {}

    public record IngestionSyncPayload(String dataset) {}

    public record IngestionSyncResponse(
            String dataset,
            String status,
            @JsonProperty("spain_rows") int spainRows,
            @JsonProperty("europe_rows") int europeRows,
            @JsonProperty("duration_ms") double durationMs,
            @JsonProperty("synced_at") long syncedAt,
            List<String> details
    ) {}

    public record SqlVerifyResponse(
            boolean valid,
            @JsonProperty("sanitized_sql") String sanitizedSql,
            @JsonProperty("rejection_reason") String rejectionReason,
            List<String> checks
    ) {}

    public record RegionComparePayload(
            String scope,
            @JsonProperty("region_a") String regionA,
            @JsonProperty("region_b") String regionB,
            Integer year,
            String question,
            String model
    ) {}

    public record RegionScorecardItem(
            String indicator,
            String label,
            String unit,
            @JsonProperty("value_a") Double valueA,
            @JsonProperty("value_b") Double valueB,
            @JsonProperty("delta_pct") Double deltaPct,
            String leader
    ) {}

    public record RegionCompareResponse(
            String scope,
            @JsonProperty("region_a_code") String regionACode,
            @JsonProperty("region_a_name") String regionAName,
            @JsonProperty("region_b_code") String regionBCode,
            @JsonProperty("region_b_name") String regionBName,
            int year,
            String headline,
            String analysis,
            List<RegionScorecardItem> scorecards,
            String takeaway,
            @JsonProperty("provider_mode") String providerMode,
            String model,
            @JsonProperty("compute_ms") double computeMs
    ) {}

    public record RegressionExplainPayload(
            String scope,
            @JsonProperty("x_indicator") String xIndicator,
            @JsonProperty("y_indicator") String yIndicator,
            Integer year,
            String question,
            String model
    ) {}

    public record OutlierRegionItem(
            @JsonProperty("region_code") String regionCode,
            @JsonProperty("region_name") String regionName,
            @JsonProperty("x_value") double xValue,
            @JsonProperty("y_value") double yValue,
            @JsonProperty("predicted_y") double predictedY,
            double residual,
            String status
    ) {}

    public record RegressionExplainResponse(
            String scope,
            @JsonProperty("x_label") String xLabel,
            @JsonProperty("y_label") String yLabel,
            int year,
            @JsonProperty("pearson_r") Double pearsonR,
            @JsonProperty("r_squared") Double rSquared,
            Double slope,
            String headline,
            String analysis,
            List<OutlierRegionItem> outliers,
            String takeaway,
            @JsonProperty("provider_mode") String providerMode,
            String model,
            @JsonProperty("compute_ms") double computeMs
    ) {}
}
