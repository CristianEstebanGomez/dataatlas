import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Apollo, gql } from 'apollo-angular';
import { firstValueFrom } from 'rxjs';
import {
  BenchmarkResponse,
  CatalogResponse,
  CompareIndicatorsResponse,
  CopilotAskResponse,
  CopilotStatusResponse,
  GeoJsonResponse,
  GeoLookupResult,
  IndicatorSummaryResponse,
  IngestionRunView,
  IngestionSyncResponse,
  RegionCompareResponse,
  RegressionExplainResponse,
  SavedReportView,
  ScopeType,
  SqlQueryResponse,
  SqlVerifyResponse,
} from './models';

const GRAPHQL_REGIONS_QUERY = gql`
  query RegionsWithMetrics($scope: String!) {
    regions(scope: $scope) {
      regionCode
      regionName
      countryCode
      centroidLat
      centroidLon
      latestMetrics {
        indicator
        label
        unit
        year
        value
      }
    }
  }
`;

@Injectable({ providedIn: 'root' })
export class AtlasApiService {
  private readonly http = inject(HttpClient);
  private readonly apollo = inject(Apollo);

  readonly scope = signal<ScopeType>('spain_ccaa');
  readonly demoToken = signal<string | null>(
    typeof localStorage !== 'undefined' ? localStorage.getItem('da_demo_jwt') : null,
  );
  readonly demoUsername = signal<string>('demo-analyst');
  readonly openRouterByokKey = signal<string>('');
  readonly selectedModel = signal<string>('openrouter/free');

