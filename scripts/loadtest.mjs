#!/usr/bin/env node
/**
 * Load test (Node 22+, no dependencies) — the numbers in README "Performance".
 *
 * Signs in as a fresh demo (anonymous) user, builds the sample portfolio, then for each target
 * sends requests from C concurrent workers for D seconds and reports throughput and latency
 * percentiles. Pages are fetched with the session cookie exactly as a browser would (full server
 * render, no client JS). The quant endpoints are called directly with the internal key.
 *
 *   SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_KEY=<publishable key> \
 *   WEB_URL=http://localhost:3000 QUANT_URL=http://127.0.0.1:8000 QUANT_KEY=<internal key> \
 *   node scripts/loadtest.mjs [--concurrency 10] [--duration 20] [--only page,api]
 *
 * Needs anonymous sign-ins enabled. Point it at a production build (`pnpm build && pnpm start`),
 * not `next dev`. Leave QUANT_KEY empty to skip the quant targets.
 */
import { performance } from "node:perf_hooks";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
  options: {
    concurrency: { type: "string", default: "10" },
    duration: { type: "string", default: "20" },
    only: { type: "string", default: "" },
    json: { type: "boolean", default: false },
  },
});
const C = Number(args.concurrency);
const D = Number(args.duration) * 1000;
const env = (k, d) => process.env[k] ?? d ?? die(`set ${k}`);
const SUPABASE_URL = env("SUPABASE_URL", "http://127.0.0.1:54321");
const SUPABASE_KEY = env("SUPABASE_KEY");
const WEB = env("WEB_URL", "http://localhost:3000");
const QUANT = env("QUANT_URL", "http://127.0.0.1:8000");
const QUANT_KEY = process.env.QUANT_KEY ?? "";

function die(msg) {
  console.error(msg);
  process.exit(1);
}

async function json(res) {
  const body = await res.text();
  if (!res.ok) die(`${res.url} → ${res.status}: ${body.slice(0, 300)}`);
  return body ? JSON.parse(body) : null;
}

/** @supabase/ssr cookie: sb-<project ref>-auth-token = "base64-" + base64url(session), chunked. */
function sessionCookie(session) {
  const ref = new URL(SUPABASE_URL).hostname.split(".")[0];
  const name = `sb-${ref}-auth-token`;
  const value = "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url");
  const CHUNK = 3180;
  if (value.length <= CHUNK) return `${name}=${value}`;
  const parts = [];
  for (let i = 0; i * CHUNK < value.length; i++) parts.push(`${name}.${i}=${value.slice(i * CHUNK, (i + 1) * CHUNK)}`);
  return parts.join("; ");
}

async function setup() {
  const headers = { apikey: SUPABASE_KEY, "content-type": "application/json" };
  const session = await json(await fetch(`${SUPABASE_URL}/auth/v1/signup`, { method: "POST", headers, body: "{}" }));
  const auth = { ...headers, authorization: `Bearer ${session.access_token}` };
  const t0 = performance.now();
  const portfolioId = await json(
    await fetch(`${SUPABASE_URL}/rest/v1/rpc/create_demo_portfolio`, { method: "POST", headers: auth, body: "{}" }),
  );
  const demoMs = performance.now() - t0;
  const holdings = await json(
    await fetch(`${SUPABASE_URL}/rest/v1/v_holdings_valued?select=asset_id,asset_class,market_value_thb&portfolio_id=eq.${portfolioId}`, {
      headers: auth,
    }),
  );
  return { session, portfolioId, holdings, demoMs };
}

function quantBody(holdings) {
  const risky = holdings.filter((h) => h.asset_class !== "cash" && Number(h.market_value_thb) > 0);
  const cash = holdings.filter((h) => h.asset_class === "cash").reduce((s, h) => s + Number(h.market_value_thb), 0);
  const total = risky.reduce((s, h) => s + Number(h.market_value_thb), 0) + cash;
  const weights = Object.fromEntries(risky.map((h) => [h.asset_id, Number(h.market_value_thb) / total]));
  weights.cash = cash / total;
  return {
    assets: [...risky.map((h) => ({ asset_id: h.asset_id, asset_class: h.asset_class })), { asset_id: "cash", asset_class: "cash" }],
    weights,
    lookback_years: 5,
  };
}

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

async function run(target) {
  const times = [];
  let errors = 0;
  const end = performance.now() + D;
  const worker = async () => {
    while (performance.now() < end) {
      const t0 = performance.now();
      try {
        const res = await fetch(target.url, target.init);
        await res.arrayBuffer();
        if (!res.ok || res.redirected) errors++; // a redirect means the session was not accepted
      } catch {
        errors++;
      }
      times.push(performance.now() - t0);
    }
  };
  // One warm-up request (first render / cache fill), not counted.
  await fetch(target.url, target.init).then((r) => r.arrayBuffer());
  const t0 = performance.now();
  await Promise.all(Array.from({ length: C }, worker));
  const secs = (performance.now() - t0) / 1000;
  times.sort((a, b) => a - b);
  return {
    name: target.name,
    requests: times.length,
    rps: times.length / secs,
    p50: pct(times, 50),
    p95: pct(times, 95),
    p99: pct(times, 99),
    errors,
  };
}

const { session, portfolioId, holdings, demoMs } = await setup();
const cookie = sessionCookie(session);
const page = (name, path) => ({ name, group: "page", url: `${WEB}${path}`, init: { headers: { cookie } } });
const body = JSON.stringify(quantBody(holdings));
const quant = (name, path, extra = {}) => ({
  name,
  group: "quant",
  url: `${QUANT}${path}`,
  init: {
    method: "POST",
    headers: { "content-type": "application/json", "x-internal-key": QUANT_KEY },
    body: JSON.stringify({ ...JSON.parse(body), ...extra }),
  },
});

const targets = [
  { name: "GET /api/health", group: "api", url: `${WEB}/api/health`, init: {} },
  page("page: portfolio overview", `/p/${portfolioId}`),
  page("page: holdings", `/p/${portfolioId}/holdings`),
  page("page: transactions", `/p/${portfolioId}/transactions`),
  // Not the risk / optimizer pages: each user may make 60 quant requests an hour (use_quota), so
  // after that they render the quota message instead. The quant endpoints are measured directly.
  ...(QUANT_KEY
    ? [
        quant("quant: /v1/risk (+GARCH)", "/v1/risk"),
        quant("quant: /v1/montecarlo 10k paths", "/v1/montecarlo", { initial_value: 1_000_000, n_paths: 10_000, seed: 1 }),
        quant("quant: /v1/optimize max Sharpe", "/v1/optimize", { objective: "max_sharpe" }),
      ]
    : []),
].filter((t) => !args.only || args.only.split(",").includes(t.group));

const results = [];
for (const t of targets) results.push(await run(t));

if (args.json) {
  console.log(JSON.stringify({ concurrency: C, durationSec: D / 1000, demoMs, results }, null, 2));
} else {
  const f = (n, d = 0) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  console.log(`concurrency ${C}, ${D / 1000}s per target; demo portfolio built in ${f(demoMs)} ms\n`);
  console.log("| Target | Requests | Req/s | p50 (ms) | p95 (ms) | p99 (ms) | Errors |");
  console.log("|---|---:|---:|---:|---:|---:|---:|");
  for (const r of results) {
    console.log(`| ${r.name} | ${f(r.requests)} | ${f(r.rps, 2)} | ${f(r.p50)} | ${f(r.p95)} | ${f(r.p99)} | ${f(r.errors)} |`);
  }
}
