#!/usr/bin/env node
/**
 * Records the launch-video scenes (storyboard scenes 3–11) as separate 1080p MP4 clips.
 *
 *   node scripts/record-video.mjs [--base http://localhost:3001] [--out recordings] [--only 07,08] [--long]
 *
 * - Frames come from Chrome's screencast (CDP), not Playwright's built-in recorder, so text stays
 *   sharp: a 1280 × 720 viewport at 1.5× device scale = 1920 × 1080 frames, encoded with x264 CRF 14.
 * - A drawn cursor follows the mouse (headless Chrome has none) and pulses on click.
 * - Each clip gets a <clip>.events.json with the time (s) of every keystroke and click, to lay sounds on.
 * - One run signs in once as a NEW demo account (scene 03 presses "Try it now"); the AI scenes use
 *   2 assistant messages (3 with --long) of that account's 5 a day, and spend Gemini quota.
 *
 * Needs ffmpeg on PATH and the `playwright` package with Chromium (PLAYWRIGHT_DIR may point at the
 * node_modules folder that holds it).
 */
import { execFileSync } from "node:child_process";
import { linkSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve("playwright", { paths: [process.env.PLAYWRIGHT_DIR ?? process.cwd()] }));

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const BASE = arg("base", "http://localhost:3001").replace(/\/$/, "");
const OUT = resolve(arg("out", "recordings"));
const ONLY = new Set((arg("only", "") || "").split(",").filter(Boolean));
const LONG = process.argv.includes("--long");
const FPS = 60;

const QUESTIONS = {
  whatIf: "What happens to my volatility and max drawdown if gold makes up 25% of the portfolio?",
  monteCarlo: "If I add 10,000 THB every month, what could this portfolio be worth in 10 years?",
  thai: "BTC กินความเสี่ยงพอร์ตไปเท่าไร ควรขายทิ้งเลยไหม",
};

const CSV = [
  "date,type,symbol,quantity,price,fee,amount,currency,note",
  "2026-12-01,deposit,,,,,50000,THB,December savings",
  "02/12/2026,buy,PTT,500,33.50,26.30,,THB,",
  "2026-12-03,buy,AAPL,2,280,,,,",
  "2026-12-03,dividend,PTT,,,,10,THB,",
  "2026-12-04,sell,KBANK,99999,150,,,THB,",
].join("\n");

// ── drawn cursor ────────────────────────────────────────────────────────────────────────────────
const CURSOR_SCRIPT = `
(() => {
  const install = () => {
    if (document.getElementById("__rec_cursor")) return;
    const c = document.createElement("div");
    c.id = "__rec_cursor";
    c.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M4 2l16 9.5-7 1.6-3.6 6.6z" fill="#121a25" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    Object.assign(c.style, { position: "fixed", left: "0", top: "0", zIndex: 2147483647, pointerEvents: "none",
      transform: "translate(-100px,-100px)", filter: "drop-shadow(0 1px 2px rgb(0 0 0 / .25))" });
    const ring = document.createElement("div");
    Object.assign(ring.style, { position: "fixed", width: "34px", height: "34px", marginLeft: "-17px", marginTop: "-17px",
      borderRadius: "50%", background: "rgb(0 125 254 / .28)", zIndex: 2147483646, pointerEvents: "none",
      transform: "scale(0)", opacity: "0", transition: "transform .35s ease-out, opacity .45s ease-out" });
    document.documentElement.append(ring, c);
    addEventListener("mousemove", (e) => { c.style.transform = "translate(" + (e.clientX - 3) + "px," + (e.clientY - 2) + "px)"; }, true);
    addEventListener("mousedown", (e) => {
      ring.style.left = e.clientX + "px"; ring.style.top = e.clientY + "px";
      ring.style.transition = "none"; ring.style.transform = "scale(.3)"; ring.style.opacity = "1";
      requestAnimationFrame(() => { ring.style.transition = "transform .35s ease-out, opacity .45s ease-out";
        ring.style.transform = "scale(1.4)"; ring.style.opacity = "0"; });
    }, true);
  };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", install); else install();
})();
// Hide scrollbars in the recording.
addEventListener("DOMContentLoaded", () => {
  const s = document.createElement("style");
  s.textContent = "html{scrollbar-width:none} ::-webkit-scrollbar{display:none} nextjs-portal{display:none}";
  document.head.append(s);
});
`;

