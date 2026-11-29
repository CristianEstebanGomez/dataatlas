import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  effect,
  input,
  viewChild,
} from '@angular/core';
import * as echarts from 'echarts';

@Component({
  selector: 'app-echart-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div #host class="w-full" [style.height.px]="height()"></div>`,
})
export class EchartPanelComponent implements AfterViewInit, OnDestroy {
  readonly option = input.required<echarts.EChartsOption>();
  readonly height = input<number>(280);
  readonly host = viewChild.required<ElementRef<HTMLDivElement>>('host');

  private chart: echarts.ECharts | null = null;
  private resizeObserver: ResizeObserver | null = null;

  constructor() {
    effect(() => {
      const opt = this.option();
      if (this.chart) {
        this.chart.setOption(opt, { notMerge: true });
      }
    });
  }

  ngAfterViewInit(): void {
    const el = this.host().nativeElement;
    this.chart = echarts.init(el);
    this.chart.setOption(this.option(), { notMerge: true });
    this.resizeObserver = new ResizeObserver(() => this.chart?.resize());
    this.resizeObserver.observe(el);
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.chart?.dispose();
    this.chart = null;
  }
}
