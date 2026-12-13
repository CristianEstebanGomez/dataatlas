import { DecimalPipe, NgClass } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import * as echarts from 'echarts';
import { AtlasApiService } from '../core/atlas-api.service';
import { CopilotStatusResponse, ScopeType } from '../core/models';
import { EchartPanelComponent } from '../shared/echart-panel.component';

const PRESETS: ReadonlyArray<{ label: string; scope: ScopeType; question: string }> = [
  { label: 'Top Salarios CCAA 2024', scope: 'spain_ccaa', question: 'Comunidades con mayor salario anual en 2024' },
  { label: 'Índice de vivienda y salario', scope: 'spain_ccaa', question: 'Relación entre índice de vivienda y salario por comunidad en 2024' },
  { label: 'Evolución Vivienda España', scope: 'spain_ccaa', question: 'Evolución histórica de precios de vivienda desde 2018' },
  { label: 'Paro en Europa 2024', scope: 'europe', question: 'Países europeos con menor paro en 2024' },
];

@Component({
  selector: 'app-sql-copilot-page',
  standalone: true,
  imports: [DecimalPipe, NgClass, ReactiveFormsModule, EchartPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './sql-copilot.page.css',
  template: `
    <div class="space-y-4">
      <section class="atlas-question" aria-labelledby="question-title">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 id="question-title">Pregunta a los datos</h1>
            <p>Escribe una pregunta sobre España o Europa y revisa los resultados junto con la consulta SQL.</p>
          </div>
          <button
            type="button"
            (click)="showSettings.set(!showSettings())"
            class="px-3 py-1.5 rounded-lg border text-xs font-mono-num transition-colors"
            [ngClass]="
              api.openRouterByokKey().trim()
                ? 'border-teal-500/40 bg-teal-500/15 text-teal-300'
                : 'border-slate-700 bg-[#08101d] hover:bg-slate-800 text-slate-300'
            "
          >
            {{ api.openRouterByokKey().trim() ? 'Clave de OpenRouter activa' : 'Configurar OpenRouter' }}
          </button>
        </div>

        @if (showSettings()) {
          <div class="rounded-lg border border-slate-800 bg-[#08101d] p-3 space-y-2 text-xs">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label for="nl-model" class="block text-[11px] text-slate-400 mb-1">Modelo gratuito de OpenRouter</label>
                <select
                  id="nl-model"
                  [value]="api.selectedModel()"
                  (change)="onModelChange($event)"
                  class="w-full rounded bg-[#0e1726] border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono-num"
                >
                  @for (m of status()?.free_model_presets ?? ['openrouter/free']; track m) {
                    <option [value]="m">{{ m }}</option>
                  }
                </select>
              </div>
              <div>
                <label for="nl-byok" class="block text-[11px] text-slate-400 mb-1">Clave opcional de OpenRouter (solo en memoria)</label>
                <input
                  id="nl-byok"
                  type="password"
                  [value]="api.openRouterByokKey()"
                  (input)="onByokInput($event)"
                  placeholder="sk-or-v1-... (no se guarda)"
                  class="w-full rounded bg-[#0e1726] border border-slate-700 px-2.5 py-1.5 text-slate-100 font-mono-num"
                />
              </div>
            </div>
            @if (status(); as st) {
              <p class="text-[11px] text-slate-400">{{ st.privacy_notice }}</p>
            }
          </div>
        }

        <div class="flex flex-wrap items-center gap-2">
          @for (p of presets; track p.label) {
            <button
              type="button"
              (click)="askPreset(p.scope, p.question)"
              [disabled]="loading()"
              class="atlas-example"
            >
              {{ p.label }}
            </button>
          }
        </div>

        <form [formGroup]="askForm" (ngSubmit)="askQuestion()" class="flex flex-col sm:flex-row gap-2">
          <select
            aria-label="Query scope"
            formControlName="scope"
            class="atlas-question-field sm:w-44"
          >
            <option value="spain_ccaa">España · 19 territorios</option>
            <option value="europe">Europa · 16 países</option>
          </select>
          <input
            type="text"
            aria-label="Natural language question"
            formControlName="question"
            placeholder="¿Qué comunidades tienen mayor salario medio?"
            class="atlas-question-field min-w-0 flex-1"
          />
          <button
            type="submit"
            [disabled]="loading() || askForm.invalid"
            class="atlas-question-submit shrink-0 disabled:opacity-50"
          >
            {{ loading() ? 'Consultando…' : 'Consultar datos' }}
          </button>
        </form>

        @if (answerSummary(); as ans) {
          <div class="rounded-lg border border-[#bcaad4] bg-white p-3 text-sm text-[#281a42] flex flex-wrap items-center justify-between gap-2">
            <span>{{ ans }}</span>
            <span class="font-mono-num text-[11px] text-[#514960]">
              {{ providerMode() === 'deterministic-nl2sql' ? 'Consulta local · IA no disponible' : 'OpenRouter' }} · {{ execMs() | number: '1.1-2' }}ms
            </span>
          </div>
        }
        @if (fallbackReason(); as notice) {
          <p role="status" class="text-sm text-[#514960]">{{ notice }}</p>
        }
      </section>

      <!-- Direct Read-Only DuckDB SQL Sandbox -->
      <div class="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div class="xl:col-span-5 rounded-xl border border-slate-800 bg-[#0e1726] p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-sm font-semibold text-white">Editor SQL de solo lectura</h2>
            <button
              type="button"
              (click)="testInjectionBlock()"
              class="text-[11px] px-2.5 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 font-mono-num"
            >
              Probar validación SQL
            </button>
          </div>

          <textarea
            rows="6"
            aria-label="SQL query editor"
            [value]="sqlEditor()"
            (input)="onSqlEdit($event)"
            class="w-full rounded-lg bg-[#08101d] border border-slate-700 p-3 text-xs font-mono-num text-teal-200 leading-relaxed"
          ></textarea>

          <button
            type="button"
            (click)="runSqlEditor()"
            [disabled]="loading()"
            class="w-full py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs font-semibold transition-colors"
          >
            Ejecutar consulta en DuckDB
          </button>

          @if (sqlError(); as err) {
            <div role="alert" class="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-200">
              <strong>Consulta rechazada</strong> {{ err }}
            </div>
          }

          <div class="text-[11px] text-slate-400 space-y-1 pt-2 border-t border-slate-800">
            <div class="font-semibold text-slate-300">Tablas disponibles</div>
            <div class="font-mono-num">• spain_ccaa_metrics (avg_annual_salary_eur, house_price_index, unemployment_rate_pct, gdp_per_capita_eur, housing_effort_ratio)</div>
            <div class="font-mono-num">• europe_macro_metrics (gdp_per_capita_eur, gdp_per_capita_usd, unemployment_rate_pct, house_price_index)</div>
          </div>
        </div>

        <div class="xl:col-span-7 rounded-xl border border-slate-800 bg-[#0e1726] p-4 space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold text-white">Resultados ({{ rows().length }} filas)</h2>
            <span class="text-[11px] font-mono-num text-slate-400">{{ execMs() | number: '1.1-2' }}ms DuckDB</span>
          </div>

          @if (rows().length > 0 && chartable()) {
            <app-echart-panel [option]="resultChartOption()" [height]="210" />
          }

          <div class="overflow-x-auto max-h-[280px] overflow-y-auto">
            @if (columns().length === 0) {
              <div class="text-xs text-slate-400 py-8 text-center">Escribe una pregunta o ejecuta una consulta.</div>
            } @else {
              <table class="w-full text-left border-collapse text-xs">
                <thead>
                  <tr class="text-[11px] text-slate-400 border-b border-slate-800 font-mono-num">
                    @for (col of columns(); track col) {
                      <th class="py-2 pr-3 font-medium">{{ col }}</th>
                    }
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-800/70">
                  @for (row of rows(); track $index) {
                    <tr class="hover:bg-slate-800/40">
                      @for (col of columns(); track col) {
                        <td class="py-1.5 pr-3 font-mono-num text-slate-200 whitespace-nowrap">
                          {{ row[col] ?? '—' }}
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            }
          </div>
        </div>
      </div>
    </div>
  `,
})
export class SqlCopilotPageComponent implements OnInit {
  readonly api = inject(AtlasApiService);
  private readonly fb = inject(FormBuilder);

  readonly presets = PRESETS;
  readonly showSettings = signal<boolean>(false);
  readonly loading = signal<boolean>(false);
  readonly status = signal<CopilotStatusResponse | null>(null);

  readonly sqlEditor = signal<string>(
    "SELECT region_code, region_name, year, avg_annual_salary_eur, house_price_index, unemployment_rate_pct FROM spain_ccaa_metrics WHERE year = 2024 AND region_code <> 'ES00' ORDER BY avg_annual_salary_eur DESC LIMIT 12",
  );
  readonly columns = signal<string[]>([]);
  readonly rows = signal<Record<string, unknown>[]>([]);
  readonly execMs = signal<number>(0);
  readonly answerSummary = signal<string | null>(null);
  readonly providerMode = signal<string>('deterministic-nl2sql');
  readonly fallbackReason = signal<string | null>(null);
  readonly sqlError = signal<string | null>(null);

  readonly askForm = this.fb.nonNullable.group({
    scope: ['spain_ccaa' as ScopeType],
    question: ['Comunidades con mayor salario anual en 2024', [Validators.required, Validators.minLength(3)]],
  });

  readonly chartable = computed(() => {
    const cols = this.columns();
    const firstRow = this.rows()[0];
    if (!firstRow || cols.length < 2) return false;
    return typeof firstRow[cols[cols.length - 1]] === 'number';
  });

  readonly resultChartOption = computed<echarts.EChartsOption>(() => {
    const cols = this.columns();
    const list = this.rows().slice(0, 15);
    if (cols.length < 2 || list.length === 0) return { backgroundColor: 'transparent', series: [] };
    const labelCol =
      cols.find((c) => typeof list[0][c] === 'string' && c !== 'region_code') ??
      cols.find((c) => typeof list[0][c] === 'string' || c === 'year') ??
      cols[0];
    const numCol =
      cols.find((c) => c !== labelCol && c !== 'year' && typeof list[0][c] === 'number') ??
      cols.find((c) => c !== labelCol && typeof list[0][c] === 'number') ??
      cols[1];

    return {
      backgroundColor: 'transparent',
      tooltip: { trigger: 'axis' },
      grid: { left: 55, right: 16, top: 18, bottom: 48 },
      xAxis: {
        type: 'category',
        data: list.map((r) => String(r[labelCol] ?? '')),
        axisLabel: { color: '#94a3b8', fontSize: 10, rotate: 25 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: '#1e293b' } },
        axisLabel: { color: '#94a3b8', fontSize: 10 },
      },
      series: [
        {
          name: numCol,
          type: 'bar',
          data: list.map((r) => Number(r[numCol] ?? 0)),
          itemStyle: { color: '#14b8a6', borderRadius: [4, 4, 0, 0] },
        },
      ],
    };
  });

  ngOnInit(): void {
    void this.api.fetchAgentStatus().then((st) => this.status.set(st)).catch(() => {});
    void this.runSqlEditor();
  }

  onModelChange(ev: Event): void {
    this.api.selectedModel.set((ev.target as HTMLSelectElement).value);
  }

  onByokInput(ev: Event): void {
    this.api.openRouterByokKey.set((ev.target as HTMLInputElement).value);
  }

  onSqlEdit(ev: Event): void {
    this.sqlEditor.set((ev.target as HTMLTextAreaElement).value);
  }

  askPreset(scope: ScopeType, question: string): void {
    this.askForm.patchValue({ scope, question });
    void this.askQuestion();
  }

  async askQuestion(): Promise<void> {
    if (this.askForm.invalid) return;
    if (this.loading()) return;
    this.loading.set(true);
    this.rows.set([]);
    this.columns.set([]);
    this.answerSummary.set(null);
    this.fallbackReason.set(null);
    this.sqlError.set(null);
    const { scope, question } = this.askForm.getRawValue();
    try {
      const res = await this.api.askAgent(question, scope);
      this.sqlEditor.set(res.generated_sql);
      this.columns.set(res.columns);
      this.rows.set(res.rows);
      this.execMs.set(res.execution_ms);
      this.answerSummary.set(res.answer);
      this.providerMode.set(res.provider_mode);
      this.fallbackReason.set(res.fallback_reason ?? null);
    } catch (err) {
      this.sqlError.set((err as {status?: number})?.status === 429 ? 'Cuota agotada. Prueba más tarde.' : 'No se pudo completar la consulta. Inténtalo de nuevo.');
    } finally {
      this.loading.set(false);
    }
  }

  async runSqlEditor(): Promise<void> {
    if (this.loading()) return;
    this.loading.set(true);
    this.rows.set([]);
    this.columns.set([]);
    this.answerSummary.set(null);
    this.fallbackReason.set(null);
    this.sqlError.set(null);
    try {
      const res = await this.api.executeSql(this.sqlEditor());
      this.sqlEditor.set(res.validated_sql);
      this.columns.set(res.columns);
      this.rows.set(res.rows);
      this.execMs.set(res.execution_ms);
      this.answerSummary.set(null);
    } catch (err: unknown) {
      const msg =
        (err as { error?: { message?: string } })?.error?.message ||
        (err instanceof Error ? err.message : 'SQL validation rejected');
      this.sqlError.set(msg);
    } finally {
      this.loading.set(false);
    }
  }

  testInjectionBlock(): void {
    this.sqlEditor.set("SELECT * FROM read_text('/etc/passwd')");
    void this.runSqlEditor();
  }
}
