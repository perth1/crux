"use client";

import Decimal from "decimal.js";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useMemo, useState } from "react";

import { SignedChange } from "@/components/common/SignedChange";
import { ClassMenu } from "@/components/holdings/ClassMenu";
import { Badge } from "@/components/ui/badge";
import {
  ASSET_CLASS_BG,
  ASSET_CLASS_LABEL,
  ASSET_CLASS_ORDER,
  CURRENCY_LABEL,
  priceDecimals,
  quantityDecimals,
  type AssetClass,
} from "@/lib/assets/meta";
import { formatDate, formatNumber, formatPercent, formatQuantity } from "@/lib/format";
import { ozToBahtGold, perOzToPerBahtGold } from "@/lib/portfolio/gold";
import { STALE_PRICE_DAYS, type HoldingView } from "@/lib/portfolio/summary";
import { cn } from "@/lib/utils";

type SortKey = "symbol" | "value" | "weight" | "pnl" | "pnlPct";
type Sort = { key: SortKey; dir: "asc" | "desc" };

const num = (v: string | null) => (v === null ? null : new Decimal(v));

function compare(a: HoldingView, b: HoldingView, key: SortKey): number {
  if (key === "symbol") return a.displaySymbol.localeCompare(b.displaySymbol);
  const pick = (h: HoldingView) =>
    key === "value" || key === "weight" ? num(h.valueThb) : key === "pnl" ? num(h.unrealizedThb) : num(h.unrealizedPct);
  const x = pick(a);
  const y = pick(b);
  if (x === null && y === null) return 0;
  if (x === null) return -1; // nulls sort below everything when descending
  if (y === null) return 1;
  return x.cmp(y);
}

const TH = "h-row px-2 font-medium whitespace-nowrap first:pl-5 last:pr-5";
const TD = "px-2 py-1.5 whitespace-nowrap first:pl-5 last:pr-5";

function SortHeader({
  label,
  k,
  sort,
  onSort,
  align = "right",
}: {
  label: string;
  k: SortKey;
  sort: Sort;
  onSort: (k: SortKey) => void;
  align?: "left" | "right";
}) {
  const active = sort.key === k;
  const Icon = sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
      className={cn(TH, align === "right" ? "text-right" : "text-left")}
    >
      <button
        type="button"
        onClick={() => onSort(k)}
        className={cn(
          "inline-flex items-center gap-1 rounded-sm hover:text-foreground",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          active && "text-foreground",
        )}
      >
        {label}
        <Icon className={cn("size-3", !active && "invisible")} aria-hidden />
      </button>
    </th>
  );
}

