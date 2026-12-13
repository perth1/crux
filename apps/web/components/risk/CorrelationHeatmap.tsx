"use client";

import { HeatmapChart } from "echarts/charts";
import { GridComponent, TooltipComponent, VisualMapComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { SVGRenderer } from "echarts/renderers";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { useMemo } from "react";

import { useChartTokens } from "@/components/charts/useChartTokens";
import { Skeleton } from "@/components/ui/skeleton";
import { formatNumber } from "@/lib/format";

echarts.use([HeatmapChart, GridComponent, TooltipComponent, VisualMapComponent, SVGRenderer]);

/** Cell labels only while they still fit. */
const MAX_LABELLED = 12;

/**
 * Correlation of the assets' returns (PLAN.md §8.2 diverging scale): −1 orange, 0 neutral,
 * +1 brand blue. Each cell also carries its number, so colour is never the only cue.
 */
export function CorrelationHeatmap({ symbols, matrix }: { symbols: string[]; matrix: (number | null)[][] }) {
  const tokens = useChartTokens();
  const n = symbols.length;

  const option = useMemo(() => {
    if (!tokens) return null;
    const label = { color: tokens.textMuted, fontFamily: tokens.font, fontSize: 11 };
    const data: [number, number, number | "-"][] = [];
    matrix.forEach((row, y) => row.forEach((v, x) => data.push([x, y, v === null ? "-" : v])));
    const category = (extra: object) => ({
      type: "category" as const,
      data: symbols,
      axisLine: { lineStyle: { color: tokens.axis } },
      axisTick: { show: false },
      splitArea: { show: false },
      axisLabel: { ...label, ...extra },
    });
    return {
      animation: false,
      textStyle: { fontFamily: tokens.font },
      grid: { left: 8, right: 8, top: 8, bottom: 48, containLabel: true },
      xAxis: category({ rotate: n > 6 ? 45 : 0, interval: 0 }),
      yAxis: { ...category({ interval: 0 }), inverse: true },
      visualMap: {
        min: -1,
        max: 1,
        calculable: false,
        orient: "horizontal" as const,
        left: "center",
        bottom: 0,
        itemHeight: 160,
        itemWidth: 10,
        text: ["+1", "−1"],
        textStyle: label,
        inRange: { color: tokens.diverging },
      },
      tooltip: {
        backgroundColor: tokens.surface,
        borderColor: tokens.border,
        textStyle: { color: tokens.text, fontFamily: tokens.font, fontSize: 12 },
        formatter: (p: { data: [number, number, number | "-"] }) => {
          const [x, y, v] = p.data;
          const value = v === "-" ? "ไม่มีข้อมูล (ราคาไม่เปลี่ยน)" : formatNumber(v);
          return `${symbols[y]} กับ ${symbols[x]}<br/><span style="font-variant-numeric: tabular-nums">${value}</span>`;
        },
      },
      series: [
        {
          type: "heatmap" as const,
          data,
          itemStyle: { borderColor: tokens.surface, borderWidth: 1 },
          label: {
            show: n <= MAX_LABELLED,
            fontFamily: tokens.font,
            fontSize: 11,
            color: tokens.text,
            textBorderColor: tokens.surface,
            textBorderWidth: 2,
            formatter: (p: { data: [number, number, number | "-"] }) =>
              p.data[2] === "-" ? "–" : formatNumber(p.data[2]),
          },
          emphasis: { itemStyle: { borderColor: tokens.text, borderWidth: 1 } },
        },
      ],
    };
  }, [tokens, symbols, matrix, n]);

  const height = Math.min(560, Math.max(240, 40 + n * 34));
  return (
    <div
      role="img"
      aria-label={`ตารางความสัมพันธ์ของผลตอบแทน ${n} สินทรัพย์ ค่าตั้งแต่ −1 ถึง +1`}
      className="w-full"
      style={{ height }}
    >
      {option ? (
        <ReactEChartsCore echarts={echarts} option={option} notMerge style={{ height: "100%", width: "100%" }} opts={{ renderer: "svg" }} />
      ) : (
        <Skeleton className="h-full w-full" />
      )}
    </div>
  );
}
