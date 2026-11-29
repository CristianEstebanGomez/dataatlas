package io.dataatlas.web;

import io.dataatlas.client.PythonEngineClient;
import io.dataatlas.dto.ApiDtos.CreateSavedReportRequest;
import io.dataatlas.dto.ApiDtos.GeoLookupResult;
import io.dataatlas.dto.ApiDtos.IngestionRunView;
import io.dataatlas.dto.ApiDtos.RegionMetricSlice;
import io.dataatlas.dto.ApiDtos.RegionSummary;
import io.dataatlas.dto.ApiDtos.SavedReportView;
import io.dataatlas.dto.EngineDtos.CatalogResponse;
import io.dataatlas.dto.EngineDtos.CompareIndicatorsResponse;
import io.dataatlas.dto.EngineDtos.IndicatorPoint;
import io.dataatlas.dto.EngineDtos.IndicatorSummaryResponse;
import io.dataatlas.repo.IngestionRunRepository;
import io.dataatlas.service.SavedReportService;
import io.dataatlas.service.SpatialGeoService;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.graphql.data.method.annotation.Argument;
import org.springframework.graphql.data.method.annotation.BatchMapping;
import org.springframework.graphql.data.method.annotation.MutationMapping;
import org.springframework.graphql.data.method.annotation.QueryMapping;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Controller;

@Controller
public class GraphQlDataController {

    private final PythonEngineClient engineClient;
    private final SpatialGeoService geoService;
    private final SavedReportService reportService;
    private final IngestionRunRepository ingestionRepo;

    public GraphQlDataController(
            PythonEngineClient engineClient,
            SpatialGeoService geoService,
            SavedReportService reportService,
            IngestionRunRepository ingestionRepo
    ) {
        this.engineClient = engineClient;
        this.geoService = geoService;
        this.reportService = reportService;
        this.ingestionRepo = ingestionRepo;
    }

    @QueryMapping
    public CatalogResponse catalog() {
        return engineClient.getCatalog();
    }

    @QueryMapping
    public IndicatorSummaryResponse indicatorSeries(
            @Argument String scope,
            @Argument String indicator,
            @Argument Integer year
    ) {
        return engineClient.getIndicators(scope, indicator, year, null);
    }

    @QueryMapping
    public CompareIndicatorsResponse compareIndicators(
            @Argument String scope,
            @Argument String xIndicator,
            @Argument String yIndicator,
            @Argument Integer year
    ) {
        return engineClient.compareIndicators(scope, xIndicator, yIndicator, year);
    }

    @QueryMapping
    public List<RegionSummary> regions(@Argument String scope) {
        return geoService.listRegions(scope);
    }

    @QueryMapping
    public GeoLookupResult regionAtPoint(@Argument double lat, @Argument double lon) {
        return geoService.lookupPoint(lat, lon).orElse(null);
    }

    @QueryMapping
    public List<SavedReportView> savedReports() {
        return reportService.listAll();
    }

    @QueryMapping
    public List<IngestionRunView> ingestionRuns() {
        return ingestionRepo.findTop20ByOrderBySyncedAtDesc().stream()
                .map(r -> new IngestionRunView(
                        r.getId(), r.getDataset(), r.getStatus(), r.getSpainRows(),
                        r.getEuropeRows(), r.getDurationMs(), r.getDetails(), r.getSyncedAt()
                ))
                .toList();
    }

    @BatchMapping(typeName = "RegionSummary", field = "latestMetrics")
    public Map<RegionSummary, List<RegionMetricSlice>> latestMetrics(List<RegionSummary> regions) {
        Map<RegionSummary, List<RegionMetricSlice>> out = new HashMap<>();
        if (regions == null || regions.isEmpty()) {
            return out;
        }
        Map<String, List<RegionSummary>> byScope = regions.stream().collect(Collectors.groupingBy(RegionSummary::scope));
        for (Map.Entry<String, List<RegionSummary>> entry : byScope.entrySet()) {
            String scope = entry.getKey();
            List<String> keys = "europe".equals(scope)
                    ? List.of("gdp_per_capita_eur", "unemployment_rate_pct", "house_price_index")
                    : List.of("avg_annual_salary_eur", "house_price_index", "unemployment_rate_pct");

            Map<String, List<RegionMetricSlice>> slicesByCode = new HashMap<>();
            for (String indKey : keys) {
                try {
                    IndicatorSummaryResponse summary = engineClient.getIndicators(scope, indKey, null, null);
                    if (summary != null && summary.ranking() != null) {
                        for (IndicatorPoint pt : summary.ranking()) {
                            slicesByCode.computeIfAbsent(pt.regionCode(), k -> new ArrayList<>())
                                    .add(new RegionMetricSlice(
                                            summary.indicator(),
                                            summary.indicatorLabel(),
                                            summary.unit(),
                                            pt.year(),
                                            pt.value()
                                    ));
                        }
                    }
                } catch (Exception ignored) {
                    // Gracefully omit unreachable indicator slices per batch
                }
            }
            for (RegionSummary r : entry.getValue()) {
                out.put(r, slicesByCode.getOrDefault(r.regionCode(), List.of()));
            }
        }
        return out;
    }

    @MutationMapping
    @PreAuthorize("isAuthenticated()")
    public SavedReportView createSavedReport(Authentication auth, @Argument CreateSavedReportRequest input) {
        return reportService.create(auth.getName(), input);
    }

    @MutationMapping
    @PreAuthorize("isAuthenticated()")
    public boolean deleteSavedReport(Authentication auth, @Argument Long id) {
        reportService.delete(auth.getName(), id);
        return true;
    }
}
