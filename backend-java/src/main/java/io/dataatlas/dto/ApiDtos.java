package io.dataatlas.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;

public final class ApiDtos {
    private ApiDtos() {}

    public record DemoLoginResponse(
            String accessToken,
            String tokenType,
            String username,
            long expiresInSeconds
    ) {}

    public record AuthMeResponse(boolean authenticated, String username) {}

    public record CreateSavedReportRequest(
            @NotBlank @Size(max = 140) String title,
            @NotBlank @Pattern(regexp = "^(spain_ccaa|europe)$") String scope,
            @NotBlank @Pattern(regexp = "^[a-z0-9_]{3,48}$") String xIndicator,
            @NotBlank @Pattern(regexp = "^[a-z0-9_]{3,48}$") String yIndicator,
            @NotBlank @Pattern(regexp = "^(scatter|bar|line|table)$") String chartType,
            @Min(2018) @Max(2026) int targetYear,
            @Size(max = 1500) String sqlQuery,
            @Size(max = 400) String notes
    ) {}

    public record SavedReportView(
            Long id,
            String ownerUsername,
            String title,
            String scope,
            String xIndicator,
            String yIndicator,
            String chartType,
            int targetYear,
            String sqlQuery,
            String notes,
            Instant createdAt
    ) {}

    public record GeoLookupResult(
            String scope,
            String regionCode,
            String regionName,
            String countryCode,
            double areaKm2,
            String engine
    ) {}

    public record RegionSummary(
            String regionCode,
            String regionName,
            String scope,
            String countryCode,
            double centroidLat,
            double centroidLon
    ) {}

    public record RegionMetricSlice(
            String indicator,
            String label,
            String unit,
            int year,
            double value
    ) {}

    public record IngestionRunView(
            Long id,
            String dataset,
            String status,
            int spainRows,
            int europeRows,
            double durationMs,
            String details,
            Instant syncedAt
    ) {}
}
