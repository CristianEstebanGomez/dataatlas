import { DatePipe, DecimalPipe, NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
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
  imports: [DatePipe, DecimalPipe, NgClass, RouterLink, EchartPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (notice()) { <p role="status">{{ notice() }}</p> }
    <div class="space-y-10">
      <section aria-labelledby="data-sources" class="space-y-6 border-y border-[#c6d5da] bg-white px-5 py-8 sm:px-8">
        <div class="space-y-3">
          <h1 id="data-sources" class="font-display text-3xl font-bold tracking-tight text-[#12263a] sm:text-4xl">Fuentes de datos</h1>
          <p class="max-w-2xl text-sm leading-relaxed text-[#475569]">
            Compara salarios, vivienda y empleo entre comunidades autónomas, o consulta indicadores de los países europeos disponibles.
            Cada serie tiene sus propios años de cobertura.
          </p>
          <a routerLink="/atlas" class="inline-block font-semibold text-[#0b5e68] underline underline-offset-4">Abrir el mapa</a>
        </div>

        @if (catalogError()) {
          <p role="alert" class="text-sm text-[#991b1b]">No se pudo cargar el catálogo de datos.</p>
        } @else if (datasets().length === 0) {
          <p role="status" class="text-sm text-[#475569]">Cargando las fuentes…</p>
        }

        <div class="grid grid-cols-1 gap-6 md:grid-cols-2">
          @for (ds of datasets(); track ds.dataset_id) {
            <article class="space-y-2 border-t-2 border-[#0d7480] pt-4 text-sm text-[#475569]">
              <h2 class="font-display text-xl font-bold text-[#12263a]">{{ ds.scope === 'spain_ccaa' ? 'España por comunidad autónoma' : 'Europa por país' }}</h2>
              <p>{{ ds.min_year }}–{{ ds.max_year }} · {{ ds.row_count }} registros</p>
              @if (ds.last_synced_at > 0) {
                <p>Fecha de la copia en el atlas · {{ ds.last_synced_at * 1000 | date:'dd/MM/yyyy':'UTC' }}</p>
              }
              @if (ds.scope === 'spain_ccaa') {
                <a class="mr-4 font-semibold text-[#0b5e68] underline underline-offset-4" href="https://www.ine.es/jaxiT3/Tabla.htm?t=28191">Salarios en el INE</a>
                <a class="font-semibold text-[#0b5e68] underline underline-offset-4" href="https://www.ine.es/jaxiT3/Tabla.htm?t=80271">Vivienda en el INE</a>
              } @else {
                <a class="font-semibold text-[#0b5e68] underline underline-offset-4" href="https://ec.europa.eu/eurostat/databrowser/view/une_rt_a/default/table">Empleo en Eurostat</a>
              }
              <p class="text-xs">{{ ds.publisher }} · {{ ds.license }}</p>
            </article>
          }
        </div>
      </section>

      <!-- Columnar Engine Benchmark: DuckDB vs Polars -->
      <div class="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div class="xl:col-span-6 rounded-lg border border-[#d8e2e7] bg-white p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="font-display text-base font-bold text-[#12263a]">Rendimiento de las consultas</h2>
              <p class="text-[11px] text-[#475569]">
                La misma agregación sobre los datos de España, medida con DuckDB y Polars.
              </p>
            </div>
            <button
              type="button"
              (click)="runBench('spain_ccaa')"
              [disabled]="benching()"
              class="px-3 py-1.5 rounded-lg bg-[#12263a] hover:bg-[#1e3a57] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {{ benching() ? 'Midiendo…' : 'Volver a medir' }}
            </button>
          </div>

          @if (benchmark(); as b) {
            <div class="grid grid-cols-2 gap-3 text-xs">
              <div class="rounded-lg border border-[#d8e2e7] bg-[#f7f9fa] p-3">
                <div class="text-[#475569] font-medium">DuckDB Vectorized SQL</div>
                <div class="mt-1 text-xl font-bold font-mono-num text-[#0d7480]">
                  {{ b.duckdb.avg_ms | number: '1.2-2' }} ms
                </div>
                <div class="text-[11px] font-mono-num text-[#475569]">
                  {{ b.duckdb.rows_per_sec | number: '1.0-0' }} rows/sec
                </div>
              </div>
              <div class="rounded-lg border border-[#d8e2e7] bg-[#f7f9fa] p-3">
                <div class="text-[#475569] font-medium">Polars DataFrame Engine</div>
                <div class="mt-1 text-xl font-bold font-mono-num text-[#1d4ed8]">
                  {{ b.polars.avg_ms | number: '1.2-2' }} ms
                </div>
                <div class="text-[11px] font-mono-num text-[#475569]">
                  {{ b.polars.rows_per_sec | number: '1.0-0' }} rows/sec
                </div>
              </div>
            </div>
            <p class="text-[11px] text-[#475569]">{{ b.speedup_note }}</p>
            <app-echart-panel [option]="benchChartOption()" [height]="190" />
          }
        </div>

        <div class="xl:col-span-6 rounded-lg border border-[#d8e2e7] bg-white p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-display text-base font-bold text-[#12263a]">Historial de actualizaciones</h2>
            @if (api.demoToken()) {
            <button
              type="button"
              (click)="triggerSync('all')"
              [disabled]="syncing()"
              class="px-3 py-1.5 rounded bg-[#0d7480] hover:bg-[#095b65] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {{ syncing() ? 'Actualizando…' : 'Actualizar datos' }}
            </button>
            }
          </div>

          <div class="space-y-1.5 max-h-[250px] overflow-y-auto pr-1 text-xs">
            @if (syncHistory().length === 0) {
              <div class="text-[#475569] py-6 text-center">
                {{ api.demoToken() ? 'No hay actualizaciones visibles.' : 'Inicia sesión para consultar el historial y actualizar los datos.' }}
              </div>
            } @else {
              @for (run of syncHistory(); track run.id) {
                <div class="rounded-lg border border-[#d8e2e7] bg-[#f7f9fa] p-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span class="font-semibold text-[#12263a] uppercase">{{ run.dataset }}</span>
                    <span
                      class="ml-2 font-mono-num text-[11px] font-semibold"
                      [ngClass]="run.status === 'LIVE_SYNC' ? 'text-[#047857]' : 'text-[#b45309]'"
                    >
                      {{ run.status }}
                    </span>
                    <div class="text-[11px] text-[#475569] mt-0.5">{{ run.details }}</div>
                  </div>
                  <span class="font-mono-num text-[11px] text-[#475569]">{{ run.durationMs | number: '1.0-0' }} ms</span>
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
  readonly api = inject(AtlasApiService);
  readonly notice = signal('');

  readonly datasets = signal<DatasetCatalogItem[]>([]);
  readonly catalogError = signal(false);
  readonly benchmark = signal<BenchmarkResponse | null>(null);
  readonly syncHistory = signal<IngestionRunView[]>([]);
  readonly syncing = signal<boolean>(false);
  readonly benching = signal<boolean>(false);

  readonly benchChartOption = computed<echarts.EChartsOption>(() => {
    const b = this.benchmark();
    if (!b) return { backgroundColor: '#ffffff', series: [] };
    return {
      animation: false,
      backgroundColor: '#ffffff',
      tooltip: { trigger: 'axis' },
      grid: { left: 65, right: 20, top: 18, bottom: 26 },
      xAxis: { type: 'category', data: ['DuckDB SQL', 'Polars DF'], axisLabel: { color: '#12263a', fontSize: 11 } },
      yAxis: {
        type: 'value',
        name: 'Avg ms',
        nameTextStyle: { color: '#475569', fontSize: 10 },
        splitLine: { lineStyle: { color: '#edf2f5' } },
        axisLabel: { color: '#475569', fontSize: 10 },
      },
      series: [
        {
          type: 'bar',
          data: [
            { value: b.duckdb.avg_ms, itemStyle: { color: '#0d7480' } },
            { value: b.polars.avg_ms, itemStyle: { color: '#1d4ed8' } },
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
      this.api.demoToken() ? this.api.fetchSyncHistory() : Promise.resolve([]),
    ]);
    if (cat.status === 'fulfilled') this.datasets.set(cat.value.datasets);
    this.catalogError.set(cat.status === 'rejected');
    if (bench.status === 'fulfilled') this.benchmark.set(bench.value);
    if (hist.status === 'fulfilled') this.syncHistory.set(hist.value);
  }

  async runBench(scope: ScopeType): Promise<void> {
    this.benching.set(true);
    try {
      this.benchmark.set(await this.api.runBenchmark(scope, 10));
    } catch {
      this.notice.set('No se pudo completar la medición. Vuelve a intentarlo más tarde.');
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
    } catch {
      this.notice.set('No se pudieron actualizar las fuentes. Comprueba tu acceso.');
    } finally {
      this.syncing.set(false);
    }
  }
}
