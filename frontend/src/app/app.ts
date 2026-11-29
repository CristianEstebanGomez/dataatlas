import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AtlasApiService } from './core/atlas-api.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="min-h-screen flex flex-col bg-[#070d18] text-slate-100">
      <header class="sticky top-0 z-30 border-b border-slate-800/80 bg-[#09111f]/95 backdrop-blur-md">
        <div class="max-w-[1600px] mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-4">
            <a routerLink="/atlas" class="flex items-center gap-2 font-semibold tracking-tight text-white">
              <span
                class="w-7 h-7 rounded-lg bg-gradient-to-br from-teal-400 to-sky-500 flex items-center justify-center text-slate-950 font-bold text-xs shadow-sm"
                >DA</span
              >
              <span>DataAtlas</span>
              <span class="text-[11px] font-mono-num uppercase px-1.5 py-0.5 rounded bg-teal-500/15 text-teal-300 border border-teal-500/30">
                GIS + SQL
              </span>
            </a>

            <nav class="flex flex-wrap items-center gap-1 text-sm" aria-label="Main navigation">
              <a
                routerLink="/atlas"
                routerLinkActive="bg-slate-800 text-teal-300"
                class="px-3 py-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800/60 transition-colors"
                >Spatial Atlas</a
              >
              <a
                routerLink="/builder"
                routerLinkActive="bg-slate-800 text-teal-300"
                class="px-3 py-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800/60 transition-colors"
                >Chart &amp; Correlation Lab</a
              >
              <a
                routerLink="/sql-copilot"
                routerLinkActive="bg-slate-800 text-teal-300"
                class="px-3 py-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800/60 transition-colors"
                >NL→SQL Studio</a
              >
              <a
                routerLink="/datasets"
                routerLinkActive="bg-slate-800 text-teal-300"
                class="px-3 py-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800/60 transition-colors"
                >Datasets &amp; Speed</a
              >
            </nav>
          </div>

          <div class="flex items-center gap-2 text-xs">
            @if (api.demoToken()) {
              <span class="px-2.5 py-1 rounded-lg bg-teal-500/15 border border-teal-500/30 text-teal-300 font-mono-num">
                JWT: {{ api.demoUsername() }}
              </span>
            } @else {
              <button
                type="button"
                (click)="api.ensureDemoLogin()"
                class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
              >
                Demo Analyst Login
              </button>
            }
          </div>
        </div>
      </header>

      <main class="flex-1 max-w-[1600px] w-full mx-auto p-4">
        <router-outlet />
      </main>
    </div>
  `,
})
export class AppComponent {
  readonly api = inject(AtlasApiService);
}
