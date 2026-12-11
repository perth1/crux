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
}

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
