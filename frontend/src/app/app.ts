import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AtlasApiService } from './core/atlas-api.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="min-h-screen flex flex-col bg-[#f7f9fa] text-[#12263a]">
      <header class="sticky top-0 z-30 border-b border-[#d8e2e7] bg-white/95 backdrop-blur">
        <div class="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-4 min-w-0">
            <a routerLink="/atlas" class="flex items-center gap-2.5 group shrink-0">
              <div class="w-8 h-8 rounded-lg bg-[#12263a] text-white flex items-center justify-center font-display font-bold text-sm tracking-tight">
                DA
              </div>
              <div class="leading-tight">
                <div class="font-display font-bold text-sm tracking-tight text-[#12263a] group-hover:text-[#0d7480] transition-colors">
                  DataAtlas
                </div>
                <div class="text-[10px] font-mono-num uppercase tracking-wider text-[#475569]">
                  GIS · DuckDB · Econometrics
                </div>
              </div>
            </a>

            <nav aria-label="Main navigation" class="flex flex-wrap items-center gap-1 text-xs font-semibold">
              <a
                routerLink="/atlas"
                routerLinkActive="!bg-[#e0f2f1] !text-[#0b5e68] !border-[#b2dfdb]"
                class="px-3 py-1.5 rounded-lg border border-transparent text-[#475569] hover:text-[#12263a] hover:bg-[#edf2f5] transition-colors whitespace-nowrap"
              >
                Spatial Atlas
              </a>
              <a
                routerLink="/builder"
                routerLinkActive="!bg-[#e0f2f1] !text-[#0b5e68] !border-[#b2dfdb]"
                class="px-3 py-1.5 rounded-lg border border-transparent text-[#475569] hover:text-[#12263a] hover:bg-[#edf2f5] transition-colors whitespace-nowrap"
              >
                Correlation Builder
              </a>
              <a
                routerLink="/sql-copilot"
                routerLinkActive="!bg-[#e0f2f1] !text-[#0b5e68] !border-[#b2dfdb]"
                class="px-3 py-1.5 rounded-lg border border-transparent text-[#475569] hover:text-[#12263a] hover:bg-[#edf2f5] transition-colors whitespace-nowrap"
              >
                NL→SQL Studio
              </a>
              <a
                routerLink="/datasets"
                routerLinkActive="!bg-[#e0f2f1] !text-[#0b5e68] !border-[#b2dfdb]"
                class="px-3 py-1.5 rounded-lg border border-transparent text-[#475569] hover:text-[#12263a] hover:bg-[#edf2f5] transition-colors whitespace-nowrap"
              >
                Datasets &amp; Benchmarks
              </a>
            </nav>
          </div>

          <div class="flex flex-wrap items-center gap-2 text-xs">
            <div class="inline-flex rounded-lg border border-[#d8e2e7] bg-[#edf2f5] p-0.5" role="group" aria-label="Scope toggle">
              <button
                type="button"
                (click)="api.scope.set('spain_ccaa')"
                [class]="
                  api.scope() === 'spain_ccaa'
                    ? 'px-2.5 py-1 rounded-md bg-[#0d7480] text-white font-semibold cursor-pointer'
                    : 'px-2.5 py-1 rounded-md text-[#475569] hover:text-[#12263a] font-medium cursor-pointer'
                "
              >
                España · 19 CCAA
              </button>
              <button
                type="button"
                (click)="api.scope.set('europe')"
                [class]="
                  api.scope() === 'europe'
                    ? 'px-2.5 py-1 rounded-md bg-[#0d7480] text-white font-semibold cursor-pointer'
                    : 'px-2.5 py-1 rounded-md text-[#475569] hover:text-[#12263a] font-medium cursor-pointer'
                "
              >
                Europa · Países UE
              </button>
            </div>

            @if (api.demoToken()) {
              <button
                type="button"
                (click)="api.logoutDemo()"
                class="px-2.5 py-1.5 rounded-lg border border-[#bbf7d0] bg-[#ecfdf5] text-[#065f46] font-mono-num font-semibold cursor-pointer"
              >
                JWT: {{ api.demoUsername() }} · Sign out
              </button>
            } @else {
              <button
                type="button"
                [disabled]="loggingIn()"
                (click)="loginDemo()"
                class="px-3 py-1.5 rounded-lg bg-[#12263a] hover:bg-[#1e3a57] text-white font-semibold cursor-pointer"
              >
                {{ loggingIn() ? 'Signing in...' : 'Demo JWT Login' }}
              </button>
            }
          </div>
        </div>
      </header>

      <main class="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-4">
        <router-outlet />
      </main>

      <footer class="border-t border-[#d8e2e7] bg-white text-[11px] text-[#475569] py-2.5">
        <div class="max-w-[1440px] mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-2">
          <span>DataAtlas — Public Data Intelligence · INE España, Eurostat, World Bank &amp; EC GISCO (Apache Parquet + PostGIS)</span>
          <span class="font-mono-num">Angular 21 · Spring Boot 3.5 · FastAPI + DuckDB/Polars</span>
        </div>
      </footer>
    </div>
  `,
})
export class AppComponent {
  readonly api = inject(AtlasApiService);
  readonly loggingIn = signal<boolean>(false);

  async loginDemo(): Promise<void> {
    this.loggingIn.set(true);
    try {
      await this.api.ensureDemoLogin();
    } finally {
      this.loggingIn.set(false);
    }
  }
}
