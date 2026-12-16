import { describe, expect, it } from "vitest";

import { createTools, TOOL_DECLARATIONS, TOOL_LABEL, type ToolOutcome } from "@/lib/assistant/tools";
import { ASSET_CLASS_LABEL } from "@/lib/assets/meta";
import { TOOL_SOURCE } from "@/lib/assistant/schema";
import { policyLabel } from "@/lib/backtest/schema";
import { OBJECTIVE_LABEL } from "@/lib/optimize/schema";

import { fixtureBackend } from "../fixtures/assistant";

const output = (o: ToolOutcome) => {
  if (!o.ok) throw new Error(o.error);
  return o.output as Record<string, never>;
};

describe("tool declarations", () => {
  it("declares every tool once, with a label", () => {
    const names = TOOL_DECLARATIONS.map((d) => d.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.sort()).toEqual(Object.keys(TOOL_LABEL).sort());
    for (const d of TOOL_DECLARATIONS) {
      expect(d.parametersJsonSchema.type).toBe("object");
      expect(d.description.length).toBeGreaterThan(10);
    }
  });

  it("describes tools and labels in English, for a prompt that is English", () => {
    const thai = /[\u0E00-\u0E7F]/;
    for (const label of Object.values(TOOL_LABEL)) expect(label).not.toMatch(thai);
    // Every tool also has a source name for the "Sources" line under an answer.
    expect(Object.keys(TOOL_SOURCE).sort()).toEqual(Object.keys(TOOL_LABEL).sort());
    expect(JSON.stringify(TOOL_DECLARATIONS)).not.toMatch(thai);
  });
});