  async ensureDemoLogin(): Promise<string> {
    const existing = this.demoToken();
    if (existing) {
      return existing;
    }
    const res = await firstValueFrom(
      this.http.post<{ accessToken: string; username: string }>('/api/v1/auth/demo-login', {}),
    );
    this.demoToken.set(res.accessToken);
    this.demoUsername.set(res.username);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('da_demo_jwt', res.accessToken);
    }
    return res.accessToken;
  }

  logoutDemo(): void {
    this.demoToken.set(null);
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('da_demo_jwt');
    }
  }

  private async authHeaders(): Promise<HttpHeaders> {
    const token = await this.ensureDemoLogin();
    return new HttpHeaders({ Authorization: `Bearer ${token}` });
  }

  async fetchCatalog(): Promise<CatalogResponse> {
    return firstValueFrom(this.http.get<CatalogResponse>('/api/v1/catalog'));
  }

  async fetchIndicators(
    scope: ScopeType,
    indicator: string,
    year?: number | null,
    regions?: string[],
  ): Promise<IndicatorSummaryResponse> {
    const params: Record<string, string> = { scope, indicator };
    if (year !== undefined && year !== null) {
      params['year'] = String(year);
    }
    if (regions && regions.length > 0) {
      params['regions'] = regions.join(',');
    }
    return firstValueFrom(this.http.get<IndicatorSummaryResponse>('/api/v1/indicators', { params }));
  }

  async fetchCompare(
    scope: ScopeType,
    xIndicator: string,
    yIndicator: string,
    year?: number | null,
  ): Promise<CompareIndicatorsResponse> {
    const params: Record<string, string> = { scope, xIndicator, yIndicator };
    if (year !== undefined && year !== null) {
      params['year'] = String(year);
    }
    return firstValueFrom(this.http.get<CompareIndicatorsResponse>('/api/v1/compare', { params }));
  }

  async fetchGeoJson(scope: ScopeType, indicator: string, year?: number | null): Promise<GeoJsonResponse> {
    const params: Record<string, string> = { scope, indicator };
    if (year !== undefined && year !== null) {
      params['year'] = String(year);
    }
    return firstValueFrom(this.http.get<GeoJsonResponse>('/api/v1/geojson', { params }));
  }

  async lookupPoint(lat: number, lon: number): Promise<GeoLookupResult> {
    return firstValueFrom(
      this.http.get<GeoLookupResult>('/api/v1/geo/lookup', {
        params: { lat: lat.toFixed(4), lon: lon.toFixed(4) },
      }),
    );
  }

  async fetchGraphQlRegions(scope: ScopeType): Promise<unknown[]> {
    const res = await firstValueFrom(
      this.apollo.query<{ regions: unknown[] }>({
        query: GRAPHQL_REGIONS_QUERY,
        variables: { scope },
        fetchPolicy: 'network-only',
      }),
    );
    return res.data?.regions ?? [];
  }

  async fetchReports(): Promise<SavedReportView[]> {
    return firstValueFrom(this.http.get<SavedReportView[]>('/api/v1/reports'));
  }

  async createReport(payload: {
    title: string;
    scope: ScopeType;
    xIndicator: string;
    yIndicator: string;
    chartType: string;
    targetYear: number;
    sqlQuery?: string | null;
    notes?: string | null;
  }): Promise<SavedReportView> {
    const headers = await this.authHeaders();
    return firstValueFrom(this.http.post<SavedReportView>('/api/v1/reports', payload, { headers }));
  }

  async deleteReport(id: number): Promise<void> {
    const headers = await this.authHeaders();
    await firstValueFrom(this.http.delete<void>(`/api/v1/reports/${id}`, { headers }));
  }

  async executeSql(sql: string): Promise<SqlQueryResponse> {
    return firstValueFrom(this.http.post<SqlQueryResponse>('/api/v1/query/sql', { sql }));
  }

  async verifySql(sql: string): Promise<SqlVerifyResponse> {
    return firstValueFrom(this.http.post<SqlVerifyResponse>('/api/v1/query/sql/verify', { sql }));
  }

  async compareRegionsAi(
    scope: ScopeType,
    regionA: string,
    regionB: string,
    year?: number | null,
    question?: string | null,
    model?: string | null,
  ): Promise<RegionCompareResponse> {
    const byok = this.openRouterByokKey().trim();
    const headers = byok ? new HttpHeaders({ 'X-OpenRouter-Key': byok }) : undefined;
    return firstValueFrom(
      this.http.post<RegionCompareResponse>(
        '/api/v1/agent/compare-regions',
        {
          scope,
          region_a: regionA,
          region_b: regionB,
          year: year ?? undefined,
          question: question || undefined,
          model: model || this.selectedModel(),
        },
        headers ? { headers } : {},
      ),
    );
  }

  async explainRegressionAi(
    scope: ScopeType,
    xIndicator: string,
    yIndicator: string,
    year?: number | null,
    question?: string | null,
    model?: string | null,
  ): Promise<RegressionExplainResponse> {
    const byok = this.openRouterByokKey().trim();
    const headers = byok ? new HttpHeaders({ 'X-OpenRouter-Key': byok }) : undefined;
    return firstValueFrom(
      this.http.post<RegressionExplainResponse>(
        '/api/v1/agent/explain-regression',
        {
          scope,
          x_indicator: xIndicator,
          y_indicator: yIndicator,
          year: year ?? undefined,
          question: question || undefined,
          model: model || this.selectedModel(),
        },
        headers ? { headers } : {},
      ),
    );
  }

  async fetchAgentStatus(): Promise<CopilotStatusResponse> {
    return firstValueFrom(this.http.get<CopilotStatusResponse>('/api/v1/agent/status'));
  }

  async askAgent(question: string, scope: ScopeType, model?: string | null): Promise<CopilotAskResponse> {
    const byok = this.openRouterByokKey().trim();
    const headers = byok ? new HttpHeaders({ 'X-OpenRouter-Key': byok }) : undefined;
    return firstValueFrom(
      this.http.post<CopilotAskResponse>(
        '/api/v1/agent/ask',
        { question, scope, model: model || this.selectedModel() },
        headers ? { headers } : {},
      ),
    );
  }

  async runBenchmark(scope: ScopeType, iterations = 8): Promise<BenchmarkResponse> {
    return firstValueFrom(
      this.http.get<BenchmarkResponse>('/api/v1/benchmark', {
        params: { scope, iterations: String(iterations) },
      }),
    );
  }

  async syncLiveDatasets(dataset: 'all' | 'ine' | 'eurostat' | 'worldbank' = 'all'): Promise<IngestionSyncResponse> {
    return firstValueFrom(this.http.post<IngestionSyncResponse>('/api/v1/ingest/sync', { dataset }));
  }

  async fetchSyncHistory(): Promise<IngestionRunView[]> {
    return firstValueFrom(this.http.get<IngestionRunView[]>('/api/v1/ingest/history'));
  }

  exportUrl(format: 'csv' | 'json' | 'xlsx', scope: ScopeType, indicator: string, year?: number | null): string {
    const query = new URLSearchParams({ format, scope, indicator });
    if (year !== undefined && year !== null) {
      query.set('year', String(year));
    }
    return `/api/v1/export?${query.toString()}`;
  }
}
