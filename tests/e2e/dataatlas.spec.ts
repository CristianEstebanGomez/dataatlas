import { expect, test } from '@playwright/test';

test.describe('DataAtlas Full E2E & Responsive Verification', () => {
  test('desktop atlas: MapLibre choropleth, PostGIS coordinate lookup, scope switch, and trend chart', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/atlas');

    for (const asset of ['worker', 'shared']) {
      const response = await page.request.get(`/maplibre-gl-${asset}.mjs`);
      expect(response.ok()).toBe(true);
      expect(response.headers()['content-type']).toMatch(/javascript/i);
    }

    await expect(page.getByText('DataAtlas', { exact: true })).toBeVisible();
    await expect(page.getByText('Ranking regional')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Madrid').first()).toBeVisible({ timeout: 15000 });
    await page.locator('.atlas-trend').scrollIntoViewIfNeeded();
    await expect(page.locator('app-echart-panel canvas').first()).toBeVisible({ timeout: 15000 });

    // Click a rendered polygon. The separate lookup button cannot detect a blank canvas.
    const map = page.locator('app-choropleth-map .maplibregl-canvas');
    const madrid = { x: 375, y: 153 };
    await expect(async () => {
      await map.hover({ position: { x: madrid.x - 1, y: madrid.y } });
      await map.hover({ position: madrid });
      await expect(page.getByText('Madrid (ES30)', { exact: true })).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 10000 });
    const geoPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/geo/lookup') && res.status() === 200,
    );
    await map.click({ position: madrid });
    await geoPromise;
    await expect(page.getByText(/engine: postgis/i)).toBeVisible({ timeout: 10000 });

    const requests: string[] = [];
    page.on('request', request => {
      if (/\/api\/v1\/(geojson|indicators)\?/.test(request.url())) requests.push(request.url());
    });
    const selection = page.getByLabel('Territorio seleccionado');
    await page.getByLabel('Comparar con').selectOption('ES51');
    await expect(page.locator('.comparison')).toContainText('Diferencia');
    const answerPromise = page.waitForResponse(r => r.url().endsWith('/api/v1/agent/ask'));
    await page.getByRole('button', { name: 'Preguntar sobre estos datos' }).click();
    const answer = await (await answerPromise).json();
    expect(answer.rows.map((row: { region_code: string }) => row.region_code).sort()).toEqual(['ES30', 'ES51']);
    await expect(page.locator('.comparison details')).toBeVisible();
    await selection.selectOption('ES63');
    await expect(page.locator('.atlas-fact')).toContainText('Ceuta · Sin datos');
    await selection.selectOption('ES30');
    await expect(page.locator('.atlas-fact')).toContainText('Madrid');
    expect(requests).toEqual([]);

    // Switch scope to Europe and back to Spain CCAA
    const coverage = page.getByRole('group', { name: 'Map coverage' });
    await coverage.getByRole('button', { name: 'Europa · 16 países', exact: true }).click();
    await expect(page.locator('.atlas-rank-row').filter({ hasText: 'Alemania' })).toBeVisible({ timeout: 15000 });
    await coverage.getByRole('button', { name: 'España · 19 territorios', exact: true }).click();
    await expect(page.getByText('Madrid').first()).toBeVisible({ timeout: 15000 });

    await page.waitForTimeout(400);
    await page.screenshot({ path: test.info().outputPath('atlas.png'), fullPage: true });
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('builder correlation + JWT report CRUD, NL2SQL injection block, and DuckDB vs Polars benchmark', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/builder');
    await expect(page.getByRole('heading', { name: 'Comparar indicadores' })).toBeVisible();
    await expect(page.getByText(/Pearson r =/)).toBeVisible({ timeout: 15000 });
    await expect(page.locator('app-echart-panel canvas').first()).toBeVisible({ timeout: 15000 });

    await page.locator('#bld-scope').selectOption('europe');
    await expect(page.locator('#bld-x option[value="gdp_per_capita_usd"]')).toHaveCount(1);
    await page.locator('#bld-chart').selectOption('bar');
    await page.locator('#bld-scope').selectOption('spain_ccaa');
    await expect(page.locator('#bld-x option[value="avg_annual_salary_eur"]')).toHaveCount(1);
    await expect(page.getByText(/Pearson r =/)).toBeVisible();

    // Save + Delete report using Demo JWT
    await page.getByLabel('Título del informe').fill('Playwright E2E Salario vs IPV');
    await page.getByLabel('Notas del informe').fill('Automated Test Report');
    const savePromise = page.waitForResponse(
      (res) => res.url().endsWith('/api/v1/reports') && res.request().method() === 'POST' && res.status() === 201,
    );
    await page.getByRole('button', { name: 'Guardar informe' }).click();
    await savePromise;
    await expect(page.getByText('Playwright E2E Salario vs IPV').first()).toBeVisible({ timeout: 10000 });
    await page.screenshot({ path: test.info().outputPath('builder.png'), fullPage: true });

    const delPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/reports/') && res.request().method() === 'DELETE' && res.status() === 204,
    );
    await page.getByRole('button', { name: 'Eliminar' }).first().click();
    await delPromise;

    // SQL Copilot & Injection Sandbox Block verification
    await page.goto('/sql-copilot');
    await expect(page.getByRole('heading', { name: 'Pregunta a los datos' })).toBeVisible();
    await expect(page.getByText(/Resultados \([1-9]\d* filas\)/)).toBeVisible({ timeout: 15000 });

    const blockPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/query/sql') && res.status() === 400,
    );
    await page.getByRole('button', { name: 'Probar validación SQL' }).click();
    await blockPromise;
    await expect(page.getByText(/Consulta rechazada/)).toBeVisible({ timeout: 10000 });

    const askPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/agent/ask') && res.status() === 200,
    );
    await page.getByRole('button', { name: 'Top Salarios CCAA 2024' }).click();
    await askPromise;
    await expect(page.locator('app-echart-panel canvas').first()).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: test.info().outputPath('copilot.png'), fullPage: true });

    // Datasets & Benchmark
    await page.goto('/datasets');
    await expect(page.getByRole('heading', { name: 'Fuentes de datos' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Salarios en el INE' })).toHaveAttribute('href', 'https://www.ine.es/jaxiT3/Tabla.htm?t=28191');
    await expect(page.getByText('Fecha de la copia en el atlas', { exact: false }).first()).toBeVisible();
    await expect(page.getByText('DuckDB Vectorized SQL')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Polars DataFrame Engine')).toBeVisible({ timeout: 15000 });

    expect(pageErrors).toEqual([]);
  });

  test('quota limit leaves the map and comparison available', async ({ page }) => {
    await page.route('**/api/v1/agent/ask', route => route.fulfill({ status: 429, json: {} }));
    await page.goto('/atlas');
    await page.getByRole('button', { name: 'Preguntar sobre estos datos' }).click();
    await expect(page.locator('.comparison')).toContainText('límite de consultas');
    await page.getByLabel('Comparar con').selectOption('ES51');
    await expect(page.locator('.comparison')).toContainText('Diferencia');
    await expect(page.locator('.comparison')).not.toContainText('límite de consultas');
  });

  test('mobile responsive 390px layout has zero horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of ['/atlas', '/builder', '/sql-copilot', '/datasets']) {
      await page.goto(route);
      await page.waitForTimeout(700);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflow, `Horizontal overflow detected on ${route}`).toBe(false);
    }
    await page.goto('/atlas');
    await expect(page.getByText('Madrid').first()).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: test.info().outputPath('mobile.png'), fullPage: true });
  });
});
