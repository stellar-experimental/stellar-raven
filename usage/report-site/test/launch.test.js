import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { totals, launchCsv, renderLaunch, launchMarkdown } from '../src/launch.js';
import worker from '../cloudflare/worker.js';

const data = JSON.parse(readFileSync(new URL('./launch-fixture.json', import.meta.url)));
test('recovered MCP totals exclude playground and do not add account counts', () => {
  assert.deepEqual(totals(data), { requests: 9, search: 6, execute: 8, accountsLowerBound: 3 });
});
test('missing months remain blank in CSV and unavailable in the report', () => {
  assert.match(launchCsv(data), /"2026-07","2","","","","Unavailable"/);
  assert.match(renderLaunch(data), /Complete lifetime tool counts and active-account totals remain unavailable/);
  assert.match(launchMarkdown(data), /not the full launch period/);
});

function requestLaunch(dataJson) {
  const statement = { bind: () => statement, first: async () => ({ data_json: dataJson }) };
  const request = new Request('https://report.example/launch', {
    headers: { authorization: 'Bearer test-only-token' }
  });
  return worker.fetch(request, { REPORT_TOKEN: 'test-only-token', USAGE: { prepare: () => statement } }, {});
}

const audit = {
  checkedAt: data.generatedAt, from: data.toolWindows[0].from, toExclusive: data.generatedAt,
  search: 1, execute: 2, historicalAccounts: 2, archiveSearch: 3, archiveExecute: 4,
  joinedAccountsLowerBound: 3, repeatDayAccounts: 1, liveGrants: 2, liveGrantAccounts: 1,
  oauthClients: 2, gatewayMetadata: { '2026-07': 0, '2026-08': 1, '2026-09': 2 },
  limits: ['Synthetic limit'], source: 'Synthetic source'
};

test('launch returns only the aggregate fields consumed by the report at every depth', async () => {
  const { generatedAt, launchSource, requestSource, months, toolWindows, notes } = data;
  const aggregate = { generatedAt, launchSource, requestSource, months, toolWindows, notes };
  for (const expected of [aggregate, { ...aggregate, independentAudit: audit }]) {
    const raw = structuredClone(expected);
    for (const record of [raw, ...raw.months, ...raw.months.flatMap(month => month.days), ...raw.toolWindows,
      ...(raw.independentAudit ? [raw.independentAudit, raw.independentAudit.gatewayMetadata] : [])]) {
      record.accountId = 'private-id';
      record.details = { accountIds: ['private-id'] };
    }
    const response = await requestLaunch(JSON.stringify(raw));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(await response.json(), expected);
  }
});

test('malformed or incomplete launch snapshots return 503 and log only the event name', async t => {
  const log = t.mock.method(console, 'error', () => {});
  const invalid = [
    'invalid-json-private',
    ...Object.keys(data).filter(key => !['synthetic', 'launchDate'].includes(key)).map(key =>
      JSON.stringify({ ...data, [key]: undefined })),
    ...[
      { months: [{ ...data.months[0], days: [{ date: 'not-a-day', requests: 1 }] }] },
      { toolWindows: [{ ...data.toolWindows[0], search: { accountId: 'private-id' } }] },
      { notes: [{ accountId: 'private-id' }] },
      { independentAudit: { ...audit, gatewayMetadata: { '2026-07': 1 } } },
      { independentAudit: { ...audit, limits: [{ accountId: 'private-id' }] } },
      { launchSource: 'javascript:alert(1)' },
      { generatedAt: '2026-02-31T00:00:00Z' },
      { toolWindows: [] },
      { months: [] }
    ].map(patch => JSON.stringify({ ...data, ...patch }))
  ];
  for (const value of invalid) {
    const response = await requestLaunch(value);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(await response.text(), 'Snapshot unavailable');
  }
  assert.deepEqual(log.mock.calls.map(call => call.arguments), invalid.map(() => ['usage_snapshot_invalid']));
});
