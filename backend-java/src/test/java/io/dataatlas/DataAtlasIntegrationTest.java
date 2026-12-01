package io.dataatlas;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.nullable;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import tools.jackson.databind.ObjectMapper;
import io.dataatlas.client.PythonEngineClient;
import io.dataatlas.dto.EngineDtos.CatalogResponse;
import io.dataatlas.dto.EngineDtos.CompareIndicatorsResponse;
import io.dataatlas.dto.EngineDtos.CopilotAskResponse;
import io.dataatlas.dto.EngineDtos.CopilotStatusResponse;
import io.dataatlas.dto.EngineDtos.CorrelationPoint;
import io.dataatlas.dto.EngineDtos.DatasetCatalogItem;
import io.dataatlas.dto.EngineDtos.IndicatorDefinition;
import io.dataatlas.dto.EngineDtos.IndicatorPoint;
import io.dataatlas.dto.EngineDtos.IndicatorSummaryResponse;
import io.dataatlas.dto.EngineDtos.OutlierRegionItem;
import io.dataatlas.dto.EngineDtos.RegionCompareResponse;
import io.dataatlas.dto.EngineDtos.RegionScorecardItem;
import io.dataatlas.dto.EngineDtos.RegressionExplainResponse;
import io.dataatlas.dto.EngineDtos.SqlQueryResponse;
import io.dataatlas.dto.EngineDtos.SqlVerifyResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.web.client.HttpClientErrorException;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Testcontainers
class DataAtlasIntegrationTest {

    @Container
    @ServiceConnection
    static PostgreSQLContainer<?> postgis = new PostgreSQLContainer<>(
            DockerImageName.parse("imresamu/postgis:16-3.5-alpine")
                    .asCompatibleSubstituteFor("postgres")
    ).withStartupTimeout(Duration.ofMinutes(3));

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @MockitoBean
    private PythonEngineClient pythonEngineClient;

