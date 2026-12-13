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
          <div class="flex flex-wrap items-center gap-4 max-sm:gap-2 min-w-0">
            <a routerLink="/atlas" class="flex items-center gap-2.5 group shrink-0">
              <div class="w-8 h-8 rounded-lg bg-[#12263a] text-white flex items-center justify-center font-display font-bold text-sm tracking-tight">
                DA
              </div>
              <div class="leading-tight">
                <div class="font-display font-bold text-sm tracking-tight text-[#12263a] group-hover:text-[#0d7480] transition-colors">
                  DataAtlas
                </div>
                <div class="text-[10px] font-mono-num uppercase tracking-wider text-[#475569]">
                  Atlas económico
                </div>
              </div>
            </a>

            <nav aria-label="Navegación principal" class="flex flex-wrap items-center gap-1 text-sm font-semibold">
              <a
                routerLink="/atlas"
                routerLinkActive="!bg-[#e0f2f1] !text-[#0b5e68] !border-[#b2dfdb]"
                class="px-3 py-1.5 rounded-lg border border-transparent text-[#475569] hover:text-[#12263a] hover:bg-[#edf2f5] transition-colors whitespace-nowrap"
              >
                Mapa
              </a>
              <a
                routerLink="/builder"
                routerLinkActive="!bg-[#e0f2f1] !text-[#0b5e68] !border-[#b2dfdb]"
                class="px-3 py-1.5 rounded-lg border border-transparent text-[#475569] hover:text-[#12263a] hover:bg-[#edf2f5] transition-colors whitespace-nowrap"
              >
                Comparar
              </a>
              <a
                routerLink="/sql-copilot"
                routerLinkActive="!bg-[#e0f2f1] !text-[#0b5e68] !border-[#b2dfdb]"
                class="px-3 py-1.5 rounded-lg border border-transparent text-[#475569] hover:text-[#12263a] hover:bg-[#edf2f5] transition-colors whitespace-nowrap"
              >
                Consultas
              </a>
              <a
                routerLink="/datasets"
                routerLinkActive="!bg-[#e0f2f1] !text-[#0b5e68] !border-[#b2dfdb]"
                class="px-3 py-1.5 rounded-lg border border-transparent text-[#475569] hover:text-[#12263a] hover:bg-[#edf2f5] transition-colors whitespace-nowrap"
              >
                Fuentes
              </a>
            </nav>
          </div>

          <div class="max-sm:absolute max-sm:top-3 max-sm:right-4 flex flex-wrap items-center gap-2 text-xs">
            @if (api.demoToken()) {
              <button
                type="button"
                (click)="api.logoutDemo()"
                class="px-2.5 py-1.5 rounded-lg border border-[#bbf7d0] bg-[#ecfdf5] text-[#065f46] font-mono-num font-semibold cursor-pointer"
              >
                Cerrar sesión
              </button>
            } @else {
              <button
                type="button"
                [disabled]="loggingIn()"
                (click)="loginDemo()"
                class="px-3 py-1.5 rounded-lg bg-[#12263a] hover:bg-[#1e3a57] text-white font-semibold cursor-pointer"
              >
                {{ loggingIn() ? 'Entrando…' : 'Iniciar sesión' }}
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
          <span>Datos de INE, Eurostat y Banco Mundial · Cartografía de GISCO</span>
          <a routerLink="/datasets" class="underline underline-offset-2">Ver fuentes</a>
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
    } catch {
      this.api.logoutDemo();
      window.location.assign('/_preview/login');
    } finally {
      this.loggingIn.set(false);
    }
  }
}
