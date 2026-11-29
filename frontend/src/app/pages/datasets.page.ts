import { DecimalPipe, NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import * as echarts from 'echarts';
import { AtlasApiService } from '../core/atlas-api.service';
import {
  BenchmarkResponse,
  DatasetCatalogItem,
  IngestionRunView,
  ScopeType,
} from '../core/models';
import { EchartPanelComponent } from '../shared/echart-panel.component';

@Component({
  selector: 'app-datasets-page',
  standalone: true,
  imports: [DecimalPipe, NgClass, EchartPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4">
      <!-- Dataset Catalog & Provenance -->
      <div class="rounded-xl border border-slate-800 bg-[#0e1726] p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 class="text-base font-semibold text-white">Public Dataset Catalog &amp; Live Synchronization</h1>
            <p class="text-xs text-slate-400">
              SSRF-pinned ETL pipelines normalizing INE España, Eurostat, World Bank &amp; EC GISCO into Parquet + PostGIS
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              (click)="triggerSync('all')"
              [disabled]="syncing()"
              class="px-3 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 disabled:opacity-50 text-slate-950 font-semibold transition-colors"
            >
              {{ syncing() ? 'Syncing Official APIs...' : 'Run Live Sync (INE + Eurostat)' }}
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          @for (ds of datasets(); track ds.dataset_id) {
            <div class="rounded-xl border border-slate-800 bg-[#08101d] p-4 space-y-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-sm font-semibold text-white">{{ ds.title }}</span>
                <span class="text-[11px] font-mono-num px-2 py-0.5 rounded bg-teal-500/15 text-teal-300">
                  {{ ds.row_count }} rows
                </span>
              </div>
              <div class="text-xs text-slate-400">
                Publisher: <strong class="text-slate-200">{{ ds.publisher }}</strong> · License: {{ ds.license }}
              </div>
              <div class="text-[11px] font-mono-num text-slate-400">
                Years {{ ds.min_year }}–{{ ds.max_year }} · {{ ds.indicators.join(', ') }}
              </div>
            </div>
          }
        </div>
      </div>

      <!-- Columnar Engine Benchmark: DuckDB vs Polars -->
      <div class="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div class="xl:col-span-6 rounded-xl border border-slate-800 bg-[#0e1726] p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-sm font-semibold text-white">Columnar Engine Benchmark (DuckDB vs Polars)</h2>
              <p class="text-[11px] text-slate-400">Live multi-pass aggregation latency over local Apache Arrow/Parquet lake</p>
            </div>
            <button
              type="button"
              (click)="runBench('spain_ccaa')"
              [disabled]="benching()"
              class="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-semibold"
            >
              {{ benching() ? 'Running...' : 'Run Engine Benchmark' }}
            </button>
          </div>

          @if (benchmark(); as b) {
            <div class="grid grid-cols-2 gap-3 text-xs">
              <div class="rounded-lg border border-slate-800 bg-[#08101d] p-3">
                <div class="text-slate-400">DuckDB Vectorized SQL</div>
                <div class="mt-1 text-xl font-bold font-mono-num text-teal-300">{{ b.duckdb.avg_ms | number: '1.2-2' }} ms</div>
                <div class="text-[11px] font-mono-num text-slate-400">
                  {{ b.duckdb.rows_per_sec | number: '1.0-0' }} rows/sec
                </div>
              </div>
              <div class="rounded-lg border border-slate-800 bg-[#08101d] p-3">
                <div class="text-slate-400">Polars DataFrame Engine</div>
                <div class="mt-1 text-xl font-bold font-mono-num text-sky-300">{{ b.polars.avg_ms | number: '1.2-2' }} ms</div>
                <div class="text-[11px] font-mono-num text-slate-400">
                  {{ b.polars.rows_per_sec | number: '1.0-0' }} rows/sec
                </div>
              </div>
            </div>
            <p class="text-[11px] text-slate-400">{{ b.speedup_note }}</p>
            <app-echart-panel [option]="benchChartOption()" [height]="190" />
          }
        </div>

        <div class="xl:col-span-6 rounded-xl border border-slate-800 bg-[#0e1726] p-4 space-y-3">
          <h2 class="text-sm font-semibold text-white">Ingestion Audit Log &amp; API Consoles</h2>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <a href="http://localhost:8080/swagger-ui.html" target="_blank" rel="noopener noreferrer" class="rounded-lg border border-slate-800 bg-[#08101d] hover:border-teal-500/40 p-2.5 text-center font-medium text-teal-300">
              Swagger UI
            </a>
            <a href="http://localhost:8080/graphiql" target="_blank" rel="noopener noreferrer" class="rounded-lg border border-slate-800 bg-[#08101d] hover:border-sky-500/40 p-2.5 text-center font-medium text-sky-300">
              GraphiQL
            </a>
            <a href="http://localhost:8001/docs" target="_blank" rel="noopener noreferrer" class="rounded-lg border border-slate-800 bg-[#08101d] hover:border-amber-500/40 p-2.5 text-center font-medium text-amber-300">
              FastAPI Docs
            </a>
            <a href="http://localhost:3000" target="_blank" rel="noopener noreferrer" class="rounded-lg border border-slate-800 bg-[#08101d] hover:border-emerald-500/40 p-2.5 text-center font-medium text-emerald-300">
              Grafana LGTM
            </a>
          </div>

          <div class="space-y-1.5 max-h-[250px] overflow-y-auto pr-1 text-xs">
            @if (syncHistory().length === 0) {
              <div class="text-slate-400 py-6 text-center">No on-demand live syncs triggered yet; running on bundled Parquet snapshots.</div>
            } @else {
              @for (run of syncHistory(); track run.id) {
                <div class="rounded-lg border border-slate-800 bg-[#08101d] p-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span class="font-semibold text-white uppercase">{{ run.dataset }}</span>
                    <span class="ml-2 font-mono-num text-[11px]" [ngClass]="run.status === 'LIVE_SYNC' ? 'text-teal-300' : 'text-amber-300'">
                      {{ run.status }}
                    </span>
                    <div class="text-[11px] text-slate-400 mt-0.5">{{ run.details }}</div>
                  </div>
                  <span class="font-mono-num text-[11px] text-slate-400">{{ run.durationMs | number: '1.0-0' }} ms</span>
                </div>
              }
            }
          </div>
        </div>
      </div>
    </div>
  `,
})
export class DatasetsPageComponent implements OnInit {
  private readonly api = inject(AtlasApiService);

  readonly datasets = signal<DatasetCatalogItem[]>([]);
  readonly benchmark = signal<BenchmarkResponse | null>(null);
  readonly syncHistory = signal<IngestionRunView[]>([]);
  readonly syncing = signal<boolean>(false);
  readonly benching = signal<boolean>(false);

  readonly benchChartOption = computed<echarts.EChartsOption>(() => {
    const b = this.benchmark();
    if (!b) return { backgroundColor: 'transparent', series: [] };
    return {
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis' },
      grid: { left: 70, right: 20, top: 14, bottom: 24 },
      xAxis: { type: 'category', data: ['DuckDB SQL', 'Polars DF'], axisLabel: { color: '#cbd5e1', fontSize: 11 } },
      yAxis: {
        type: 'value',
        name: 'Avg ms',
        splitLine: { lineStyle: { color: '#1e293b' } },
        axisLabel: { color: '#94a3b8', fontSize: 10 },
      },
      series: [
        {
          type: 'bar',
          data: [
            { value: b.duckdb.avg_ms, itemStyle: { color: '#14b8a6' } },
            { value: b.polars.avg_ms, itemStyle: { color: '#38bdf8' } },
          ],
          barWidth: '42%',
        },
      ],
    };
  });

  ngOnInit(): void {
    void this.loadAll();
  }

  private async loadAll(): Promise<void> {
    const [cat, bench, hist] = await Promise.allSettled([
      this.api.fetchCatalog(),
      this.api.runBenchmark('spain_ccaa', 8),
      this.api.fetchSyncHistory(),
    ]);
    if (cat.status === 'fulfilled') this.datasets.set(cat.value.datasets);
    if (bench.status === 'fulfilled') this.benchmark.set(bench.value);
    if (hist.status === 'fulfilled') this.syncHistory.set(hist.value);
  }

  async runBench(scope: ScopeType): Promise<void> {
    this.benching.set(true);
    try {
      this.benchmark.set(await this.api.runBenchmark(scope, 10));
    } finally {
      this.benching.set(false);
    }
  }

  async triggerSync(ds: 'all' | 'ine' | 'eurostat'): Promise<void> {
    this.syncing.set(true);
    try {
      await this.api.syncLiveDatasets(ds);
      const [cat, hist] = await Promise.all([this.api.fetchCatalog(), this.api.fetchSyncHistory()]);
      this.datasets.set(cat.datasets);
      this.syncHistory.set(hist);
    } finally {
      this.syncing.set(false);
    }
  }
}
