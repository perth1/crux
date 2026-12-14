"use client";

import Decimal from "decimal.js";
import { ArrowDownToLine, ArrowUpFromLine, ChevronDown, ChevronUp, CircleMinus, CirclePlus, LoaderCircle } from "lucide-react";
import { startTransition, useActionState, useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { CURRENCY_LABEL, type Currency } from "@/lib/assets/meta";
import { cn } from "@/lib/utils";
import { formatDate, formatNumber, formatQuantity } from "@/lib/format";
import { GOLD_UNIT_LABEL, type GoldUnit } from "@/lib/portfolio/gold";
import { saveTransaction } from "@/lib/transactions/actions";
import { enterToNextField } from "@/lib/forms/enter-to-next";
import { useHoldRepeat } from "@/lib/forms/use-hold-repeat";
import { initialTrade, withPrice, withQuantity, withValue } from "@/lib/transactions/linked";
import {
  bangkokToday,
  isCashType,
  NOTE_MAX,
  parseDecimal,
  TXN_TYPE_HINT,
  TXN_TYPE_LABEL,
  TXN_TYPES,
  type FormTxnType,
  type TransactionField,
  type TransactionFormState,
  type TransactionFormValues,
} from "@/lib/transactions/schema";

import { AssetPicker, type PickedAsset } from "./AssetPicker";

const IDLE: TransactionFormState = { status: "idle" };

export interface EditableTransaction {
  id: string;
  values: TransactionFormValues;
  asset: PickedAsset | null;
}

function parseLabel(raw: string | undefined): PickedAsset | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PickedAsset;
  } catch {
    return null;
  }
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="type-caption text-danger">
      {message}
    </p>
  );
}

/** buy / sell cash in the asset's currency: value plus fee (buy) or minus fee (sell). */
function tradeTotal(type: FormTxnType, value: string, fee: string): string | null {
  const v = parseDecimal(value);
  const f = parseDecimal(fee) ?? "0";
  if (!v || f === undefined) return null;
  return (type === "sell" ? new Decimal(v).sub(f) : new Decimal(v).add(f)).toString();
}

const FX_STEP = new Decimal("0.01");
/** Shift+Arrow in the FX field. */
const FX_BIG_STEP = new Decimal("0.10");

const TYPE_ICON: Record<FormTxnType, typeof CirclePlus> = {
  buy: CirclePlus,
  sell: CircleMinus,
  deposit: ArrowDownToLine,
  withdraw: ArrowUpFromLine,
};

const isFormType = (t: string | undefined): t is FormTxnType => (TXN_TYPES as readonly string[]).includes(t ?? "");

type CashOn = Record<Currency, string>;

function CashLine({ available, short, currency }: { available: string | null; short: Decimal; currency: Currency }) {
  if (available === null) return null;
  const unit = CURRENCY_LABEL[currency];
  return (
    <p className="flex flex-wrap justify-between gap-x-3 type-caption" aria-live="polite">
      <span className="text-muted-foreground">
        {unit} cash on the trade date <span className="num">{formatNumber(available)}</span> {unit}
      </span>
      {short.gt(0) && (
        <span className="text-danger">
          Short by <span className="num">{formatNumber(short.toString())}</span> {unit}. Record a deposit first.
        </span>
      )}
    </p>
  );
}

