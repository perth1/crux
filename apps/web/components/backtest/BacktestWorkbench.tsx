"use client";

import { useState, useTransition, type ReactNode } from "react";

import { SignedChange } from "@/components/common/SignedChange";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { ASSET_CLASS_BG, ASSET_CLASS_LABEL, type AssetClass } from "@/lib/assets/meta";
import { runBacktest } from "@/lib/backtest/actions";
import {
  BacktestParams,
  LOOKBACKS,
  policyLabel,
  WEIGHT_SOURCE_LABEL,
  WEIGHT_SOURCES,
  type BacktestResult,
  type BacktestView,
  type Calendar,
} from "@/lib/backtest/schema";
import { formatDate, formatNumber, formatPercent, formatRatio, formatTHB } from "@/lib/format";
import { CASH_KEY, FREQUENCIES, FREQUENCY_LABEL } from "@/lib/optimize/schema";
import { cn } from "@/lib/utils";

import { EquityCurveChart } from "./EquityCurveChart";

const TH = "h-row px-2 font-medium whitespace-nowrap first:pl-5 last:pr-5";
const TD = "px-2 py-1.5 whitespace-nowrap first:pl-5 last:pr-5";
const MONEY_INPUT = /^\d{0,12}(\.\d{0,2})?$/;
const PERCENT_INPUT = /^\d{0,3}(\.\d{0,2})?$/;
const CALENDAR_OPTIONS: { value: Calendar; label: string }[] = [
  { value: "monthly", label: "ทุกเดือน" },
  { value: "quarterly", label: "ทุกไตรมาส" },
  { value: "yearly", label: "ทุกปี" },
];

interface Props {
  portfolioId: string;
  initial: BacktestResult;
  initialParams: BacktestParams;
  /** Whether the user's class targets can be turned into asset weights. */
  targetsUsable: boolean;
  skipped: { symbol: string; reason: string }[];
}