describe("tools on the fixture portfolio", () => {
  it("get_portfolio_summary: formatted figures and drift against targets", async () => {
    const { backend } = fixtureBackend();
    const out = output(await createTools(backend).run("get_portfolio_summary", {}));
    expect(out.total_value).toBe("500,000.00 THB");
    expect(out.total_return).toBe("+48,000.00 THB");
    expect(out.total_return_pct).toBe("+10.62%");
    expect(out.data_as_of).toBe("11 Dec 2026");
    expect(out.rebalance_band).toBe("±5.00%");
    const holdings = out.holdings as unknown as { symbol: string; weight: string }[];
    expect(holdings[0]).toMatchObject({ symbol: "AAPL", weight: "36.00%" });
    expect(holdings.map((h) => h.symbol)).toContain("Cash THB");
    const allocation = out.allocation as unknown as { asset_class: string; weight: string; target: string; drift: string; out_of_band: boolean }[];
    expect(allocation.find((r) => r.asset_class === ASSET_CLASS_LABEL.crypto)).toEqual({
      asset_class: ASSET_CLASS_LABEL.crypto,
      value: "60,000.00 THB",
      weight: "12.00%",
      target: "5.00%",
      drift: "+7.00%",
      out_of_band: true,
    });
  });

  it("get_risk_metrics: names assets by symbol and states VaR in baht", async () => {
    const { backend, calls } = fixtureBackend();
    const out = output(await createTools(backend).run("get_risk_metrics", { lookback_years: "3" }));
    expect(calls[0]!.body.lookback_years).toBe(3);
    expect(out.var95_per_week).toMatch(/^\d+\.\d{2}% per week \(about [\d,]+\.\d{2} THB of the 500,000\.00 THB portfolio\)$/);
    const contribution = out.risk_contribution_by_symbol as unknown as Record<string, string>;
    expect(contribution.BTC).toMatch(/^BTC: \d+\.\d{2}% of portfolio risk \(weight \d+\.\d{2}%, annual volatility \d+\.\d{2}%\)$/);
    expect(Object.keys(contribution)).toContain("Cash");
    expect(out.max_drawdown).toMatchObject({ peak: "7 Jan 2022", recovery: "21 Jul 2023" });
  });

  it("simulate_allocation_change: risk before and after, weights of both", async () => {
    const { backend, calls } = fixtureBackend();
    const out = output(
      await createTools(backend).run("simulate_allocation_change", { changes: [{ asset_class: "crypto", weight_percent: 5 }] }),
    );
    expect(calls.map((c) => c.path)).toEqual(["/v1/risk", "/v1/risk"]);
    const after = calls[1]!.body.weights as Record<string, number>;
    expect(after["a-btc"]).toBeCloseTo(0.05, 8);
    expect(Object.values(after).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    const byClass = out.weights_by_class as unknown as { asset_class: string; before: string; after: string }[];
    expect(byClass.find((r) => r.asset_class === ASSET_CLASS_LABEL.crypto)).toEqual({ asset_class: ASSET_CLASS_LABEL.crypto, before: "12.00%", after: "5.00%", change: "−7.00%" });
    const vol = (out.comparison as unknown as { metric: string; before: string; after: string; change: string }[]).find((r) => r.metric === "Annual volatility")!;
    expect(Number.parseFloat(vol.after)).toBeLessThan(Number.parseFloat(vol.before));
    expect(vol.change).toMatch(/^−\d+\.\d{2}%$/);
    const sharpe = (out.comparison as unknown as { metric: string; before: string; after: string; change: string }[]).find((r) => r.metric === "Sharpe ratio")!;
    // The change is the difference of the figures shown, so it reads consistently.
    expect(Number(sharpe.change.replace("−", "-"))).toBeCloseTo(Number(sharpe.after) - Number(sharpe.before), 8);
  });

  it("simulate_allocation_change: an asset that is not held is an error the model can relay", async () => {
    const { backend, calls } = fixtureBackend();
    const out = await createTools(backend).run("simulate_allocation_change", { changes: [{ symbol: "SCB", weight_percent: 10 }] });
    expect(out).toEqual({ ok: false, error: expect.stringContaining("does not hold SCB") });
    expect(calls).toEqual([]);
  });

  it("run_optimizer: model weights next to current, in percent", async () => {
    const { backend, calls } = fixtureBackend();
    const out = output(await createTools(backend).run("run_optimizer", { objective: "min_volatility", max_weight_percent: 40 }));
    expect(calls[0]!.body.objective).toBe("min_volatility");
    expect(Object.values(calls[0]!.body.bounds as Record<string, number[]>)[0]).toEqual([0, 0.4]);
    expect(out.objective).toBe(OBJECTIVE_LABEL.min_volatility);
    const weights = out.weights as unknown as { symbol: string; current_weight: string; model_weight: string; difference: string }[];
    expect(weights.find((w) => w.symbol === "AAPL")?.current_weight).toBe("36.00%");
    expect(out.note).toContain("Model weights from past data");
  });

  it("run_optimizer: a target is needed for efficient_risk", async () => {
    const { backend } = fixtureBackend();
    expect(await createTools(backend).run("run_optimizer", { objective: "efficient_risk" })).toEqual({
      ok: false,
      error: expect.stringMatching(/target/i),
    });
  });

  it("run_monte_carlo: baht figures for the chosen horizon", async () => {
    const { backend, calls } = fixtureBackend();
    const out = output(await createTools(backend).run("run_monte_carlo", { horizon_years: 5, monthly_contribution: 10000 }));
    expect(calls[0]!.body).toMatchObject({ horizon_years: 5, monthly_contribution: 10000, initial_value: 500000, n_paths: 10000 });
    expect(out.total_invested).toBe("1,100,000.00 THB");
    expect(out.total_contributions).toBe("600,000.00 THB");
    expect(out.monthly_contribution).toBe("10,000.00 THB");
    expect(out.probability_of_loss).toMatch(/^\d+\.\d{2}%$/);
  });

  it("run_backtest: targets by default, the policies asked for", async () => {
    const { backend, calls } = fixtureBackend();
    const out = output(await createTools(backend).run("run_backtest", { policies: ["buy_and_hold", "yearly"] }));
    expect(calls[0]!.body.policies).toEqual([{ kind: "none" }, { kind: "calendar", frequency: "yearly" }]);
    expect(calls[0]!.body.cost_bps).toBe(15);
    expect(out.weights_used).toBe("the user's target allocation");
    expect((out.policies as unknown as { policy: string }[]).map((p) => p.policy)).toEqual([
      policyLabel({ kind: "none", frequency: null, band: null }),
      policyLabel({ kind: "calendar", frequency: "yearly", band: null }),
    ]);
  });

  it("run_backtest: without targets it falls back to current weights", async () => {
    const { backend } = fixtureBackend({ targets: { weights: {}, band: "0.05" } });
    const out = output(await createTools(backend).run("run_backtest", {}));
    expect(out.weights_used).toBe("the weights held now");
    expect(await createTools(backend).run("run_backtest", { weight_source: "target" })).toMatchObject({ ok: false });
  });

  it("explain_term, unknown tools, bad arguments and failures", async () => {
    const { backend } = fixtureBackend();
    const tools = createTools(backend);
    expect(output(await tools.run("explain_term", { term: "Sortino" })).term).toBe("Sortino ratio");
    // Thai aliases still find the English entry.
    expect(output(await tools.run("explain_term", { term: "ความผันผวน" })).term).toBe("Volatility");
    expect(await tools.run("explain_term", { term: "ดอกเบี้ยบ้าน" })).toMatchObject({ ok: false });
    expect(await tools.run("place_order", {})).toEqual({ ok: false, error: "No tool named place_order" });
    expect(await tools.run("run_monte_carlo", { horizon_years: 7 })).toEqual({ ok: false, error: "Invalid parameters" });

    const broken = createTools({ ...backend, portfolio: () => Promise.reject(new Error("db down")) });
    expect(await broken.run("get_portfolio_summary", {})).toEqual({ ok: false, error: "Could not load the data. Please try again." });
  });

  it("reads the portfolio once per message", async () => {
    const { backend } = fixtureBackend();
    let reads = 0;
    const tools = createTools({ ...backend, portfolio: () => (reads++, backend.portfolio()) });
    await tools.run("get_portfolio_summary", {});
    await tools.run("get_risk_metrics", {});
    expect(reads).toBe(1);
  });
});
