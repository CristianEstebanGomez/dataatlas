export type ScopeType = 'spain_ccaa' | 'europe';
export type DataSource = 'live' | 'snapshot';

export interface IndicatorDefinition {
  key: string;
  label: string;
  unit: string;
  scope: ScopeType;
  source: string;
  description: string;
  min_year: number;
  max_year: number;
  higher_is_better: boolean;
}

export interface DatasetCatalogItem {
  dataset_id: string;
  title: string;
  scope: ScopeType;
  publisher: string;
  license: string;
  source_url: string;
  row_count: number;
  min_year: number;
  max_year: number;
  last_synced_at: number;
  indicators: string[];
}

export interface CatalogResponse {
  datasets: DatasetCatalogItem[];
  indicators: IndicatorDefinition[];
  tables: string[];
}

export interface IndicatorPoint {
  region_code: string;
  region_name: string;
  year: number;
  value: number;
  yoy_change_pct?: number | null;
  rank?: number | null;
}

export interface IndicatorSummaryResponse {
  scope: ScopeType;
  indicator: string;
  indicator_label: string;
  unit: string;
  selected_year: number;
  available_years: number[];
  data_source: DataSource;
  query_ms: number;
  national_or_eu_avg: number | null;
  min_value: number | null;
  max_value: number | null;
  ranking: IndicatorPoint[];
  series: IndicatorPoint[];
}

export interface CorrelationPoint {
  region_code: string;
  region_name: string;
  x_value: number;
  y_value: number;
  quadrant: string;
}

export interface CompareIndicatorsResponse {
  scope: ScopeType;
  x_indicator: string;
  x_label: string;
  x_unit: string;
  y_indicator: string;
  y_label: string;
  y_unit: string;
  year: number;
  pearson_r: number | null;
  slope: number | null;
  data_source: DataSource;
  query_ms: number;
  points: CorrelationPoint[];
}

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    properties: Record<string, unknown>;
    geometry: {
      type: string;
      coordinates: unknown;
    };
  }>;
}

export interface GeoJsonResponse {
  scope: ScopeType;
  indicator: string;
  indicator_label: string;
  unit: string;
  year: number;
  min_value: number;
  max_value: number;
  data_source: DataSource;
  geojson: GeoJsonFeatureCollection;
}

export interface GeoLookupResult {
  scope: string;
  regionCode: string;
  regionName: string;
  countryCode: string;
  areaKm2: number;
  engine: string;
}

export interface SavedReportView {
  id: number;
  ownerUsername: string;
  title: string;
  scope: ScopeType;
  xIndicator: string;
  yIndicator: string;
  chartType: 'scatter' | 'bar' | 'line' | 'table';
  targetYear: number;
  sqlQuery?: string | null;
  notes?: string | null;
  createdAt: string;
}

export interface SqlQueryResponse {
  validated_sql: string;
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  execution_ms: number;
  engine: string;
  safety_checks: string[];
}

export interface CopilotAskResponse {
  scope: ScopeType;
  provider_mode: 'openrouter-server' | 'openrouter-byok' | 'deterministic-nl2sql';
  model: string;
  cached: boolean;
  demo_quota_remaining?: number | null;
  answer: string;
  generated_sql: string;
  columns: string[];
  rows: Record<string, unknown>[];
  row_count: number;
  execution_ms: number;
  chart_suggestion: 'bar' | 'line' | 'scatter' | 'table';
  x_field?: string | null;
  y_field?: string | null;
  fallback_reason?: string | null;
}

export interface CopilotStatusResponse {
  openrouter_server_configured: boolean;
  default_model: string;
  free_only_guard_enabled: boolean;
  demo_daily_limit: number;
  demo_remaining_today: number;
  free_model_presets: string[];
  allowed_tables: Record<string, string[]>;
  privacy_notice: string;
}

export interface BenchmarkEngineStat {
  engine: string;
  iterations: number;
  avg_ms: number;
  min_ms: number;
  max_ms: number;
  rows_scanned: number;
  rows_per_sec: number;
}

export interface BenchmarkResponse {
  scope: ScopeType;
  parquet_bytes: number;
  row_count: number;
  duckdb: BenchmarkEngineStat;
  polars: BenchmarkEngineStat;
  speedup_note: string;
}

export interface IngestionSyncResponse {
  dataset: string;
  status: string;
  spain_rows: number;
  europe_rows: number;
  duration_ms: number;
  synced_at: number;
  details: string[];
}

export interface IngestionRunView {
  id: number;
  dataset: string;
  status: string;
  spainRows: number;
  europeRows: number;
  durationMs: number;
  details: string;
  syncedAt: string;
}
