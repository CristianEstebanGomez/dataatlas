package io.dataatlas.client;

import io.dataatlas.config.AppProperties;
import io.dataatlas.dto.EngineDtos.BenchmarkResponse;
import io.dataatlas.dto.EngineDtos.CatalogResponse;
import io.dataatlas.dto.EngineDtos.CompareIndicatorsResponse;
import io.dataatlas.dto.EngineDtos.CopilotAskPayload;
import io.dataatlas.dto.EngineDtos.CopilotAskResponse;
import io.dataatlas.dto.EngineDtos.CopilotStatusResponse;
import io.dataatlas.dto.EngineDtos.GeoJsonResponse;
import io.dataatlas.dto.EngineDtos.IndicatorSummaryResponse;
import io.dataatlas.dto.EngineDtos.IngestionSyncPayload;
import io.dataatlas.dto.EngineDtos.IngestionSyncResponse;
import io.dataatlas.dto.EngineDtos.RegionComparePayload;
import io.dataatlas.dto.EngineDtos.RegionCompareResponse;
import io.dataatlas.dto.EngineDtos.RegressionExplainPayload;
import io.dataatlas.dto.EngineDtos.RegressionExplainResponse;
import io.dataatlas.dto.EngineDtos.SqlQueryRequest;
import io.dataatlas.dto.EngineDtos.SqlQueryResponse;
import io.dataatlas.dto.EngineDtos.SqlVerifyResponse;
import io.github.resilience4j.circuitbreaker.annotation.CircuitBreaker;
import java.net.http.HttpClient;
import java.time.Duration;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

@Component
public class PythonEngineClient {

    private final RestClient restClient;

    public PythonEngineClient(AppProperties properties) {
        HttpClient httpClient = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(5))
                .build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(30));

        this.restClient = RestClient.builder()
                .baseUrl(properties.engineUrl())
                .requestFactory(requestFactory)
                .build();
    }

    @CircuitBreaker(name = "pythonEngine")
    public CatalogResponse getCatalog() {
        return restClient.get()
                .uri("/engine/catalog")
                .retrieve()
                .body(CatalogResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public IndicatorSummaryResponse getIndicators(String scope, String indicator, Integer year, String regions) {
        return restClient.get()
                .uri(uriBuilder -> {
                    var b = uriBuilder.path("/engine/indicators")
                            .queryParam("scope", scope)
                            .queryParam("indicator", indicator);
                    if (year != null) {
                        b.queryParam("year", year);
                    }
                    if (regions != null && !regions.isBlank()) {
                        b.queryParam("regions", regions);
                    }
                    return b.build();
                })
                .retrieve()
                .body(IndicatorSummaryResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public CompareIndicatorsResponse compareIndicators(String scope, String xIndicator, String yIndicator, Integer year) {
        return restClient.get()
                .uri(uriBuilder -> {
                    var b = uriBuilder.path("/engine/compare")
                            .queryParam("scope", scope)
                            .queryParam("x_indicator", xIndicator)
                            .queryParam("y_indicator", yIndicator);
                    if (year != null) {
                        b.queryParam("year", year);
                    }
                    return b.build();
                })
                .retrieve()
                .body(CompareIndicatorsResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public GeoJsonResponse getGeoJson(String scope, String indicator, Integer year) {
        return restClient.get()
                .uri(uriBuilder -> {
                    var b = uriBuilder.path("/engine/geojson")
                            .queryParam("scope", scope)
                            .queryParam("indicator", indicator);
                    if (year != null) {
                        b.queryParam("year", year);
                    }
                    return b.build();
                })
                .retrieve()
                .body(GeoJsonResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public BenchmarkResponse runBenchmark(String scope, int iterations) {
        return restClient.get()
                .uri("/engine/benchmark?scope={scope}&iterations={iterations}", scope, iterations)
                .retrieve()
                .body(BenchmarkResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public SqlQueryResponse executeSql(SqlQueryRequest request) {
        return restClient.post()
                .uri("/engine/query/sql")
                .contentType(MediaType.APPLICATION_JSON)
                .body(request)
                .retrieve()
                .body(SqlQueryResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public CopilotStatusResponse getCopilotStatus(String clientId) {
        return restClient.get()
                .uri("/engine/agent/status")
                .headers(headers -> {
                    if (clientId != null && !clientId.isBlank()) {
                        headers.set("X-Client-Id", clientId);
                    }
                })
                .retrieve()
                .body(CopilotStatusResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public CopilotAskResponse askCopilot(CopilotAskPayload payload, String byokKey, String clientId) {
        return restClient.post()
                .uri("/engine/agent/ask")
                .contentType(MediaType.APPLICATION_JSON)
                .headers(headers -> {
                    if (byokKey != null && !byokKey.isBlank()) {
                        headers.set("X-OpenRouter-Key", byokKey);
                    }
                    if (clientId != null && !clientId.isBlank()) {
                        headers.set("X-Client-Id", clientId);
                    }
                })
                .body(payload)
                .retrieve()
                .body(CopilotAskResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public ResponseEntity<byte[]> exportDataset(String format, String scope, String indicator, Integer year) {
        return restClient.get()
                .uri(uriBuilder -> {
                    var b = uriBuilder.path("/engine/export")
                            .queryParam("format", format)
                            .queryParam("scope", scope)
                            .queryParam("indicator", indicator);
                    if (year != null) {
                        b.queryParam("year", year);
                    }
                    return b.build();
                })
                .retrieve()
                .toEntity(byte[].class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public IngestionSyncResponse triggerSync(IngestionSyncPayload payload) {
        return restClient.post()
                .uri("/engine/ingest/sync")
                .contentType(MediaType.APPLICATION_JSON)
                .body(payload)
                .retrieve()
                .body(IngestionSyncResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public SqlVerifyResponse verifySql(SqlQueryRequest request) {
        return restClient.post()
                .uri("/engine/query/sql/verify")
                .contentType(MediaType.APPLICATION_JSON)
                .body(request)
                .retrieve()
                .body(SqlVerifyResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public RegionCompareResponse compareRegionsAi(RegionComparePayload payload, String byokKey, String clientId) {
        return restClient.post()
                .uri("/engine/agent/compare-regions")
                .contentType(MediaType.APPLICATION_JSON)
                .headers(headers -> {
                    if (byokKey != null && !byokKey.isBlank()) {
                        headers.set("X-OpenRouter-Key", byokKey);
                    }
                    if (clientId != null && !clientId.isBlank()) {
                        headers.set("X-Client-Id", clientId);
                    }
                })
                .body(payload)
                .retrieve()
                .body(RegionCompareResponse.class);
    }

    @CircuitBreaker(name = "pythonEngine")
    public RegressionExplainResponse explainRegressionAi(
            RegressionExplainPayload payload,
            String byokKey,
            String clientId
    ) {
        return restClient.post()
                .uri("/engine/agent/explain-regression")
                .contentType(MediaType.APPLICATION_JSON)
                .headers(headers -> {
                    if (byokKey != null && !byokKey.isBlank()) {
                        headers.set("X-OpenRouter-Key", byokKey);
                    }
                    if (clientId != null && !clientId.isBlank()) {
                        headers.set("X-Client-Id", clientId);
                    }
                })
                .body(payload)
                .retrieve()
                .body(RegressionExplainResponse.class);
    }
}
