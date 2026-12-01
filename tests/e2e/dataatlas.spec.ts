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

    await expect(page.getByText('DataAtlas', { exact: true })).toBeVisible();
    await expect(page.getByText('Regional Ranking')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Madrid').first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('app-echart-panel canvas').first()).toBeVisible({ timeout: 15000 });

    // Trigger PostGIS ST_Contains lookup for Madrid coordinates
    const geoPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/geo/lookup') && res.status() === 200,
    );
    await page.getByRole('button', { name: 'Test Madrid' }).click();
    await geoPromise;
    await expect(page.getByText(/engine: postgis/i)).toBeVisible({ timeout: 10000 });

    // Switch scope to Europe and back to Spain CCAA
    const coverage = page.getByRole('group', { name: 'Map coverage' });
    await coverage.getByRole('button', { name: 'Europa · Países UE', exact: true }).click();
    await expect(page.getByText('Alemania').first()).toBeVisible({ timeout: 15000 });
    await coverage.getByRole('button', { name: 'España · 19 CCAA', exact: true }).click();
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
    await expect(page.getByText('Dynamic Chart & Correlation Builder')).toBeVisible();
    await expect(page.getByText(/Pearson r =/)).toBeVisible({ timeout: 15000 });
    await expect(page.locator('app-echart-panel canvas').first()).toBeVisible({ timeout: 15000 });

    // Save + Delete report using Demo JWT
    await page.getByLabel('Report title').fill('Playwright E2E Salario vs IPV');
    await page.getByLabel('Report notes').fill('Automated Test Report');
    const savePromise = page.waitForResponse(
      (res) => res.url().endsWith('/api/v1/reports') && res.request().method() === 'POST' && res.status() === 201,
    );
    await page.getByRole('button', { name: 'Save Report Preset' }).click();
    await savePromise;
    await expect(page.getByText('Playwright E2E Salario vs IPV').first()).toBeVisible({ timeout: 10000 });
    await page.screenshot({ path: test.info().outputPath('builder.png'), fullPage: true });

    const delPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/reports/') && res.request().method() === 'DELETE' && res.status() === 204,
    );
    await page.getByRole('button', { name: 'Delete' }).first().click();
    await delPromise;

    // SQL Copilot & Injection Sandbox Block verification
    await page.goto('/sql-copilot');
    await expect(page.getByText('AI Natural-Language to DuckDB SQL Studio')).toBeVisible();
    await expect(page.getByText(/Query Results \([1-9]\d* rows\)/)).toBeVisible({ timeout: 15000 });

    const blockPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/query/sql') && res.status() === 400,
    );
    await page.getByRole('button', { name: 'Test Injection Block' }).click();
    await blockPromise;
    await expect(page.getByText(/Sandbox Blocked \(400\)/)).toBeVisible({ timeout: 10000 });

    const askPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/agent/ask') && res.status() === 200,
    );
    await page.getByRole('button', { name: 'Top Salarios CCAA 2024' }).click();
    await askPromise;
    await expect(page.locator('app-echart-panel canvas').first()).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: test.info().outputPath('copilot.png'), fullPage: true });

    // Datasets & Benchmark
    await page.goto('/datasets');
    await expect(page.getByText('DuckDB Vectorized SQL')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('Polars DataFrame Engine')).toBeVisible({ timeout: 15000 });

    expect(pageErrors).toEqual([]);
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
