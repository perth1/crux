"use client";

import { useEffect, useState } from "react";

/** Design tokens a canvas/SVG chart needs, read from :root so light and dark both apply. */
export interface ChartTokens {
  series: string;
  grid: string;
  axis: string;
  crosshair: string;
  text: string;
  textMuted: string;
  surface: string;
  border: string;
  font: string;
  /** Reference marks (benchmark, the current portfolio). */
  benchmark: string;
  /** Asset-class colours, keyed like the --ac-* tokens (th-equity, us-equity, …). */
  classes: Record<string, string>;
  /** Sequential scale --seq-1…5, light to strong in each theme. */
  seq: string[];
  /** Diverging scale --div-neg-2 … --div-mid … --div-pos-2 (for correlation). */
  diverging: string[];
  gain: string;
  loss: string;
}

const CLASS_TOKENS = ["th-equity", "us-equity", "bond", "gold", "crypto", "cash"];

function read(): ChartTokens {
  const root = getComputedStyle(document.documentElement);
  const v = (name: string) => root.getPropertyValue(name).trim();
  return {
    series: v("--primary-text"),
    grid: v("--chart-grid"),
    axis: v("--chart-axis"),
    crosshair: v("--chart-crosshair"),
    text: v("--text"),
    textMuted: v("--text-muted"),
    surface: v("--surface-raised"),
    border: v("--border"),
    font: getComputedStyle(document.body).fontFamily,
    benchmark: v("--chart-benchmark"),
    classes: Object.fromEntries(CLASS_TOKENS.map((c) => [c, v(`--ac-${c}`)])),
    seq: [1, 2, 3, 4, 5].map((i) => v(`--seq-${i}`)),
    diverging: ["--div-neg-2", "--div-neg-1", "--div-mid", "--div-pos-1", "--div-pos-2"].map(v),
    gain: v("--gain"),
    loss: v("--loss"),
  };
}

/** null until mounted (no DOM on the server); re-reads when the theme class on <html> changes. */
export function useChartTokens(): ChartTokens | null {
  const [tokens, setTokens] = useState<ChartTokens | null>(null);
  useEffect(() => {
    const update = () => setTokens(read());
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
    return () => observer.disconnect();
  }, []);
  return tokens;
}
