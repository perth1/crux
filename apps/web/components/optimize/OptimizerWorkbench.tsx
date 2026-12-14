"use client";

import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { ASSET_CLASS_BG, ASSET_CLASS_LABEL, ASSET_CLASS_ORDER, type AssetClass } from "@/lib/assets/meta";
import { formatDate, formatPercent, formatRatio, formatSignedChange } from "@/lib/format";
import { deleteScenario, runOptimizer, saveScenario } from "@/lib/optimize/actions";
import type { Scenario } from "@/lib/optimize/data";
import type { Universe } from "@/lib/optimize/request";
import {
  CASH_KEY,
  DEFAULT_PARAMS,
  FREQUENCIES,
  FREQUENCY_LABEL,
  LOOKBACKS,
  OBJECTIVE_LABEL,
  OBJECTIVES,
  OptimizeParams,
  RETURNS_MODEL_LABEL,
  RETURNS_MODELS,
  RISK_MODEL_LABEL,
  RISK_MODELS,
  type OptimizeView,
} from "@/lib/optimize/schema";
import { cn } from "@/lib/utils";

import { FrontierChart } from "./FrontierChart";

const PERCENT_INPUT = /^\d{0,3}(\.\d{0,2})?$/;
const TH = "h-row px-2 font-medium whitespace-nowrap first:pl-5 last:pr-5";
const TD = "px-2 py-1.5 whitespace-nowrap first:pl-5 last:pr-5";

interface Props {
  portfolioId: string;
  universe: Universe;
  scenarios: Scenario[];
  riskFreeRate: number;
}

