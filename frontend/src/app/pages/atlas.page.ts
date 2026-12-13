import { HttpErrorResponse } from '@angular/common/http';
import { DecimalPipe, NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import type * as echarts from 'echarts';
import { AtlasApiService } from '../core/atlas-api.service';
import {
  CopilotAskResponse,
  GeoJsonResponse,
  GeoLookupResult,
  IndicatorDefinition,
  IndicatorSummaryResponse,
  ScopeType,
} from '../core/models';
import { ChoroplethMapComponent } from '../shared/choropleth-map.component';
import { EchartPanelComponent } from '../shared/echart-panel.component';

@Component({
  selector: 'app-atlas-page',
  standalone: true,
  imports: [DecimalPipe, NgClass, ChoroplethMapComponent, EchartPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './atlas.page.css',
  template: `
    <div class="atlas-layout">
      <header class="atlas-hero">
        <div class="atlas-intro">
          <h1>Compara tu región</h1>
          <p>@if (selectedPoint(); as point) {
              Puesto {{ point.rank }} de {{ summary()?.ranking?.length }} · {{ referenceLabel() }}
              {{ summary()?.national_or_eu_avg | number:'1.0-2' }} {{ summary()?.unit }}
            } @else { Elige un territorio en el mapa o en la clasificación. }</p>
        </div>
        @if (selectedPoint(); as point) {
          <div class="atlas-fact">
            <p class="atlas-fact-label">{{ point.region_name }} · {{ summary()?.selected_year }}</p>
            <p class="atlas-fact-value">{{ point.value | number: '1.0-2' }} <small>{{ summary()?.unit }}</small></p>
            <p class="atlas-fact-indicator">{{ summary()?.indicator_label }}</p>
          </div>
        } @else if (summary()) {
          <div class="atlas-fact" role="status">{{ regionName() }} · Sin datos para {{ summary()?.selected_year }}</div>
        } @else if (!errorMessage()) {
          <div role="status">Cargando indicadores…</div>
        }
      </header>
      <!-- Top Control Bar -->
      <div class="atlas-controls">
        <div class="atlas-filters">
          <div class="atlas-filter">
            <span class="atlas-filter-label" aria-hidden="true">Territorio</span>
            <div role="group" aria-label="Map coverage" class="atlas-segments">
            <button
              type="button"
              (click)="setScope('spain_ccaa')"
              [attr.aria-pressed]="scope() === 'spain_ccaa'"
              class="atlas-option"
            >
              España · 19 territorios
            </button>
            <button
              type="button"
              (click)="setScope('europe')"
              [attr.aria-pressed]="scope() === 'europe'"
              class="atlas-option"
            >
              Europa · 16 países
            </button>
            </div>
          </div>

          <div class="atlas-filter">
          <label class="atlas-filter-label" for="atlas-indicator-select">Indicador</label>
          <select
            id="atlas-indicator-select"
            [value]="selectedIndicator()"
            (change)="onIndicatorChange($event)"
            class="atlas-select"
          >
            @for (ind of scopedIndicators(); track ind.key) {
              <option [value]="ind.key">{{ ind.label }} ({{ ind.unit }})</option>
            }
          </select>
          </div>

          @if (summary(); as sum) {
            <div class="atlas-filter">
              <span class="atlas-filter-label" aria-hidden="true">Año</span>
              <div class="atlas-years" role="group" aria-label="Year selector">
              @for (yr of sum.available_years; track yr) {
                <button
                  type="button"
                  (click)="selectYear(yr)"
                  class="atlas-option font-mono-num"
                  [attr.aria-pressed]="sum.selected_year === yr"
                >
                  {{ yr }}
                </button>
              }
              </div>
            </div>
          }
        </div>
      </div>

      @if (reviewAccessRequired()) {
        <p role="status" class="rounded-lg border border-current p-3 text-sm">
          Esta consulta requiere acceso autorizado.
          <a class="font-semibold underline" href="/_preview/login">Iniciar sesión</a>
        </p>
      } @else if (errorMessage(); as err) {
        <div role="alert" class="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-900">
          {{ err }} <button class="underline" (click)="loadData()">Reintentar</button>
        </div>
      }

      @if (summary(); as sum) {
        <div class="coverage">
          <strong>{{ sum.ranking.length }} de {{ scope() === 'europe' ? 16 : 19 }} territorios con datos</strong>
          <span>{{ currentIndicatorDef()?.source }}</span>
          @if (missing().length) { <span>Sin datos · {{ missing().join(', ') }}</span> }
          @if (sum.selected_year >= 2026) { <span>Periodo parcial · datos disponibles hasta la última actualización</span> }
          @if (selectedIndicator() === 'housing_effort_ratio') {
            <span>Índice relativo calculado con el IPV dividido por el salario anual y multiplicado por 10.000. No mide la parte del sueldo destinada a vivienda.</span>
          }
        </div>
      }
      <!-- Main Map + Ranking Grid -->
      <div class="atlas-workspace">
        <div class="atlas-map-panel min-w-0 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-base font-semibold">
                {{ summary()?.indicator_label || 'Mapa de indicadores' }} · {{ summary()?.selected_year ?? 'Último año disponible' }}
              </h2>
            </div>
            <div class="flex items-center gap-1.5 text-xs text-[#534460]">
              <span>Menor</span>
              <span aria-hidden="true" class="atlas-scale"></span>
              <span>Mayor</span>
            </div>
          </div>

          @if (geojson(); as data) {
            <label class="flex flex-wrap gap-2 items-center text-sm">Territorio seleccionado
              <select class="atlas-select" aria-label="Territorio seleccionado" (change)="selectRegion($any($event.target).value)">
                @for (f of data.geojson.features; track f.properties['region_code']) {
                  <option [selected]="f.properties['region_code'] === selectedRegionCode()" [value]="f.properties['region_code']">{{ f.properties['region_name'] }}{{ f.properties['value'] == null ? ' · Sin datos' : '' }}</option>
                }
              </select>
            </label>
          }
          <app-choropleth-map
            [geojson]="geojson()?.geojson ?? null"
            [scope]="scope()"
            [selectedRegionCode]="selectedRegionCode()"
            [unit]="summary()?.unit ?? ''"
            [height]="400"
            (regionSelected)="selectRegion($event)"
            (pointClicked)="lookupPoint($event)"
          />
          @if (!geojson() && !errorMessage() && !reviewAccessRequired()) {
            <p role="status" class="text-sm text-[#534460]">Cargando datos del mapa…</p>
          }
          @if (summary()) {
            <div class="atlas-exports" role="group" aria-label="Exportar datos">
              <a
                [href]="api.exportUrl('csv', scope(), selectedIndicator(), selectedYear())"
                class="atlas-option"
              >
                Descargar CSV
              </a>
              <a
                [href]="api.exportUrl('xlsx', scope(), selectedIndicator(), selectedYear())"
                class="atlas-option"
              >
                Descargar Excel
              </a>
            </div>
          }
        </div>

        <div class="atlas-ranking min-w-0 flex flex-col">
          <div class="flex items-center justify-between mb-3">
            <h2 class="text-base font-semibold text-white">Ranking regional</h2>
            <span class="text-[11px] font-mono-num text-slate-400">{{ summary()?.unit }}</span>
          </div>

          @if (!summary() && !errorMessage() && !reviewAccessRequired()) {
            <div class="space-y-2 animate-pulse">
              @for (r of [1, 2, 3, 4, 5, 6]; track r) {
                <div class="h-8 rounded bg-slate-800/70"></div>
              }
            </div>
          } @else if (summary(); as sum) {
            <div class="space-y-1.5 max-h-[410px] overflow-y-auto pr-1">
              @for (row of sum.ranking; track row.region_code) {
                <button
                  type="button"
                  (click)="selectRegion(row.region_code)"
                  class="atlas-rank-row"
                  [attr.aria-pressed]="selectedRegionCode() === row.region_code"
                >
                  <div class="flex items-center justify-between gap-2 text-xs">
                    <span class="font-medium text-slate-100">
                      <span class="atlas-rank-number font-mono-num mr-1.5">#{{ row.rank }}</span>
                      {{ row.region_name }}
                    </span>
                    <span class="font-mono-num font-semibold text-[#f6dc9d]">
                      {{ row.value | number: '1.0-2' }}
                    </span>
                  </div>
                  <div class="mt-1.5 flex items-center gap-2">
                    <div class="h-1.5 flex-1 rounded-full bg-[#514264] overflow-hidden">
                      <div class="h-full bg-[#beaaf4] rounded-full" [style.width.%]="barWidthPct(row.value)"></div>
                    </div>
                    @if (row.yoy_change_pct !== null && row.yoy_change_pct !== undefined) {
                      <span
                        class="text-[10px] font-mono-num w-14 text-right"
                        [ngClass]="row.yoy_change_pct >= 0 ? 'text-emerald-400' : 'text-rose-400'"
                      >
                        {{ row.yoy_change_pct >= 0 ? '+' : '' }}{{ row.yoy_change_pct | number: '1.1-1' }}%
                      </span>
                    }
                  </div>
                </button>
              }
            </div>
          }
        </div>
      </div>

      @if (summary(); as sum) {
        <section class="comparison" aria-label="Comparación territorial">
          <div class="compare-controls">
            <label>{{ regionName() }} frente a
              <select class="atlas-select" aria-label="Comparar con" (change)="choosePeer($event)">
                <option value="" [selected]="!peer()">Elige otro territorio</option>
                @for (row of sum.ranking; track row.region_code) {
                  @if (row.region_code !== selectedRegionCode()) {
                    <option [value]="row.region_code" [selected]="peer() === row.region_code">{{ row.region_name }}</option>
                  }
                }
              </select>
            </label>
            @if (selectedPoint(); as point) {
              @if (peerPoint(); as other) {
                <strong>{{ other.region_name }} · {{ other.value | number:'1.0-2' }} {{ sum.unit }}</strong>
                <span>Diferencia · {{ point.value > other.value ? '+' : '' }}{{ point.value - other.value | number:'1.0-2' }} {{ sum.unit === '%' ? 'puntos porcentuales' : sum.unit }}</span>
              }
              <button type="button" class="atlas-option explain" (click)="ask()" [disabled]="asking()">{{ asking() ? 'Consultando…' : 'Preguntar sobre estos datos' }}</button>
            }
          </div>
          <div aria-live="polite">
            @if (answer(); as result) {
              <p class="mt-3"><strong>{{ result.provider_mode === 'deterministic-nl2sql' ? 'Consulta local sin IA' : 'Respuesta de IA' }}</strong> · {{ result.provider_mode === 'deterministic-nl2sql' ? (result.demo_quota_remaining === 0 ? 'Cuota de IA agotada. Se muestran los datos verificados del atlas.' : 'El asistente de IA no está disponible. Consulta verificada con los datos del atlas.') : result.answer }}</p>
              <p>{{ regionName() }} · {{ selectedPoint()?.value | number:'1.0-2' }} {{ sum.unit }}
                @if (peerPoint(); as second) { · {{ second.region_name }} · {{ second.value | number:'1.0-2' }} {{ sum.unit }} }</p>
              <details><summary>Ver consulta SQL y comprobar los datos</summary><pre class="whitespace-pre-wrap break-all">{{ result.generated_sql }}</pre></details>
            }
            @if (askError()) { <p>{{ askError() }}</p> }
          </div>
        </section>
      }
      <!-- KPI Strip -->
      <div class="atlas-notes grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div class="atlas-note atlas-note-lilac">
          <div class="text-xs text-slate-400">{{ referenceLabel() }}</div>
          <div class="mt-1 text-xl font-bold font-mono-num">
            {{ summary()?.national_or_eu_avg !== null && summary()?.national_or_eu_avg !== undefined ? (summary()!.national_or_eu_avg! | number: '1.0-2') : '—' }}
            <span class="text-xs font-normal text-slate-400">{{ summary()?.unit }}</span>
          </div>
          <div class="mt-1 text-[11px] text-slate-400">{{ currentIndicatorDef()?.source ?? 'INE / Eurostat' }}</div>
        </div>

        <div class="atlas-note atlas-note-green">
          <div class="text-xs text-slate-400">Entre el valor menor y el mayor</div>
          <div class="mt-1 text-lg font-semibold font-mono-num">
            {{ summary()?.min_value !== null && summary()?.min_value !== undefined ? (summary()!.min_value! | number: '1.0-1') : '—' }}
            –
            {{ summary()?.max_value !== null && summary()?.max_value !== undefined ? (summary()!.max_value! | number: '1.0-1') : '—' }}
          </div>
          <div class="mt-1 text-[11px] text-slate-400">{{ summary()?.ranking?.length ?? 0 }} territorios evaluados</div>
        </div>

        <div class="atlas-note atlas-note-peach">
          <div class="flex items-center justify-between text-xs text-slate-400">
            <span>Consulta geográfica</span>
            @if (scope() === 'spain_ccaa') {
            <button
              type="button"
              (click)="lookupPoint({ lat: 40.42, lon: -3.70 })"
              class="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-teal-300 font-mono-num"
            >
              Consultar Madrid
            </button>
            }
          </div>
          @if (spatialLookup(); as geoHit) {
            <div class="mt-1 text-base font-semibold">
              {{ geoHit.regionName }} ({{ geoHit.regionCode }})
            </div>
            <div class="mt-1 text-[11px] font-mono-num">
              {{ geoHit.areaKm2 | number: '1.0-0' }} km² · engine: {{ geoHit.engine }}
            </div>
          } @else {
            <div class="mt-1.5 text-xs text-slate-400">
              Pulsa en el mapa para consultar la región.
            </div>
          }
        </div>
      </div>

      <!-- Historical Multi-Region Trajectory -->
      <div class="atlas-trend min-w-0">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <h2 class="text-base font-semibold text-white">Evolución por año</h2>
            <p class="text-[11px] text-slate-400">
              {{ selectedPoint()?.region_name || selectedRegionCode() }} {{ peerPoint() ? 'y ' + peerPoint()!.region_name : 'y territorios destacados' }}
            </p>
          </div>
          <span class="text-xs font-mono-num text-slate-400">{{ summary()?.indicator_label }}</span>
        </div>
        @defer (on viewport) {
          <app-echart-panel [option]="trendChartOption()" [height]="265" />
        } @placeholder {
          <div style="height:265px" aria-busy="true"></div>
        } @error { <p>No se pudo cargar el gráfico. Recarga la página para volver a intentarlo.</p> }
      </div>
    </div>
  `,
})
export class AtlasPageComponent implements OnInit {
  readonly api = inject(AtlasApiService);

  readonly scope = signal<ScopeType>('spain_ccaa');
  readonly indicators = signal<IndicatorDefinition[]>([]);
  readonly selectedIndicator = signal<string>('avg_annual_salary_eur');
  readonly selectedYear = signal<number | null>(null);
  readonly selectedRegionCode = signal<string>('ES30');

  readonly summary = signal<IndicatorSummaryResponse | null>(null);
  readonly geojson = signal<GeoJsonResponse | null>(null);
  readonly spatialLookup = signal<GeoLookupResult | null>(null);
  readonly errorMessage = signal<string | null>(null);

  readonly scopedIndicators = computed(() =>
    this.indicators().filter((item) => item.scope === this.scope()),
  );

  readonly currentIndicatorDef = computed(() =>
    this.scopedIndicators().find((item) => item.key === this.selectedIndicator()) ?? null,
  );

  readonly selectedPoint = computed(() => {
    const sum = this.summary();
    if (!sum) return null;
    return sum.ranking.find((r) => r.region_code === this.selectedRegionCode()) ?? null;
  });

  readonly trendChartOption = computed<echarts.EChartsOption>(() => {
    const sum = this.summary();
    if (!sum || sum.series.length === 0) {
      return { backgroundColor: 'transparent', series: [] };
    }
    const years = Array.from(new Set(sum.series.map((s) => s.year))).sort((a, b) => a - b);
    const byRegion = new Map<string, { name: string; vals: Map<number, number> }>();
    const visible = new Set([this.selectedRegionCode(), 'ES00', ...(this.peer() ? [this.peer()] : sum.ranking.slice(0, 3).map(row => row.region_code))]);
    for (const pt of sum.series) {
      if (!visible.has(pt.region_code)) continue;
      if (!byRegion.has(pt.region_code)) {
        byRegion.set(pt.region_code, { name: pt.region_name, vals: new Map() });
      }
      byRegion.get(pt.region_code)!.vals.set(pt.year, pt.value);
    }

    const palette = ['#14b8a6', '#38bdf8', '#f59e0b', '#a78bfa', '#94a3b8'];
    const series = Array.from(byRegion.entries()).map(([code, entry], idx) => ({
      name: entry.name,
      type: 'line' as const,
      smooth: false,
      data: years.map((y) => entry.vals.get(y) ?? null),
      lineStyle: {
        width: code === this.selectedRegionCode() ? 3 : 1.8,
        type: (code === 'ES00' ? 'dashed' : 'solid') as 'dashed' | 'solid',
        color: palette[idx % palette.length],
      },
      itemStyle: { color: palette[idx % palette.length] },
    }));

    return {
      animation: false,
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis' },
      legend: {
        top: 0,
        type: 'scroll',
        pageTextStyle: { color: '#94a3b8' },
        textStyle: { color: '#cbd5e1', fontSize: 11 },
      },
      grid: { left: 56, right: 20, top: 46, bottom: 26 },
      xAxis: {
        type: 'category',
        data: years.map(String),
        axisLabel: { color: '#94a3b8', fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        scale: true,
        splitLine: { lineStyle: { color: '#1e293b' } },
        axisLabel: { color: '#94a3b8', fontSize: 11 },
      },
      series,
    };
  });

  ngOnInit(): void {
    void this.initData();
    void this.loadData();
  }

  private async initData(): Promise<void> {
    try {
      const cat = await this.api.fetchCatalog();
      this.indicators.set(cat.indicators);
    } catch {
      // Fallback handled on main indicator load
    }
  }

  setScope(scope: ScopeType): void {
    if (this.scope() === scope) return;
    this.scope.set(scope);
    this.selectedYear.set(null);
    this.selectedRegionCode.set(scope === 'europe' ? 'ES' : 'ES30');
    this.selectedIndicator.set(scope === 'europe' ? 'gdp_per_capita_eur' : 'avg_annual_salary_eur');
    this.spatialLookup.set(null);
    void this.loadData();
  }

  onIndicatorChange(ev: Event): void {
    const val = (ev.target as HTMLSelectElement).value;
    this.selectedIndicator.set(val);
    this.selectedYear.set(null);
    void this.loadData();
  }

  selectYear(yr: number): void {
    this.selectedYear.set(yr);
    void this.loadData();
  }

  selectRegion(code: string): void {
    this.resetAnswer();
    this.clearLookup();
    if (this.peer() === code) this.peer.set(this.selectedPoint()?.region_code ?? '');
    this.selectedRegionCode.set(code);
  }

  async lookupPoint(coords: { lat: number; lon: number }): Promise<void> {
    const id = ++this.lookupVersion;
    try {
      const res = await this.api.lookupPoint(coords.lat, coords.lon);
      if (id === this.lookupVersion) this.spatialLookup.set(res);
    } catch {
      // Offshore or unseeded coordinate clicks are ignored cleanly
    }
  }

  barWidthPct(val: number): number {
    const maxV = this.summary()?.max_value ?? 1;
    if (!maxV || maxV <= 0) return 0;
    return Math.min(100, Math.max(6, (val / maxV) * 100));
  }

  readonly reviewAccessRequired = signal(false);

  private version = 0;
  private lookupVersion = 0;
  private askVersion = 0;
  readonly peer = signal('');
  readonly peerPoint = computed(() => this.summary()?.ranking.find(row => row.region_code === this.peer()));
  readonly referenceLabel = computed(() => this.scope() === 'europe'
    ? 'Media simple de los países con datos'
    : this.summary()?.series.some(row => row.region_code === 'ES00' && row.year === this.summary()?.selected_year)
      ? 'España' : 'Media simple de los territorios con datos');
  readonly missing = computed(() => this.geojson()?.geojson.features
    .filter(f => f.properties['value'] == null).map(f => String(f.properties['region_name'])) ?? []);
  readonly regionName = computed(() => this.selectedPoint()?.region_name ??
    String(this.geojson()?.geojson.features.find(f => f.properties['region_code'] === this.selectedRegionCode())?.properties['region_name'] ?? this.selectedRegionCode()));
  readonly answer = signal<CopilotAskResponse | null>(null);
  readonly asking = signal(false);
  readonly askError = signal('');

  private clearLookup(): void {
    this.lookupVersion++;
    this.spatialLookup.set(null);
  }

  private resetAnswer(): void {
    this.askVersion++;
    this.answer.set(null);
    this.askError.set('');
    this.asking.set(false);
  }

  choosePeer(event: Event): void {
    this.resetAnswer();
    this.peer.set((event.target as HTMLSelectElement).value);
  }

  async ask(): Promise<void> {
    const sum = this.summary();
    const point = this.selectedPoint();
    if (!sum || !point || this.asking()) return;
    this.resetAnswer();
    const id = this.askVersion;
    this.asking.set(true);
    const other = this.peerPoint();
    const target = point.region_name + ' (' + point.value + ' ' + sum.unit + ')' +
      (other ? ' y ' + other.region_name + ' (' + other.value + ' ' + sum.unit + ')' : '');
    try {
      const result = await this.api.askAgent(
        'Consulta ' + sum.indicator_label + ' (' + sum.indicator + ') en ' + sum.selected_year + ' para ' + target + '. Devuelve region_name, year y el indicador. Explica la comparación en español sin atribuir causas.',
        this.scope());
      if (id !== this.askVersion) return;
      const matches = [point, ...(other ? [other] : [])].every(item =>
        result.rows.some(row => row['region_name'] === item.region_name && Number(row['year']) === sum.selected_year &&
          row[sum.indicator] != null && Math.abs(Number(row[sum.indicator]) - item.value) < 0.01));
      if (matches) this.answer.set(result);
      else this.askError.set('La consulta no coincide con la selección. Usa las cifras verificadas del mapa.');
    } catch (e) {
      if (id === this.askVersion) this.askError.set(e instanceof HttpErrorResponse && e.status === 429
        ? 'Se ha alcanzado el límite de consultas. Puedes seguir comparando territorios.'
        : 'No se pudo consultar el asistente. El mapa y la comparación siguen disponibles.');
    } finally {
      if (id === this.askVersion) this.asking.set(false);
    }
  }

  async loadData(): Promise<void> {
    const id = ++this.version;
    this.resetAnswer();
    this.clearLookup();
    this.errorMessage.set(null);
    this.reviewAccessRequired.set(false);
    const sc = this.scope();
    const ind = this.selectedIndicator();
    const yr = this.selectedYear();
    this.summary.set(null);
    this.geojson.set(null);
    try {
      const [sum, gj] = await Promise.all([
        this.api.fetchIndicators(sc, ind, yr, ['ALL']),
        this.api.fetchGeoJson(sc, ind, yr),
      ]);
      if (id !== this.version) return;
      if (sum.selected_year !== gj.year) throw new Error('Year mismatch');
      if (!sum.ranking.some(row => row.region_code === this.peer())) this.peer.set('');
      this.summary.set(sum);
      this.selectedYear.set(sum.selected_year);
      this.geojson.set(gj);
    } catch (err) {
      if (id !== this.version) return;
      if (err instanceof HttpErrorResponse && err.status === 401) {
        this.reviewAccessRequired.set(true);
        return;
      }
      this.errorMessage.set('No se pudieron cargar los datos.');
    }
  }
}
