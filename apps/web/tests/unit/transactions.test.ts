import { describe, expect, it } from "vitest";

import type { AssetRef, TransactionRow } from "@/lib/transactions/data";
import {
  bangkokToday,
  parseDecimal,
  tradedAtOf,
  TransactionInput,
  transactionFieldErrors,
} from "@/lib/transactions/schema";
import { cashEffect, displayAmounts, toEditable } from "@/lib/transactions/view";

const ASSET_ID = "6f9619ff-8b86-4d11-b42d-00c04fc964ff";

const form = (over: Record<string, string>) => ({
  type: "buy",
  assetId: ASSET_ID,
  symbol: "",
  currency: "",
  date: "2026-12-01",
  quantity: "1,000",
  price: "35.50",
  fee: "39.76",
  amount: "",
  fx: "",
  unit: "baht",
  note: "",
  ...over,
});

describe("parseDecimal", () => {
  it("accepts commas and spaces, keeps the exact digits", () => {
    expect(parseDecimal("1,234.5000")).toBe("1234.5000");
    expect(parseDecimal(" 0.00000001 ")).toBe("0.00000001");
  });
  it("empty is null, junk is undefined", () => {
    expect(parseDecimal("")).toBeNull();
    expect(parseDecimal(undefined)).toBeNull();
    for (const bad of ["-1", "1e5", "abc", "1.2.3", "0.12345678901", "1".repeat(19)]) {
      expect(parseDecimal(bad)).toBeUndefined();
    }
  });
});

describe("TransactionInput", () => {
  it("parses a buy into decimal strings", () => {
    const r = TransactionInput.safeParse(form({}));
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({ type: "buy", quantity: "1000", price: "35.50", fee: "39.76", note: null });
  });

  it("needs an asset, a quantity and a price for a buy", () => {
    const r = TransactionInput.safeParse(form({ assetId: "", quantity: "0", price: "" }));
    expect(r.success).toBe(false);
    const errors = transactionFieldErrors(r.error!);
    expect(Object.keys(errors).sort()).toEqual(["asset", "price", "quantity"]);
  });

  it("accepts a provider symbol in place of a catalog id", () => {
    const r = TransactionInput.safeParse(form({ assetId: "", symbol: "pltr" }));
    expect(r.data?.symbol).toBe("PLTR");
  });

  it("a deposit needs a currency and an amount, not an asset", () => {
    expect(TransactionInput.safeParse(form({ type: "deposit", assetId: "", currency: "THB", amount: "50000" })).success).toBe(true);
    const r = TransactionInput.safeParse(form({ type: "deposit", assetId: "", amount: "" }));
    expect(Object.keys(transactionFieldErrors(r.error!)).sort()).toEqual(["amount", "currency"]);
  });

  it("dividends and fees cannot be entered by hand (dividends are booked automatically)", () => {
    for (const type of ["dividend", "fee"]) {
      const r = TransactionInput.safeParse(form({ type, amount: "120" }));
      expect(transactionFieldErrors(r.error!).type).toBe("Choose a transaction type");
    }
  });

  it("rejects a future date and an invalid number", () => {
    const r = TransactionInput.safeParse(form({ date: "2999-01-01", price: "3,5x" }));
    const errors = transactionFieldErrors(r.error!);
    expect(errors.date).toBe("The date can't be in the future");
    expect(errors.price).toBeDefined();
  });

  it("rejects a zero FX override", () => {
    expect(transactionFieldErrors(TransactionInput.safeParse(form({ fx: "0" })).error!).fx).toBeDefined();
  });
});

describe("dates", () => {
  it("today is the Bangkok calendar day", () => {
    expect(bangkokToday(new Date("2026-12-11T18:30:00Z"))).toBe("2026-12-12");
  });
  it("trade dates are stored at noon Bangkok time", () => {
    expect(tradedAtOf("2026-12-01")).toBe("2026-12-01T12:00:00+07:00");
  });
});

const asset = (over: Partial<AssetRef>): AssetRef => ({
  id: "a",
  providerSymbol: "PTT.BK",
  displaySymbol: "PTT",
  name: "PTT",
  assetClass: "th_equity",
  currency: "THB",
  ...over,
});

const row = (over: Partial<TransactionRow>): TransactionRow => ({
  id: "t",
  portfolioId: "p",
  type: "buy",
  asset: asset({}),
  quantity: "1000.0000000000",
  price: "35.5000000000",
  fee: "39.7600000000",
  amount: "0.0000000000",
  fxRateToThb: "1.0000000000",
  tradedAt: "2026-12-01T05:00:00+00:00",
  createdAt: "2026-12-01T05:00:00+00:00",
  note: null,
  isAuto: false,
  ...over,
});

describe("view helpers", () => {
  it("cash effect matches the v_transaction_legs view", () => {
    expect(cashEffect(row({})).toString()).toBe("-35539.76");
    expect(cashEffect(row({ type: "sell" })).toString()).toBe("35460.24");
    expect(cashEffect(row({ type: "dividend", quantity: "0", price: "0", fee: "0", amount: "120" })).toString()).toBe("120");
    expect(cashEffect(row({ type: "deposit", quantity: "500", price: "1", fee: "0" })).toString()).toBe("500");
    expect(cashEffect(row({ type: "withdraw", quantity: "500", price: "1", fee: "0" })).toString()).toBe("-500");
  });

  it("shows gold in baht-weight", () => {
    const gold = row({ asset: asset({ assetClass: "gold" }), quantity: "0.9459038372", price: "84575.1934337879", fee: "0" });
    expect(displayAmounts(gold)).toEqual({ quantity: "2", price: "40000" });
  });

  it("reopens gold entered in baht-weight in baht-weight", () => {
    const gold = row({ asset: asset({ assetClass: "gold" }), quantity: "0.9459038372", price: "84575.1934337879", fee: "0" });
    const e = toEditable(gold);
    expect(e.values).toMatchObject({ unit: "baht", quantity: "2", price: "40000", fee: "", date: "2026-12-01" });
  });

  it("edits gold entered in ounces in ounces, unrounded", () => {
    const gold = row({ asset: asset({ assetClass: "gold" }), quantity: "0.5", price: "2650.1234", fee: "0" });
    expect(toEditable(gold).values).toMatchObject({ unit: "oz", quantity: "0.5", price: "2650.1234" });
  });

  it("reopens tiny amounts as plain decimals the form accepts, never 5e-7", () => {
    const btc = row({ asset: asset({ assetClass: "crypto", currency: "USD" }), quantity: "0.0000005000", price: "95000", fee: "0.0000001000" });
    const v = toEditable(btc).values;
    expect(v).toMatchObject({ quantity: "0.0000005", fee: "0.0000001" });
    expect(TransactionInput.shape.quantity.safeParse(v.quantity).success).toBe(true);
  });

  it("edits a deposit as an amount in its currency", () => {
    const deposit = row({ type: "deposit", asset: asset({ assetClass: "cash", currency: "USD" }), quantity: "5000", price: "1", fee: "0", fxRateToThb: "34" });
    expect(toEditable(deposit).values).toMatchObject({ amount: "5000", currency: "USD", fx: "34", quantity: "" });
    expect(toEditable(deposit).asset).toBeNull();
  });
});

describe("hidden fields", () => {
  it("a non-gold row posts an empty unit", () => {
    const r = TransactionInput.safeParse(form({ type: "deposit", assetId: "", currency: "THB", amount: "1", unit: "" }));
    expect(r.success).toBe(true);
  });
});
