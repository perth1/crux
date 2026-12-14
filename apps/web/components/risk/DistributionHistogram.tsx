"use client";

import { BarChart } from "echarts/charts";
import { GridComponent, MarkLineComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { SVGRenderer } from "echarts/renderers";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { useMemo } from "react";

import { useChartTokens } from "@/components/charts/useChartTokens";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCompact, formatNumber, formatPercent, formatTHB } from "@/lib/format";

echarts.use([BarChart, GridComponent, MarkLineComponent, TooltipComponent, SVGRenderer]);

interface Props {
  edges: number[];
  counts: number[];
  /** Money put in by the horizon: bins wholly below it are losses (drawn in the loss colour). */
  invested: number;
}

/**
 * Spread of the simulated values at the horizon (PLAN.md §6.4). The end bins also hold the
 * outermost 0.5% of paths on each side. A dashed line marks the money invested.
 */
export function DistributionHistogram({ edges, counts, invested }: Props) {
  const tokens = useChartTokens();
  const total = counts.reduce((s, c) => s + c, 0);

  const option = useMemo(() => {
    if (!tokens) return null;
    const label = { color: tokens.textMuted, fontFamily: tokens.font, fontSize: 11 };
    const bins = counts.map((c, i) => ({ lo: edges[i]!, hi: edges[i + 1]!, count: c }));
    const at = bins.findIndex((b) => invested >= b.lo && invested <= b.hi);
    const investedAt = at >= 0 ? at : invested < (bins[0]?.lo ?? 0) ? 0 : bins.length - 1;

    return {
      animation: false,
      textStyle: { fontFamily: tokens.font },
      grid: { left: 8, right: 16, top: 28, bottom: 24, containLabel: true },
      xAxis: {
        type: "category" as const,
        data: bins.map((b) => formatCompact((b.lo + b.hi) / 2)),
        axisLine: { lineStyle: { color: tokens.axis } },
        axisTick: { show: false },
        // About 8 labels: neighbouring bins round to the same compact value (1.1M, 1.1M).
        axisLabel: { ...label, interval: Math.max(0, Math.ceil(bins.length / 8) - 1) },
      },
      yAxis: {
        type: "value" as const,
        splitLine: { lineStyle: { color: tokens.grid } },
        axisLabel: { ...label, formatter: (v: number) => formatCompact(v) },
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: tokens.surface,
        borderColor: tokens.border,
        textStyle: { color: tokens.text, fontFamily: tokens.font, fontSize: 12 },
        formatter: (ps: { dataIndex: number }[]) => {
          const b = bins[ps[0]?.dataIndex ?? 0];
          if (!b) return "";
          const share = total ? b.count / total : 0;
          return `<span style="font-variant-numeric:tabular-nums">${formatTHB(b.lo)} – ${formatTHB(b.hi)}<br/>${formatNumber(b.count, 0)} path (${formatPercent(share)})</span>`;
        },
      },
      series: [
        {
          type: "bar" as const,
          barCategoryGap: "8%",
          data: bins.map((b) => ({
            value: b.count,
            itemStyle: { color: b.hi < invested ? tokens.loss : tokens.seq[3] },
          })),
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { type: "dashed" as const, color: tokens.benchmark, width: 1.5 },
            label: { ...label, color: tokens.text, formatter: "Total invested", position: "end" as const },
            data: [{ xAxis: investedAt }],
          },
        },
      ],
    };
  }, [tokens, edges, counts, invested, total]);

  return (
    <div
      role="img"
      aria-label={`Histogram of portfolio value at the horizon across ${formatNumber(total, 0)} paths, from ${formatTHB(edges[0])} to ${formatTHB(edges.at(-1))}. Red bins are below the total invested.`}
      className="h-72 w-full"
    >
      {option ? (
        <ReactEChartsCore echarts={echarts} option={option} notMerge style={{ height: "100%", width: "100%" }} opts={{ renderer: "svg" }} />
      ) : (
        <Skeleton className="h-full w-full" />
      )}
    </div>
  );
}
