import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import * as echarts from 'echarts';
import { AtlasApiService } from '../core/atlas-api.service';
import {
  CompareIndicatorsResponse,
  IndicatorDefinition,
  SavedReportView,
  ScopeType,
} from '../core/models';
import { EchartPanelComponent } from '../shared/echart-panel.component';

@Component({
  selector: 'app-builder-page',
  standalone: true,
  imports: [DecimalPipe, ReactiveFormsModule, EchartPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4">
      <!-- Configurator Header -->
      <div class="rounded-xl border border-slate-800 bg-[#0e1726] p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 class="text-base font-semibold text-white">Dynamic Chart &amp; Correlation Builder</h1>
            <p class="text-xs text-slate-400">
              Cross-correlate any two official public indicators across Spanish CCAA or European countries
            </p>
          </div>
          @if (comparison(); as cmp) {
            <div class="flex flex-wrap items-center gap-2 text-xs font-mono-num">
              <span class="px-2.5 py-1 rounded bg-teal-500/15 text-teal-300 border border-teal-500/30">
                Pearson r = {{ cmp.pearson_r !== null && cmp.pearson_r !== undefined ? (cmp.pearson_r | number: '1.2-3') : '—' }}
              </span>
              <span class="px-2.5 py-1 rounded bg-slate-800 text-slate-300">
                Year {{ cmp.year }} · {{ cmp.points.length }} pts
              </span>
            </div>
          }
        </div>

        <form [formGroup]="builderForm" (ngSubmit)="runCompare()" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div>
            <label for="bld-scope" class="block text-[11px] text-slate-400 mb-1">Scope</label>
            <select
              id="bld-scope"
              formControlName="scope"
              (change)="onScopeChanged()"
              class="w-full rounded-lg bg-[#08101d] border border-slate-700 px-2.5 py-2 text-slate-100"
            >
              <option value="spain_ccaa">España (19 CCAA)</option>
              <option value="europe">Europa (UE)</option>
            </select>
          </div>

          <div>
            <label for="bld-x" class="block text-[11px] text-slate-400 mb-1">X Axis Indicator</label>
            <select
              id="bld-x"
              formControlName="xIndicator"
              (change)="runCompare()"
              class="w-full rounded-lg bg-[#08101d] border border-slate-700 px-2.5 py-2 text-slate-100"
            >
              @for (ind of scopedIndicators(); track ind.key) {
                <option [value]="ind.key">{{ ind.label }}</option>
              }
            </select>
          </div>

          <div>
            <label for="bld-y" class="block text-[11px] text-slate-400 mb-1">Y Axis Indicator</label>
            <select
              id="bld-y"
              formControlName="yIndicator"
              (change)="runCompare()"
              class="w-full rounded-lg bg-[#08101d] border border-slate-700 px-2.5 py-2 text-slate-100"
            >
              @for (ind of scopedIndicators(); track ind.key) {
                <option [value]="ind.key">{{ ind.label }}</option>
              }
            </select>
          </div>

          <div>
            <label for="bld-chart" class="block text-[11px] text-slate-400 mb-1">Chart Type</label>
            <select
              id="bld-chart"
              formControlName="chartType"
              class="w-full rounded-lg bg-[#08101d] border border-slate-700 px-2.5 py-2 text-slate-100"
            >
              <option value="scatter">Scatter Plot</option>
              <option value="bar">Comparison Bars</option>
            </select>
          </div>

          <div class="flex items-end">
            <button
              type="submit"
              class="w-full py-2 px-4 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold transition-colors"
            >
              Plot Correlation
            </button>
          </div>
        </form>
      </div>

      <!-- Main Grid: Chart + Save/Load Reports -->
      <div class="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div class="xl:col-span-8 rounded-xl border border-slate-800 bg-[#0e1726] p-4">
          <app-echart-panel [option]="chartOption()" [height]="380" />
        </div>

        <div class="xl:col-span-4 rounded-xl border border-slate-800 bg-[#0e1726] p-4 space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold text-white">Save Report (PostgreSQL JWT)</h2>
            <span class="text-[11px] font-mono-num text-teal-300">
              {{ api.demoToken() ? 'Sesión activa' : 'Se abrirá una sesión al guardar' }}
            </span>
          </div>

          <form [formGroup]="saveForm" (ngSubmit)="saveReport()" class="space-y-2.5 text-xs">
            <input
              type="text"
              aria-label="Report title"
              formControlName="title"
              placeholder="Report title (e.g. Salarios vs Vivienda 2024)"
              class="w-full rounded-lg bg-[#08101d] border border-slate-700 px-3 py-2 text-slate-100"
            />
            <textarea
              rows="2"
              aria-label="Report notes"
              formControlName="notes"
              placeholder="Analytical observations..."
              class="w-full rounded-lg bg-[#08101d] border border-slate-700 px-3 py-2 text-slate-100"
            ></textarea>
            <button
              type="submit"
              [disabled]="saving() || saveForm.invalid"
              class="w-full py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold transition-colors"
            >
              {{ saving() ? 'Saving...' : 'Save Report Preset' }}
            </button>
          </form>

          <div class="pt-2 border-t border-slate-800 space-y-2 max-h-[245px] overflow-y-auto pr-1">
            @for (rep of savedReports(); track rep.id) {
              <div class="rounded-lg border border-slate-800 bg-[#08101d] p-2.5 text-xs space-y-1">
                <div class="flex items-start justify-between gap-2">
                  <div class="font-medium text-white">{{ rep.title }}</div>
                  <button
                    type="button"
                    (click)="deleteReport(rep.id)"
                    class="text-[11px] text-rose-400 hover:text-rose-300 shrink-0"
                  >
                    Delete
                  </button>
                </div>
                <div class="text-[11px] font-mono-num text-slate-400">
                  {{ rep.scope }} · {{ rep.xIndicator }} vs {{ rep.yIndicator }} ({{ rep.targetYear }})
                </div>
                <button
                  type="button"
                  (click)="loadPreset(rep)"
                  class="mt-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-teal-300 text-[11px]"
                >
                  Load in Chart
                </button>
              </div>
            }
          </div>
        </div>
      </div>

      <!-- Quadrant Matrix Table -->
      @if (comparison(); as cmp) {
        <div class="rounded-xl border border-slate-800 bg-[#0e1726] p-4">
          <h2 class="text-sm font-semibold text-white mb-2">Regional Quadrant Breakdown ({{ cmp.year }})</h2>
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse text-xs">
              <thead>
                <tr class="text-[11px] text-slate-400 border-b border-slate-800 font-mono-num">
                  <th class="py-2 pr-3">Territory</th>
                  <th class="py-2 px-2 text-right">{{ cmp.x_label }} ({{ cmp.x_unit }})</th>
                  <th class="py-2 px-2 text-right">{{ cmp.y_label }} ({{ cmp.y_unit }})</th>
                  <th class="py-2 pl-2 text-right">Quadrant</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-800/70">
                @for (pt of cmp.points; track pt.region_code) {
                  <tr class="hover:bg-slate-800/40">
                    <td class="py-2 pr-3 font-medium text-slate-100">{{ pt.region_name }}</td>
                    <td class="py-2 px-2 text-right font-mono-num text-teal-300">{{ pt.x_value | number: '1.0-2' }}</td>
                    <td class="py-2 px-2 text-right font-mono-num text-sky-300">{{ pt.y_value | number: '1.0-2' }}</td>
                    <td class="py-2 pl-2 text-right">
                      <span class="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono-num text-[11px]">
                        {{ pt.quadrant }}
                      </span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      }
    </div>
  `,
})
export class BuilderPageComponent implements OnInit {
  readonly api = inject(AtlasApiService);
  private readonly fb = inject(FormBuilder);

  readonly indicators = signal<IndicatorDefinition[]>([]);
  readonly comparison = signal<CompareIndicatorsResponse | null>(null);
  readonly savedReports = signal<SavedReportView[]>([]);
  readonly saving = signal<boolean>(false);

  readonly builderForm = this.fb.nonNullable.group({
    scope: ['spain_ccaa' as ScopeType],
    xIndicator: ['avg_annual_salary_eur'],
    yIndicator: ['house_price_index'],
    chartType: ['scatter' as 'scatter' | 'bar'],
  });

  readonly saveForm = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.maxLength(140)]],
    notes: ['', [Validators.maxLength(400)]],
  });

  readonly scopedIndicators = computed(() => {
    const sc = this.builderForm.controls.scope.value;
    return this.indicators().filter((i) => i.scope === sc);
  });

  readonly chartOption = computed<echarts.EChartsOption>(() => {
    const cmp = this.comparison();
    if (!cmp) return { backgroundColor: 'transparent', series: [] };

    if (this.builderForm.controls.chartType.value === 'bar') {
      return {
        backgroundColor: 'transparent',
        tooltip: { trigger: 'axis' },
        legend: { top: 0, textStyle: { color: '#cbd5e1', fontSize: 11 } },
        grid: { left: 55, right: 55, top: 38, bottom: 70 },
        xAxis: {
          type: 'category',
          data: cmp.points.map((p) => p.region_name),
          axisLabel: { color: '#94a3b8', fontSize: 10, rotate: 35 },
        },
        yAxis: [
          { type: 'value', name: cmp.x_unit, axisLabel: { color: '#14b8a6', fontSize: 10 }, splitLine: { lineStyle: { color: '#1e293b' } } },
          { type: 'value', name: cmp.y_unit, axisLabel: { color: '#38bdf8', fontSize: 10 }, splitLine: { show: false } },
        ],
        series: [
          { name: cmp.x_label, type: 'bar', data: cmp.points.map((p) => p.x_value), itemStyle: { color: '#14b8a6' } },
          { name: cmp.y_label, type: 'bar', yAxisIndex: 1, data: cmp.points.map((p) => p.y_value), itemStyle: { color: '#38bdf8' } },
        ],
      };
    }

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        formatter: (params: unknown) => {
          const d = (params as { data: { name: string; value: number[] } }).data;
          return `<strong>${d.name}</strong><br/>${cmp.x_label}: ${d.value[0]}<br/>${cmp.y_label}: ${d.value[1]}`;
        },
      },
      grid: { left: 60, right: 24, top: 24, bottom: 48 },
      xAxis: {
        type: 'value',
        name: `${cmp.x_label} (${cmp.x_unit})`,
        nameLocation: 'middle',
        nameGap: 28,
        scale: true,
        axisLabel: { color: '#94a3b8', fontSize: 11 },
        nameTextStyle: { color: '#cbd5e1', fontSize: 11 },
        splitLine: { lineStyle: { color: '#1e293b' } },
      },
      yAxis: {
        type: 'value',
        name: `${cmp.y_label} (${cmp.y_unit})`,
        scale: true,
        axisLabel: { color: '#94a3b8', fontSize: 11 },
        nameTextStyle: { color: '#cbd5e1', fontSize: 11 },
        splitLine: { lineStyle: { color: '#1e293b' } },
      },
      series: [
        {
          type: 'scatter',
          symbolSize: 14,
          itemStyle: { color: '#14b8a6', borderColor: '#f8fafc', borderWidth: 1 },
          label: {
            show: true,
            position: 'top',
            formatter: (p: unknown) => (p as { data: { code: string } }).data.code,
            color: '#94a3b8',
            fontSize: 10,
          },
          data: cmp.points.map((pt) => ({
            name: pt.region_name,
            code: pt.region_code,
            value: [pt.x_value, pt.y_value],
          })),
        },
      ],
    };
  });

  ngOnInit(): void {
    void this.init();
  }

  private async init(): Promise<void> {
    const [cat, reps] = await Promise.allSettled([this.api.fetchCatalog(), this.api.fetchReports()]);
    if (cat.status === 'fulfilled') {
      this.indicators.set(cat.value.indicators);
    }
    if (reps.status === 'fulfilled') {
      this.savedReports.set(reps.value);
    }
    await this.runCompare();
  }

  onScopeChanged(): void {
    const sc = this.builderForm.controls.scope.value;
    if (sc === 'europe') {
      this.builderForm.patchValue({ xIndicator: 'gdp_per_capita_eur', yIndicator: 'house_price_index' });
    } else {
      this.builderForm.patchValue({ xIndicator: 'avg_annual_salary_eur', yIndicator: 'house_price_index' });
    }
    void this.runCompare();
  }

  async runCompare(): Promise<void> {
    const { scope, xIndicator, yIndicator } = this.builderForm.getRawValue();
    try {
      const cmp = await this.api.fetchCompare(scope, xIndicator, yIndicator);
      this.comparison.set(cmp);
    } catch {
      // ignore invalid combinations cleanly
    }
  }

  loadPreset(rep: SavedReportView): void {
    this.builderForm.patchValue({
      scope: rep.scope,
      xIndicator: rep.xIndicator,
      yIndicator: rep.yIndicator,
      chartType: rep.chartType === 'bar' ? 'bar' : 'scatter',
    });
    void this.runCompare();
  }

  async saveReport(): Promise<void> {
    if (this.saveForm.invalid) return;
    this.saving.set(true);
    const b = this.builderForm.getRawValue();
    const s = this.saveForm.getRawValue();
    try {
      await this.api.createReport({
        title: s.title,
        scope: b.scope,
        xIndicator: b.xIndicator,
        yIndicator: b.yIndicator,
        chartType: b.chartType,
        targetYear: this.comparison()?.year ?? 2024,
        notes: s.notes,
      });
      this.saveForm.reset();
      this.savedReports.set(await this.api.fetchReports());
    } finally {
      this.saving.set(false);
    }
  }

  async deleteReport(id: number): Promise<void> {
    try {
      await this.api.deleteReport(id);
      this.savedReports.set(await this.api.fetchReports());
    } catch {
      // handled cleanly
    }
  }
}