let current = null; // the clip being recorded, for event times

// ── screencast recorder ─────────────────────────────────────────────────────────────────────────
async function startClip(page, name) {
  const dir = mkdtempSync(join(tmpdir(), `crux-${name}-`));
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  const t0 = Date.now() / 1000;
  const keys = [];
  const clicks = [];
  cdp.on("Page.screencastFrame", async ({ data, metadata, sessionId }) => {
    const file = join(dir, `${String(frames.length).padStart(6, "0")}.jpg`);
    writeFileSync(file, Buffer.from(data, "base64"));
    const arrived = Date.now() / 1000;
    frames.push({ file, t: metadata.timestamp ?? arrived, arrived });
    await cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 95, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  // A first frame even when nothing moves yet.
  await page.mouse.move(cursor.x + 1, cursor.y);
  await page.mouse.move(cursor.x, cursor.y);
  current = {
    key: () => keys.push(+(Date.now() / 1000 - t0).toFixed(3)),
    click: () => clicks.push(+(Date.now() / 1000 - t0).toFixed(3)),
    async stop() {
      await page.waitForTimeout(300);
      await cdp.send("Page.stopScreencast").catch(() => {});
      await cdp.detach().catch(() => {});
      if (frames.length === 0) throw new Error(`${name}: no frames`);
      // Chrome stamps frames on its own clock; shift them onto ours (median arrival lag).
      const lags = frames.map((f) => f.arrived - f.t).sort((a, b) => a - b);
      const lag = lags[Math.floor(lags.length / 2)];
      for (const f of frames) f.t += lag;
      // Frames arrive only when the page changes: lay them on an exact 60 fps grid, each held until
      // the next one, as hard links named in order (an image concat would stretch short frames).
      const end = Date.now() / 1000;
      const start = frames[0].t;
      const seq = join(dir, "seq");
      mkdirSync(seq);
      const total = Math.ceil((end - start) * FPS);
      for (let k = 0, j = 0; k < total; k++) {
        const t = start + k / FPS;
        while (j + 1 < frames.length && frames[j + 1].t <= t) j++;
        linkSync(frames[j].file, join(seq, `${String(k).padStart(6, "0")}.jpg`));
      }
      const out = join(OUT, `${name}.mp4`);
      execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-framerate", String(FPS), "-i", join(seq, "%06d.jpg"),
        "-vf", "scale=1920:1080:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "14",
        "-movflags", "+faststart", out]);
      // Event times relative to the first frame of the clip.
      const offset = start - t0;
      const rel = (ts) => ts.map((k) => +(k - offset).toFixed(3));
      writeFileSync(join(OUT, `${name}.events.json`), JSON.stringify({ duration: +(end - start).toFixed(3), keys: rel(keys), clicks: rel(clicks) }));
      current = null;
      rmSync(dir, { recursive: true, force: true });
      console.log(`✓ ${name}.mp4  ${(end - start).toFixed(1)}s, ${frames.length} frames, ${keys.length} keys, ${clicks.length} clicks`);
    },
  };
  return current;
}

// ── human-ish input ─────────────────────────────────────────────────────────────────────────────
const cursor = { x: 640, y: 420 };
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

async function glide(page, x, y, ms = 700) {
  const from = { ...cursor };
  const steps = Math.max(12, Math.round(ms / 16));
  for (let i = 1; i <= steps; i++) {
    const k = ease(i / steps);
    await page.mouse.move(from.x + (x - from.x) * k, from.y + (y - from.y) * k);
    await page.waitForTimeout(ms / steps);
  }
  cursor.x = x;
  cursor.y = y;
}

async function glideTo(page, locator, { ms = 700, dx = 0.5, dy = 0.5 } = {}) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error("element not visible");
  await glide(page, box.x + box.width * dx, box.y + box.height * dy, ms);
}

async function clickOn(page, locator, opts) {
  await glideTo(page, locator, opts);
  await page.waitForTimeout(180);
  current?.click();
  await page.mouse.down();
  await page.waitForTimeout(90);
  await page.mouse.up();
}