export function TransactionForm({
  portfolioId,
  transaction,
  onDone,
  onPendingChange,
}: {
  portfolioId: string;
  transaction?: EditableTransaction;
  onDone: () => void;
  /** Lets the dialog refuse to close while a save is running. */
  onPendingChange?: (pending: boolean) => void;
}) {
  const [state, action, pending] = useActionState(saveTransaction, IDLE);
  const base = transaction?.values;
  const values = state.values ?? base;
  const errors = state.fieldErrors ?? {};
  const uid = useId();
  const fid = (name: TransactionField | "unit" | "value") => `${uid}-${name}`;
  const eid = (name: TransactionField) => `${uid}-${name}-error`;
  const err = (name: TransactionField) =>
    errors[name] ? { "aria-invalid": true as const, "aria-describedby": eid(name) } : {};

  const [type, setType] = useState<FormTxnType>(isFormType(values?.type) ? values.type : "buy");
  const [asset, setAsset] = useState<PickedAsset | null>(transaction?.asset ?? parseLabel(values?.assetLabel));
  const [currency, setCurrency] = useState<Currency>((values?.currency as Currency) || "THB");
  const [unit, setUnit] = useState<GoldUnit>((values?.unit as GoldUnit) || "baht");
  const [trade, setTrade] = useState(() => initialTrade(values?.quantity ?? "", values?.price ?? ""));
  const [fee, setFee] = useState(values?.fee ?? "");
  const [amount, setAmount] = useState(values?.amount ?? "");
  const [date, setDate] = useState(values?.date || bangkokToday());
  /** FX follows the trade date until the user types or steps it. */
  const [fx, setFx] = useState(values?.fx ?? "");
  const [fxAuto, setFxAuto] = useState(!values?.fx);
  const [fxAsOf, setFxAsOf] = useState<string | null>(null);
  const [fxLoading, setFxLoading] = useState(false);

  useEffect(() => onPendingChange?.(pending), [pending, onPendingChange]);

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      if (state.warning) toast.warning(state.warning, { duration: 10_000 });
      onDone();
    }
  }, [state, onDone]);

  const cashType = isCashType(type);
  const priceCurrency: Currency | null = cashType ? currency : (asset?.currency ?? null);
  const isGold = !cashType && asset?.assetClass === "gold";
  const unitLabel = isGold ? GOLD_UNIT_LABEL[unit] : cashType ? null : "units";
  const total = type === "buy" || type === "sell" ? tradeTotal(type, trade.value, fee) : null;
  const needsFx = priceCurrency === "USD";

  useEffect(() => {
    if (!needsFx || !fxAuto) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setFxLoading(true);
      try {
        const res = await fetch(`/api/fx?date=${date}`, { signal: controller.signal });
        const body = (await res.json()) as { rate: string | null; date: string | null };
        if (body.rate) {
          setFx(new Decimal(body.rate).toDecimalPlaces(4).toFixed());
          setFxAsOf(body.date);
        } else {
          setFx("");
          setFxAsOf(null);
        }
      } catch {
        // leave the field for the user; the server falls back to the stored rate anyway
      } finally {
        if (!controller.signal.aborted) setFxLoading(false);
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [needsFx, fxAuto, date]);

  // Functional update: a held stepper calls this from a timer, after many renders.
  const stepFx = (direction: 1 | -1, size = FX_STEP) => {
    setFx((prev) => {
      const current = new Decimal(parseDecimal(prev) || "0");
      const next = Decimal.max(FX_STEP, current.add(size.mul(direction)));
      return next.toFixed(Math.max(2, current.decimalPlaces()));
    });
    setFxAuto(false);
    setFxLoading(false);
  };
  const totalThb =
    total && needsFx && parseDecimal(fx) ? new Decimal(total).mul(parseDecimal(fx)!).toString() : null;
  const addingNewAsset = !cashType && asset !== null && asset.assetId === null;

  // Cash available at the end of the trade date, for buys and withdrawals (the server enforces it).
  const spends = type === "buy" || type === "withdraw";
  const [cash, setCash] = useState<CashOn | null>(null);
  const editingId = transaction?.id;
  useEffect(() => {
    if (!spends) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ portfolioId, date, ...(editingId ? { exclude: editingId } : {}) });
    fetch(`/api/cash?${query}`, { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<CashOn>) : null))
      .then((body) => setCash(body))
      .catch(() => {});
    return () => controller.abort();
  }, [spends, portfolioId, date, editingId]);

  const needed = type === "buy" ? total : type === "withdraw" ? (parseDecimal(amount) ?? null) : null;
  const available = spends && cash && priceCurrency ? cash[priceCurrency] : null;
  const short =
    available !== null && needed ? Decimal.max(0, new Decimal(needed).sub(available)) : new Decimal(0);

  return (
    <form
      // Submitted through a transition rather than `action=`: React resets a form after its action
      // runs, which would wipe what was typed and desync the controlled selects on an error.
      onKeyDown={enterToNextField}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
      aria-busy={pending}
      className="relative flex min-h-0 flex-1 flex-col"
    >
      <DialogHeader className="border-b px-5 py-3 pr-12 text-left">
        <DialogTitle>{transaction ? "Edit transaction" : "Add transaction"}</DialogTitle>
        <DialogDescription className="type-caption">
          Trades use the portfolio’s cash. Dividends are recorded automatically.
        </DialogDescription>
      </DialogHeader>

      {/*
        Only the body scrolls. Scroll padding keeps a field's label in view when focus scrolls it to
        an edge (Shift+Tab, the mobile keyboard); the scroll shadow marks content past an edge.
      */}
      <div
        data-slot="dialog-body"
        className="flex flex-1 scroll-pt-10 scroll-pb-8 flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-4 scroll-shadow-y"
      >
        <input type="hidden" name="portfolioId" value={portfolioId} />
        {transaction && <input type="hidden" name="id" value={transaction.id} />}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={fid("type")}>Type</Label>
          <Select name="type" value={type} onValueChange={(v) => setType(v as FormTxnType)}>
            <SelectTrigger id={fid("type")} {...err("type")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TXN_TYPES.map((t) => {
                const Icon = TYPE_ICON[t];
                return (
                  <SelectItem key={t} value={t} hint={TXN_TYPE_HINT[t]} icon={<Icon aria-hidden />}>
                    {TXN_TYPE_LABEL[t]}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
          <FieldError id={eid("type")} message={errors.type} />
        </div>

        {cashType ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={fid("currency")}>Currency</Label>
            <NativeSelect
              id={fid("currency")}
              name="currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Currency)}
              {...err("currency")}
            >
              <option value="THB">Thai baht (THB)</option>
              <option value="USD">US dollar (USD)</option>
            </NativeSelect>
            <FieldError id={eid("currency")} message={errors.currency} />
            {currency === "USD" && (
              <p className="type-caption text-muted-foreground">
                To convert baht to dollars, record a THB withdrawal, then a USD deposit for the amount actually received.
              </p>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={fid("asset")}>Asset</Label>
            <AssetPicker
              id={fid("asset")}
              value={asset}
              onChange={setAsset}
              invalid={!!errors.asset}
              describedBy={errors.asset ? eid("asset") : undefined}
            />
            <FieldError id={eid("asset")} message={errors.asset} />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={fid("date")}>Trade date</Label>
          <Input
            id={fid("date")}
            name="date"
            type="date"
            required
            min="1990-01-01"
            max={bangkokToday()}
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              if (fxAuto && needsFx) setFxLoading(true);
            }}
            className="num"
            {...err("date")}
          />
          <FieldError id={eid("date")} message={errors.date} />
        </div>

        {(type === "buy" || type === "sell") && (
          <>
            {isGold && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={fid("unit")}>Gold unit</Label>
                <NativeSelect id={fid("unit")} name="unit" value={unit} onChange={(e) => setUnit(e.target.value as GoldUnit)}>
                  <option value="baht">Baht-weight (96.5% gold bar)</option>
                  <option value="oz">Troy ounce</option>
                </NativeSelect>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={fid("value")}>
                  {type === "buy" ? "Amount bought" : "Amount sold"}
                  {priceCurrency && (
                    <span className="font-normal text-muted-foreground"> ({CURRENCY_LABEL[priceCurrency]})</span>
                  )}
                </Label>
                <Input
                  id={fid("value")}
                  inputMode="decimal"
                  autoComplete="off"
                  className="num text-right"
                  value={trade.value}
                  onChange={(e) => setTrade((t) => withValue(t, e.target.value))}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={fid("price")}>
                  Price per {isGold ? GOLD_UNIT_LABEL[unit] : "unit"}
                  {priceCurrency && (
                    <span className="font-normal text-muted-foreground"> ({CURRENCY_LABEL[priceCurrency]})</span>
                  )}
                </Label>
                <Input
                  id={fid("price")}
                  name="price"
                  inputMode="decimal"
                  autoComplete="off"
                  className="num text-right"
                  value={trade.price}
                  onChange={(e) => setTrade((t) => withPrice(t, e.target.value))}
                  {...err("price")}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={fid("quantity")}>
                  Quantity{unitLabel && <span className="font-normal text-muted-foreground"> ({unitLabel})</span>}
                </Label>
                <Input
                  id={fid("quantity")}
                  name="quantity"
                  inputMode="decimal"
                  autoComplete="off"
                  className="num text-right"
                  value={trade.quantity}
                  onChange={(e) => setTrade((t) => withQuantity(t, e.target.value))}
                  {...err("quantity")}
                />
              </div>
            </div>
            <p className="type-caption text-muted-foreground">
              {trade.typed.includes("value") && trade.typed.includes("quantity")
                ? "Price per unit is amount ÷ quantity"
                : "Fill in any 2 of the 3 fields and the third is calculated. With a broker slip, enter the amount and quantity from it, since the price on a slip is usually rounded."}
            </p>
            <FieldError id={eid("price")} message={errors.price} />
            <FieldError id={eid("quantity")} message={errors.quantity} />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={fid("fee")}>
                Fees incl. tax
                {priceCurrency && (
                  <span className="font-normal text-muted-foreground"> ({CURRENCY_LABEL[priceCurrency]}, optional)</span>
                )}
              </Label>
              <Input
                id={fid("fee")}
                name="fee"
                inputMode="decimal"
                autoComplete="off"
                className="num text-right"
                value={fee}
                onChange={(e) => setFee(e.target.value)}
                {...err("fee")}
              />
              <FieldError id={eid("fee")} message={errors.fee} />
            </div>
            {total && priceCurrency && (
              <div className="flex items-baseline justify-between border-t pt-3 text-sm">
                <span className="text-muted-foreground">{type === "buy" ? "Total paid" : "Net proceeds"}</span>
                <span className="text-right">
                  <span className="num font-medium">
                    {formatQuantity(total, 2)} {CURRENCY_LABEL[priceCurrency]}
                  </span>
                  {totalThb && (
                    <span className="block type-caption text-muted-foreground num">
                      About {formatNumber(totalThb)} THB
                    </span>
                  )}
                </span>
              </div>
            )}
            {type === "buy" && priceCurrency && (
              <CashLine available={available} short={short} currency={priceCurrency} />
            )}
          </>
        )}

        {cashType && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={fid("amount")}>
              Amount
              {priceCurrency && (
                <span className="font-normal text-muted-foreground"> ({CURRENCY_LABEL[priceCurrency]})</span>
              )}
            </Label>
            <Input
              id={fid("amount")}
              name="amount"
              inputMode="decimal"
              autoComplete="off"
              className="num text-right"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              {...err("amount")}
            />
            <FieldError id={eid("amount")} message={errors.amount} />
            {type === "withdraw" && <CashLine available={available} short={short} currency={currency} />}
          </div>
        )}

        {needsFx && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={fid("fx")}>
              Exchange rate <span className="font-normal text-muted-foreground">(THB per 1 USD)</span>
            </Label>
            <div className="flex h-control">
              <Input
                id={fid("fx")}
                name="fx"
                inputMode="decimal"
                autoComplete="off"
                className="num h-full rounded-r-none text-right"
                value={fx}
                onChange={(e) => {
                  setFx(e.target.value);
                  setFxAuto(false);
                  setFxLoading(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                    e.preventDefault();
                    stepFx(e.key === "ArrowUp" ? 1 : -1, e.shiftKey ? FX_BIG_STEP : FX_STEP);
                  }
                }}
                {...err("fx")}
              />
              <div className="flex h-full w-8 flex-col">
                <FxStepButton direction={1} onStep={() => stepFx(1)} />
                <FxStepButton direction={-1} onStep={() => stepFx(-1)} />
              </div>
            </div>
            <p className="flex flex-wrap items-center gap-x-2 type-caption text-muted-foreground" aria-live="polite">
              {fxLoading ? (
                "Fetching the rate for the trade date…"
              ) : fxAuto ? (
                fxAsOf ? (
                  <>
                    Closing rate on <span className="num">{formatDate(fxAsOf)}</span> from Yahoo Finance
                  </>
                ) : (
                  "No rate for that day. Please enter it."
                )
              ) : (
                <>
                  {transaction && fx === transaction.values.fx ? "Rate saved with this transaction" : "Entered manually"}
                  <button
                    type="button"
                    className="rounded-sm text-brand hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                    onClick={() => {
                      setFxAuto(true);
                      setFxAsOf(null);
                      setFxLoading(true);
                    }}
                  >
                    Use the trade date’s rate
                  </button>
                </>
              )}
            </p>
            <FieldError id={eid("fx")} message={errors.fx} />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={fid("note")}>
            Note <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Textarea id={fid("note")} name="note" rows={2} maxLength={NOTE_MAX} defaultValue={values?.note} {...err("note")} />
          <FieldError id={eid("note")} message={errors.note} />
        </div>

        {state.status === "error" && state.message && (
          <p role="alert" className="type-caption text-danger">
            {state.message}
          </p>
        )}
      </div>

      {pending && (
        <div
          role="status"
          className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 rounded-lg bg-surface-raised/85 px-8 text-center"
        >
          <LoaderCircle className="size-6 animate-spin text-brand motion-reduce:animate-none" aria-hidden />
          <p className="font-medium">
            {addingNewAsset ? `Adding ${asset.displaySymbol} and loading 10 years of prices…` : "Saving the transaction…"}
          </p>
          {addingNewAsset && <p className="type-caption text-muted-foreground">This takes about 5–20 seconds</p>}
        </div>
      )}

      <DialogFooter className="flex-row justify-end gap-2 border-t px-5 py-3">
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : transaction ? "Save changes" : "Save transaction"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** One half of the FX stepper: steps on press and keeps stepping, faster, while held. */
function FxStepButton({ direction, onStep }: { direction: 1 | -1; onStep: () => void }) {
  const hold = useHoldRepeat(onStep);
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={`${direction === 1 ? "Increase" : "Decrease"} the exchange rate by 0.01 (hold to repeat)`}
      {...hold}
      className={cn(
        "flex h-1/2 touch-none select-none items-center justify-center border border-l-0 border-border bg-background text-muted-foreground transition-colors duration-(--duration-fast) outline-none hover:bg-surface-hover hover:text-foreground focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring active:bg-surface-selected",
        direction === 1 ? "rounded-tr-md" : "rounded-br-md border-t-0",
      )}
    >
      {direction === 1 ? <ChevronUp className="size-3.5" aria-hidden /> : <ChevronDown className="size-3.5" aria-hidden />}
    </button>
  );
}