export function BacktestWorkbench({ portfolioId, initial, initialParams, targetsUsable, skipped }: Props) {
  const [params, setParams] = useState<BacktestParams>(initialParams);
  const [result, setResult] = useState<BacktestResult>(initial);
  const [running, start] = useTransition();
  const [error, setError] = useState<string | null>(initial.status === "error" ? initial.message : null);
  const view = result.status === "success" ? result.view : null;

  const set = <K extends keyof BacktestParams>(key: K, value: BacktestParams[K]) =>
    setParams((p) => ({ ...p, [key]: value }));
  const check = BacktestParams.safeParse(params);
  const fieldError = (path: string) =>
    check.success ? undefined : check.error.issues.find((i) => i.path.join(".") === path)?.message;

  const run = () => {
    if (!check.success) {
      setError(check.error.issues[0]?.message ?? "ตรวจสอบการตั้งค่า");
      return;
    }
    setError(null);
    start(async () => {
      const res = await runBacktest(portfolioId, check.data);
      if (res.status === "error") setError(res.message);
      else setResult(res);
    });
  };

  const toggleCalendar = (c: Calendar, on: boolean) =>
    set("calendars", on ? [...params.calendars, c] : params.calendars.filter((x) => x !== c));

  return (
    <>
      <Card aria-labelledby="bt-settings-title">
        <CardHeader
          titleId="bt-settings-title"
          title="ตั้งค่าการทดสอบ"
          description="ลงทุนตามสัดส่วนที่เลือกตั้งแต่ต้นช่วง แล้วเทียบผลของการปรับพอร์ตกลับสู่สัดส่วนนั้นแต่ละแบบ"
        />
        <form
          className="flex flex-col gap-4 px-5 pb-5"
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field id="bt-source" label="สัดส่วนที่ใช้ทดสอบ">
              <NativeSelect
                id="bt-source"
                value={params.weightSource}
                onChange={(e) => set("weightSource", e.target.value as BacktestParams["weightSource"])}
              >
                {WEIGHT_SOURCES.map((s) => (
                  <option key={s} value={s} disabled={s === "target" && !targetsUsable}>
                    {WEIGHT_SOURCE_LABEL[s]}
                    {s === "target" && !targetsUsable ? " (ยังไม่ได้ตั้ง)" : ""}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="bt-frequency" label="ความถี่ข้อมูล">
              <NativeSelect
                id="bt-frequency"
                value={params.frequency}
                onChange={(e) => set("frequency", e.target.value as BacktestParams["frequency"])}
              >
                {FREQUENCIES.map((f) => (
                  <option key={f} value={f}>
                    {FREQUENCY_LABEL[f]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="bt-lookback" label="ช่วงทดสอบย้อนหลัง">
              <NativeSelect
                id="bt-lookback"
                value={params.lookbackYears}
                onChange={(e) => set("lookbackYears", Number(e.target.value) as BacktestParams["lookbackYears"])}
              >
                {LOOKBACKS.map((y) => (
                  <option key={y} value={y}>
                    {y} ปี
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="bt-capital" label="เงินลงทุนเริ่มต้น (บาท)" error={fieldError("initialCapital")}>
              <Input
                id="bt-capital"
                inputMode="decimal"
                autoComplete="off"
                className="num text-right"
                value={params.initialCapital}
                onChange={(e) => {
                  const v = e.target.value.replaceAll(",", "").trim();
                  if (MONEY_INPUT.test(v)) set("initialCapital", v);
                }}
              />
            </Field>
            <Field id="bt-cost" label="ค่าธรรมเนียมซื้อขาย (% ของมูลค่า)" error={fieldError("costPercent")}>
              <Input
                id="bt-cost"
                inputMode="decimal"
                autoComplete="off"
                className="num text-right"
                value={params.costPercent}
                onChange={(e) => {
                  const v = e.target.value.trim();
                  if (PERCENT_INPUT.test(v)) set("costPercent", v);
                }}
              />
            </Field>
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 type-label">นโยบายที่เปรียบเทียบ</legend>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <Check id="bt-hold" checked={params.buyAndHold} onChange={(v) => set("buyAndHold", v)} label="ซื้อแล้วถือ (ไม่ปรับ)" />
              {CALENDAR_OPTIONS.map((c) => (
                <Check
                  key={c.value}
                  id={`bt-${c.value}`}
                  checked={params.calendars.includes(c.value)}
                  onChange={(v) => toggleCalendar(c.value, v)}
                  label={`ปรับ${c.label}`}
                />
              ))}
              <span className="flex items-center gap-2">
                <Check id="bt-threshold" checked={params.threshold} onChange={(v) => set("threshold", v)} label="ปรับเมื่อเบี่ยงเกิน ±" />
                <Input
                  aria-label="กรอบการเบี่ยง (จุด)"
                  inputMode="decimal"
                  autoComplete="off"
                  className="num h-control-sm w-16 text-right"
                  disabled={!params.threshold}
                  aria-invalid={!!fieldError("band") || undefined}
                  value={params.band}
                  onChange={(e) => {
                    const v = e.target.value.trim();
                    if (PERCENT_INPUT.test(v)) set("band", v);
                  }}
                />
                <span className="type-body">จุด</span>
              </span>
            </div>
            {(fieldError("buyAndHold") || fieldError("band")) && (
              <p className="type-caption text-danger">{fieldError("buyAndHold") ?? fieldError("band")}</p>
            )}
          </fieldset>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={running}>
              {running ? "กำลังทดสอบ…" : "ทดสอบย้อนหลัง"}
            </Button>
            {error && (
              <p role="alert" className="type-body text-danger">
                {error}
              </p>
            )}
          </div>
        </form>
      </Card>

      {view && <Results view={view} />}

      {skipped.length > 0 && (
        <p className="type-caption text-muted-foreground">
          ไม่ได้นำมาคำนวณ: {skipped.map((s) => `${s.symbol} (${s.reason})`).join(", ")}
        </p>
      )}
      <p className="max-w-[80ch] type-caption text-muted-foreground">
        ผลทดสอบย้อนหลังเป็นสถานการณ์จำลองจากราคาในอดีต (แปลงเป็นบาท) ไม่ได้บอกผลตอบแทนในอนาคต ค่าธรรมเนียมคิดจากมูลค่าที่ซื้อขาย
        ของสินทรัพย์ที่ไม่ใช่เงินสด รวมการซื้อครั้งแรก ยังไม่รวมภาษีและปันผลที่ไม่ได้สะท้อนในราคาปรับแล้ว
      </p>
    </>
  );
}

function Results({ view }: { view: BacktestView }) {
  const q = view.quant;
  const symbol = (id: string) => view.assets.find((a) => a.id === id)?.symbol ?? id;
  const hold = q.policies.find((p) => p.kind === "none");
  return (
    <>
      <Card aria-labelledby="bt-result-title">
        <CardHeader
          titleId="bt-result-title"
          title="ผลการทดสอบย้อนหลัง"
          description={
            <>
              ข้อมูล{FREQUENCY_LABEL[q.frequency].split(" ")[0]} <span className="num">{formatDate(q.start)}</span> ถึง{" "}
              <span className="num">{formatDate(q.data_as_of)}</span> (<span className="num">{formatNumber(q.observations, 0)}</span>{" "}
              ช่วง) เริ่มด้วย <span className="num">{formatTHB(q.initial_capital)}</span> ค่าธรรมเนียม{" "}
              <span className="num">{formatPercent(q.cost_bps / 10_000)}</span> ของมูลค่าที่ซื้อขาย
            </>
          }
        />
        <div className="border-t px-5 py-4">
          <EquityCurveChart quant={q} />
        </div>
        <div className="overflow-x-auto border-t pb-2">
          <table className="w-full min-w-[960px] type-body">
            <thead className="border-b bg-surface text-left text-muted-foreground">
              <tr>
                <th scope="col" className={TH}>นโยบาย</th>
                <th scope="col" className={cn(TH, "text-right")}>มูลค่าสุดท้าย</th>
                <th scope="col" className={cn(TH, "text-right")}>ผลตอบแทนรวม</th>
                <th scope="col" className={cn(TH, "text-right")}>CAGR</th>
                <th scope="col" className={cn(TH, "text-right")}>ความผันผวน</th>
                <th scope="col" className={cn(TH, "text-right")}>Sharpe</th>
                <th scope="col" className={cn(TH, "text-right")}>ลดลงสูงสุด</th>
                <th scope="col" className={cn(TH, "text-right")}>ปรับ (ครั้ง)</th>
                <th scope="col" className={cn(TH, "text-right")}>Turnover ต่อปี</th>
                <th scope="col" className={cn(TH, "text-right")}>ค่าธรรมเนียมรวม</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {q.policies.map((p) => (
                <tr key={p.key} className="h-row">
                  <th scope="row" className={cn(TD, "text-left font-medium")}>{policyLabel(p)}</th>
                  <td className={cn(TD, "num text-right")}>{formatTHB(p.final_value)}</td>
                  <td className={cn(TD, "text-right")}>
                    <SignedChange value={p.total_return} kind="percent" />
                  </td>
                  <td className={cn(TD, "num text-right")}>{formatPercent(p.cagr)}</td>
                  <td className={cn(TD, "num text-right")}>{formatPercent(p.volatility)}</td>
                  <td className={cn(TD, "num text-right")}>{formatRatio(p.sharpe)}</td>
                  <td className={cn(TD, "num text-right")}>{formatPercent(p.max_drawdown.depth)}</td>
                  <td className={cn(TD, "num text-right")}>{formatNumber(p.rebalances, 0)}</td>
                  <td className={cn(TD, "num text-right")}>{formatPercent(p.annual_turnover)}</td>
                  <td className={cn(TD, "num text-right")}>{formatTHB(p.total_cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="border-t px-5 py-3 type-caption text-muted-foreground">
          Turnover คือมูลค่าที่ซื้อขายเฉลี่ยต่อปีเทียบกับมูลค่าพอร์ต (ไม่นับการซื้อครั้งแรก) ค่าธรรมเนียมรวมนับการซื้อครั้งแรกด้วย
        </p>
      </Card>

      <Card aria-labelledby="bt-weights-title">
        <CardHeader
          titleId="bt-weights-title"
          title="สัดส่วนที่ใช้ทดสอบ"
          description={
            view.params.weightSource === "target"
              ? "แบ่งเป้าหมายรายกลุ่มให้สินทรัพย์ในกลุ่มตามมูลค่าที่ถืออยู่ตอนนี้"
              : "สัดส่วนตามมูลค่าที่ถืออยู่ตอนนี้"
          }
        />
        <div className="overflow-x-auto pb-2">
          <table className="w-full min-w-[640px] type-body">
            <thead className="border-y bg-surface text-left text-muted-foreground">
              <tr>
                <th scope="col" className={TH}>สินทรัพย์</th>
                <th scope="col" className={TH}>กลุ่ม</th>
                <th scope="col" className={cn(TH, "text-right")}>ถืออยู่ตอนนี้</th>
                <th scope="col" className={cn(TH, "text-right")}>สัดส่วนที่ใช้</th>
                {hold && <th scope="col" className={cn(TH, "text-right")}>ปลายช่วงถ้าไม่ปรับ</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {view.assets.map((a) => {
                const used = q.weights[a.id];
                return (
                  <tr key={a.id} className="h-row">
                    <th scope="row" className={cn(TD, "text-left font-medium")}>
                      {a.symbol}
                      <span className="ml-2 font-normal text-muted-foreground">{a.id === CASH_KEY ? "" : a.name}</span>
                    </th>
                    <td className={TD}>
                      <span className="inline-flex items-center gap-1.5">
                        <span aria-hidden className={cn("size-2 rounded-full", ASSET_CLASS_BG[a.assetClass as AssetClass])} />
                        {ASSET_CLASS_LABEL[a.assetClass]}
                      </span>
                    </td>
                    <td className={cn(TD, "num text-right")}>{formatPercent(a.currentWeight)}</td>
                    <td className={cn(TD, "num text-right font-medium")}>
                      {used === undefined ? <span className="font-normal text-muted-foreground">ไม่ได้คำนวณ</span> : formatPercent(used)}
                    </td>
                    {hold && (
                      <td className={cn(TD, "num text-right text-muted-foreground")}>
                        {used === undefined ? "—" : formatPercent(hold.final_weights[a.id] ?? 0)}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {(q.warnings.length > 0 || Object.keys(q.excluded).length > 0 || view.droppedClasses.length > 0) && (
        <ul className="flex list-disc flex-col gap-1 pl-5 type-caption text-warning" aria-label="ข้อสังเกตของข้อมูล">
          {view.droppedClasses.length > 0 && (
            <li>
              ไม่มีสินทรัพย์ในกลุ่ม {view.droppedClasses.map((c) => ASSET_CLASS_LABEL[c as AssetClass] ?? c).join(", ")}{" "}
              จึงปรับสัดส่วนกลุ่มที่เหลือรวมเป็น 100%
            </li>
          )}
          {Object.entries(q.excluded)
            .filter(([id]) => !q.warnings.some((w) => w.startsWith(`${symbol(id)}:`)))
            .map(([id, reason]) => (
              <li key={id}>
                {symbol(id)}: {reason}
              </li>
            ))}
          {q.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && <p className="type-caption text-danger">{error}</p>}
    </div>
  );
}

function Check({ id, checked, onChange, label }: { id: string; checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center gap-2 type-body">
      <input
        id={id}
        type="checkbox"
        className="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}
