import { DecimalPipe, NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import * as echarts from 'echarts';
import { AtlasApiService } from '../core/atlas-api.service';
import {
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
  template: `
    <div class="space-y-4">
      <!-- Top Control Bar -->
      <div class="border-y border-[#c6d5da] bg-white py-3 px-4 flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2.5">
          <div role="group" aria-label="Map coverage" class="flex flex-wrap items-center bg-[#edf2f5] p-0.5 text-xs font-medium">
            <button
              type="button"
              (click)="setScope('spain_ccaa')"
              [attr.aria-pressed]="scope() === 'spain_ccaa'"
              class="px-3 py-1.5 rounded-md transition-colors"
              [ngClass]="scope() === 'spain_ccaa' ? 'bg-[#0d6671] text-white font-semibold' : 'text-[#334155] hover:bg-[#dce7eb]'"
            >
              España · 19 CCAA
            </button>
            <button
              type="button"
              (click)="setScope('europe')"
              [attr.aria-pressed]="scope() === 'europe'"
              class="px-3 py-1.5 rounded-md transition-colors"
              [ngClass]="scope() === 'europe' ? 'bg-[#0d6671] text-white font-semibold' : 'text-[#334155] hover:bg-[#dce7eb]'"
            >
              Europa · Países UE
            </button>
          </div>

          <label class="sr-only" for="atlas-indicator-select">Indicator</label>
          <select
            id="atlas-indicator-select"
            [value]="selectedIndicator()"
            (change)="onIndicatorChange($event)"
            class="max-w-full bg-white border border-[#c6d5da] px-3 py-1.5 text-xs text-[#12263a]"
          >
            @for (ind of scopedIndicators(); track ind.key) {
              <option [value]="ind.key">{{ ind.label }} ({{ ind.unit }})</option>
            }
          </select>

          @if (summary(); as sum) {
            <div class="flex flex-wrap items-center gap-1" role="group" aria-label="Year selector">
              @for (yr of sum.available_years; track yr) {
                <button
                  type="button"
                  (click)="selectYear(yr)"
                  class="px-2 py-1 rounded text-xs font-mono-num transition-colors"
                  [ngClass]="
                    sum.selected_year === yr
                      ? 'bg-[#e0f2f1] text-[#0b5e68] border border-[#a5d6d3]'
                      : 'bg-white text-[#475569] hover:text-[#12263a] border border-[#d8e2e7]'
                  "
                >
                  {{ yr }}
                </button>
              }
            </div>
          }
        </div>

        <div class="flex flex-wrap items-center gap-2 text-xs">
          @if (summary(); as sum) {
            <span class="text-[#0b5e68] font-mono-num uppercase">
              {{ sum.data_source }} · {{ sum.query_ms | number: '1.1-2' }}ms
            </span>
          }
          <a
            [href]="api.exportUrl('csv', scope(), selectedIndicator(), selectedYear())"
            class="px-2.5 py-1 border border-[#c6d5da] hover:bg-[#edf2f5] text-[#12263a] font-mono-num"
          >
            Export CSV
          </a>
          <a
            [href]="api.exportUrl('xlsx', scope(), selectedIndicator(), selectedYear())"
            class="px-2.5 py-1 bg-[#e0f2f1] hover:bg-[#c9e8e5] text-[#0b5e68] border border-[#a5d6d3] font-mono-num"
          >
            Excel .xlsx
          </a>
        </div>
      </div>

      @if (errorMessage(); as err) {
        <div role="alert" class="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          {{ err }}
        </div>
      }

      <!-- KPI Strip -->
      <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div class="rounded-xl border border-slate-800 bg-[#0e1726] p-4">
          <div class="text-xs text-slate-400">Región / País Seleccionado</div>
          @if (selectedPoint(); as pt) {
            <div class="mt-1 flex items-baseline justify-between gap-2">
              <span class="text-lg font-semibold text-white">{{ pt.region_name }}</span>
              <span class="text-xl font-bold font-mono-num text-teal-300">
                {{ pt.value | number: '1.0-2' }}
                <span class="text-xs font-normal text-slate-400">{{ summary()?.unit }}</span>
              </span>
            </div>
            <div class="mt-1 text-[11px] font-mono-num text-slate-400">
              Rank #{{ pt.rank ?? '—' }} · YoY:
              <span [ngClass]="(pt.yoy_change_pct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'">
                {{ pt.yoy_change_pct !== null && pt.yoy_change_pct !== undefined ? (pt.yoy_change_pct | number: '1.1-2') + '%' : '—' }}
              </span>
            </div>
          } @else {
            <div class="mt-2 h-8 rounded bg-slate-800/70 animate-pulse"></div>
          }
        </div>

        <div class="rounded-xl border border-slate-800 bg-[#0e1726] p-4">
          <div class="text-xs text-slate-400">Referencia Media ({{ scope() === 'spain_ccaa' ? 'España' : 'UE' }})</div>
          <div class="mt-1 text-2xl font-bold font-mono-num text-white">
            {{ summary()?.national_or_eu_avg !== null && summary()?.national_or_eu_avg !== undefined ? (summary()!.national_or_eu_avg! | number: '1.0-2') : '—' }}
            <span class="text-xs font-normal text-slate-400">{{ summary()?.unit }}</span>
          </div>
          <div class="mt-1 text-[11px] text-slate-400">{{ currentIndicatorDef()?.source ?? 'INE / Eurostat' }}</div>
        </div>

        <div class="rounded-xl border border-slate-800 bg-[#0e1726] p-4">
          <div class="text-xs text-slate-400">Amplitud Regional (Mín – Máx)</div>
          <div class="mt-1 text-lg font-semibold font-mono-num text-sky-300">
            {{ summary()?.min_value !== null && summary()?.min_value !== undefined ? (summary()!.min_value! | number: '1.0-1') : '—' }}
            –
            {{ summary()?.max_value !== null && summary()?.max_value !== undefined ? (summary()!.max_value! | number: '1.0-1') : '—' }}
          </div>
          <div class="mt-1 text-[11px] text-slate-400">{{ summary()?.ranking?.length ?? 0 }} territorios evaluados</div>
        </div>

        <div class="rounded-xl border border-slate-800 bg-[#0e1726] p-4">
          <div class="flex items-center justify-between text-xs text-slate-400">
            <span>PostGIS ST_Contains Spatial</span>
            <button
              type="button"
              (click)="lookupPoint({ lat: 40.42, lon: -3.70 })"
              class="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-teal-300 font-mono-num"
            >
              Test Madrid
            </button>
          </div>
          @if (spatialLookup(); as geoHit) {
            <div class="mt-1 text-base font-semibold text-white">
              {{ geoHit.regionName }} ({{ geoHit.regionCode }})
            </div>
            <div class="mt-1 text-[11px] font-mono-num text-teal-300">
              {{ geoHit.areaKm2 | number: '1.0-0' }} km² · engine: {{ geoHit.engine }}
            </div>
          } @else {
            <div class="mt-1.5 text-xs text-slate-400">
              Click any region polygon on the map to execute a PostGIS coordinate lookup.
            </div>
          }
        </div>
      </div>

      <!-- Main Map + Ranking Grid -->
      <div class="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div class="xl:col-span-7 rounded-xl border border-slate-800 bg-[#0e1726] p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 class="text-sm font-semibold text-white">
                {{ summary()?.indicator_label || 'Spatial Choropleth' }} — {{ selectedYear() ?? 'Latest' }}
              </h1>
              <p class="text-[11px] text-slate-400">
                GISCO NUTS-2 / NUTS-0 boundaries rendered in MapLibre GL · click any polygon to filter series
              </p>
            </div>
            <div class="flex items-center gap-1.5 text-[10px] font-mono-num text-slate-400">
              <span>Low</span>
              <span class="w-4 h-2 rounded bg-[#16304c]"></span>
              <span class="w-4 h-2 rounded bg-[#0e7490]"></span>
              <span class="w-4 h-2 rounded bg-[#14b8a6]"></span>
              <span class="w-4 h-2 rounded bg-[#f59e0b]"></span>
              <span>High</span>
            </div>
          </div>

          <app-choropleth-map
            [geojson]="geojson()?.geojson ?? null"
            [scope]="scope()"
            [selectedRegionCode]="selectedRegionCode()"
            [unit]="summary()?.unit ?? ''"
            [height]="400"
            (regionSelected)="selectRegion($event)"
            (pointClicked)="lookupPoint($event)"
          />
        </div>

        <div class="xl:col-span-5 rounded-xl border border-slate-800 bg-[#0e1726] p-4 flex flex-col">
          <div class="flex items-center justify-between mb-3">
            <h2 class="text-sm font-semibold text-white">Regional Ranking</h2>
            <span class="text-[11px] font-mono-num text-slate-400">{{ summary()?.unit }}</span>
          </div>

          @if (!summary()) {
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
                  class="w-full text-left rounded-lg border px-3 py-2 transition-colors"
                  [ngClass]="
                    selectedRegionCode() === row.region_code
                      ? 'border-teal-500/60 bg-teal-500/10'
                      : 'border-slate-800/80 bg-[#08101d] hover:border-slate-700'
                  "
                >
                  <div class="flex items-center justify-between gap-2 text-xs">
                    <span class="font-medium text-slate-100">
                      <span class="text-slate-500 font-mono-num mr-1.5">#{{ row.rank }}</span>
                      {{ row.region_name }}
                    </span>
                    <span class="font-mono-num font-semibold text-teal-300">
                      {{ row.value | number: '1.0-2' }}
                    </span>
                  </div>
                  <div class="mt-1.5 flex items-center gap-2">
                    <div class="h-1.5 flex-1 rounded-full bg-slate-800 overflow-hidden">
                      <div class="h-full bg-teal-400 rounded-full" [style.width.%]="barWidthPct(row.value)"></div>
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

      <!-- Historical Multi-Region Trajectory -->
      <div class="rounded-xl border border-slate-800 bg-[#0e1726] p-4">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <h2 class="text-sm font-semibold text-white">Historical Evolution (2018 – Present)</h2>
            <p class="text-[11px] text-slate-400">
              Comparing {{ selectedPoint()?.region_name || selectedRegionCode() }} alongside top ranked territories &amp; reference benchmark
            </p>
          </div>
          <span class="text-xs font-mono-num text-slate-400">{{ summary()?.indicator_label }}</span>
        </div>
        <app-echart-panel [option]="trendChartOption()" [height]="265" />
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
    return sum.ranking.find((r) => r.region_code === this.selectedRegionCode()) ?? sum.ranking[0] ?? null;
  });

  readonly trendChartOption = computed<echarts.EChartsOption>(() => {
    const sum = this.summary();
    if (!sum || sum.series.length === 0) {
      return { backgroundColor: 'transparent', series: [] };
    }
    const years = Array.from(new Set(sum.series.map((s) => s.year))).sort((a, b) => a - b);
    const byRegion = new Map<string, { name: string; vals: Map<number, number> }>();
    for (const pt of sum.series) {
      if (!byRegion.has(pt.region_code)) {
        byRegion.set(pt.region_code, { name: pt.region_name, vals: new Map() });
      }
      byRegion.get(pt.region_code)!.vals.set(pt.year, pt.value);
    }

    const palette = ['#14b8a6', '#38bdf8', '#f59e0b', '#a78bfa', '#94a3b8'];
    const series = Array.from(byRegion.entries()).map(([code, entry], idx) => ({
      name: entry.name,
      type: 'line' as const,
      smooth: true,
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
  }

  private async initData(): Promise<void> {
    try {
      const cat = await this.api.fetchCatalog();
      this.indicators.set(cat.indicators);
    } catch {
      // Fallback handled on main indicator load
    }
    await this.loadData();
  }

  setScope(scope: ScopeType): void {
    if (this.scope() === scope) return;
    this.scope.set(scope);
    this.api.scope.set(scope);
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
    this.selectedRegionCode.set(code);
    void this.loadData();
  }

  async lookupPoint(coords: { lat: number; lon: number }): Promise<void> {
    try {
      const res = await this.api.lookupPoint(coords.lat, coords.lon);
      this.spatialLookup.set(res);
    } catch {
      // Offshore or unseeded coordinate clicks are ignored cleanly
    }
  }

  barWidthPct(val: number): number {
    const maxV = this.summary()?.max_value ?? 1;
    if (!maxV || maxV <= 0) return 0;
    return Math.min(100, Math.max(6, (val / maxV) * 100));
  }

  async loadData(): Promise<void> {
    this.errorMessage.set(null);
    const sc = this.scope();
    const ind = this.selectedIndicator();
    const yr = this.selectedYear();
    const selCode = this.selectedRegionCode();

    try {
      const [sum, gj] = await Promise.all([
        this.api.fetchIndicators(sc, ind, yr, [selCode]),
        this.api.fetchGeoJson(sc, ind, yr),
      ]);
      // Reload series including top 3 + selected + ES00 cleanly
      const topCodes = Array.from(new Set([selCode, ...sum.ranking.slice(0, 3).map((r) => r.region_code)]));
      const enriched = await this.api.fetchIndicators(sc, ind, sum.selected_year, topCodes);
      this.summary.set(enriched);
      this.selectedYear.set(enriched.selected_year);
      this.geojson.set(gj);
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Unable to reach DataAtlas API');
    }
  }
}
