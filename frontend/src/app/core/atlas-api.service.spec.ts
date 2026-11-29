import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { InMemoryCache } from '@apollo/client';
import { provideApollo } from 'apollo-angular';
import { HttpLink } from 'apollo-angular/http';
import { AtlasApiService } from './atlas-api.service';

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('AtlasApiService', () => {
  let service: AtlasApiService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideApollo(() => ({
          link: inject(HttpLink).create({ uri: '/graphql' }),
          cache: new InMemoryCache(),
        })),
      ],
    });
    service = TestBed.inject(AtlasApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('issues Demo JWT and attaches Bearer header on report creation', async () => {
    const reportPromise = service.createReport({
      title: 'Unit Test Report',
      scope: 'spain_ccaa',
      xIndicator: 'avg_annual_salary_eur',
      yIndicator: 'house_price_index',
      chartType: 'scatter',
      targetYear: 2024,
    });

    const loginReq = httpMock.expectOne('/api/v1/auth/demo-login');
    expect(loginReq.request.method).toBe('POST');
    loginReq.flush({ accessToken: 'da-jwt-token', username: 'demo-analyst' });

    await flushMicrotasks();

    const saveReq = httpMock.expectOne('/api/v1/reports');
    expect(saveReq.request.method).toBe('POST');
    expect(saveReq.request.headers.get('Authorization')).toBe('Bearer da-jwt-token');
    saveReq.flush({ id: 42, title: 'Unit Test Report' });

    const created = await reportPromise;
    expect(created.id).toBe(42);
    expect(service.demoToken()).toBe('da-jwt-token');
  });

  it('builds safe export URLs and attaches BYOK header only when configured', async () => {
    expect(service.exportUrl('xlsx', 'spain_ccaa', 'avg_annual_salary_eur', 2024)).toBe(
      '/api/v1/export?format=xlsx&scope=spain_ccaa&indicator=avg_annual_salary_eur&year=2024',
    );

    service.openRouterByokKey.set('sk-or-byok-da');
    const askPromise = service.askAgent('Top salaries 2024', 'spain_ccaa');
    const req = httpMock.expectOne('/api/v1/agent/ask');
    expect(req.request.headers.get('X-OpenRouter-Key')).toBe('sk-or-byok-da');
    req.flush({
      scope: 'spain_ccaa',
      provider_mode: 'openrouter-byok',
      model: 'openrouter/free',
      cached: false,
      answer: 'Madrid leads',
      generated_sql: 'SELECT 1',
      columns: [],
      rows: [],
      row_count: 0,
      execution_ms: 1.0,
      chart_suggestion: 'bar',
    });

    const res = await askPromise;
    expect(res.provider_mode).toBe('openrouter-byok');
  });
});
