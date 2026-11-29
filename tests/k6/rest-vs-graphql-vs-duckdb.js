import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://host.docker.internal:8080';

const restIndicatorsLatency = new Trend('rest_indicators_ms');
const graphqlBatchLatency = new Trend('graphql_regions_batch_ms');
const duckdbSqlLatency = new Trend('duckdb_sql_sandbox_ms');
const postgisLookupLatency = new Trend('postgis_st_contains_ms');

export const options = {
  vus: 8,
  duration: '15s',
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<250'],
  },
};

export default function () {
  const restRes = http.get(`${BASE}/api/v1/indicators?scope=spain_ccaa&indicator=avg_annual_salary_eur`);
  restIndicatorsLatency.add(restRes.timings.duration);
  check(restRes, { 'REST /indicators 200': (r) => r.status === 200 });

  const gqlPayload = JSON.stringify({
    query: `{
      regions(scope: "spain_ccaa") {
        regionCode
        regionName
        latestMetrics {
          indicator
          value
        }
      }
    }`,
  });
  const gqlRes = http.post(`${BASE}/graphql`, gqlPayload, {
    headers: { 'Content-Type': 'application/json' },
  });
  graphqlBatchLatency.add(gqlRes.timings.duration);
  check(gqlRes, { 'GraphQL regions 200': (r) => r.status === 200 });

  if (__VU === 1 && __ITER < 15) {
    const sqlPayload = JSON.stringify({
      sql: "SELECT region_code, region_name, avg_annual_salary_eur FROM spain_ccaa_metrics WHERE year = 2024 ORDER BY avg_annual_salary_eur DESC LIMIT 10",
    });
    const sqlRes = http.post(`${BASE}/api/v1/query/sql`, sqlPayload, {
      headers: { 'Content-Type': 'application/json' },
    });
    duckdbSqlLatency.add(sqlRes.timings.duration);
    check(sqlRes, { 'DuckDB SQL 200': (r) => r.status === 200 });
  }

  const geoRes = http.get(`${BASE}/api/v1/geo/lookup?lat=40.42&lon=-3.70`);
  postgisLookupLatency.add(geoRes.timings.duration);
  check(geoRes, { 'PostGIS lookup 200': (r) => r.status === 200 });

  sleep(0.3);
}
