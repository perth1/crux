"use client";

import Decimal from "decimal.js";
import { useMemo, useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  planRebalance,
  type HoldingValue,
  type RebalanceMode,
  type TargetWeights,
} from "@/lib/allocation/rebalance";
import { ASSET_CLASS_BG, ASSET_CLASS_LABEL, quantityDecimals } from "@/lib/assets/meta";
import { formatNumber, formatPercent, formatQuantity, formatSignedChange, formatTHB } from "@/lib/format";
import { cn } from "@/lib/utils";

const MODES: { key: RebalanceMode; label: string; hint: string }[] = [
  { key: "full", label: "Full rebalance", hint: "Add to and reduce each class to bring it back to target; the total value stays the same." },
  {
    key: "contribution",
    label: "Contribution only",
    hint: "Split new money across the classes below target, in proportion to the shortfall, without reducing any holding.",
  },
];

const TH = "h-row px-2 font-medium whitespace-nowrap first:pl-5 last:pr-5";
const TD = "px-2 py-1.5 whitespace-nowrap first:pl-5 last:pr-5";
const AMOUNT = /^\d{0,12}(\.\d{0,2})?$/;

const signed = (v: string) => formatSignedChange(v, "number").text;

export function RebalanceCalculator({ holdings, targets }: { holdings: HoldingValue[]; targets: TargetWeights }) {
  const [mode, setMode] = useState<RebalanceMode>("full");
  const [amount, setAmount] = useState("");
  const plan = useMemo(
    () => planRebalance(holdings, targets, mode, amount.replaceAll(",", "") || "0"),
    [holdings, targets, mode, amount],
  );

  let increase = new Decimal(0);
  let decrease = new Decimal(0);
  for (const c of plan.classes) {
    const t = new Decimal(c.tradeThb);
    if (t.gt(0)) increase = increase.add(t);
    else decrease = decrease.add(t.abs());
  }
  const hint = MODES.find((m) => m.key === mode)!.hint;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 px-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1.5">
          <div role="group" aria-label="Rebalance method" className="inline-flex w-fit rounded-md bg-surface p-0.5">
            {MODES.map((m) => (
              <button
                key={m.key}
                type="button"
                aria-pressed={mode === m.key}
                onClick={() => setMode(m.key)}
                className={cn(
                  "h-control-sm rounded-sm px-3 type-caption transition-colors duration-(--duration-fast)",
                  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
                  mode === m.key
                    ? "bg-surface-card font-medium text-foreground shadow-card"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
          <p className="type-caption text-muted-foreground">{hint}</p>
        </div>
        {mode === "contribution" && (
          <div className="flex flex-col gap-1.5 sm:w-56">
            <Label htmlFor="contribution">New contribution</Label>
            <div className="relative">
              <Input
                id="contribution"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                value={amount}
                onChange={(e) => {
                  const v = e.target.value.replaceAll(",", "");
                  if (AMOUNT.test(v)) setAmount(v);
                }}
                className="num pr-10 text-right"
                autoFocus
              />
              <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-muted-foreground">
                THB
              </span>
            </div>
          </div>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-px border-y bg-divider sm:grid-cols-4">
        <Stat label="Value after rebalance" value={formatTHB(plan.totalAfter)} />
        <Stat label="Total increases" value={formatTHB(increase.toString())} />
        <Stat label="Total decreases" value={formatTHB(decrease.toString())} />
        <Stat label="Largest deviation after rebalance" value={formatPercent(plan.maxDeviation)} />
      </dl>

      <div className="relative overflow-x-auto [&_tbody:last-child>tr:last-child]:border-b-0">
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <caption className="sr-only">Amount to change in each asset to return to target</caption>
          <thead>
            <tr className="border-b bg-surface text-left type-label text-muted-foreground">
              <th scope="col" className={TH}>
                Asset
              </th>
              <th scope="col" className={cn(TH, "text-right")}>
                Current value (THB)
              </th>
              <th scope="col" className={cn(TH, "text-right")}>
                Change (THB)
              </th>
              <th scope="col" className={cn(TH, "text-right")}>
                Approx. units
              </th>
              <th scope="col" className={cn(TH, "text-right")}>
                Weight after
              </th>
            </tr>
          </thead>
          {plan.classes.map((c) => (
            <tbody key={c.assetClass}>
              <tr className="border-b border-divider bg-surface/60">
                <th scope="rowgroup" className={cn(TD, "text-left font-medium")}>
                  <span className="flex items-center gap-2">
                    <span className={cn("size-2.5 shrink-0 rounded-[3px]", ASSET_CLASS_BG[c.assetClass])} aria-hidden />
                    {ASSET_CLASS_LABEL[c.assetClass]}
                    <span className="font-normal text-muted-foreground">
                      Target <span className="num">{formatPercent(c.target)}</span>
                    </span>
                  </span>
                </th>
                <td className={cn(TD, "num text-right font-medium")}>{formatNumber(c.valueThb)}</td>
                <td className={cn(TD, "num text-right font-medium")}>{signed(c.tradeThb)}</td>
                <td className={cn(TD, "text-right type-caption text-muted-foreground")}>
                  {c.unheld && "No holdings in this class yet"}
                </td>
                <td className={cn(TD, "num text-right font-medium")}>{formatPercent(c.afterWeight)}</td>
              </tr>
              {c.assets.map((a) => (
                  <tr key={a.assetId} className="border-b border-divider">
                    <th scope="row" className={cn(TD, "pl-9! text-left font-normal")}>
                      <span className="font-medium">{a.displaySymbol}</span>
                      {!a.isCash && (
                        <span className="block max-w-56 truncate type-caption text-muted-foreground">{a.name}</span>
                      )}
                    </th>
                    <td className={cn(TD, "num text-right")}>{formatNumber(a.valueThb)}</td>
                    <td className={cn(TD, "num text-right")}>{signed(a.tradeThb)}</td>
                    <td className={cn(TD, "num text-right text-muted-foreground")}>
                      {a.units === null || new Decimal(a.tradeThb).isZero()
                        ? "—"
                        : `≈ ${signedQuantity(a.units, quantityDecimals(a.catalogClass))}`}
                    </td>
                    <td className={TD} />
                  </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
}

function signedQuantity(units: string, decimals: number) {
  const d = new Decimal(units);
  const text = formatQuantity(d.abs().toString(), decimals);
  return d.isNeg() ? `−${text}` : `+${text}`;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 bg-surface-card px-5 py-3">
      <dt className="type-caption text-muted-foreground">{label}</dt>
      <dd className="num font-medium">{value}</dd>
    </div>
  );
}
