"use client";

import { LineChart, ScatterChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { SVGRenderer } from "echarts/renderers";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { useMemo } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { ASSET_CLASS_LABEL, type AssetClass } from "@/lib/assets/meta";
import { formatPercent } from "@/lib/format";
import type { OptimizeView } from "@/lib/optimize/schema";

import { useChartTokens } from "@/components/charts/useChartTokens";

echarts.use([LineChart, ScatterChart, GridComponent, LegendComponent, TooltipComponent, SVGRenderer]);

const pct = (v: number) => formatPercent(v);
const classToken = (c: AssetClass) => c.replace("_", "-");

interface Datum {
  value: [number, number];
  label: string;
}

/**
 * Efficient frontier (PLAN.md §8.5): volatility on x, expected return on y, both % per year.
 * The frontier is a line; each asset, the current portfolio and the model result are points.
 */
export function FrontierChart({ view, modelLabel }: { view: OptimizeView; modelLabel: string }) {
  const tokens = useChartTokens();
  const { quant, assets } = view;
  // Named apart from `quant`: the React Compiler reads a `.current` member as a ref.
  const now = quant.current;

  const option = useMemo(() => {
    if (!tokens) return null;
    const axisLabel = { color: tokens.textMuted, fontFamily: tokens.font, fontSize: 11 };
    const axis = (name: string) => ({
      type: "value" as const,
      name,
      nameTextStyle: { ...axisLabel, padding: 0 },
      scale: true,
      axisLine: { lineStyle: { color: tokens.axis } },
      axisTick: { show: false },
      splitLine: { lineStyle: { color: tokens.grid } },
      axisLabel: { ...axisLabel, formatter: (v: number) => formatPercent(v, 0) },
    });

    const byClass = new Map<AssetClass, Datum[]>();
    for (const a of assets) {
      const s = quant.assets[a.id];
      if (!s) continue;
      const list = byClass.get(a.assetClass) ?? [];
      list.push({ value: [s.volatility, s.exp_return], label: a.symbol });
      byClass.set(a.assetClass, list);
    }
    const point = (name: string, color: string, data: Datum[], symbol: string, size: number) => ({
      type: "scatter" as const,
      name,
      data,
      symbol,
      symbolSize: size,
      itemStyle: { color, borderColor: tokens.surface, borderWidth: 1.5 },
      z: 4,
    });

    return {
      animation: false,
      textStyle: { fontFamily: tokens.font },
      grid: { left: 8, right: 16, top: 56, bottom: 24, containLabel: true },
      legend: {
        top: 0,
        left: 0,
        itemWidth: 10,
        itemHeight: 10,
        textStyle: { color: tokens.textMuted, fontFamily: tokens.font, fontSize: 11 },
      },
      xAxis: { ...axis("Volatility"), nameLocation: "middle" as const, nameGap: 24 },
      yAxis: {
        ...axis("Expected return"),
        nameLocation: "end" as const,
        nameGap: 12,
        nameTextStyle: { ...axisLabel, align: "left" as const },
      },
      tooltip: {
        trigger: "item",
        backgroundColor: tokens.surface,
        borderColor: tokens.border,
        textStyle: { color: tokens.text, fontFamily: tokens.font, fontSize: 12 },
        formatter: (p: { seriesName: string; data: Datum | [number, number] }) => {
          const d = Array.isArray(p.data) ? { value: p.data, label: p.seriesName } : p.data;
          return `<b>${d.label}</b><br/>Expected return <span style="font-variant-numeric: tabular-nums">${pct(d.value[1])}</span><br/>Volatility <span style="font-variant-numeric: tabular-nums">${pct(d.value[0])}</span>`;
        },
      },
      series: [
        {
          type: "line" as const,
          name: "Efficient frontier",
          showSymbol: false,
          smooth: false,
          lineStyle: { width: 2, color: tokens.series },
          itemStyle: { color: tokens.series },
          data: quant.frontier.map((f) => [f.vol, f.ret]),
          z: 2,
        },
        ...[...byClass].map(([cls, data]) =>
          point(ASSET_CLASS_LABEL[cls], tokens.classes[classToken(cls)] ?? tokens.textMuted, data, "circle", 8),
        ),
        ...(now
          ? [
              point("Current portfolio", tokens.benchmark, [
                { value: [now.volatility, now.exp_return], label: "Current portfolio" },
              ], "diamond", 16),
            ]
          : []),
        point(modelLabel, tokens.series, [
          { value: [quant.performance.volatility, quant.performance.exp_return], label: modelLabel },
        ], "rect", 13),
      ],
    };
  }, [tokens, quant.frontier, quant.assets, quant.performance, now, assets, modelLabel]);

  const cur = now;
  const label =
    `Efficient frontier chart, ${quant.frontier.length} points. ` +
    `${modelLabel}: expected return ${pct(quant.performance.exp_return)}, volatility ${pct(quant.performance.volatility)}.` +
    (cur ? ` Current portfolio: expected return ${pct(cur.exp_return)}, volatility ${pct(cur.volatility)}.` : "");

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
