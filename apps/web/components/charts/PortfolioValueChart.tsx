"use client";

import { LineChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { SVGRenderer } from "echarts/renderers";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { useMemo, useState, type ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { formatCompact, formatDate, formatDayMonth, formatMonth, formatTHB } from "@/lib/format";
import { cn } from "@/lib/utils";

import { useChartTokens } from "./useChartTokens";

echarts.use([LineChart, GridComponent, TooltipComponent, SVGRenderer]);

export interface ValuePoint {
  date: string;
  valueThb: string;
}

const RANGES = [
  { key: "1M", label: "1 เดือน", months: 1 },
  { key: "3M", label: "3 เดือน", months: 3 },
  { key: "1Y", label: "1 ปี", months: 12 },
  { key: "ALL", label: "ทั้งหมด", months: null },
] as const;
type RangeKey = (typeof RANGES)[number]["key"];

function cutoff(last: string, months: number | null): string | null {
  if (months === null) return null;
  const d = new Date(`${last}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
}

/** Daily portfolio value in THB (PLAN.md §8.5: title, unit and data_as_of live in the caller's header). */
/** `header` sits left of the range control, so a card's title and the control share one row. */
export function PortfolioValueChart({ points, header }: { points: ValuePoint[]; header?: ReactNode }) {
  const tokens = useChartTokens();
  const [range, setRange] = useState<RangeKey>("ALL");

  const visible = useMemo(() => {
    const last = points.at(-1)?.date;
    const from = last ? cutoff(last, RANGES.find((r) => r.key === range)!.months) : null;
    return from ? points.filter((p) => p.date >= from) : points;
  }, [points, range]);

  const option = useMemo(() => {
    if (!tokens) return null;
    const axisLabel = { color: tokens.textMuted, fontFamily: tokens.font, fontSize: 11 };
    const DAY = 86_400_000;
    const span = visible.length > 1 ? Date.parse(visible.at(-1)!.date) - Date.parse(visible[0]!.date) : 0;
    // Short ranges label days; longer ones label months, never the same month twice.
    const short = span <= 92 * DAY;
    return {
      animation: false,
      textStyle: { fontFamily: tokens.font },
      grid: { left: 8, right: 8, top: 12, bottom: 4, containLabel: true },
      xAxis: {
        type: "time",
        axisLine: { lineStyle: { color: tokens.axis } },
        axisTick: { show: false },
        splitLine: { show: false },
        minInterval: short ? DAY : 28 * DAY,
        axisLabel: {
          ...axisLabel,
          hideOverlap: true,
          formatter: (v: number) => (short ? formatDayMonth(v) : formatMonth(v)),
        },
      },
      yAxis: {
        type: "value",
        scale: true,
        splitNumber: 4,
        axisLine: { show: false },
        splitLine: { lineStyle: { color: tokens.grid } },
        axisLabel: { ...axisLabel, formatter: (v: number) => formatCompact(v) },
      },
      tooltip: {
        trigger: "axis",
        backgroundColor: tokens.surface,
        borderColor: tokens.border,
        textStyle: { color: tokens.text, fontFamily: tokens.font, fontSize: 12 },
        axisPointer: { type: "line", lineStyle: { color: tokens.crosshair } },
        formatter: (params: { value: [string, number]; data: [string, number, string] }[]) => {
          const p = params[0];
          if (!p) return "";
          // The third element carries the exact decimal string, so the tooltip never shows a float.
          return `${formatDate(p.data[0])}<br/><b style="font-variant-numeric: tabular-nums">${formatTHB(p.data[2])}</b>`;
        },
      },
      series: [
        {
          type: "line",
          name: "มูลค่าพอร์ต",
          showSymbol: visible.length < 3,
          symbolSize: 6,
          lineStyle: { width: 2, color: tokens.series },
          itemStyle: { color: tokens.series },
          areaStyle: { color: tokens.series, opacity: 0.08 },
          // Chart geometry needs numbers; the exact value rides along for the tooltip.
          data: visible.map((p) => [p.date, Number(p.valueThb), p.valueThb]),
        },
      ],
    };
  }, [tokens, visible]);

  const first = visible[0];
  const last = visible.at(-1);
  const label =
    first && last
      ? `กราฟมูลค่าพอร์ต ${formatDate(first.date)} ถึง ${formatDate(last.date)} ล่าสุด ${formatTHB(last.valueThb)}`
      : "กราฟมูลค่าพอร์ต";

  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        {header}
      <div role="group" aria-label="ช่วงเวลา" className="flex gap-0.5 rounded-lg bg-surface p-0.5">
        {RANGES.map((r) => (
          <button
            key={r.key}
            type="button"
            aria-pressed={range === r.key}
            onClick={() => setRange(r.key)}
            className={cn(
              "h-7 rounded-md px-2.5 type-caption transition-colors duration-(--duration-fast)",
              "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
              range === r.key
                ? "bg-surface-card font-medium text-brand shadow-raised"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {r.label}
          </button>
        ))}
      </div>
      </div>
      <div role="img" aria-label={label} className="min-h-64 flex-1">
        {option ? (
          <ReactEChartsCore
            echarts={echarts}
            option={option}
            notMerge
            opts={{ renderer: "svg" }}
            style={{ height: "100%", width: "100%" }}
          />
        ) : (
          <Skeleton className="h-full w-full" />
        )}
      </div>
    </div>
  );
}