    @BeforeEach
    void setupMocks() {
        when(pythonEngineClient.getCatalog()).thenReturn(new CatalogResponse(
                List.of(new DatasetCatalogItem(
                        "ine_eurostat_spain_ccaa",
                        "Spain CCAA Metrics",
                        "spain_ccaa",
                        "INE + Eurostat",
                        "CC-BY-4.0",
                        "https://servicios.ine.es/wstempus/js/ES/",
                        180,
                        2018,
                        2026,
                        1700000000L,
                        List.of("avg_annual_salary_eur", "house_price_index")
                )),
                List.of(new IndicatorDefinition(
                        "avg_annual_salary_eur",
                        "Salario Medio Anual",
                        "EUR",
                        "spain_ccaa",
                        "INE EAES",
                        "Ganancia media anual",
                        2018,
                        2024,
                        true
                )),
                List.of("spain_ccaa_metrics", "europe_macro_metrics", "dataset_catalog")
        ));

        when(pythonEngineClient.getIndicators(anyString(), anyString(), nullable(Integer.class), nullable(String.class)))
                .thenReturn(new IndicatorSummaryResponse(
                        "spain_ccaa",
                        "avg_annual_salary_eur",
                        "Salario Medio Anual",
                        "EUR",
                        2024,
                        List.of(2022, 2023, 2024),
                        "live",
                        1.42,
                        29540.26,
                        24000.0,
                        35000.0,
                        List.of(
                                new IndicatorPoint("ES30", "Madrid", 2024, 33100.0, 4.2, 1),
                                new IndicatorPoint("ES51", "Cataluña", 2024, 31200.0, 3.8, 2),
                                new IndicatorPoint("ES61", "Andalucía", 2024, 24800.0, 2.9, 3)
                        ),
                        List.of(new IndicatorPoint("ES30", "Madrid", 2024, 33100.0, 4.2, 1))
                ));

        when(pythonEngineClient.compareIndicators(anyString(), anyString(), anyString(), nullable(Integer.class)))
                .thenReturn(new CompareIndicatorsResponse(
                        "spain_ccaa",
                        "avg_annual_salary_eur",
                        "Salario Medio Anual",
                        "EUR",
                        "house_price_index",
                        "Índice Precio Vivienda (IPV)",
                        "Índice",
                        2024,
                        0.74,
                        0.0021,
                        "live",
                        2.1,
                        List.of(new CorrelationPoint("ES30", "Madrid", 33100.0, 91.2, "Alto X · Alto Y"))
                ));

        when(pythonEngineClient.getCopilotStatus(nullable(String.class))).thenReturn(new CopilotStatusResponse(
                false,
                "openrouter/free",
                true,
                20,
                19,
                List.of("openrouter/free"),
                Map.of("spain_ccaa_metrics", List.of("region_name", "avg_annual_salary_eur")),
                "Public telemetry only"
        ));

        when(pythonEngineClient.askCopilot(any(), nullable(String.class), nullable(String.class))).thenReturn(
                new CopilotAskResponse(
                        "spain_ccaa",
                        "deterministic-nl2sql",
                        "nl2sql-duckdb-v1",
                        false,
                        19,
                        "Madrid leads in 2024 average salary.",
                        "SELECT region_name, avg_annual_salary_eur FROM spain_ccaa_metrics LIMIT 5",
                        List.of("region_name", "avg_annual_salary_eur"),
                        List.of(Map.of("region_name", "Madrid", "avg_annual_salary_eur", 33100.0)),
                        1,
                        1.8,
                        "bar",
                        "region_name",
                        "avg_annual_salary_eur",
                        null
                )
        );

        when(pythonEngineClient.verifySql(any())).thenAnswer(inv -> {
            io.dataatlas.dto.EngineDtos.SqlQueryRequest req = inv.getArgument(0);
            if (req.sql().toUpperCase().contains("DROP")) {
                return new SqlVerifyResponse(false, null, "Only SELECT statements are permitted.", List.of("AST check"));
            }
            return new SqlVerifyResponse(true, req.sql(), null, List.of("AST check"));
        });

        when(pythonEngineClient.compareRegionsAi(any(), nullable(String.class), nullable(String.class)))
                .thenReturn(new RegionCompareResponse(
                        "spain_ccaa",
                        "ES30",
                        "Madrid",
                        "ES51",
                        "Cataluña",
                        2024,
                        "Madrid vs Cataluña (2024)",
                        "Madrid leads on gross wages while Cataluña maintains slightly lower effort ratio.",
                        List.of(new RegionScorecardItem("avg_annual_salary_eur", "Salario", "EUR", 33100.0, 31200.0, 6.09, "Madrid")),
                        "Benchmark industrial productivity.",
                        "deterministic-economist",
                        "regional-economist-polars-v1",
                        1.4
                ));

        when(pythonEngineClient.explainRegressionAi(any(), nullable(String.class), nullable(String.class)))
                .thenReturn(new RegressionExplainResponse(
                        "spain_ccaa",
                        "Salario Medio Anual",
                        "Índice Precio Vivienda (IPV)",
                        2024,
                        0.74,
                        0.55,
                        0.0021,
                        "Strong positive fit",
                        "Madrid and Baleares sit above trendline due to tight supply.",
                        List.of(new OutlierRegionItem("ES30", "Madrid", 33100.0, 91.2, 85.0, 6.2, "above-trend")),
                        "Target affordable supply.",
                        "deterministic-economist",
                        "ols-residual-analyst-v1",
                        1.7
                ));
    }

