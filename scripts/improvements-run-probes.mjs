#!/usr/bin/env node
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { ALLOWED_SERVICES, listFindingFiles, parseFinding, ROOT } from "./improvements-lib.mjs";
import { parseEnvFile } from "./lib/shared.mjs";

const AUTH_PROBE_HOSTS = {
  // Keep .dev until the api.lumenloop.com DNS cutover (Trigger 3).
  LUMENLOOP_API_KEY: ["api.lumenloop.com", "api.lumenloop.dev"],
};

// Same .env overlay as scripts/refresh-inventory.mjs and scripts/check-skills-drift.mjs.
// Without it an authenticated probe reads process.env only, so a developer who has the
// credential sitting in .env still gets `inconclusive` — which reads identically to "we
// checked and could not tell". CI passes the credential as a step env var instead, because
// the drift step deletes .env before this script runs.
const ENV = { ...parseEnvFile(join(ROOT, ".env")), ...process.env };

const today = new Date().toISOString().slice(0, 10);
const appendDrafts = process.argv.includes("--append-drafts");
const includeDeclined = process.argv.includes("--include-declined");
const includedServices = new Set(argValues("--service"));
const excludedServices = new Set(argValues("--exclude-service"));
for (const service of [...includedServices, ...excludedServices]) {
  if (!ALLOWED_SERVICES.has(service)) {
    console.error(`unknown service '${service}'; expected one of ${[...ALLOWED_SERVICES].join(", ")}`);
    process.exit(2);
  }
}
const findings = listFindingFiles()
  .map(parseFinding)
  .filter((finding) => !includedServices.size || includedServices.has(finding.frontmatter.service))
  .filter((finding) => !excludedServices.has(finding.frontmatter.service));
const probed = findings.filter((finding) =>
  finding.frontmatter.status !== "fixed-upstream" &&
  (includeDeclined || finding.frontmatter.status !== "declined-upstream") &&
  finding.frontmatter.probe,
);
const fixed = [];
const recurring = [];
const inconclusive = [];
const failed = [];

for (const finding of probed) {
  const { id, probe } = finding.frontmatter;
  try {
    const result = await runProbe(probe);
    if (result.ok) {
      recurring.push({ finding, result });
      console.log(`${id}: recurring (${result.summary})`);
      if (appendDrafts) appendRecurrenceDraft(finding, result.summary);
    } else if (result.inconclusive) {
      inconclusive.push({ finding, result });
      console.log(`${id}: inconclusive (${result.summary})`);
    } else {
      fixed.push({ finding, result });
      console.log(`${id}: fixed-candidate (${result.summary})`);
    }
  } catch (err) {
    failed.push({ finding, err });
    console.error(`${id}: probe error: ${err.message}`);
  }
}

console.log(
  `probe summary: ${recurring.length} recurring, ${fixed.length} fixed-candidate, ${inconclusive.length} inconclusive, ${failed.length} errors, ${probed.length} run`,
);

if (failed.length) process.exitCode = 1;

function argValues(name) {
  const values = [];
  for (let i = 0; i < process.argv.length; i++) {
    if (process.argv[i] === name && process.argv[i + 1]) values.push(process.argv[++i]);
  }
  return values;
}

async function runProbe(probe) {
  if (probe.type !== "http-text") throw new Error(`unsupported probe type ${probe.type}`);
  const headers = { "user-agent": "stellar-raven-improvements-probe" };
  if (probe.authEnv) {
    const expectedHosts = Object.hasOwn(AUTH_PROBE_HOSTS, probe.authEnv) && AUTH_PROBE_HOSTS[probe.authEnv];
    const target = new URL(probe.url);
    if (!expectedHosts || !expectedHosts.some((host) => target.origin === `https://${host}`)) {
      throw new Error(`auth probe target is not approved for ${probe.authEnv}`);
    }
    const token = ENV[probe.authEnv];
    if (!token) {
      return {
        ok: false,
        inconclusive: true,
        summary: `missing host credential ${probe.authEnv}`,
      };
    }
    headers.authorization = `Bearer ${token}`;
  }
  if (probe.body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(probe.url, {
    method: probe.method ?? "GET",
    headers,
    body: probe.body,
    redirect: probe.authEnv ? "error" : "follow",
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.text();
  const expect = probe.expect ?? {};
  const checks = [];
  if (expect.status !== undefined) {
    const statusOk = res.status === expect.status;
    const statusSummary = `status ${res.status} ${statusOk ? "==" : "!="} ${expect.status}`;
    if (!statusOk) return { ok: false, inconclusive: true, summary: statusSummary };
    checks.push({ ok: true, summary: statusSummary });
  }
  for (const needle of expect.contains ?? []) {
    checks.push({
      ok: body.includes(needle),
      summary: `contains ${JSON.stringify(needle)}: ${body.includes(needle)}`,
    });
  }
  for (const needle of expect.excludes ?? []) {
    checks.push({
      ok: !body.includes(needle),
      summary: `excludes ${JSON.stringify(needle)}: ${!body.includes(needle)}`,
    });
  }
  const ok = checks.every((check) => check.ok);
  return { ok, summary: checks.map((check) => check.summary).join("; ") };
}

function appendRecurrenceDraft(finding, summary) {
  appendFileSync(
    finding.file,
    `\n<!-- recurrence-draft ${today}: probe still reproduces finding (${summary}) -->\n`,
  );
}
