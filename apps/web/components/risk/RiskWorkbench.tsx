"use client";

import Decimal from "decimal.js";
import { useState, useTransition, type ReactNode } from "react";

import { SignedChange } from "@/components/common/SignedChange";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { ASSET_CLASS_BG, ASSET_CLASS_LABEL } from "@/lib/assets/meta";
import { formatDate, formatNumber, formatPercent, formatRatio, formatTHB } from "@/lib/format";
import { CASH_KEY, FREQUENCIES, FREQUENCY_LABEL, type OptimizeAsset } from "@/lib/optimize/schema";
import { runMonteCarlo, runRisk } from "@/lib/risk/actions";
import {
  DEFAULT_MC_PARAMS,
  HORIZONS,
  LOOKBACKS,
  MC_METHOD_LABEL,
  MC_METHODS,
  MonteCarloParams,
  PATH_COUNTS,
  type ActionResult,
  type MonteCarloView,
  type RiskParams,
  type RiskView,
} from "@/lib/risk/schema";
import { cn } from "@/lib/utils";

import { CorrelationHeatmap } from "./CorrelationHeatmap";
import { DistributionHistogram } from "./DistributionHistogram";
import { FanChart } from "./FanChart";
import { GarchChart } from "./GarchChart";

const TH = "h-row px-2 font-medium whitespace-nowrap first:pl-5 last:pr-5";
const TD = "px-2 py-1.5 whitespace-nowrap first:pl-5 last:pr-5";
const MONEY_INPUT = /^\d{0,11}(\.\d{0,2})?$/;
const SEED_INPUT = /^\d{0,10}$/;

interface Props {
  portfolioId: string;
  initial: ActionResult<RiskView>;
  initialParams: RiskParams;
  totalValueThb: string;
  skipped: { symbol: string; reason: string }[];
}

