"use client";

import { LineChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { SVGRenderer } from "echarts/renderers";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { useMemo } from "react";

import { useChartTokens } from "@/components/charts/useChartTokens";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCompact, formatNumber, formatTHB } from "@/lib/format";
import type { QuantMonteCarloOut } from "@/lib/risk/schema";

echarts.use([LineChart, GridComponent, LegendComponent, TooltipComponent, SVGRenderer]);

type Fan = QuantMonteCarloOut["fan"];

const when = (years: number) => {
  if (years === 0) return "Today";
  const weeks = Math.round(years * 52);
  return weeks % 52 === 0 ? `Year ${weeks / 52}` : `Week ${weeks}`;
};

/**
 * Simulated portfolio value over time (PLAN.md §6.4): P5–P95 and P25–P75 bands, the median and
 * the money invested so far (dashed). Bands are drawn as stacked differences on top of P5.
 */
export function FanChart({ fan }: { fan: Fan }) {
  const tokens = useChartTokens();

  const option = useMemo(() => {
    if (!tokens) return null;
    const label = { color: tokens.textMuted, fontFamily: tokens.font, fontSize: 11 };
    const x = (f: Fan[number]) => f.years;
    const band = (name: string, values: number[], color: string | undefined, opacity: number) => ({
      type: "line" as const,
      name,
      stack: "band",
      symbol: "none",
      silent: true,
      lineStyle: { opacity: 0 },
      areaStyle: color ? { color, opacity } : undefined,
      itemStyle: color ? { color } : undefined,
      data: fan.map((f, i) => [x(f), values[i]]),
    });
    const outer = tokens.seq[2];
    const inner = tokens.seq[3];

    return {
      animation: false,
      textStyle: { fontFamily: tokens.font },
      grid: { left: 8, right: 16, top: 40, bottom: 24, containLabel: true },
      legend: {
        top: 0,
        left: 0,
        itemWidth: 14,
        itemHeight: 10,
        textStyle: label,
        data: ["P5–P95", "P25–P75", "Median (P50)", "Cumulative invested"],
      },
      xAxis: {
        type: "value" as const,
        min: 0,
        max: fan.at(-1)?.years ?? 1,
        axisLine: { lineStyle: { color: tokens.axis } },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { ...label, formatter: (v: number) => (v === 0 ? "0" : `${formatNumber(v, v % 1 ? 1 : 0)}y`) },
      },
      yAxis: {
        type: "value" as const,
        scale: true,
        axisLine: { show: false },
        splitLine: { lineStyle: { color: tokens.grid } },
        axisLabel: { ...label, formatter: (v: number) => formatCompact(v) },
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "line", lineStyle: { color: tokens.crosshair } },
        backgroundColor: tokens.surface,
        borderColor: tokens.border,
        textStyle: { color: tokens.text, fontFamily: tokens.font, fontSize: 12 },
        formatter: (ps: { dataIndex: number }[]) => {
          const f = fan[ps[0]?.dataIndex ?? 0];
          if (!f) return "";
          const row = (k: string, v: number) =>
            `${k} <span style="float:right;margin-left:16px;font-variant-numeric:tabular-nums">${formatTHB(v)}</span>`;
          return [
            `<b>${when(f.years)}</b>`,
            row("P95", f.p95),
            row("P75", f.p75),
            row("P50", f.p50),
            row("P25", f.p25),
            row("P5", f.p5),
            row("Cumulative invested", f.invested),
          ].join("<br/>");
        },
      },
      series: [
        band("P5", fan.map((f) => f.p5), undefined, 0),
        band("P5–P95", fan.map((f) => f.p25 - f.p5), outer, 0.45),
        band("P25–P75", fan.map((f) => f.p75 - f.p25), inner, 0.55),
        band("P5–P95", fan.map((f) => f.p95 - f.p75), outer, 0.45),
        {
          type: "line" as const,
          name: "Median (P50)",
          symbol: "none",
          lineStyle: { width: 2, color: tokens.series },
          itemStyle: { color: tokens.series },
          data: fan.map((f) => [x(f), f.p50]),
          z: 3,
        },
        {
          type: "line" as const,
          name: "Cumulative invested",
          symbol: "none",
          lineStyle: { width: 1.5, type: "dashed" as const, color: tokens.benchmark },
          itemStyle: { color: tokens.benchmark },
          data: fan.map((f) => [x(f), f.invested]),
          z: 3,
        },
      ],
    };
  }, [tokens, fan]);

  const last = fan.at(-1);
  const label = last
    ? `Simulated portfolio value to ${when(last.years).toLowerCase()}: median ${formatTHB(last.p50)}, P5 to P95 ${formatTHB(last.p5)} to ${formatTHB(last.p95)}`
    : "Simulated portfolio value chart";

  return (
    <div role="img" aria-label={label} className="h-80 w-full">
      {option ? (
        <ReactEChartsCore echarts={echarts} option={option} notMerge style={{ height: "100%", width: "100%" }} opts={{ renderer: "svg" }} />
      ) : (
        <Skeleton className="h-full w-full" />
      )}
    </div>
  );
}