export function OptimizerWorkbench({ portfolioId, universe, scenarios, riskFreeRate }: Props) {
  const hasCash = universe.assets.some((a) => a.id === CASH_KEY);
  const [params, setParams] = useState<OptimizeParams>({ ...DEFAULT_PARAMS, includeCash: hasCash });
  const [view, setView] = useState<OptimizeView | null>(null);
  const [openScenario, setOpenScenario] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, startRun] = useTransition();

  const set = <K extends keyof OptimizeParams>(key: K, value: OptimizeParams[K]) =>
    setParams((p) => ({ ...p, [key]: value }));
  const classes = ASSET_CLASS_ORDER.filter(
    (c) => universe.assets.some((a) => a.assetClass === c) && (c !== "cash" || params.includeCash),
  );
  const check = OptimizeParams.safeParse(params);
  const fieldError = (path: string) =>
    check.success ? undefined : check.error.issues.find((i) => i.path.join(".") === path)?.message;

  const run = () => {
    if (!check.success) {
      setError(check.error.issues[0]?.message ?? "Check the settings");
      return;
    }
    setError(null);
    startRun(async () => {
      const res = await runOptimizer(portfolioId, check.data);
      if (res.status === "error") {
        setError(res.message);
        return;
      }
      setView(res.view);
      setOpenScenario(null);
    });
  };

  const open = (s: Scenario) => {
    if (!s.view) return;
    setView(s.view);
    setParams(s.view.params);
    setOpenScenario(s.id);
    setError(null);
  };

  const targetLabel =
    params.objective === "efficient_risk" ? "Target volatility (% a year)" : "Target return (% a year)";
  const hrp = params.objective === "hrp";

  return (
    <>
      <Card aria-labelledby="settings-title">
        <CardHeader
          titleId="settings-title"
          title="Settings"
          description={
            <>
              Risk-free rate <span className="num">{formatPercent(riskFreeRate)}</span> a year (change it in
              Settings)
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field id="objective" label="Objective" error={fieldError("objective")}>
              <NativeSelect
                id="objective"
                value={params.objective}
                onChange={(e) => set("objective", e.target.value as OptimizeParams["objective"])}
              >
                {OBJECTIVES.map((o) => (
                  <option key={o} value={o}>
                    {OBJECTIVE_LABEL[o]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {(params.objective === "efficient_risk" || params.objective === "efficient_return") && (
              <Field id="target" label={targetLabel} error={fieldError("target")}>
                <PercentField id="target" value={params.target} onChange={(v) => set("target", v)} />
              </Field>
            )}
            <Field id="returns-model" label="Expected returns from">
              <NativeSelect
                id="returns-model"
                value={params.returnsModel}
                onChange={(e) => set("returnsModel", e.target.value as OptimizeParams["returnsModel"])}
              >
                {RETURNS_MODELS.map((m) => (
                  <option key={m} value={m}>
                    {RETURNS_MODEL_LABEL[m]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="risk-model" label="Covariance">
              <NativeSelect
                id="risk-model"
                value={params.riskModel}
                onChange={(e) => set("riskModel", e.target.value as OptimizeParams["riskModel"])}
              >
                {RISK_MODELS.map((m) => (
                  <option key={m} value={m}>
                    {RISK_MODEL_LABEL[m]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="frequency" label="Data frequency">
              <NativeSelect
                id="frequency"
                value={params.frequency}
                onChange={(e) => set("frequency", e.target.value as OptimizeParams["frequency"])}
              >
                {FREQUENCIES.map((f) => (
                  <option key={f} value={f}>
                    {FREQUENCY_LABEL[f]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="lookback" label="Lookback">
              <NativeSelect
                id="lookback"
                value={params.lookbackYears}
                onChange={(e) => set("lookbackYears", Number(e.target.value) as OptimizeParams["lookbackYears"])}
              >
                {LOOKBACKS.map((y) => (
                  <option key={y} value={y}>
                    {y} years
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {!hrp && (
              <Field id="max-weight" label="Max weight per asset (%)" error={fieldError("maxWeight")}>
                <PercentField
                  id="max-weight"
                  value={params.maxWeight}
                  placeholder="No limit"
                  onChange={(v) => set("maxWeight", v)}
                />
              </Field>
            )}
          </div>

          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {hasCash && (
              <Check
                id="include-cash"
                checked={params.includeCash}
                onChange={(v) => set("includeCash", v)}
                label="Include cash as a risk-free asset"
              />
            )}
            {!hrp && (
              <Check
                id="diversify"
                checked={params.diversify}
                onChange={(v) => set("diversify", v)}
                label="Spread weights (less concentration in a few assets)"
              />
            )}
          </div>

          {!hrp && classes.length > 0 && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 type-label">Weight bounds per asset class (%), blank for no limit</legend>
              <div className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
                {classes.map((c) => {
                  const b = params.classBounds[c] ?? { min: "", max: "" };
                  const err = fieldError(`classBounds.${c}`);
                  const update = (k: "min" | "max", v: string) =>
                    set("classBounds", { ...params.classBounds, [c]: { ...b, [k]: v } });
                  return (
                    <div key={c} className="flex items-center gap-2">
                      <span className="flex w-28 shrink-0 items-center gap-1.5 type-body">
                        <span aria-hidden className={cn("size-2 rounded-full", ASSET_CLASS_BG[c])} />
                        {ASSET_CLASS_LABEL[c]}
                      </span>
                      <PercentField
                        id={`cb-${c}-min`}
                        aria-label={`${ASSET_CLASS_LABEL[c]} minimum`}
                        placeholder="0"
                        value={b.min}
                        invalid={!!err}
                        onChange={(v) => update("min", v)}
                      />
                      <span aria-hidden className="text-muted-foreground">
                        –
                      </span>
                      <PercentField
                        id={`cb-${c}-max`}
                        aria-label={`${ASSET_CLASS_LABEL[c]} maximum`}
                        placeholder="100"
                        value={b.max}
                        invalid={!!err}
                        onChange={(v) => update("max", v)}
                      />
                    </div>
                  );
                })}
              </div>
            </fieldset>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={running}>
              {running ? "Calculating…" : "Calculate"}
            </Button>
            {error && (
              <p role="alert" className="type-body text-danger">
                {error}
              </p>
            )}
          </div>
        </form>
      </Card>

      {view && (
        <Results
          key={openScenario ?? "run"}
          view={view}
          portfolioId={portfolioId}
          saved={openScenario !== null}
          onSaved={(id) => setOpenScenario(id)}
        />
      )}

      <ScenarioList
        portfolioId={portfolioId}
        scenarios={scenarios}
        openId={openScenario}
        onOpen={open}
        onDeleted={(id) => {
          if (id === openScenario) {
            setOpenScenario(null);
            setView(null);
          }
        }}
      />

      {universe.skipped.length > 0 && (
        <p className="type-caption text-muted-foreground">
          Left out: {universe.skipped.map((s) => `${s.symbol} (${s.reason})`).join(", ")}
        </p>
      )}
    </>
  );
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p id={`${id}-error`} className="type-caption text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function PercentField({
  id,
  value,
  onChange,
  placeholder,
  invalid,
  "aria-label": ariaLabel,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  invalid?: boolean;
  "aria-label"?: string;
}) {
  return (
    <Input
      id={id}
      inputMode="decimal"
      autoComplete="off"
      className="num w-full min-w-16 text-right"
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      onChange={(e) => {
        const v = e.target.value.trim();
        if (PERCENT_INPUT.test(v)) onChange(v);
      }}
    />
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

function Results({
  view,
  portfolioId,
  saved,
  onSaved,
}: {
  view: OptimizeView;
  portfolioId: string;
  saved: boolean;
  onSaved: (id: string) => void;
}) {
  const { quant, params, assets } = view;
  const modelLabel = `Simulated: ${OBJECTIVE_LABEL[params.objective]}`;
  const symbol = (id: string) => assets.find((a) => a.id === id)?.symbol ?? id;
  const rows = [...assets].sort((a, b) => (quant.weights[b.id] ?? -1) - (quant.weights[a.id] ?? -1));

  return (
    <>
      <Card aria-labelledby="result-title">
        <CardHeader
          titleId="result-title"
          title={OBJECTIVE_LABEL[params.objective]}
          description={
            <>
              {FREQUENCY_LABEL[quant.frequency].split(" ")[0]} data, <span className="num">{formatDate(quant.start)}</span>{" "}
              to <span className="num">{formatDate(quant.data_as_of)}</span> (
              <span className="num">{quant.observations.toLocaleString("en-US")}</span> periods). Expected returns from{" "}
              {RETURNS_MODEL_LABEL[params.returnsModel].toLowerCase()}
            </>
          }
          action={!saved && <SaveScenario portfolioId={portfolioId} view={view} onSaved={onSaved} />}
        />
        <div className="grid grid-cols-1 gap-px border-t bg-divider sm:grid-cols-3">
          <Kpi label="Expected return (annual)" current={quant.current?.exp_return} model={quant.performance.exp_return} format={formatPercent} />
          <Kpi label="Volatility (annual)" current={quant.current?.volatility} model={quant.performance.volatility} format={formatPercent} />
          <Kpi label="Sharpe ratio" current={quant.current?.sharpe ?? null} model={quant.performance.sharpe} format={formatRatio} />
        </div>
        <div className="border-t px-5 py-4">
          <FrontierChart view={view} modelLabel={modelLabel} />
        </div>
      </Card>

      <Card aria-labelledby="weights-title">
        <CardHeader
          titleId="weights-title"
          title="Current vs. simulated weights"
          description="The difference shows where the simulation departs from the current portfolio. It is not a trade instruction."
        />
        <div className="overflow-x-auto pb-2">
          <table className="w-full min-w-[640px] type-body">
            <thead className="border-y bg-surface text-left text-muted-foreground">
              <tr>
                <th scope="col" className={TH}>Asset</th>
                <th scope="col" className={TH}>Class</th>
                <th scope="col" className={cn(TH, "text-right")}>Expected return</th>
                <th scope="col" className={cn(TH, "text-right")}>Volatility</th>
                <th scope="col" className={cn(TH, "text-right")}>Current</th>
                <th scope="col" className={cn(TH, "text-right")}>Simulated</th>
                <th scope="col" className={cn(TH, "text-right")}>Difference</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((a) => {
                const w = quant.weights[a.id];
                const stats = quant.assets[a.id];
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
                    <td className={cn(TD, "num text-right")}>{stats ? formatPercent(stats.exp_return) : "—"}</td>
                    <td className={cn(TD, "num text-right")}>{stats ? formatPercent(stats.volatility) : "—"}</td>
                    <td className={cn(TD, "num text-right")}>{formatPercent(a.currentWeight)}</td>
                    <td className={cn(TD, "num text-right font-medium")}>
                      {w === undefined ? <span className="font-normal text-muted-foreground">Not calculated</span> : formatPercent(w)}
                    </td>
                    <td className={cn(TD, "num text-right text-muted-foreground")}>
                      {w === undefined ? "—" : formatSignedChange(w - a.currentWeight, "percent").text}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {(quant.warnings.length > 0 || Object.keys(quant.excluded).length > 0) && (
        <ul className="flex list-disc flex-col gap-1 pl-5 type-caption text-warning" aria-label="Data notes">
          {Object.entries(quant.excluded)
            .filter(([id]) => !quant.warnings.some((w) => w.startsWith(`${symbol(id)}:`)))
            .map(([id, reason]) => (
              <li key={id}>
                {symbol(id)}: {reason}
              </li>
            ))}
          {quant.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}

      <p className="max-w-[80ch] type-caption text-muted-foreground">
        Expected returns and volatility are estimated from past prices (converted to THB), carry large errors and do not
        predict future returns. The simulation shows the optimal weights under the chosen assumptions only, before fees and
        taxes. It is not investment advice.
      </p>
    </>
  );
}

function Kpi({
  label,
  current,
  model,
  format,
}: {
  label: string;
  current: number | null | undefined;
  model: number | null;
  format: (v: number) => string;
}) {
  return (
    <div className="flex flex-col gap-1 bg-surface-card px-5 py-3">
      <span className="type-caption text-muted-foreground">{label}</span>
      <dl className="grid grid-cols-2 gap-x-4">
        <div>
          <dt className="type-caption text-muted-foreground">Current</dt>
          <dd className="num type-kpi-sm">{current === null || current === undefined ? "—" : format(current)}</dd>
        </div>
        <div>
          <dt className="type-caption text-muted-foreground">Simulated</dt>
          <dd className="num type-kpi-sm text-brand">{model === null ? "—" : format(model)}</dd>
        </div>
      </dl>
    </div>
  );
}

function SaveScenario({
  portfolioId,
  view,
  onSaved,
}: {
  portfolioId: string;
  view: OptimizeView;
  onSaved: (id: string) => void;
}) {
  const [name, setName] = useState(`${OBJECTIVE_LABEL[view.params.objective]} ${formatDate(new Date())}`);
  const [pending, start] = useTransition();
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await saveScenario(portfolioId, name, view);
          if (res.status === "error") toast.error(res.message);
          else {
            toast.success(`Saved “${name.trim()}”`);
            onSaved(res.id);
          }
        });
      }}
    >
      <Input
        aria-label="Scenario name"
        className="h-control-sm w-56"
        maxLength={80}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Button type="submit" size="sm" variant="outline" disabled={pending || name.trim() === ""}>
        {pending ? "Saving…" : "Save scenario"}
      </Button>
    </form>
  );
}

function ScenarioList({
  portfolioId,
  scenarios,
  openId,
  onOpen,
  onDeleted,
}: {
  portfolioId: string;
  scenarios: Scenario[];
  openId: string | null;
  onOpen: (s: Scenario) => void;
  onDeleted: (id: string) => void;
}) {
  const [pending, start] = useTransition();
  return (
    <Card aria-labelledby="scenarios-title">
      <CardHeader
        titleId="scenarios-title"
        title="Saved scenarios"
        description="Results as of the day they were calculated; open one without recalculating."
      />
      {scenarios.length === 0 ? (
        <p className="px-5 pb-4 type-body text-muted-foreground">No saved scenarios yet</p>
      ) : (
        <ul className="divide-y border-t pb-1">
          {scenarios.map((s) => {
            const perf = s.view?.quant.performance;
            return (
              <li key={s.id} className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2", openId === s.id && "bg-surface-selected")}>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{s.name}</span>
                  <span className="type-caption text-muted-foreground">
                    {s.view ? OBJECTIVE_LABEL[s.view.params.objective] : "Old format, can't be opened"}, data to{" "}
                    <span className="num">{formatDate(s.dataAsOf)}</span>
                  </span>
                </div>
                {perf && (
                  <span className="num type-body text-muted-foreground">
                    Return {formatPercent(perf.exp_return)}, volatility {formatPercent(perf.volatility)}
                  </span>
                )}
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!s.view}
                    aria-pressed={openId === s.id}
                    onClick={() => onOpen(s)}
                  >
                    Open<span className="sr-only"> {s.name}</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-danger"
                    disabled={pending}
                    onClick={() =>
                      start(async () => {
                        const res = await deleteScenario(portfolioId, s.id);
                        if (res.status === "error") toast.error(res.message);
                        else {
                          toast.success(`Deleted “${s.name}”`);
                          onDeleted(s.id);
                        }
                      })
                    }
                  >
                    Delete<span className="sr-only"> {s.name}</span>
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

