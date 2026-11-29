import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'atlas' },
  {
    path: 'atlas',
    loadComponent: () => import('./pages/atlas.page').then((m) => m.AtlasPageComponent),
  },
  {
    path: 'builder',
    loadComponent: () => import('./pages/builder.page').then((m) => m.BuilderPageComponent),
  },
  {
    path: 'sql-copilot',
    loadComponent: () => import('./pages/sql-copilot.page').then((m) => m.SqlCopilotPageComponent),
  },
  {
    path: 'datasets',
    loadComponent: () => import('./pages/datasets.page').then((m) => m.DatasetsPageComponent),
  },
  { path: '**', redirectTo: 'atlas' },
];
