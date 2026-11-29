package io.dataatlas.repo;

import io.dataatlas.dto.ApiDtos.GeoLookupResult;
import io.dataatlas.dto.ApiDtos.RegionSummary;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class SpatialRegionJdbcRepository {

    private final JdbcTemplate jdbcTemplate;

    public SpatialRegionJdbcRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public Optional<GeoLookupResult> findRegionAtPoint(double lat, double lon) {
        String sql = """
                SELECT scope, region_code, region_name, country_code, ROUND(area_km2::numeric, 2) AS area_km2
                FROM spatial_regions
                WHERE geom_postgis IS NOT NULL
                  AND ST_Contains(geom_postgis, ST_SetSRID(ST_Point(?, ?), 4326))
                ORDER BY CASE WHEN scope = 'spain_ccaa' THEN 0 ELSE 1 END, area_km2 ASC
                LIMIT 1
                """;
        List<GeoLookupResult> rows = jdbcTemplate.query(
                sql,
                (rs, rowNum) -> new GeoLookupResult(
                        rs.getString("scope"),
                        rs.getString("region_code"),
                        rs.getString("region_name"),
                        rs.getString("country_code"),
                        rs.getDouble("area_km2"),
                        "postgis"
                ),
                lon,
                lat
        );
        return rows.stream().findFirst();
    }

    public List<RegionSummary> listRegions(String scope) {
        String sql = """
                SELECT region_code, region_name, scope, country_code, centroid_lat, centroid_lon
                FROM spatial_regions
                WHERE scope = ?
                ORDER BY region_name ASC
                """;
        return jdbcTemplate.query(
                sql,
                (rs, rowNum) -> new RegionSummary(
                        rs.getString("region_code"),
                        rs.getString("region_name"),
                        rs.getString("scope"),
                        rs.getString("country_code"),
                        rs.getDouble("centroid_lat"),
                        rs.getDouble("centroid_lon")
                ),
                scope
        );
    }

    public void upsertRegionPolygon(
            String scope,
            String regionCode,
            String regionName,
            String countryCode,
            String geometryJson
    ) {
        String sql = """
                INSERT INTO spatial_regions (
                    scope, region_code, region_name, country_code, centroid_lat, centroid_lon, area_km2, geom_postgis
                )
                VALUES (
                    ?, ?, ?, ?,
                    ST_Y(ST_Centroid(ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(?), 4326)), 3)))),
                    ST_X(ST_Centroid(ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(?), 4326)), 3)))),
                    ST_Area(ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(?), 4326)), 3))::geography) / 1000000.0,
                    ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(?), 4326)), 3))
                )
                ON CONFLICT (scope, region_code) DO UPDATE SET
                    region_name = EXCLUDED.region_name,
                    centroid_lat = EXCLUDED.centroid_lat,
                    centroid_lon = EXCLUDED.centroid_lon,
                    area_km2 = EXCLUDED.area_km2,
                    geom_postgis = EXCLUDED.geom_postgis
                """;
        jdbcTemplate.update(
                sql,
                scope,
                regionCode,
                regionName,
                countryCode,
                geometryJson,
                geometryJson,
                geometryJson,
                geometryJson
        );
    }
}
