import Decimal from "decimal.js";

import { Badge } from "@/components/ui/badge";
import { ASSET_CLASS_BG, CURRENCY_LABEL, priceDecimals, quantityDecimals } from "@/lib/assets/meta";
import { formatDate, formatNumber, formatQuantity, formatSignedChange } from "@/lib/format";
import type { TransactionRow } from "@/lib/transactions/data";
import { isCashType, TXN_TYPE_LABEL, TXN_TYPES } from "@/lib/transactions/schema";
import { cashEffect, displayAmounts, splitUnits, toEditable } from "@/lib/transactions/view";
import { cn } from "@/lib/utils";

import { TransactionRowActions } from "./TransactionRowActions";

const TH = "h-row px-2 font-medium first:pl-5 last:pr-5";
const TD = "h-row px-2 first:pl-5 last:pr-5";

/** Withholding tax of an automatic dividend: gross (shares × per share) minus the cash received. */
const taxOf = (t: TransactionRow) =>
  new Decimal(t.quantity).mul(t.price).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).sub(t.amount);

/** Ledger of every transaction, newest first. Gold quantities and prices are shown in baht-weight. */
export function TransactionTable({ portfolioId, rows }: { portfolioId: string; rows: TransactionRow[] }) {
  return (
    // relative: the sr-only text inside is absolutely positioned; without a positioned ancestor
    // here it escapes the scroller and widens the whole page on phones.
    <div className="relative overflow-x-auto rounded-xl border bg-surface-card shadow-card [&_tbody>tr:last-child]:border-b-0">
      <table className="w-full min-w-[760px] border-collapse text-sm">
        <caption className="sr-only">Trades, dividends and cash, newest first</caption>
        <thead>
          <tr className="border-b bg-surface text-left type-label text-muted-foreground">
            <th scope="col" className={TH}>
              Date
            </th>
            <th scope="col" className={TH}>
              Type
            </th>
            <th scope="col" className={TH}>
              Asset
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              Quantity
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              Price
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              Fee
            </th>
            <th scope="col" className={cn(TH, "text-right")}>
              Cash change
            </th>
            <th scope="col" className={cn(TH, "w-10")}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => {
            const cash = isCashType(t.type);
            const dividend = t.type === "dividend";
            // Automatic dividends show shares held and the gross dividend per share.
            const perShare = dividend && t.isAuto;
            const blank = cash || (dividend && !perShare);
            const editable = !t.isAuto && (TXN_TYPES as readonly string[]).includes(t.type);
            const shown = displayAmounts(t);
            const units = splitUnits(t);
            const effect = formatSignedChange(cashEffect(t).toString());
            const currency = CURRENCY_LABEL[t.asset.currency];
            const unit = t.asset.assetClass === "gold" ? " baht-weight" : "";
            const summary = `${TXN_TYPE_LABEL[t.type]} ${cash ? t.asset.currency : t.asset.displaySymbol} ${formatDate(t.tradedAt)}`;
            return (
              <tr key={t.id} className="border-b border-divider align-middle hover:bg-surface-hover">
                <td className={cn(TD, "num whitespace-nowrap")}>{formatDate(t.tradedAt)}</td>
                <td className={cn(TD, "whitespace-nowrap")}>
                  <span className="flex items-center gap-1.5">
                    {TXN_TYPE_LABEL[t.type]}
                    {t.isAuto && (
                      <Badge variant="info" title="Recorded by the system from the ex-dividend date">
                        Auto
                      </Badge>
                    )}
                  </span>
                </td>
                <td className={cn(TD, "max-w-64")}>
                  <span className="flex min-w-0 items-center gap-2">
                    <span className={cn("size-2 shrink-0 rounded-[2px]", ASSET_CLASS_BG[t.asset.assetClass])} aria-hidden />
                    <span className="shrink-0 font-medium">{cash ? `Cash ${t.asset.currency}` : t.asset.displaySymbol}</span>
                    {perShare ? (
                      <span className="truncate text-muted-foreground">
                        Withholding tax <span className="num">{formatNumber(taxOf(t).toString())}</span> {currency}
                      </span>
                    ) : (
                      (units || t.note) && (
                        <span className="truncate text-muted-foreground">
                          {units && (
                            <span title="The stock split after this trade: holdings count in today's shares; the money paid or received is unchanged">
                              <span className="num">{formatQuantity(units, quantityDecimals(t.asset.assetClass))}</span> shares after split
                            </span>
                          )}
                          {units && t.note && " · "}
                          {t.note}
                        </span>
                      )
                    )}
                  </span>
                </td>
                <td className={cn(TD, "num text-right whitespace-nowrap")}>
                  {blank ? "" : `${formatQuantity(shown.quantity, quantityDecimals(t.asset.assetClass))}${unit}`}
                </td>
                <td className={cn(TD, "num text-right whitespace-nowrap")}>
                  {blank ? "" : formatQuantity(shown.price, perShare ? 4 : priceDecimals(t.asset.assetClass))}
                </td>
                <td className={cn(TD, "num text-right whitespace-nowrap text-muted-foreground")}>
                  {Number(t.fee) === 0 ? "" : formatQuantity(t.fee, 2)}
                </td>
                <td className={cn(TD, "num text-right whitespace-nowrap")}>
                  {effect.text} <span className="text-muted-foreground">{currency}</span>
                </td>
                <td className={cn(TD, "text-right")}>
                  {!t.isAuto && (
                    <TransactionRowActions
                      portfolioId={portfolioId}
                      transaction={toEditable(t)}
                      summary={summary}
                      canEdit={editable}
                    />
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
