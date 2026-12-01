package io.dataatlas.web;

import io.dataatlas.client.PythonEngineClient;
import io.dataatlas.domain.IngestionRunEntity;
import io.dataatlas.dto.ApiDtos.IngestionRunView;
import io.dataatlas.dto.EngineDtos.BenchmarkResponse;
import io.dataatlas.dto.EngineDtos.CatalogResponse;
import io.dataatlas.dto.EngineDtos.CompareIndicatorsResponse;
import io.dataatlas.dto.EngineDtos.GeoJsonResponse;
import io.dataatlas.dto.EngineDtos.IndicatorSummaryResponse;
import io.dataatlas.dto.EngineDtos.IngestionSyncPayload;
import io.dataatlas.dto.EngineDtos.IngestionSyncResponse;
import io.dataatlas.dto.EngineDtos.SqlQueryRequest;
import io.dataatlas.dto.EngineDtos.SqlQueryResponse;
import io.dataatlas.dto.EngineDtos.SqlVerifyResponse;
import io.dataatlas.repo.IngestionRunRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import java.time.Instant;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class DataExplorerController {

    private final PythonEngineClient engineClient;
    private final IngestionRunRepository ingestionRepo;

    public DataExplorerController(PythonEngineClient engineClient, IngestionRunRepository ingestionRepo) {
        this.engineClient = engineClient;
        this.ingestionRepo = ingestionRepo;
    }

    @GetMapping("/catalog")
    public CatalogResponse getCatalog() {
        return engineClient.getCatalog();
    }

    @GetMapping("/indicators")
    public IndicatorSummaryResponse getIndicators(
            @RequestParam(defaultValue = "spain_ccaa") String scope,
            @RequestParam(defaultValue = "avg_annual_salary_eur") String indicator,
            @RequestParam(required = false) Integer year,
            @RequestParam(required = false) String regions
    ) {
        return engineClient.getIndicators(scope, indicator, year, regions);
    }

    @GetMapping("/compare")
    public CompareIndicatorsResponse compareIndicators(
            @RequestParam(defaultValue = "spain_ccaa") String scope,
            @RequestParam(defaultValue = "avg_annual_salary_eur") String xIndicator,
            @RequestParam(defaultValue = "house_price_index") String yIndicator,
            @RequestParam(required = false) Integer year
    ) {
        return engineClient.compareIndicators(scope, xIndicator, yIndicator, year);
    }

    @GetMapping("/geojson")
    public GeoJsonResponse getGeoJson(
            @RequestParam(defaultValue = "spain_ccaa") String scope,
            @RequestParam(defaultValue = "avg_annual_salary_eur") String indicator,
            @RequestParam(required = false) Integer year
    ) {
        return engineClient.getGeoJson(scope, indicator, year);
    }

    @GetMapping("/benchmark")
    public BenchmarkResponse runBenchmark(
            @RequestParam(defaultValue = "spain_ccaa") String scope,
            @RequestParam(defaultValue = "8") int iterations
    ) {
        return engineClient.runBenchmark(scope, iterations);
    }

    @PostMapping("/query/sql")
    public SqlQueryResponse executeSql(@Valid @RequestBody SqlQueryPayload body) {
        return engineClient.executeSql(new SqlQueryRequest(body.sql()));
    }

    @PostMapping("/query/sql/verify")
    public SqlVerifyResponse verifySql(@Valid @RequestBody SqlQueryPayload body) {
        return engineClient.verifySql(new SqlQueryRequest(body.sql()));
    }

    @GetMapping("/export")
    public ResponseEntity<byte[]> exportDataset(
            @RequestParam(defaultValue = "csv") String format,
            @RequestParam(defaultValue = "spain_ccaa") String scope,
            @RequestParam(defaultValue = "avg_annual_salary_eur") String indicator,
            @RequestParam(required = false) Integer year
    ) {
        return engineClient.exportDataset(format, scope, indicator, year);
    }

    @PostMapping("/ingest/sync")
    public IngestionSyncResponse syncLive(@Valid @RequestBody SyncRequestPayload req) {
        IngestionSyncResponse res = engineClient.triggerSync(new IngestionSyncPayload(req.dataset()));
        IngestionRunEntity run = new IngestionRunEntity();
        run.setDataset(res.dataset());
        run.setStatus(res.status());
        run.setSpainRows(res.spainRows());
        run.setEuropeRows(res.europeRows());
        run.setDurationMs(res.durationMs());
        run.setDetails(String.join(" | ", res.details()));
        run.setSyncedAt(Instant.ofEpochSecond(res.syncedAt()));
        ingestionRepo.save(run);
        return res;
    }

    @GetMapping("/ingest/history")
    public List<IngestionRunView> listSyncHistory() {
        return ingestionRepo.findTop20ByOrderBySyncedAtDesc().stream()
                .map(r -> new IngestionRunView(
                        r.getId(), r.getDataset(), r.getStatus(), r.getSpainRows(),
                        r.getEuropeRows(), r.getDurationMs(), r.getDetails(), r.getSyncedAt()
                ))
                .toList();
    }

    public record SqlQueryPayload(@NotBlank String sql) {}

    public record SyncRequestPayload(
            @NotBlank @Pattern(regexp = "^(all|ine|eurostat|worldbank)$") String dataset
    ) {}
}