export function HoldingsTable({ holdings }: { holdings: HoldingView[] }) {
  const [sort, setSort] = useState<Sort>({ key: "value", dir: "desc" });
  const [filter, setFilter] = useState<AssetClass | "all">("all");

  const classes = ASSET_CLASS_ORDER.filter((c) => holdings.some((h) => h.allocationClass === c));
  const rows = useMemo(() => {
    const shown = filter === "all" ? holdings : holdings.filter((h) => h.allocationClass === filter);
    return [...shown].sort((a, b) => (sort.dir === "asc" ? 1 : -1) * compare(a, b, sort.key));
  }, [holdings, filter, sort]);

  const onSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "symbol" ? "asc" : "desc" }));

  return (
    <div className="flex flex-col gap-3">
      <div role="group" aria-label="Filter by asset class" className="flex flex-wrap gap-1">
        {(["all", ...classes] as const).map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={filter === c}
            onClick={() => setFilter(c)}
            className={cn(
              "inline-flex h-control-sm items-center gap-1.5 rounded-sm border px-2.5 type-caption transition-colors duration-(--duration-fast)",
              "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
              filter === c
                ? "border-transparent bg-surface-selected font-medium text-foreground"
                : "text-muted-foreground hover:bg-surface-hover hover:text-foreground",
            )}
          >
            {c !== "all" && <span className={cn("size-2 rounded-[2px]", ASSET_CLASS_BG[c])} aria-hidden />}
            {c === "all" ? "All" : ASSET_CLASS_LABEL[c]}
          </button>
        ))}
      </div>

      {/* relative: the sr-only text inside is absolutely positioned; without a positioned
          ancestor here it escapes the scroller and widens the whole page on phones. */}
      <div className="relative overflow-x-auto rounded-xl border bg-surface-card shadow-card [&_tbody>tr:last-child]:border-b-0">
        <table className="w-full min-w-[1100px] border-collapse text-sm">
          <caption className="sr-only">Holdings, valued in THB at the latest close</caption>
          <thead>
            <tr className="border-b bg-surface text-left type-label text-muted-foreground">
              <SortHeader label="Asset" k="symbol" sort={sort} onSort={onSort} align="left" />
              <th scope="col" className={TH}>
                Counts as
              </th>
              <th scope="col" className={cn(TH, "text-right")}>
                Quantity
              </th>
              <th scope="col" className={cn(TH, "text-right")}>
                Average cost
              </th>
              <th scope="col" className={cn(TH, "text-right")}>
                Latest price
              </th>
              <SortHeader label="Value (THB)" k="value" sort={sort} onSort={onSort} />
              <SortHeader label="Weight" k="weight" sort={sort} onSort={onSort} />
              <SortHeader label="P/L (THB)" k="pnl" sort={sort} onSort={onSort} />
              <SortHeader label="%" k="pnlPct" sort={sort} onSort={onSort} />
              <th scope="col" className={cn(TH, "text-right")}>
                Price date
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((h) => (
              <HoldingRow key={h.assetId} h={h} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function HoldingRow({ h }: { h: HoldingView }) {
  const cash = h.assetClass === "cash";
  const gold = h.assetClass === "gold";
  const stale = h.priceAgeDays !== null && h.priceAgeDays > STALE_PRICE_DAYS;
  const ccy = CURRENCY_LABEL[h.currency];
  const qd = quantityDecimals(h.assetClass);
  const pd = priceDecimals(h.assetClass);

  return (
    <tr className="border-b border-divider align-top hover:bg-surface-hover">
      <th scope="row" className={cn(TD, "text-left font-normal")}>
        <span className="flex items-center gap-2">
          <span className={cn("size-2 shrink-0 rounded-[2px]", ASSET_CLASS_BG[h.allocationClass])} aria-hidden />
          <span className="font-medium">{cash ? `Cash ${h.currency}` : h.displaySymbol}</span>
        </span>
        {!cash && <span className="block max-w-56 truncate pl-4 type-caption text-muted-foreground">{h.name}</span>}
      </th>
      <td className={TD}>
        {cash ? (
          <span className="type-caption text-muted-foreground">{ASSET_CLASS_LABEL.cash}</span>
        ) : (
          <ClassMenu
            assetId={h.assetId}
            symbol={h.displaySymbol}
            catalogClass={h.assetClass}
            allocationClass={h.allocationClass}
          />
        )}
      </td>
      <td className={cn(TD, "num text-right")}>
        {cash ? (
          <>
            {formatNumber(h.quantity)} <span className="text-muted-foreground">{ccy}</span>
          </>
        ) : gold ? (
          <>
            {formatQuantity(ozToBahtGold(h.quantity).toDecimalPlaces(4).toString(), 4)} baht-weight
            <span className="block type-caption text-muted-foreground">{formatQuantity(h.quantity, 4)} oz</span>
          </>
        ) : (
          formatQuantity(h.quantity, qd)
        )}
      </td>
      <td className={cn(TD, "num text-right")}>
        {h.averageCost === null
          ? ""
          : gold
            ? formatNumber(perOzToPerBahtGold(h.averageCost).toString())
            : formatQuantity(h.averageCost, pd)}
      </td>
      <td className={cn(TD, "num text-right")}>
        {cash || h.price === null ? (
          ""
        ) : gold ? (
          <>
            {formatNumber(perOzToPerBahtGold(h.price).toString())}
            <span className="block type-caption text-muted-foreground">per baht-weight, estimated</span>
          </>
        ) : (
          <>
            {formatQuantity(h.price, pd)}
            {h.currency !== "THB" && <span className="block type-caption text-muted-foreground">{ccy}</span>}
          </>
        )}
      </td>
      <td className={cn(TD, "num text-right font-medium")}>{h.valueThb === null ? "No price" : formatNumber(h.valueThb)}</td>
      <td className={cn(TD, "num text-right")}>{h.weight === null ? "" : formatPercent(h.weight)}</td>
      <td className={cn(TD, "text-right")}>{h.unrealizedThb !== null && <SignedChange value={h.unrealizedThb} kind="number" />}</td>
      <td className={cn(TD, "text-right")}>{h.unrealizedPct !== null && <SignedChange value={h.unrealizedPct} kind="percent" />}</td>
      <td className={cn(TD, "text-right whitespace-nowrap")}>
        {!cash && h.priceDate && <span className="num text-muted-foreground">{formatDate(h.priceDate)}</span>}
        {h.priceIsTrade ? (
          <Badge variant="info" className="mt-0.5 flex ml-auto">
            Trade price
          </Badge>
        ) : (
          stale && (
            <Badge variant="warning" className="mt-0.5 flex ml-auto">
              {h.priceAgeDays} {h.priceAgeDays === 1 ? "day" : "days"} old
            </Badge>
          )
        )}
      </td>
    </tr>
  );
}
