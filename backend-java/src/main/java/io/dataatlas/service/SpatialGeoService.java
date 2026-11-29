package io.dataatlas.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.dataatlas.client.PythonEngineClient;
import io.dataatlas.dto.ApiDtos.GeoLookupResult;
import io.dataatlas.dto.ApiDtos.RegionSummary;
import io.dataatlas.dto.EngineDtos.GeoJsonResponse;
import io.dataatlas.repo.SpatialRegionJdbcRepository;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

@Service
public class SpatialGeoService {

    private static final Logger log = LoggerFactory.getLogger(SpatialGeoService.class);
    private final SpatialRegionJdbcRepository regionRepository;
    private final PythonEngineClient engineClient;
    private final ObjectMapper objectMapper;
    private final boolean spatialBootstrap;
    private final AtomicBoolean hydrated = new AtomicBoolean(false);

    public SpatialGeoService(
            SpatialRegionJdbcRepository regionRepository,
            PythonEngineClient engineClient,
            ObjectMapper objectMapper,
            @Value("${dataatlas.spatial-bootstrap:true}") boolean spatialBootstrap
    ) {
        this.regionRepository = regionRepository;
        this.engineClient = engineClient;
        this.objectMapper = objectMapper;
        this.spatialBootstrap = spatialBootstrap;
    }

    public Optional<GeoLookupResult> lookupPoint(double lat, double lon) {
        return regionRepository.findRegionAtPoint(lat, lon);
    }

    public List<RegionSummary> listRegions(String scope) {
        return regionRepository.listRegions(scope);
    }

    @EventListener(ApplicationReadyEvent.class)
    public void onReady() {
        hydratePostgisFromEngine();
    }

    @Scheduled(initialDelay = 15000, fixedDelay = 60000)
    public void hydratePostgisFromEngine() {
        if (!spatialBootstrap || hydrated.get()) {
            return;
        }
        try {
            int esCount = regionRepository.listRegions("spain_ccaa").size();
            if (esCount < 19) {
                GeoJsonResponse spainGeo = engineClient.getGeoJson("spain_ccaa", "avg_annual_salary_eur", null);
                if (spainGeo != null && spainGeo.geojson() != null) {
                    hydrateCollection("spain_ccaa", spainGeo.geojson());
                    esCount = regionRepository.listRegions("spain_ccaa").size();
                }
            }
            int euCount = regionRepository.listRegions("europe").size();
            if (euCount < 10) {
                GeoJsonResponse euGeo = engineClient.getGeoJson("europe", "gdp_per_capita_eur", null);
                if (euGeo != null && euGeo.geojson() != null) {
                    hydrateCollection("europe", euGeo.geojson());
                    euCount = regionRepository.listRegions("europe").size();
                }
            }
            if (esCount >= 19 && euCount >= 10) {
                hydrated.set(true);
            }
        } catch (Exception ex) {
            log.warn("Deferred PostGIS GISCO hydration (will retry cleanly): {}", ex.getMessage());
        }
    }

    @SuppressWarnings("unchecked")
    private void hydrateCollection(String scope, Map<String, Object> geojson) throws Exception {
        if (geojson == null) {
            return;
        }
        Object featsObj = geojson.get("features");
        if (!(featsObj instanceof List<?> features)) {
            return;
        }
        for (Object item : features) {
            if (!(item instanceof Map<?, ?> feat)) {
                continue;
            }
            Map<String, Object> props = (Map<String, Object>) feat.get("properties");
            Object geomObj = feat.get("geometry");
            if (props == null || geomObj == null) {
                continue;
            }
            String code = String.valueOf(props.get("region_code"));
            String name = String.valueOf(props.get("region_name"));
            String country = String.valueOf(props.getOrDefault("country_code", "ES"));
            String geomJson = objectMapper.writeValueAsString(geomObj);
            regionRepository.upsertRegionPolygon(scope, code, name, country, geomJson);
        }
        log.info("Hydrated {} PostGIS geometries for scope {}", features.size(), scope);
    }
}
