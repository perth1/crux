/**
 * Verifies WCAG AA contrast for every Crux token pair in light and dark mode
 * (PLAN.md §8.1–8.2). Run: `pnpm check:contrast` — exits 1 on any failure.
 *
 * Text pairs need ≥ 4.5:1. Chart / UI graphics (asset-class colors) need ≥ 3:1.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TOKENS_PATH = fileURLToPath(new URL("../app/tokens.css", import.meta.url));

type Tokens = Record<string, string>;

function parseBlock(css: string, selector: string): Tokens {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`selector ${selector} not found in tokens.css`);
  const body = css.slice(start, css.indexOf("}", start));
  const tokens: Tokens = {};
  for (const m of body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    tokens[m[1]] = m[2];
  }
  return tokens;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = 4.5;
const GRAPHIC = 3;
const BACKGROUNDS = ["bg", "surface", "surface-hover"];

const PAIRS: Array<[fg: string, bg: string, min: number]> = [
  ...["text", "text-muted", "primary", "gain", "loss", "warning", "info"].flatMap((fg) =>
    BACKGROUNDS.map((bg): [string, string, number] => [fg, bg, TEXT]),
  ),
  ["primary-fg", "primary", TEXT],
  ...["ac-th-equity", "ac-us-equity", "ac-gold", "ac-crypto", "ac-cash"].flatMap((fg) =>
    BACKGROUNDS.map((bg): [string, string, number] => [fg, bg, GRAPHIC]),
  ),
];

function main(): void {
  const css = readFileSync(TOKENS_PATH, "utf8");
  const light = parseBlock(css, ":root");
  const modes: Array<[string, Tokens]> = [
    ["light", light],
    ["dark", { ...light, ...parseBlock(css, ".dark") }],
  ];

  let failures = 0;
  for (const [mode, tokens] of modes) {
    console.log(`\n${mode}`);
    for (const [fg, bg, min] of PAIRS) {
      if (!tokens[fg] || !tokens[bg]) throw new Error(`missing token --${fg} or --${bg}`);
      const ratio = contrastRatio(tokens[fg], tokens[bg]);
      const ok = ratio >= min;
      if (!ok) failures++;
      console.log(
        `  ${ok ? "PASS" : "FAIL"}  ${fg.padEnd(13)} on ${bg.padEnd(13)} ${ratio.toFixed(2)} (min ${min})`,
      );
    }
  }

  if (failures > 0) {
    console.error(`\n${failures} contrast failure(s)`);
    process.exit(1);
  }
  console.log("\nAll token pairs meet WCAG AA.");
}

main();
