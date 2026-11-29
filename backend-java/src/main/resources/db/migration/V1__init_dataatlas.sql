DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS postgis;
EXCEPTION
    WHEN OTHERS THEN
        RAISE NOTICE 'PostGIS extension not available, continuing cleanly: %', SQLERRM;
END $$;

CREATE TABLE IF NOT EXISTS spatial_regions (
    id BIGSERIAL PRIMARY KEY,
    scope VARCHAR(24) NOT NULL,
    region_code VARCHAR(16) NOT NULL,
    region_name VARCHAR(120) NOT NULL,
    country_code VARCHAR(8) NOT NULL,
    centroid_lat DOUBLE PRECISION NOT NULL,
    centroid_lon DOUBLE PRECISION NOT NULL,
    area_km2 DOUBLE PRECISION NOT NULL DEFAULT 0,
    geom_postgis GEOMETRY(MultiPolygon, 4326),
    UNIQUE (scope, region_code)
);

CREATE INDEX IF NOT EXISTS idx_spatial_regions_geom
    ON spatial_regions USING GIST (geom_postgis);

CREATE TABLE IF NOT EXISTS saved_reports (
    id BIGSERIAL PRIMARY KEY,
    owner_username VARCHAR(64) NOT NULL,
    title VARCHAR(140) NOT NULL,
    scope VARCHAR(24) NOT NULL,
    x_indicator VARCHAR(64) NOT NULL,
    y_indicator VARCHAR(64) NOT NULL,
    chart_type VARCHAR(24) NOT NULL,
    target_year INTEGER NOT NULL,
    sql_query TEXT,
    notes VARCHAR(400),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ingestion_runs (
    id BIGSERIAL PRIMARY KEY,
    dataset VARCHAR(32) NOT NULL,
    status VARCHAR(24) NOT NULL,
    spain_rows INTEGER NOT NULL,
    europe_rows INTEGER NOT NULL,
    duration_ms DOUBLE PRECISION NOT NULL,
    details TEXT NOT NULL,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed core spatial polygons for immediate PostGIS ST_Contains verification
INSERT INTO spatial_regions (scope, region_code, region_name, country_code, centroid_lat, centroid_lon, area_km2, geom_postgis)
VALUES
    (
        'spain_ccaa',
        'ES30',
        'Madrid',
        'ES',
        40.42,
        -3.70,
        8028.0,
        ST_Multi(ST_GeomFromText('POLYGON((-4.58 39.88, -3.05 39.88, -3.05 41.17, -4.58 41.17, -4.58 39.88))', 4326))
    ),
    (
        'spain_ccaa',
        'ES51',
        'Cataluña',
        'ES',
        41.59,
        1.52,
        32114.0,
        ST_Multi(ST_GeomFromText('POLYGON((0.15 40.52, 3.33 40.52, 3.33 42.86, 0.15 42.86, 0.15 40.52))', 4326))
    ),
    (
        'spain_ccaa',
        'ES61',
        'Andalucía',
        'ES',
        37.54,
        -4.72,
        87599.0,
        ST_Multi(ST_GeomFromText('POLYGON((-7.52 36.00, -1.63 36.00, -1.63 38.73, -7.52 38.73, -7.52 36.00))', 4326))
    )
ON CONFLICT (scope, region_code) DO NOTHING;

-- Pre-seed demo analytical reports for frictionless evaluator exploration
INSERT INTO saved_reports (owner_username, title, scope, x_indicator, y_indicator, chart_type, target_year, sql_query, notes)
SELECT * FROM (
    VALUES
        (
            'demo-analyst',
            'España: Brecha Salario Anual vs Precio Vivienda (IPV)',
            'spain_ccaa',
            'avg_annual_salary_eur',
            'house_price_index',
            'scatter',
            2024,
            'SELECT region_code, region_name, avg_annual_salary_eur, house_price_index, housing_effort_ratio FROM spain_ccaa_metrics WHERE year = 2024 AND region_code <> ''ES00'' ORDER BY housing_effort_ratio DESC LIMIT 20',
            'Comparativa regional de presión inmobiliaria respecto al salario bruto medio anual.'
        ),
        (
            'demo-analyst',
            'España: PIB per Cápita vs Tasa de Paro por CCAA',
            'spain_ccaa',
            'gdp_per_capita_eur',
            'unemployment_rate_pct',
            'scatter',
            2024,
            'SELECT region_name, gdp_per_capita_eur, unemployment_rate_pct FROM spain_ccaa_metrics WHERE year = 2024 AND region_code <> ''ES00'' ORDER BY gdp_per_capita_eur DESC LIMIT 20',
            'Relación inversa estructural entre renta por habitante y desempleo regional.'
        ),
        (
            'demo-analyst',
            'Europa: Crecimiento Precios Vivienda vs PIB per Cápita',
            'europe',
            'gdp_per_capita_eur',
            'house_price_index',
            'bar',
            2024,
            'SELECT region_name, gdp_per_capita_eur, house_price_index, unemployment_rate_pct FROM europe_macro_metrics WHERE year = 2024 ORDER BY gdp_per_capita_eur DESC LIMIT 16',
            'Contraste entre estados miembros de la UE desde 2015=100.'
        )
) AS v(owner_username, title, scope, x_indicator, y_indicator, chart_type, target_year, sql_query, notes)
WHERE NOT EXISTS (SELECT 1 FROM saved_reports WHERE owner_username = 'demo-analyst');