    private String loginDemoJwt() throws Exception {
        MvcResult login = mockMvc.perform(post("/api/v1/auth/demo-login"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andReturn();
        return objectMapper.readTree(login.getResponse().getContentAsString()).get("accessToken").asText();
    }

    @Test
    void postgisSpatialPointLookupResolvesMadridAndRejectsOcean() throws Exception {
        mockMvc.perform(get("/api/v1/geo/lookup").param("lat", "40.42").param("lon", "-3.70"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.regionCode").value("ES30"))
                .andExpect(jsonPath("$.regionName").value("Madrid"))
                .andExpect(jsonPath("$.engine").value("postgis"));

        mockMvc.perform(get("/api/v1/geo/lookup").param("lat", "10.0").param("lon", "-40.0"))
                .andExpect(status().isNotFound());
    }

    @Test
    void savedReportsRequireJwtAndGraphQlBatchMappingResolvesRegions() throws Exception {
        mockMvc.perform(post("/api/v1/reports")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title":"Unauth","scope":"spain_ccaa","xIndicator":"avg_annual_salary_eur","yIndicator":"house_price_index","chartType":"scatter","targetYear":2024}
                                """))
                .andExpect(status().isUnauthorized());

        String token = loginDemoJwt();

        MvcResult created = mockMvc.perform(post("/api/v1/reports")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title":"Salario vs IPV","scope":"spain_ccaa","xIndicator":"avg_annual_salary_eur","yIndicator":"house_price_index","chartType":"scatter","targetYear":2024,"notes":"Integration test"}
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.ownerUsername").value("demo-analyst"))
                .andReturn();

        long reportId = objectMapper.readTree(created.getResponse().getContentAsString()).get("id").asLong();

        String gqlQuery = objectMapper.writeValueAsString(Map.of("query", """
                query {
                  regions(scope: "spain_ccaa") {
                    regionCode
                    regionName
                    latestMetrics {
                      indicator
                      value
                    }
                  }
                  regionAtPoint(lat: 40.42, lon: -3.70) {
                    regionCode
                    engine
                  }
                  savedReports {
                    title
                  }
                }
                """));

        mockMvc.perform(post("/graphql")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(gqlQuery))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.errors").doesNotExist())
                .andExpect(jsonPath("$.data.regions[0].latestMetrics[0].value").isNumber())
                .andExpect(jsonPath("$.data.regionAtPoint.regionCode").value("ES30"))
                .andExpect(jsonPath("$.data.savedReports[0].title").isNotEmpty());

        mockMvc.perform(delete("/api/v1/reports/{id}", reportId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isNoContent());
    }

    @Test
    void sqlSandbox400PassesThroughCleanlyAndAgentWorks() throws Exception {
        when(pythonEngineClient.executeSql(any())).thenThrow(
                HttpClientErrorException.BadRequest.create(
                        org.springframework.http.HttpStatus.BAD_REQUEST,
                        "Bad Request",
                        HttpHeaders.EMPTY,
                        "{\"detail\":\"Only SELECT statements are permitted\"}".getBytes(StandardCharsets.UTF_8),
                        StandardCharsets.UTF_8
                )
        );

        MvcResult err = mockMvc.perform(post("/api/v1/query/sql")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"sql":"DROP TABLE spain_ccaa_metrics"}
                                """))
                .andExpect(status().isBadRequest())
                .andReturn();
        assertThat(err.getResponse().getContentAsString()).contains("SQL_OR_QUERY_REJECTED");

        mockMvc.perform(post("/api/v1/agent/ask")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"question":"Comunidades con mayor salario en 2024","scope":"spain_ccaa"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.provider_mode").value("deterministic-nl2sql"))
                .andExpect(jsonPath("$.row_count").value(1));

        mockMvc.perform(post("/api/v1/query/sql/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"sql":"DROP TABLE spain_ccaa_metrics"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.rejection_reason").isNotEmpty());

        mockMvc.perform(post("/api/v1/agent/compare-regions")
                        .header("X-OpenRouter-Key", "sk-or-test-da")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"scope":"spain_ccaa","region_a":"ES30","region_b":"ES51","question":"Wage balance"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.region_a_name").value("Madrid"))
                .andExpect(jsonPath("$.scorecards[0].leader").value("Madrid"));

        mockMvc.perform(post("/api/v1/agent/explain-regression")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"scope":"spain_ccaa","x_indicator":"avg_annual_salary_eur","y_indicator":"house_price_index"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.outliers[0].region_name").value("Madrid"));
    }
}