export function RiskWorkbench({ portfolioId, initial, initialParams, totalValueThb, skipped }: Props) {
  return (
    <>
      <RiskSection portfolioId={portfolioId} initial={initial} initialParams={initialParams} />
      <MonteCarloSection portfolioId={portfolioId} totalValueThb={totalValueThb} />
      {skipped.length > 0 && (
        <p className="type-caption text-muted-foreground">
          ไม่ได้นำมาคำนวณ: {skipped.map((s) => `${s.symbol} (${s.reason})`).join(", ")}
        </p>
      )}
      <p className="max-w-[80ch] type-caption text-muted-foreground">
        ตัวเลขในหน้านี้เป็นสถานการณ์จำลองจากราคาในอดีต (แปลงเป็นบาท) โดยถือสัดส่วนปัจจุบันคงที่และปรับกลับทุกช่วง
        ไม่ได้บอกผลตอบแทนหรือความเสี่ยงในอนาคต และยังไม่รวมค่าธรรมเนียมและภาษี
      </p>
    </>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Historical risk
 * -------------------------------------------------------------------------------------------- */

function RiskSection({
  portfolioId,
  initial,
  initialParams,
}: {
  portfolioId: string;
  initial: ActionResult<RiskView>;
  initialParams: RiskParams;
}) {
  const [params, setParams] = useState<RiskParams>(initialParams);
  const [result, setResult] = useState<ActionResult<RiskView>>(initial);
  const [running, start] = useTransition();
  const view = result.status === "success" ? result.view : null;

  const run = () =>
    start(async () => {
      setResult(await runRisk(portfolioId, params));
    });

  return (
    <>
      <Card aria-labelledby="risk-title">
        <CardHeader
          titleId="risk-title"
          title="ความเสี่ยงจากข้อมูลในอดีต"
          description={view ? <DataRange view={view} /> : "พอร์ตตามสัดส่วนที่ถืออยู่ตอนนี้"}
        />
        <form
          className="flex flex-wrap items-end gap-3 px-5 pb-4"
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
        >
          <Field id="risk-frequency" label="ความถี่ข้อมูล">
            <NativeSelect
              id="risk-frequency"
              value={params.frequency}
              onChange={(e) => setParams((p) => ({ ...p, frequency: e.target.value as RiskParams["frequency"] }))}
            >
              {FREQUENCIES.map((f) => (
                <option key={f} value={f}>
                  {FREQUENCY_LABEL[f]}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="risk-lookback" label="ข้อมูลย้อนหลัง">
            <LookbackSelect
              id="risk-lookback"
              value={params.lookbackYears}
              onChange={(v) => setParams((p) => ({ ...p, lookbackYears: v }))}
            />
          </Field>
          <Button type="submit" variant="outline" disabled={running}>
            {running ? "กำลังคำนวณ…" : "คำนวณใหม่"}
          </Button>
          {result.status === "error" && (
            <p role="alert" className="type-body text-danger">
              {result.message}
            </p>
          )}
        </form>
        {view && <RiskKpis view={view} />}
      </Card>

      {view && <RiskContribution view={view} />}
      {view && (view.quant.garch || view.quant.garch_note) && <GarchForecast view={view} />}
      {view && view.quant.correlation.ids.length >= 2 && <Correlation view={view} />}
      {view && <Warnings assets={view.assets} warnings={view.quant.warnings} excluded={view.quant.excluded} />}
    </>
  );
}

function DataRange({ view }: { view: RiskView }) {
  const q = view.quant;
  return (
    <>
      ข้อมูล{FREQUENCY_LABEL[q.frequency].split(" ")[0]} <span className="num">{formatDate(q.start)}</span> ถึง{" "}
      <span className="num">{formatDate(q.data_as_of)}</span> (<span className="num">{formatNumber(q.observations, 0)}</span>{" "}
      ช่วง) อัตราผลตอบแทนไร้ความเสี่ยง <span className="num">{formatPercent(view.riskFreeRate)}</span> ต่อปี
    </>
  );
}

function RiskKpis({ view }: { view: RiskView }) {
  const m = view.quant.metrics;
  const period = view.quant.frequency === "weekly" ? "สัปดาห์" : "วัน";
  const baht = (ratio: number) => formatTHB(new Decimal(view.totalValueThb).mul(ratio).toFixed(2));
  const dd = m.max_drawdown;
  return (
    <dl className="grid grid-cols-1 gap-px border-t bg-divider sm:grid-cols-2 lg:grid-cols-4">
      <Kpi label="ผลตอบแทนต่อปี (CAGR)" value={formatPercent(m.annual_return)} />
      <Kpi label="ความผันผวนต่อปี" value={formatPercent(m.volatility)} />
      <Kpi
        label="Sharpe / Sortino"
        value={`${formatRatio(m.sharpe)} / ${formatRatio(m.sortino)}`}
        note="ผลตอบแทนส่วนเกินต่อความผันผวนทั้งหมด / ต่อความผันผวนขาลง"
      />
      <Kpi
        label="ลดลงสูงสุด (Max drawdown)"
        value={formatPercent(dd.depth)}
        note={
          dd.depth < 0 ? (
            <>
              <span className="num">{formatDate(dd.peak)}</span> ถึง <span className="num">{formatDate(dd.trough)}</span>
              {dd.recovery ? (
                <>
                  , กลับถึงจุดเดิม <span className="num">{formatDate(dd.recovery)}</span>
                </>
              ) : (
                ", ยังไม่กลับถึงจุดเดิม"
              )}
            </>
          ) : (
            "ไม่เคยต่ำกว่าจุดสูงสุดเดิม"
          )
        }
      />
      <Kpi
        label={`VaR 95% (1 ${period})`}
        value={formatPercent(m.var95)}
        note={<>ประมาณ <span className="num">{baht(m.var95)}</span> ของมูลค่าพอร์ตปัจจุบัน</>}
      />
      <Kpi
        label={`CVaR 95% (1 ${period})`}
        value={formatPercent(m.cvar95)}
        note={<>เฉลี่ยของ 5% ที่แย่ที่สุด ประมาณ <span className="num">{baht(m.cvar95)}</span></>}
      />
      <Kpi label={`${period}ที่ดีที่สุด`} value={<SignedChange value={m.best_period} kind="percent" />} />
      <Kpi label={`${period}ที่แย่ที่สุด`} value={<SignedChange value={m.worst_period} kind="percent" />} />
    </dl>
  );
}

function Kpi({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 bg-surface-card px-5 py-3">
      <dt className="type-caption text-muted-foreground">{label}</dt>
      <dd className="num type-kpi-sm">{value}</dd>
      {note && <dd className="type-caption text-muted-foreground">{note}</dd>}
    </div>
  );
}

function RiskContribution({ view }: { view: RiskView }) {
  const { quant, assets } = view;
  const rows = [...assets].sort((a, b) => (quant.assets[b.id]?.share ?? -1) - (quant.assets[a.id]?.share ?? -1));
  const maxShare = Math.max(...Object.values(quant.assets).map((a) => Math.abs(a.share)), 1e-9);
  return (
    <Card aria-labelledby="contribution-title">
      <CardHeader
        titleId="contribution-title"
        title="ที่มาของความเสี่ยงรายสินทรัพย์"
        description="สัดส่วนความเสี่ยงคือส่วนที่แต่ละสินทรัพย์ทำให้พอร์ตผันผวน (marginal contribution to risk) รวมกันได้ 100%"
      />
      <div className="overflow-x-auto pb-2">
        <table className="w-full min-w-[720px] type-body">
          <thead className="border-y bg-surface text-left text-muted-foreground">
            <tr>
              <th scope="col" className={TH}>สินทรัพย์</th>
              <th scope="col" className={TH}>กลุ่ม</th>
              <th scope="col" className={cn(TH, "text-right")}>น้ำหนัก</th>
              <th scope="col" className={cn(TH, "text-right")}>ผลตอบแทนต่อปี</th>
              <th scope="col" className={cn(TH, "text-right")}>ความผันผวนต่อปี</th>
              <th scope="col" className={cn(TH, "w-56 text-right")}>สัดส่วนความเสี่ยง</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((a) => {
              const r = quant.assets[a.id];
              return (
                <tr key={a.id} className="h-row">
                  <th scope="row" className={cn(TD, "text-left font-medium")}>
                    {a.symbol}
                    <span className="ml-2 font-normal text-muted-foreground">{a.id === CASH_KEY ? "" : a.name}</span>
                  </th>
                  <td className={TD}>
                    <span className="inline-flex items-center gap-1.5">
                      <span aria-hidden className={cn("size-2 rounded-full", ASSET_CLASS_BG[a.assetClass])} />
                      {ASSET_CLASS_LABEL[a.assetClass]}
                    </span>
                  </td>
                  {r ? (
                    <>
                      <td className={cn(TD, "num text-right")}>{formatPercent(r.weight)}</td>
                      <td className={cn(TD, "num text-right")}>{formatPercent(r.annual_return)}</td>
                      <td className={cn(TD, "num text-right")}>{formatPercent(r.volatility)}</td>
                      <td className={cn(TD, "text-right")}>
                        <span className="flex items-center justify-end gap-2">
                          <span aria-hidden className="h-2 w-24 overflow-hidden rounded-full bg-surface">
                            <span
                              className={cn("block h-full rounded-full", ASSET_CLASS_BG[a.assetClass])}
                              style={{ width: `${Math.max(0, (r.share / maxShare) * 100)}%` }}
                            />
                          </span>
                          <span className="num w-16">{formatPercent(r.share)}</span>
                        </span>
                      </td>
                    </>
                  ) : (
                    <td colSpan={4} className={cn(TD, "text-right text-muted-foreground")}>
                      ไม่ได้คำนวณ
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const HORIZON_LABEL: Record<number, string> = {
  1: "วันทำการถัดไป",
  5: "1 สัปดาห์",
  21: "1 เดือน",
  63: "3 เดือน",
  126: "6 เดือน",
  252: "1 ปี",
};

function GarchForecast({ view }: { view: RiskView }) {
  const g = view.quant.garch;
  return (
    <Card aria-labelledby="garch-title">
      <CardHeader
        titleId="garch-title"
        title="พยากรณ์ความผันผวน (GARCH)"
        description="โมเดล GARCH(1,1) ประมาณจากผลตอบแทนรายวันของพอร์ต ให้น้ำหนักกับช่วงล่าสุดมากกว่าค่าเฉลี่ยย้อนหลัง จึงบอกได้ว่าความผันผวนตอนนี้สูงหรือต่ำกว่าปกติ และคาดว่าจะกลับสู่ระดับระยะยาวเร็วแค่ไหน"
      />
      {!g ? (
        <p className="px-5 pb-4 text-sm text-muted-foreground">{view.quant.garch_note}</p>
      ) : (
        <>
          <dl className="grid grid-cols-1 gap-px border-t bg-divider sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label="ความผันผวนตอนนี้ (ต่อปี)" value={formatPercent(g.current_vol)} note="ค่าคาดการณ์ของวันทำการถัดไป" />
            <Kpi label="ระดับระยะยาว (ต่อปี)" value={formatPercent(g.long_run_vol)} note="ระดับที่โมเดลคาดว่าจะกลับไปหา" />
            <Kpi
              label="ความผันผวนย้อนหลัง (ต่อปี)"
              value={formatPercent(g.sample_vol)}
              note={<>ส่วนเบี่ยงเบนมาตรฐานรายวัน <span className="num">{formatNumber(g.observations, 0)}</span> วัน</>}
            />
            <Kpi
              label="ครึ่งชีวิตของแรงกระแทก"
              value={g.half_life_days === null ? "—" : `${formatNumber(g.half_life_days, 0)} วัน`}
              note={
                <>
                  α <span className="num">{formatNumber(g.alpha, 3)}</span>, β <span className="num">{formatNumber(g.beta, 3)}</span>,
                  α+β <span className="num">{formatNumber(g.persistence, 3)}</span>
                </>
              }
            />
          </dl>
          <div className="grid gap-6 border-t px-5 pt-4 pb-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
            <GarchChart garch={g} />
            <table className="self-start type-body">
              <caption className="pb-2 text-left type-caption text-muted-foreground">
                ความผันผวนเฉลี่ยที่คาดไว้ (ต่อปี) ตลอดช่วง
              </caption>
              <tbody className="divide-y">
                {g.horizons.map((h) => (
                  <tr key={h.days} className="h-row">
                    <th scope="row" className="pr-4 text-left font-normal">
                      {HORIZON_LABEL[h.days] ?? `${formatNumber(h.days, 0)} วัน`}
                    </th>
                    <td className="num text-right">{formatPercent(h.vol)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t px-5 py-3 type-caption text-muted-foreground">
            ค่าคาดการณ์มาจากโมเดลสถิติบนข้อมูลในอดีต ไม่ใช่การรับประกันความผันผวนในอนาคต และไม่ใช่คำแนะนำในการลงทุน
          </p>
        </>
      )}
    </Card>
  );
}

function Correlation({ view }: { view: RiskView }) {
  const { ids, matrix } = view.quant.correlation;
  const symbol = (id: string) => view.assets.find((a) => a.id === id)?.symbol ?? id;
  return (
    <Card aria-labelledby="correlation-title">
      <CardHeader
        titleId="correlation-title"
        title="ความสัมพันธ์ของผลตอบแทน (Correlation)"
        description={
          <>
            +1 เคลื่อนไหวไปทางเดียวกัน, 0 ไม่สัมพันธ์กัน, −1 สวนทางกัน ข้อมูลถึง{" "}
            <span className="num">{formatDate(view.quant.data_as_of)}</span>
          </>
        }
      />
      <div className="px-5 pb-4">
        <CorrelationHeatmap symbols={ids.map(symbol)} matrix={matrix} />
      </div>
    </Card>
  );
}

function Warnings({
  assets,
  warnings,
  excluded,
}: {
  assets: OptimizeAsset[];
  warnings: string[];
  excluded: Record<string, string>;
}) {
  const symbol = (id: string) => assets.find((a) => a.id === id)?.symbol ?? id;
  const extra = Object.entries(excluded).filter(([id]) => !warnings.some((w) => w.startsWith(`${symbol(id)}:`)));
  if (warnings.length === 0 && extra.length === 0) return null;
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5 type-caption text-warning" aria-label="ข้อสังเกตของข้อมูล">
      {extra.map(([id, reason]) => (
        <li key={id}>
          {symbol(id)}: {reason}
        </li>
      ))}
      {warnings.map((w) => (
        <li key={w}>{w}</li>
      ))}
    </ul>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Monte Carlo
 * -------------------------------------------------------------------------------------------- */

function MonteCarloSection({ portfolioId, totalValueThb }: { portfolioId: string; totalValueThb: string }) {
  const [params, setParams] = useState<MonteCarloParams>(DEFAULT_MC_PARAMS);
  const [view, setView] = useState<MonteCarloView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, start] = useTransition();
  const set = <K extends keyof MonteCarloParams>(key: K, value: MonteCarloParams[K]) =>
    setParams((p) => ({ ...p, [key]: value }));
  const check = MonteCarloParams.safeParse(params);
  const fieldError = (path: string) =>
    check.success ? undefined : check.error.issues.find((i) => i.path.join(".") === path)?.message;

  const run = () => {
    if (!check.success) {
      setError(check.error.issues[0]?.message ?? "ตรวจสอบการตั้งค่า");
      return;
    }
    setError(null);
    start(async () => {
      const res = await runMonteCarlo(portfolioId, check.data);
      if (res.status === "error") setError(res.message);
      else setView(res.view);
    });
  };

  return (
    <>
      <Card aria-labelledby="mc-title">
        <CardHeader
          titleId="mc-title"
          title="จำลองมูลค่าพอร์ตในอนาคต (Monte Carlo)"
          description={
            <>
              เริ่มจากมูลค่าพอร์ตปัจจุบัน <span className="num">{formatTHB(totalValueThb)}</span>{" "}
              สุ่มผลตอบแทนรายสัปดาห์จากข้อมูลในอดีตหลายพันเส้นทาง เพื่อดูช่วงที่มูลค่าพอร์ตอาจอยู่
            </>
          }
        />
        <form
          className="flex flex-col gap-4 px-5 pb-5"
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field id="mc-method" label="วิธีสุ่ม">
              <NativeSelect
                id="mc-method"
                value={params.method}
                onChange={(e) => set("method", e.target.value as MonteCarloParams["method"])}
              >
                {MC_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {MC_METHOD_LABEL[m]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="mc-horizon" label="ระยะเวลา">
              <NativeSelect
                id="mc-horizon"
                value={params.horizonYears}
                onChange={(e) => set("horizonYears", Number(e.target.value) as MonteCarloParams["horizonYears"])}
              >
                {HORIZONS.map((y) => (
                  <option key={y} value={y}>
                    {y} ปี
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="mc-paths" label="จำนวนเส้นทาง">
              <NativeSelect
                id="mc-paths"
                value={params.nPaths}
                onChange={(e) => set("nPaths", Number(e.target.value) as MonteCarloParams["nPaths"])}
              >
                {PATH_COUNTS.map((n) => (
                  <option key={n} value={n}>
                    {formatNumber(n, 0)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="mc-lookback" label="ข้อมูลย้อนหลังที่ใช้สุ่ม">
              <LookbackSelect id="mc-lookback" value={params.lookbackYears} onChange={(v) => set("lookbackYears", v)} />
            </Field>
            <Field id="mc-contribution" label="เงินลงทุนเพิ่มต่อเดือน (บาท)" error={fieldError("monthlyContribution")}>
              <Input
                id="mc-contribution"
                inputMode="decimal"
                autoComplete="off"
                className="num text-right"
                placeholder="0.00"
                value={params.monthlyContribution}
                onChange={(e) => {
                  const v = e.target.value.replaceAll(",", "").trim();
                  if (MONEY_INPUT.test(v)) set("monthlyContribution", v);
                }}
              />
            </Field>
            <Field id="mc-seed" label="Seed (เว้นว่างเพื่อสุ่มใหม่)" error={fieldError("seed")}>
              <Input
                id="mc-seed"
                inputMode="numeric"
                autoComplete="off"
                className="num text-right"
                placeholder="สุ่ม"
                value={params.seed}
                onChange={(e) => {
                  const v = e.target.value.trim();
                  if (SEED_INPUT.test(v)) set("seed", v);
                }}
              />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={running}>
              {running ? "กำลังจำลอง…" : "จำลอง"}
            </Button>
            {error && (
              <p role="alert" className="type-body text-danger">
                {error}
              </p>
            )}
          </div>
        </form>
        {view && <MonteCarloResults view={view} onReuseSeed={(seed) => set("seed", String(seed))} />}
      </Card>
      {view && <Warnings assets={view.assets} warnings={view.quant.warnings} excluded={view.quant.excluded} />}
    </>
  );
}

function MonteCarloResults({ view, onReuseSeed }: { view: MonteCarloView; onReuseSeed: (seed: number) => void }) {
  const q = view.quant;
  const s = q.stats;
  const horizon = `${q.horizon_years} ปี`;
  return (
    <>
      <dl className="grid grid-cols-1 gap-px border-t bg-divider sm:grid-cols-2 lg:grid-cols-4">
        <Kpi
          label={`ค่ากลางเมื่อครบ ${horizon}`}
          value={formatTHB(s.median)}
          note={<>เงินลงทุนรวม <span className="num">{formatTHB(s.invested)}</span></>}
        />
        <Kpi
          label="ช่วง 90% กลาง (P5 – P95)"
          value={<span className="type-h3">{formatTHB(s.p5)} – {formatTHB(s.p95)}</span>}
        />
        <Kpi
          label="โอกาสต่ำกว่าเงินลงทุนรวม"
          value={formatPercent(s.prob_loss)}
          note={<>จาก <span className="num">{formatNumber(q.n_paths, 0)}</span> เส้นทาง</>}
        />
        <Kpi
          label={`VaR / CVaR 95% (${horizon})`}
          value={<span className="type-h3">{formatTHB(s.var95)} / {formatTHB(s.cvar95)}</span>}
          note={
            s.var95 === 0
              ? "ที่ P5 มูลค่ายังไม่ต่ำกว่าเงินลงทุนรวม (CVaR คือเฉลี่ยของ 5% ที่แย่ที่สุด)"
              : "ขาดทุนเทียบเงินลงทุนรวม ที่ P5 / เฉลี่ยของ 5% ที่แย่ที่สุด"
          }
        />
      </dl>
      <div className="border-t px-5 pt-4">
        <h3 className="type-h3">มูลค่าพอร์ตจำลองตามเวลา</h3>
        <p className="type-caption text-muted-foreground">
          บาท, {MC_METHOD_LABEL[q.method]}, ข้อมูล <span className="num">{formatDate(q.start)}</span> ถึง{" "}
          <span className="num">{formatDate(q.data_as_of)}</span>
        </p>
        <FanChart fan={q.fan} />
      </div>
      <div className="border-t px-5 pt-4 pb-2">
        <h3 className="type-h3">การกระจายของมูลค่าเมื่อครบ {horizon}</h3>
        <p className="type-caption text-muted-foreground">จำนวนเส้นทางในแต่ละช่วงมูลค่า (บาท)</p>
        <DistributionHistogram edges={q.histogram.edges} counts={q.histogram.counts} invested={s.invested} />
      </div>
      <p className="flex flex-wrap items-center gap-x-2 border-t px-5 py-3 type-caption text-muted-foreground">
        <span>
          Seed <span className="num">{q.seed}</span> ใส่ค่าเดิมพร้อมการตั้งค่าเดิมจะได้ผลเดิมทุกครั้ง
        </span>
        <Button type="button" size="sm" variant="ghost" onClick={() => onReuseSeed(q.seed)}>
          ใช้ seed นี้
        </Button>
      </p>
    </>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Form bits
 * -------------------------------------------------------------------------------------------- */

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && <p className="type-caption text-danger">{error}</p>}
    </div>
  );
}

function LookbackSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: RiskParams["lookbackYears"];
  onChange: (v: RiskParams["lookbackYears"]) => void;
}) {
  return (
    <NativeSelect id={id} value={value} onChange={(e) => onChange(Number(e.target.value) as RiskParams["lookbackYears"])}>
      {LOOKBACKS.map((y) => (
        <option key={y} value={y}>
          {y} ปี
        </option>
      ))}
    </NativeSelect>
  );
}