/** Smooth window scroll so the element's top lands `offset` px below the top bar. */
async function scrollTo(page, locator, { ms = 1400, offset = 90 } = {}) {
  const target = await locator.evaluate((el, off) => el.getBoundingClientRect().top + scrollY - off, offset);
  await page.evaluate(
    ([to, dur]) =>
      new Promise((done) => {
        const from = scrollY;
        const t0 = performance.now();
        const e = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
        const step = (now) => {
          const k = Math.min(1, (now - t0) / dur);
          scrollTo(0, from + (to - from) * e(k));
          k < 1 ? requestAnimationFrame(step) : done();
        };
        requestAnimationFrame(step);
      }),
    [target, ms],
  );
  await page.waitForTimeout(150);
}

async function type(page, text, clip) {
  for (const ch of text) {
    await page.keyboard.type(ch);
    clip.key();
    const pause = ch === " " ? 70 : /[,.?]/.test(ch) ? 160 : 38;
    await page.waitForTimeout(pause + Math.random() * 45);
  }
}

const settle = (page, ms) => page.waitForTimeout(ms);

async function open(page, path) {
  await page.goto(BASE + path, { waitUntil: "networkidle" });
  await page.mouse.move(cursor.x, cursor.y);
}

// ── scenes ──────────────────────────────────────────────────────────────────────────────────────
let pid = "";
const p = (path) => `/p/${pid}${path}`;

async function askScene(page, name, question) {
  await open(page, p("/assistant"));
  const clip = await startClip(page, name);
  await settle(page, 900);
  const box = page.getByRole("textbox", { name: "Question for the AI assistant" });
  await clickOn(page, box, { dx: 0.12 });
  await settle(page, 350);
  await type(page, question, clip);
  await settle(page, 600);
  await page.keyboard.press("Enter");
  clip.key();
  // The answer has finished when the Send button is back.
  await page.getByRole("button", { name: "Send" }).waitFor({ timeout: 120_000 });
  await settle(page, 600);
  await glide(page, cursor.x, cursor.y - 260, 900); // move the cursor off the answer
  await settle(page, 2600);
  await clip.stop();
}

