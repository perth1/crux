"use client";

import { LineChart } from "echarts/charts";
import { GridComponent, LegendComponent, MarkLineComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { SVGRenderer } from "echarts/renderers";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { useMemo } from "react";

import { useChartTokens } from "@/components/charts/useChartTokens";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate, formatNumber, formatPercent } from "@/lib/format";
import type { QuantGarch } from "@/lib/risk/schema";

echarts.use([LineChart, GridComponent, LegendComponent, MarkLineComponent, TooltipComponent, SVGRenderer]);

/**
 * GARCH conditional volatility: the fitted last year (by trading day, ending at 0) and the
 * expected path for the next year, with the long-run level as a dashed line.
 */
export function GarchChart({ garch }: { garch: QuantGarch }) {
  const tokens = useChartTokens();
  const { history, path, long_run_vol: longRun } = garch;

  const option = useMemo(() => {
    if (!tokens) return null;
    const label = { color: tokens.textMuted, fontFamily: tokens.font, fontSize: 11 };
    const past = history.map((h, i) => [i - history.length + 1, h.vol]);
    const ahead = [[0, history.at(-1)?.vol ?? path[0]], ...path.map((v, i) => [i + 1, v])];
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
        data: ["Fitted volatility (past)", "Forecast", "Long-run level"],
      },
      xAxis: {
        type: "value" as const,
        min: past[0]?.[0] ?? -1,
        max: path.length,
        axisLine: { lineStyle: { color: tokens.axis } },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: {
          ...label,
          formatter: (v: number) => (v === 0 ? "Today" : `${v > 0 ? "+" : "−"}${formatNumber(Math.abs(v), 0)}d`),
        },
      },
      yAxis: {
        type: "value" as const,
        scale: true,
        // The x axis runs through 0 ("today"); keep the y axis at the left edge, not there.
        axisLine: { show: false, onZero: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: tokens.grid } },
        axisLabel: { ...label, formatter: (v: number) => formatPercent(v, 0) },
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "line", lineStyle: { color: tokens.crosshair } },
        backgroundColor: tokens.surface,
        borderColor: tokens.border,
        textStyle: { color: tokens.text, fontFamily: tokens.font, fontSize: 12 },
        formatter: (ps: { data: [number, number]; seriesName: string }[]) => {
          const p = ps.find((x) => x.seriesName !== "Long-run level") ?? ps[0];
          if (!p) return "";
          const [day, vol] = p.data;
          const when =
            day <= 0
              ? formatDate(history[history.length - 1 + day]?.date ?? "")
              : `In ${formatNumber(day, 0)} trading ${day === 1 ? "day" : "days"}`;
          return `<b>${when}</b><br/>Annual volatility <span style="float:right;margin-left:16px;font-variant-numeric:tabular-nums">${formatPercent(vol)}</span>`;
        },
      },
      series: [
        {
          type: "line" as const,
          name: "Fitted volatility (past)",
          symbol: "none",
          lineStyle: { width: 1.5, color: tokens.series },
          itemStyle: { color: tokens.series },
          data: past,
        },
        {
          type: "line" as const,
          name: "Forecast",
          symbol: "none",
          lineStyle: { width: 2, color: tokens.classes["gold"] },
          itemStyle: { color: tokens.classes["gold"] },
          data: ahead,
        },
        {
          type: "line" as const,
          name: "Long-run level",
          symbol: "none",
          lineStyle: { width: 1.5, type: "dashed" as const, color: tokens.benchmark },
          itemStyle: { color: tokens.benchmark },
          data: [
            [past[0]?.[0] ?? 0, longRun],
            [path.length, longRun],
          ],
          silent: true,
        },
      ],
    };
  }, [tokens, history, path, longRun]);

  return (
    <div
      role="img"
      aria-label={`GARCH volatility chart: current ${formatPercent(garch.current_vol)} a year, long-run level ${formatPercent(longRun)} a year`}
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
