"use client";

import { LineChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { SVGRenderer } from "echarts/renderers";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { useMemo } from "react";

import { useChartTokens, type ChartTokens } from "@/components/charts/useChartTokens";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCompact, formatDate, formatMonth, formatTHB } from "@/lib/format";
import { policyLabel, type QuantBacktestOut } from "@/lib/backtest/schema";

echarts.use([LineChart, GridComponent, LegendComponent, TooltipComponent, SVGRenderer]);

type LineType = "solid" | "dashed" | "dotted";

/**
 * Policies are not asset classes, so they take chart tokens rather than --ac-*: buy & hold is the
 * dashed reference line, the others differ in colour and in line style (never colour alone).
 */
function styles(t: ChartTokens): { color: string; type: LineType }[] {
  return [
    { color: t.series, type: "solid" },
    { color: t.diverging[0]!, type: "solid" },
    { color: t.seq[4]!, type: "dotted" },
    { color: t.diverging[0]!, type: "dotted" },
    { color: t.series, type: "dotted" },
  ];
}

/** Portfolio value of each policy over the backtest (PLAN.md §8.4 EquityCurveChart). */
export function EquityCurveChart({ quant }: { quant: QuantBacktestOut }) {
  const tokens = useChartTokens();
  const { dates, policies } = quant;

  const option = useMemo(() => {
    if (!tokens) return null;
    const label = { color: tokens.textMuted, fontFamily: tokens.font, fontSize: 11 };
    const palette = styles(tokens);
    let next = 0;
    const series = policies.map((p) => {
      const s = p.kind === "none" ? { color: tokens.benchmark, type: "dashed" as LineType } : palette[next++ % palette.length]!;
      return {
        type: "line" as const,
        name: policyLabel(p),
        symbol: "none",
        lineStyle: { width: 2, color: s.color, type: s.type },
        itemStyle: { color: s.color },
        data: p.values.map((v, i) => [dates[i], v]),
      };
    });
    return {
      animation: false,
      textStyle: { fontFamily: tokens.font },
      grid: { left: 8, right: 16, top: 48, bottom: 24, containLabel: true },
      legend: { top: 0, left: 0, itemWidth: 22, itemHeight: 8, textStyle: label },
      xAxis: {
        type: "time" as const,
        axisLine: { lineStyle: { color: tokens.axis } },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { ...label, hideOverlap: true, formatter: (v: number) => formatMonth(v) },
      },
      yAxis: {
        type: "value" as const,
        scale: true,
        splitLine: { lineStyle: { color: tokens.grid } },
        axisLabel: { ...label, formatter: (v: number) => formatCompact(v) },
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "line", lineStyle: { color: tokens.crosshair } },
        backgroundColor: tokens.surface,
        borderColor: tokens.border,
        textStyle: { color: tokens.text, fontFamily: tokens.font, fontSize: 12 },
        formatter: (ps: { dataIndex: number; seriesName: string; marker: string; data: [string, number] }[]) => {
          const first = ps[0];
          if (!first) return "";
          const rows = [...ps]
            .sort((a, b) => b.data[1] - a.data[1])
            .map(
              (p) =>
                `${p.marker}${p.seriesName} <span style="float:right;margin-left:16px;font-variant-numeric:tabular-nums">${formatTHB(p.data[1])}</span>`,
            );
          return [`<b>${formatDate(first.data[0])}</b>`, ...rows].join("<br/>");
        },
      },
      series,
    };
  }, [tokens, dates, policies]);

  const summary = policies.map((p) => `${policyLabel(p)} ${formatTHB(p.final_value)}`).join(", ");
  return (
    <div
      role="img"
      aria-label={`Portfolio value by policy, ${formatDate(dates[0])} to ${formatDate(dates.at(-1))}: ${summary}`}
      className="h-96 w-full"
    >
      {option ? (
        <ReactEChartsCore echarts={echarts} option={option} notMerge style={{ height: "100%", width: "100%" }} opts={{ renderer: "svg" }} />
      ) : (
        <Skeleton className="h-full w-full" />
      )}
    </div>
  );
}