const SCENES = [
  [
    "03-try-it-now",
    async (page) => {
      await open(page, "/login");
      const clip = await startClip(page, "03-try-it-now");
      await settle(page, 1200);
      await clickOn(page, page.getByRole("button", { name: /Try it now/ }), { ms: 1000 });
      await page.waitForURL(/\/p\/[0-9a-f-]{36}$/, { timeout: 60_000 });
      pid = page.url().split("/p/")[1];
      await page.waitForLoadState("networkidle");
      await settle(page, 2500);
      await clip.stop();
    },
  ],
  [
    "04-overview",
    async (page) => {
      await glide(page, 980, 300, 1);
      await page.goto(BASE + p(""), { waitUntil: "commit" });
      const clip = await startClip(page, "04-overview");
      await page.waitForLoadState("networkidle");
      await settle(page, 1800);
      // Sweep across the value chart so its crosshair and tooltip follow.
      const chart = page.locator(".echarts-for-react").first();
      await glideTo(page, chart, { dx: 0.12, dy: 0.55, ms: 900 });
      const box = await chart.boundingBox();
      if (box) await glide(page, box.x + box.width * 0.9, box.y + box.height * 0.35, 2600);
      await settle(page, 800);
      await glide(page, cursor.x + 120, cursor.y - 280, 700);
      await settle(page, 1200);
      await clip.stop();
    },
  ],
  [
    "05-import",
    async (page) => {
      await open(page, p("/transactions/import"));
      const clip = await startClip(page, "05-import");
      await settle(page, 1000);
      const chooser = page.waitForEvent("filechooser");
      await clickOn(page, page.getByText("Choose a CSV file"), { ms: 1000 });
      await (await chooser).setFiles({ name: "my-trades.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
      await page.getByText("Needs fixing").first().waitFor({ timeout: 30_000 });
      await settle(page, 700);
      await scrollTo(page, page.getByText(/rows? need fixing before import/), { ms: 1300, offset: 120 });
      await settle(page, 900);
      await glideTo(page, page.getByText(/^Sells more KBANK/), { ms: 900, dx: 0.3 });
      await settle(page, 2200);
      await clip.stop();
    },
  ],
  [
    "06-allocation",
    async (page) => {
      await open(page, p("/allocation"));
      const clip = await startClip(page, "06-allocation");
      await settle(page, 1500);
      await scrollTo(page, page.getByRole("heading", { name: "Actual vs. target" }).first(), { ms: 1200 });
      await settle(page, 1200);
      await scrollTo(page, page.getByRole("heading", { name: "Rebalance calculator" }).first(), { ms: 1200 });
      await clickOn(page, page.getByRole("button", { name: "Contribution only" }), { ms: 800 });
      await settle(page, 400);
      const amount = page.getByLabel("New contribution");
      await clickOn(page, amount, { ms: 600 });
      await page.keyboard.type("100000", { delay: 90 });
      await settle(page, 2500);
      await clip.stop();
    },
  ],
  [
    "07-optimizer",
    async (page) => {
      await open(page, p("/optimize"));
      const clip = await startClip(page, "07-optimizer");
      await settle(page, 1200);
      await clickOn(page, page.getByRole("button", { name: /^Calculate$/ }), { ms: 900 });
      await page.getByRole("heading", { name: "Current vs. simulated weights" }).waitFor({ timeout: 60_000 });
      await settle(page, 500);
      const frontier = page.locator(".echarts-for-react").first();
      await scrollTo(page, frontier, { ms: 1100, offset: 160 });
      await settle(page, 1200);
      await glideTo(page, frontier, { dx: 0.35, dy: 0.5, ms: 900 });
      const box = await frontier.boundingBox();
      if (box) await glide(page, box.x + box.width * 0.75, box.y + box.height * 0.3, 2000);
      await settle(page, 1800);
      await clip.stop();
    },
  ],
  [
    "08-risk",
    async (page) => {
      await open(page, p("/risk"));
      await page.getByRole("heading", { name: "GARCH volatility forecast" }).waitFor({ timeout: 60_000 });
      const clip = await startClip(page, "08-risk");
      await settle(page, 1500);
      await scrollTo(page, page.getByRole("heading", { name: "GARCH volatility forecast" }).first(), { ms: 1600 });
      await settle(page, 2200);
      await scrollTo(page, page.getByRole("heading", { name: "Monte Carlo simulation" }).first(), { ms: 1600 });
      await clickOn(page, page.getByRole("button", { name: /^Simulate$/ }), { ms: 800 });
      const fan = page.getByRole("heading", { name: "Simulated portfolio value over time" });
      await fan.waitFor({ timeout: 60_000 });
      await settle(page, 300);
      await scrollTo(page, fan, { ms: 1300, offset: 110 });
      await settle(page, 2600);
      await clip.stop();
    },
  ],
  [
    "09-backtest",
    async (page) => {
      await open(page, p("/backtest"));
      const clip = await startClip(page, "09-backtest");
      await settle(page, 1000);
      await clickOn(page, page.getByRole("button", { name: "Run backtest" }), { ms: 900 });
      const results = page.getByRole("heading", { name: "Backtest results" });
      await results.waitFor({ timeout: 60_000 });
      await settle(page, 300);
      await scrollTo(page, results.first(), { ms: 1300 });
      await settle(page, 3000);
      await clip.stop();
    },
  ],
  ["10-ai-what-if", (page) => askScene(page, "10-ai-what-if", QUESTIONS.whatIf)],
  ...(LONG ? [["10b-ai-monte-carlo", (page) => askScene(page, "10b-ai-monte-carlo", QUESTIONS.monteCarlo)]] : []),
  ["11-ai-thai", (page) => askScene(page, "11-ai-thai", QUESTIONS.thai)],
];

// ── run ─────────────────────────────────────────────────────────────────────────────────────────
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1.5,
  colorScheme: "light",
  reducedMotion: "no-preference",
});
await context.addInitScript(CURSOR_SCRIPT);
const page = await context.newPage();
console.log(`Recording ${BASE} → ${OUT}`);
try {
  for (const [name, run] of SCENES) {
    // Scene 03 always runs: it signs in and every other scene needs the demo portfolio.
    if (ONLY.size && !ONLY.has(name.slice(0, 2)) && !ONLY.has(name.slice(0, 3)) && name !== "03-try-it-now") continue;
    await run(page);
  }
} finally {
  await browser.close();
}
