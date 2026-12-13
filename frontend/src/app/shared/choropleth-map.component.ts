import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  effect,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import * as maplibregl from 'maplibre-gl';
import { GeoJsonFeatureCollection, ScopeType } from '../core/models';

@Component({
  selector: 'app-choropleth-map',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="relative w-full rounded-lg overflow-hidden border border-[#d8e2e7] bg-[#ebf2f5]"
      [style.height.px]="height()"
    >
      <div #mapHost class="w-full h-full"></div>

      @if (scope() === 'spain_ccaa' && !webglUnavailable()) {
        <div class="absolute bottom-2 left-2 z-10 flex gap-1 text-xs text-[#281a42]">
          <button type="button" class="rounded bg-white px-2 py-2 shadow" (click)="fitScopeBounds(scope())">Península e islas Baleares</button>
          <button type="button" class="rounded bg-white px-2 py-2 shadow" (click)="showIslands()">Canarias</button>
        </div>
      }
      @if (webglUnavailable()) {
        <div
          class="absolute inset-0 flex items-center justify-center p-4 text-center text-xs text-[#475569] bg-[#ebf2f5]"
        >
          El mapa necesita WebGL. Puedes elegir un territorio en el ranking regional.
        </div>
      }

      @if (hoveredInfo(); as info) {
        <div
          class="pointer-events-none absolute top-3 left-3 z-10 rounded-lg border border-[#cbd5e1] bg-white/95 backdrop-blur px-3 py-2 text-xs shadow-sm"
        >
          <div class="font-semibold text-[#12263a]">{{ info.name }} ({{ info.code }})</div>
          <div class="text-[#0d7480] font-semibold font-mono-num mt-0.5">
            {{ info.value !== null ? info.value.toLocaleString('es-ES') : 'Sin datos' }} {{ unit() }}
            @if (info.rank) {
              <span class="text-[#475569]"> · Puesto {{ info.rank }}</span>
            }
          </div>
        </div>
      }
    </div>
  `,
})
export class ChoroplethMapComponent implements AfterViewInit, OnDestroy {
  readonly geojson = input<GeoJsonFeatureCollection | null>(null);
  readonly scope = input<ScopeType>('spain_ccaa');
  readonly selectedRegionCode = input<string>('ES30');
  readonly unit = input<string>('');
  readonly height = input<number>(420);

  readonly regionSelected = output<string>();
  readonly pointClicked = output<{ lat: number; lon: number }>();

  readonly mapHost = viewChild.required<ElementRef<HTMLDivElement>>('mapHost');
  readonly hoveredInfo = signal<{ code: string; name: string; value: number | null; rank: number | null } | null>(null);
  readonly webglUnavailable = signal<boolean>(false);

  private map: maplibregl.Map | null = null;
  private loaded = false;
  private rendered: GeoJsonFeatureCollection | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private previousSelection = "";
  private lastFittedScope: ScopeType | null = null;

  constructor() {
    effect(() => {
      const gj = this.geojson();
      const sc = this.scope();
      const sel = this.selectedRegionCode();
      if (this.map && this.loaded) {
        const src = this.map.getSource('regions') as maplibregl.GeoJSONSource | undefined;
        if (src && gj !== this.rendered) {
          this.rendered = gj;
          this.hoveredInfo.set(null);
          src.setData((gj ?? {type: "FeatureCollection", features: []}) as unknown as Parameters<maplibregl.GeoJSONSource['setData']>[0]);
        }
        if (this.map.getLayer('regions-selected')) {
          if (this.previousSelection !== sel && sc === 'spain_ccaa') {
            if (sel === 'ES70') this.showIslands();
            else if (this.previousSelection === 'ES70') this.fitScopeBounds(sc);
          }
          this.previousSelection = sel;
          this.map.setFilter('regions-selected', ['==', ['get', 'region_code'], sel]);
        }
        if (this.lastFittedScope !== sc) {
          this.fitScopeBounds(sc);
          this.lastFittedScope = sc;
        }
      }
    });
  }

  ngAfterViewInit(): void {
    const el = this.mapHost().nativeElement;
    try {
      this.map = new maplibregl.Map({
        container: el,
        attributionControl: false,
        style: {
          version: 8,
          sources: {},
          layers: [
            {
              id: 'atlas-bg',
              type: 'background',
              paint: { 'background-color': '#f5f0e2' },
            },
          ],
        },
        center: [-3.7, 40.2],
        zoom: 4.5,
        scrollZoom: false,
      });
    } catch {
      this.webglUnavailable.set(true);
      return;
    }

    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    this.map.on('load', () => {
      if (!this.map) return;
      this.loaded = true;
      const initialGeo: GeoJsonFeatureCollection = this.geojson() ?? { type: 'FeatureCollection', features: [] };

      this.rendered = this.geojson();
      this.map.addSource('regions', {
        type: 'geojson',
        data: initialGeo as unknown as Parameters<maplibregl.GeoJSONSource['setData']>[0],
      });

      this.map.addLayer({
        id: 'regions-fill',
        type: 'fill',
        source: 'regions',
        paint: {
          'fill-color': [
            'case', ['==', ['get', 'value'], null], '#d1cec6', [
            'interpolate',
            ['linear'],
            ['coalesce', ['get', 'intensity'], 0],
            0.0,
            '#eee6fc',
            0.35,
            '#cab4ef',
            0.7,
            '#9469cb',
            1.0,
            '#522781'],
          ],
          'fill-opacity': 0.9,
        },
      });

      this.map.addLayer({
        id: 'regions-outline',
        type: 'line',
        source: 'regions',
        paint: {
          'line-color': '#ffffff',
          'line-width': 1.25,
        },
      });

      this.map.addLayer({
        id: 'regions-selected',
        type: 'line',
        source: 'regions',
        filter: ['==', ['get', 'region_code'], this.selectedRegionCode()],
        paint: {
          'line-color': '#963724',
          'line-width': 2.6,
        },
      });

      this.map.on('mousemove', 'regions-fill', (ev) => {
        if (!this.map || !ev.features || ev.features.length === 0) return;
        this.map.getCanvas().style.cursor = 'pointer';
        const props = ev.features[0].properties ?? {};
        const rawVal = props['value'];
        this.hoveredInfo.set({
          code: String(props['region_code'] ?? ''),
          name: String(props['region_name'] ?? ''),
          value: rawVal !== null && rawVal !== undefined && rawVal !== '' ? Number(rawVal) : null,
          rank: props['rank'] ? Number(props['rank']) : null,
        });
      });

      this.map.on('mouseleave', 'regions-fill', () => {
        if (this.map) this.map.getCanvas().style.cursor = '';
        this.hoveredInfo.set(null);
      });

      this.map.on('click', 'regions-fill', (ev) => {
        if (ev.features && ev.features.length > 0) {
          const code = String(ev.features[0].properties?.['region_code'] ?? '');
          if (code) {
            this.regionSelected.emit(code);
          }
        }
        if (ev.lngLat) {
          this.pointClicked.emit({ lat: ev.lngLat.lat, lon: ev.lngLat.lng });
        }
      });

      this.fitScopeBounds(this.scope());
      this.lastFittedScope = this.scope();
    });

    this.resizeObserver = new ResizeObserver(() => this.map?.resize());
    this.resizeObserver.observe(el);
  }

  showIslands(): void {
    this.map?.fitBounds([[-18.3, 27.5], [-13.25, 29.5]], { padding: 28, duration: 0 });
  }

  fitScopeBounds(scope: ScopeType): void {
    if (!this.map) return;
    if (scope === 'europe') {
      this.map.fitBounds(
        [
          [-10.5, 35.0],
          [30.5, 68.5],
        ],
        { padding: { top: 16, right: 16, bottom: 46, left: 16 }, duration: 0 },
      );
    } else {
      this.map.fitBounds(
        [
          [-9.6, 35.1],
          [4.5, 43.9],
        ],
        { padding: { top: 16, right: 16, bottom: 46, left: 16 }, duration: 0 },
      );
    }
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.map?.remove();
    this.map = null;
  }
}
