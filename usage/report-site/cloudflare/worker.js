export const ARCHIVE_START = '2026-09-11T14:34:59.000Z';

export function bounds(now) {
  return {
    start: Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 12, 1),
    end: now.getTime()
  };
}

export { countsSql, receiptsSql } from './queries.js';
import { countsSql, receiptsSql, healthSql } from './queries.js';

// Each reader returns only the value that the launch renderer consumes.
function checked(predicate) {
  return value => {
    if (!predicate(value)) throw new TypeError('Invalid launch snapshot');
    return value;
  };
}

function record(fields) {
  return value => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Expected record');
    return Object.fromEntries(Object.entries(fields).map(([key, read]) => [key, read(value[key])]));
  };
}

function list(read) {
  return values => {
    if (!Array.isArray(values)) throw new TypeError('Expected list');
    return values.map(read);
  };
}

const text = checked(value => typeof value === 'string');
const count = checked(value => Number.isSafeInteger(value) && value >= 0);
const timestamp = checked(value => typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().startsWith(value.slice(0, 19)));
const month = checked(value => typeof value === 'string' && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(value));
const day = checked(value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value));
const sourceUrl = checked(value => typeof value === 'string' && ['https:', 'http:'].includes(new URL(value).protocol));

const launchFields = record({
  generatedAt: timestamp,
  months: list(record({ month, requests: count, days: list(record({ date: day, requests: count })) })),
  toolWindows: list(record({
    label: text, kind: text, from: timestamp, toExclusive: timestamp, search: count, execute: count,
    accountsLowerBound: value => value == null ? value : count(value)
  })),
  notes: list(text),
  launchSource: sourceUrl,
  requestSource: sourceUrl
});

const auditFields = record({
  checkedAt: timestamp, from: timestamp, toExclusive: timestamp, search: count, execute: count,
  historicalAccounts: count, archiveSearch: count, archiveExecute: count, joinedAccountsLowerBound: count,
  repeatDayAccounts: count, liveGrants: count, liveGrantAccounts: count, oauthClients: count,
  gatewayMetadata: record({ '2026-07': count, '2026-08': count, '2026-09': count }),
  limits: list(text), source: text
});

export function projectLaunchSnapshot(raw) {
  const snapshot = launchFields(raw);
  if (snapshot.months.length === 0 || snapshot.months.some(row => row.days.length === 0)) {
    throw new TypeError('Expected non-empty months and days');
  }
  if (!snapshot.toolWindows.some(row => row.label.endsWith('MCP'))) {
    throw new TypeError('Expected at least one MCP tool window');
  }
  if (Object.hasOwn(raw, 'independentAudit')) snapshot.independentAudit = auditFields(raw.independentAudit);
  return snapshot;
}

async function authorized(request, token) {
  if (!token) return false;
  const header = request.headers.get('Authorization') || '';
  if (header.length > 256) return false;
  const digest = async value => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  const [actual, expected] = await Promise.all([digest(header), digest(`Bearer ${token}`)]);
  let difference = 0;
  for (let i = 0; i < actual.length; i++) difference |= actual[i] ^ expected[i];
  return difference === 0;
}

export default {
  async fetch(request, env, ctx) {
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (!(await authorized(request, env.REPORT_TOKEN))) return new Response('Unauthorized', { status: 401, headers });
    const url = new URL(request.url);
    if (!['/report', '/launch'].includes(url.pathname) || url.search) return new Response('Not found', { status: 404, headers });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers });
    if (url.pathname === '/launch') {
      let row;
      try {
        row = await env.USAGE.prepare("SELECT data_json FROM usage_report_snapshots WHERE id = 'launch' AND expires_at_ms > ?1").bind(Date.now()).first();
      } catch { console.error('usage_snapshot_query_failed'); return new Response('Snapshot unavailable', { status: 503, headers }); }
      if (!row) return new Response('Snapshot unavailable', { status: 404, headers });
      try {
        return Response.json(projectLaunchSnapshot(JSON.parse(row.data_json)), { headers });
      } catch {
        console.error('usage_snapshot_invalid');
        return new Response('Snapshot unavailable', { status: 503, headers });
      }
    }
    // Authenticate before accessing the aggregate cache. No account identifiers leave D1.
    const key = new Request(`${url.origin}/report`);
    const cache = globalThis.caches?.default;
    const cached = await cache?.match(key);
    if (cached) return new Response(cached.body, { headers: { ...headers, 'Content-Type': 'application/json' } });
    try {
      const now = new Date(), { start, end } = bounds(now);
      const queries = [countsSql('%Y-%m'), countsSql('%Y-%m-%d'), receiptsSql];
      const results = await env.USAGE.batch([...queries.map(sql => env.USAGE.prepare(sql).bind(start, end)), env.USAGE.prepare(healthSql).bind(end - 86400000, end)]);
      if (results.some(result => !result.success)) throw new Error('Query failed');
      const response = Response.json({
        schema: 1, generatedAt: now.toISOString(), timezone: 'UTC',
        retentionMonths: 13, retainedFrom: new Date(start).toISOString(), archiveStart: ARCHIVE_START,
        months: results[0].results, days: results[1].results, receipts: results[2].results, health: results[3].results[0]
      }, { headers });
      if (cache) ctx.waitUntil(cache.put(key, new Response(response.clone().body, {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' }
      })));
      return response;
    } catch {
      console.error('usage_report_query_failed');
      return Response.json({ error: 'Report unavailable' }, { status: 503, headers });
    }
  }
};
