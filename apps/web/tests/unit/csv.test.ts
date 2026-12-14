import { describe, expect, it } from "vitest";

import {
  CSV_TEMPLATE,
  classifyRecord,
  normalizeDate,
  parseCsv,
  readTransactionsCsv,
  toFormValues,
  toTransactionsCsv,
} from "@/lib/transactions/csv";
import type { TransactionRow } from "@/lib/transactions/data";
import { TransactionInput } from "@/lib/transactions/schema";

describe("parseCsv", () => {
  it("reads quoted fields, escaped quotes, CRLF, a BOM and skips blank lines", () => {
    const rows = parseCsv('﻿a,b,c\r\n1,"x, y","say ""hi"""\r\n\r\n2,"two\nlines",3\n');
    expect(rows.map((r) => r.cells)).toEqual([
      ["a", "b", "c"],
      ["1", "x, y", 'say "hi"'],
      ["2", "two\nlines", "3"],
    ]);
    expect(rows.map((r) => r.line)).toEqual([1, 2, 4]);
  });

  it("reads a last row without a newline", () => {
    expect(parseCsv("a,b\n1,2").map((r) => r.cells)).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});

describe("normalizeDate", () => {
  it("accepts ISO and day-first dates in either era", () => {
    expect(normalizeDate("2026-01-05")).toBe("2026-01-05");
    expect(normalizeDate("2026-1-5")).toBe("2026-01-05");
    expect(normalizeDate("5/1/2026")).toBe("2026-01-05");
    expect(normalizeDate("05/01/2569")).toBe("2026-01-05");
    expect(normalizeDate("2569-01-05")).toBe("2026-01-05");
  });

  it("rejects impossible dates and other formats", () => {
    expect(normalizeDate("2026-02-30")).toBeNull();
    expect(normalizeDate("31/04/2026")).toBeNull();
    expect(normalizeDate("Jan 5 2026")).toBeNull();
    expect(normalizeDate("")).toBeNull();
  });
});

describe("readTransactionsCsv", () => {
  it("maps Thai headers and keeps unknown columns out", () => {
    const res = readTransactionsCsv("วันที่,ประเภท,สัญลักษณ์,จำนวน,ราคา,อื่นๆ\n2026-01-06,ซื้อ,PTT,100,34.25,x\n");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.records[0]!.values).toMatchObject({ date: "2026-01-06", type: "ซื้อ", symbol: "PTT", quantity: "100", price: "34.25" });
    expect(res.records[0]!.line).toBe(2);
  });

  it("needs date and type columns and at least one row", () => {
    expect(readTransactionsCsv("symbol,quantity\nPTT,1\n")).toMatchObject({ ok: false });
    expect(readTransactionsCsv("date,type\n")).toMatchObject({ ok: false, message: "The file has no transactions" });
    expect(readTransactionsCsv("")).toMatchObject({ ok: false, message: "The file is empty" });
  });

  it("refuses more rows than one import takes", () => {
    const body = Array.from({ length: 2001 }, () => "2026-01-05,deposit,,,,,1,THB").join("\n");
    expect(readTransactionsCsv(`date,type,symbol,quantity,price,fee,amount,currency\n${body}`)).toMatchObject({ ok: false });
  });
});

describe("classifyRecord / toFormValues", () => {
  const values = (over: Record<string, string>) => {
    const res = readTransactionsCsv(`${Object.keys(over).join(",")}\n${Object.values(over).join(",")}\n`);
    if (!res.ok) throw new Error(res.message);
    return res.records[0]!.values;
  };

  it("reads Thai type names and cash rows by currency or symbol", () => {
    expect(classifyRecord(values({ date: "2026-01-05", type: "ฝากเงิน", currency: "thb", amount: "100" }))).toMatchObject({
      ok: true,
      type: "deposit",
      currency: "THB",
      symbol: null,
    });
    expect(classifyRecord(values({ date: "2026-01-05", type: "withdraw", symbol: "CASH-USD", amount: "5" }))).toMatchObject({
      ok: true,
      currency: "USD",
    });
    expect(classifyRecord(values({ date: "2026-01-05", type: "ขาย", symbol: "aapl" }))).toMatchObject({
      ok: true,
      type: "sell",
      symbol: "AAPL",
    });
  });

  it("explains rows it cannot take", () => {
    const msg = (v: Record<string, string>) => {
      const c = classifyRecord(values(v));
      return c.ok ? null : c.message;
    };
    expect(msg({ date: "2026-01-05", type: "dividend", symbol: "PTT" })).toContain("automatically");
    expect(msg({ date: "2026-01-05", type: "transfer" })).toContain("Unknown type");
    expect(msg({ date: "2026-13-05", type: "buy", symbol: "PTT" })).toContain("Invalid date");
    expect(msg({ date: "2026-01-05", type: "buy" })).toContain("need a symbol");
    expect(msg({ date: "2026-01-05", type: "deposit", currency: "EUR" })).toContain("THB or USD");
    expect(msg({ date: "2026-01-05", type: "buy", symbol: "GOLD", unit: "kg" })).toContain("Invalid unit");
  });

  it("produces form values that the form's own validation accepts", () => {
    const v = values({ date: "05/01/2569", type: "buy", symbol: "PTT", quantity: "\"1,000\"", price: "34.25", fee: "53.40" }); // Excel quotes a grouped number
    const check = classifyRecord(v);
    if (!check.ok) throw new Error(check.message);
    const input = TransactionInput.safeParse(toFormValues(v, check, "00000000-0000-4000-8000-000000000001"));
    expect(input.success).toBe(true);
    expect(input.data).toMatchObject({ type: "buy", date: "2026-01-05", quantity: "1000", price: "34.25", fee: "53.40", unit: "baht" });
  });

  it("takes a deposit amount from the quantity column when amount is blank", () => {
    const v = values({ date: "2026-01-05", type: "deposit", currency: "THB", quantity: "5000" });
    const check = classifyRecord(v);
    if (!check.ok) throw new Error(check.message);
    expect(toFormValues(v, check, null).amount).toBe("5000");
  });
});

describe("toTransactionsCsv", () => {
  const asset = (id: string, displaySymbol: string, assetClass: TransactionRow["asset"]["assetClass"], currency: "THB" | "USD") => ({
    id,
    providerSymbol: displaySymbol,
    displaySymbol,
    name: displaySymbol,
    assetClass,
    currency,
  });
  const row = (over: Partial<TransactionRow>): TransactionRow => ({
    id: "t",
    portfolioId: "p",
    type: "buy",
    asset: asset("ptt", "PTT", "th_equity", "THB"),
    quantity: "100.0000000000",
    price: "34.2500000000",
    fee: "0.0000000000",
    amount: "0.0000000000",
    fxRateToThb: "1.00000000",
    tradedAt: "2026-01-06T05:00:00+00:00",
    createdAt: "2026-01-06T05:00:00+00:00",
    note: null,
    isAuto: false,
    ...over,
  });

  it("writes oldest first, skips automatic dividends and protects notes from formulas", () => {
    const csv = toTransactionsCsv([
      row({ id: "b", type: "sell", quantity: "50", tradedAt: "2026-02-03T05:00:00+00:00", note: '=HYPERLINK("x")' }),
      row({ id: "d", type: "dividend", isAuto: true, amount: "90", tradedAt: "2026-01-20T05:00:00+00:00" }),
      row({
        id: "a",
        type: "deposit",
        asset: asset("cash-usd", "USD", "cash", "USD"),
        quantity: "1000",
        price: "1",
        fxRateToThb: "33.80000000",
        note: "ออม, ทุกเดือน",
      }),
    ]);
    expect(csv.split("\r\n")).toEqual([
      "date,type,symbol,quantity,price,fee,amount,currency,fx_rate,unit,note",
      '2026-01-06,deposit,,,,,1000,USD,33.8,,"ออม, ทุกเดือน"',
      `2026-02-03,sell,PTT,50,34.25,,,THB,,,"'=HYPERLINK(""x"")"`,
      "",
    ]);
  });

  it("round-trips through the importer", () => {
    const csv = toTransactionsCsv([
      row({ asset: asset("gold", "GOLD", "gold", "THB"), quantity: "0.4895436000", price: "130000" }),
    ]);
    const res = readTransactionsCsv(csv);
    if (!res.ok) throw new Error(res.message);
    const v = res.records[0]!.values;
    const check = classifyRecord(v);
    if (!check.ok) throw new Error(check.message);
    const input = TransactionInput.parse(toFormValues(v, check, "00000000-0000-4000-8000-000000000001"));
    expect(input).toMatchObject({ type: "buy", date: "2026-01-06", quantity: "0.4895436", price: "130000", unit: "oz" });
  });
});

describe("CSV_TEMPLATE", () => {
  it("is a valid file whose every row passes the record check", () => {
    const res = readTransactionsCsv(CSV_TEMPLATE);
    if (!res.ok) throw new Error(res.message);
    expect(res.records).toHaveLength(6);
    for (const r of res.records) expect(classifyRecord(r.values).ok).toBe(true);
  });
});
