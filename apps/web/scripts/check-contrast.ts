/**
 * Verifies the Crux color tokens in light and dark mode (PLAN.md §8.1–8.2).
 * Run: `pnpm check:contrast` — exits 1 on any failure.
 *
 * 1. WCAG AA contrast — text ≥ 4.5:1, UI graphics / chart marks ≥ 3:1 (WCAG 1.4.3, 1.4.11).
 * 2. Color-vision separation — asset-class colors must stay distinguishable for normal vision
 *    and under protanopia / deuteranopia simulation (Machado et al. 2009, severity 1.0),
 *    measured as OKLab distance ΔE ≥ MIN_DELTA_E.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TOKENS_PATH = fileURLToPath(new URL("../app/tokens.css", import.meta.url));

type Tokens = Record<string, string>;

function parseBlock(css: string, selector: string): Tokens {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`selector ${selector} not found in tokens.css`);
  const body = css.slice(start, css.indexOf("\n}", start));
  const tokens: Tokens = {};
  for (const m of body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    tokens[m[1]] = m[2];
  }
  return tokens;
}

// ── Contrast ────────────────────────────────────────────────────────────────

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

function linearRgb(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
  return [r, g, b];
}

function luminance(hex: string): number {
  const [r, g, b] = linearRgb(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// ── Color-vision simulation ────────────────────────────────────────────────

type Mat3 = [[number, number, number], [number, number, number], [number, number, number]];
const CVD: Record<string, Mat3 | null> = {
  normal: null,
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
};

function oklab([r, g, b]: [number, number, number]): [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function simulate(hex: string, matrix: Mat3 | null): [number, number, number] {
  const c = linearRgb(hex);
  if (!matrix) return c;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  const [r0, r1, r2] = matrix;
  return [
    clamp(r0[0] * c[0] + r0[1] * c[1] + r0[2] * c[2]),
    clamp(r1[0] * c[0] + r1[1] * c[1] + r1[2] * c[2]),
    clamp(r2[0] * c[0] + r2[1] * c[1] + r2[2] * c[2]),
  ];
}

export function deltaE(a: string, b: string, matrix: Mat3 | null = null): number {
  const [p, q] = [oklab(simulate(a, matrix)), oklab(simulate(b, matrix))];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

// ── Rules ──────────────────────────────────────────────────────────────────

const TEXT = 4.5;
const GRAPHIC = 3;
const MIN_DELTA_E = 0.1;

const SURFACES = ["bg", "surface", "surface-hover", "surface-raised", "canvas", "surface-card"];
const TEXT_TOKENS = [
  "text",
  "text-muted",
  "primary-text",
  "success",
  "warning",
  "danger",
  "info",
  "gain",
  "loss",
];
const ASSET_CLASSES = ["ac-th-equity", "ac-us-equity", "ac-bond", "ac-gold", "ac-crypto", "ac-cash"];

const on = (fgs: string[], bgs: string[], min: number): Array<[string, string, number]> =>
  fgs.flatMap((fg) => bgs.map((bg): [string, string, number] => [fg, bg, min]));

const PAIRS: Array<[fg: string, bg: string, min: number]> = [
  // Text on every surface
  ...on(TEXT_TOKENS, SURFACES, TEXT),
  ...on(["text", "text-muted", "primary-text"], ["surface-selected"], TEXT),
  // Text on fills
  ...on(["primary-fg"], ["primary", "primary-hover", "primary-active"], TEXT),
  ["primary-subtle-fg", "primary-subtle", TEXT],
  ["danger-solid-fg", "danger-solid", TEXT],
  ["success", "success-subtle", TEXT],
  ["warning", "warning-subtle", TEXT],
  ["danger", "danger-subtle", TEXT],
  ["info", "info-subtle", TEXT],
  ["gain", "gain-subtle", TEXT],
  ["loss", "loss-subtle", TEXT],
  // UI graphics: control borders, focus ring
  ...on(["border-strong", "focus-ring"], SURFACES, GRAPHIC),
  // Chart marks
  ...on([...ASSET_CLASSES, "chart-benchmark"], SURFACES, GRAPHIC),
  ...on(["div-neg-2", "div-pos-2"], ["div-mid"], GRAPHIC),
  ["seq-5", "seq-1", GRAPHIC],
];

function main(): void {
  const css = readFileSync(TOKENS_PATH, "utf8");
  const light = parseBlock(css, ":root");
  const modes: Array<[string, Tokens]> = [
    ["light", light],
    ["dark", { ...light, ...parseBlock(css, ".dark") }],
  ];

  let failures = 0;
  const report = (ok: boolean, line: string) => {
    if (!ok) failures++;
    console.log(`  ${ok ? "PASS" : "FAIL"}  ${line}`);
  };

  for (const [mode, tokens] of modes) {
    const get = (name: string): string => {
      const v = tokens[name];
      if (!v) throw new Error(`missing hex token --${name} (${mode})`);
      return v;
    };

    console.log(`\n${mode} — contrast`);
    for (const [fg, bg, min] of PAIRS) {
      const ratio = contrastRatio(get(fg), get(bg));
      report(ratio >= min, `${fg.padEnd(17)} on ${bg.padEnd(16)} ${ratio.toFixed(2)} (min ${min})`);
    }

    console.log(`${mode} — asset-class separation (OKLab ΔE, min ${MIN_DELTA_E})`);
    for (const [vision, matrix] of Object.entries(CVD)) {
      let worst = { d: Infinity, pair: "" };
      for (let i = 0; i < ASSET_CLASSES.length; i++) {
        for (let j = i + 1; j < ASSET_CLASSES.length; j++) {
          const d = deltaE(get(ASSET_CLASSES[i]), get(ASSET_CLASSES[j]), matrix);
          if (d < worst.d) worst = { d, pair: `${ASSET_CLASSES[i]} / ${ASSET_CLASSES[j]}` };
        }
      }
      report(worst.d >= MIN_DELTA_E, `${vision.padEnd(7)} closest ${worst.pair} ΔE ${worst.d.toFixed(3)}`);
    }
  }

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log("\nAll tokens meet WCAG AA and color-vision separation.");
}

main();
