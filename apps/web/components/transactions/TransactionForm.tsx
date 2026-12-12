"use client";

import Decimal from "decimal.js";
import { startTransition, useActionState, useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { CURRENCY_LABEL, type Currency } from "@/lib/assets/meta";
import { formatQuantity } from "@/lib/format";
import { GOLD_UNIT_LABEL, type GoldUnit } from "@/lib/portfolio/gold";
import type { TxnType } from "@/lib/portfolio/holdings";
import { saveTransaction } from "@/lib/transactions/actions";
import {
  bangkokToday,
  isCashType,
  NOTE_MAX,
  parseDecimal,
  TXN_TYPE_LABEL,
  TXN_TYPES,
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

/** buy / sell total in the asset's currency, for the line under the price. */
function tradeTotal(type: TxnType, quantity: string, price: string, fee: string): string | null {
  const q = parseDecimal(quantity);
  const p = parseDecimal(price);
  const f = parseDecimal(fee) ?? "0";
  if (!q || !p || f === undefined) return null;
  const gross = new Decimal(q).mul(p);
  return (type === "sell" ? gross.sub(f) : gross.add(f)).toString();
}

export function TransactionForm({
  portfolioId,
  transaction,
  onDone,
}: {
  portfolioId: string;
  transaction?: EditableTransaction;
  onDone: () => void;
}) {
  const [state, action, pending] = useActionState(saveTransaction, IDLE);
  const base = transaction?.values;
  const values = state.values ?? base;
  const errors = state.fieldErrors ?? {};
  const uid = useId();
  const fid = (name: TransactionField | "unit") => `${uid}-${name}`;
  const eid = (name: TransactionField) => `${uid}-${name}-error`;
  const err = (name: TransactionField) =>
    errors[name] ? { "aria-invalid": true as const, "aria-describedby": eid(name) } : {};

  const [type, setType] = useState<TxnType>((values?.type as TxnType) || "buy");
  const [asset, setAsset] = useState<PickedAsset | null>(transaction?.asset ?? parseLabel(values?.assetLabel));
  const [currency, setCurrency] = useState<Currency>((values?.currency as Currency) || "THB");
  const [unit, setUnit] = useState<GoldUnit>((values?.unit as GoldUnit) || "baht");
  const [trade, setTrade] = useState({
    quantity: values?.quantity ?? "",
    price: values?.price ?? "",
    fee: values?.fee ?? "",
  });

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      onDone();
    }
  }, [state, onDone]);

  const cashType = isCashType(type);
  const priceCurrency: Currency | null = cashType ? currency : (asset?.currency ?? null);
  const isGold = !cashType && asset?.assetClass === "gold";
  const unitLabel = isGold ? GOLD_UNIT_LABEL[unit] : cashType ? null : "หน่วย";
  const total = type === "buy" || type === "sell" ? tradeTotal(type, trade.quantity, trade.price, trade.fee) : null;

  return (
    <form
      // Submitted through a transition rather than `action=`: React resets a form after its action
      // runs, which would wipe what was typed and desync the controlled selects on an error.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      <DialogHeader className="border-b px-5 py-4 pr-12 text-left">
        <DialogTitle>{transaction ? "แก้ไขรายการ" : "เพิ่มรายการ"}</DialogTitle>
        <DialogDescription className="type-caption">
          ซื้อขาย เงินปันผล และเงินสด รายการซื้อขายจะปรับยอดเงินสดในสกุลเงินของสินทรัพย์ให้อัตโนมัติ
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
        <input type="hidden" name="portfolioId" value={portfolioId} />
        {transaction && <input type="hidden" name="id" value={transaction.id} />}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={fid("type")}>ประเภทรายการ</Label>
          <NativeSelect
            id={fid("type")}
            name="type"
            value={type}
            onChange={(e) => setType(e.target.value as TxnType)}
          >
            {TXN_TYPES.map((t) => (
              <option key={t} value={t}>
                {TXN_TYPE_LABEL[t]}
              </option>
            ))}
          </NativeSelect>
        </div>

        {cashType ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={fid("currency")}>สกุลเงิน</Label>
            <NativeSelect
              id={fid("currency")}
              name="currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Currency)}
              {...err("currency")}
            >
              <option value="THB">เงินบาท (THB)</option>
              <option value="USD">ดอลลาร์สหรัฐ (USD)</option>
            </NativeSelect>
            <FieldError id={eid("currency")} message={errors.currency} />
            {currency === "USD" && (
              <p className="type-caption text-muted-foreground">
                แลกเงินบาทเป็นดอลลาร์: บันทึกถอนเงินบาท แล้วฝากเงินดอลลาร์ด้วยจำนวนที่ได้รับจริง
              </p>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={fid("asset")}>สินทรัพย์</Label>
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
          <Label htmlFor={fid("date")}>วันที่ทำรายการ</Label>
          <Input
            id={fid("date")}
            name="date"
            type="date"
            required
            min="1990-01-01"
            max={bangkokToday()}
            defaultValue={values?.date || bangkokToday()}
            className="num"
            {...err("date")}
          />
          <FieldError id={eid("date")} message={errors.date} />
        </div>

        {(type === "buy" || type === "sell") && (
          <>
            {isGold && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={fid("unit")}>หน่วยทองคำ</Label>
                <NativeSelect id={fid("unit")} name="unit" value={unit} onChange={(e) => setUnit(e.target.value as GoldUnit)}>
                  <option value="baht">บาททองคำ (ทองคำแท่ง 96.5%)</option>
                  <option value="oz">ทรอยออนซ์</option>
                </NativeSelect>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={fid("quantity")}>
                  จำนวน{unitLabel && <span className="font-normal text-muted-foreground"> ({unitLabel})</span>}
                </Label>
                <Input
                  id={fid("quantity")}
                  name="quantity"
                  inputMode="decimal"
                  autoComplete="off"
                  className="num text-right"
                  value={trade.quantity}
                  onChange={(e) => setTrade((t) => ({ ...t, quantity: e.target.value }))}
                  {...err("quantity")}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={fid("price")}>
                  ราคาต่อ{isGold ? GOLD_UNIT_LABEL[unit] : "หน่วย"}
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
                  onChange={(e) => setTrade((t) => ({ ...t, price: e.target.value }))}
                  {...err("price")}
                />
              </div>
            </div>
            <FieldError id={eid("quantity")} message={errors.quantity} />
            <FieldError id={eid("price")} message={errors.price} />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={fid("fee")}>
                ค่าธรรมเนียมรวมภาษี
                {priceCurrency && (
                  <span className="font-normal text-muted-foreground"> ({CURRENCY_LABEL[priceCurrency]}, ไม่บังคับ)</span>
                )}
              </Label>
              <Input
                id={fid("fee")}
                name="fee"
                inputMode="decimal"
                autoComplete="off"
                className="num text-right"
                value={trade.fee}
                onChange={(e) => setTrade((t) => ({ ...t, fee: e.target.value }))}
                {...err("fee")}
              />
              <FieldError id={eid("fee")} message={errors.fee} />
            </div>
            {total && priceCurrency && (
              <p className="flex justify-between border-t pt-3 text-sm">
                <span className="text-muted-foreground">{type === "buy" ? "จ่ายรวม" : "ได้รับสุทธิ"}</span>
                <span className="num font-medium">
                  {formatQuantity(total, 2)} {CURRENCY_LABEL[priceCurrency]}
                </span>
              </p>
            )}
          </>
        )}

        {(type === "dividend" || cashType) && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={fid("amount")}>
              {type === "dividend" ? "เงินปันผลที่ได้รับหลังหักภาษี" : "จำนวนเงิน"}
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
              defaultValue={values?.amount}
              {...err("amount")}
            />
            <FieldError id={eid("amount")} message={errors.amount} />
          </div>
        )}

        {priceCurrency === "USD" && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={fid("fx")}>
              อัตราแลกเปลี่ยน <span className="font-normal text-muted-foreground">(บาทต่อ 1 ดอลลาร์, ไม่บังคับ)</span>
            </Label>
            <Input
              id={fid("fx")}
              name="fx"
              inputMode="decimal"
              autoComplete="off"
              placeholder="เว้นว่างเพื่อใช้อัตราของวันที่ทำรายการ"
              className="num"
              defaultValue={values?.fx}
              {...err("fx")}
            />
            <FieldError id={eid("fx")} message={errors.fx} />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={fid("note")}>
            บันทึก <span className="font-normal text-muted-foreground">(ไม่บังคับ)</span>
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

      <DialogFooter className="flex-row justify-end gap-2 border-t px-5 py-3">
        <DialogClose asChild>
          <Button type="button" variant="outline">
            ยกเลิก
          </Button>
        </DialogClose>
        <Button type="submit" disabled={pending}>
          {pending ? "กำลังบันทึก…" : transaction ? "บันทึกการแก้ไข" : "บันทึกรายการ"}
        </Button>
      </DialogFooter>
    </form>
  );
}
