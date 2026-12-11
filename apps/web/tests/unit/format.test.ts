import { describe, expect, it } from "vitest";

import {
  formatDate,
  formatCompact,
  formatNumber,
  formatPercent,
  formatRatio,
  formatSignedChange,
  formatTHB,
} from "@/lib/format";

describe("formatNumber", () => {
  it("adds thousands separators and 2 decimals by default", () => {
    expect(formatNumber(1234567.891)).toBe("1,234,567.89");
    expect(formatNumber(1000000)).toBe("1,000,000.00");
    expect(formatNumber(0)).toBe("0.00");
  });

  it("uses a typographic minus for negatives", () => {
    expect(formatNumber(-1234.5)).toBe("−1,234.50");
  });

  it("formats decimal strings exactly, without float rounding errors", () => {
    expect(formatNumber("12345678901234567.125", 3)).toBe("12,345,678,901,234,567.125");
    expect(formatNumber("0.105", 2)).toBe("0.11");
  });

  it("supports custom decimals", () => {
    expect(formatNumber(10.5, 0)).toBe("11");
    expect(formatNumber(0.12345678, 8)).toBe("0.12345678");
  });

  it("returns a placeholder for missing or invalid input", () => {
    expect(formatNumber(null)).toBe("—");
    expect(formatNumber(undefined)).toBe("—");
    expect(formatNumber(Number.NaN)).toBe("—");
    expect(formatNumber(Number.POSITIVE_INFINITY)).toBe("—");
    expect(formatNumber("abc")).toBe("—");
    expect(formatNumber("")).toBe("—");
  });
});

describe("formatTHB", () => {
  it("appends บาท", () => {
    expect(formatTHB(1000000)).toBe("1,000,000.00 บาท");
    expect(formatTHB("1234567.89")).toBe("1,234,567.89 บาท");
  });

  it("returns a bare placeholder for invalid input", () => {
    expect(formatTHB(null)).toBe("—");
  });
});

describe("formatPercent", () => {
  it("takes a ratio and shows 2 decimals", () => {
    expect(formatPercent(0.055)).toBe("5.50%");
    expect(formatPercent(1)).toBe("100.00%");
    expect(formatPercent("0.12345")).toBe("12.35%");
    expect(formatPercent(-0.031)).toBe("−3.10%");
  });
});

describe("formatRatio", () => {
  it("shows 2 decimals", () => {
    expect(formatRatio(0.8512)).toBe("0.85");
  });
});

describe("formatCompact", () => {
  it("abbreviates for chart axes", () => {
    expect(formatCompact(1234567)).toBe("1.2M");
    expect(formatCompact(1500)).toBe("1.5K");
  });
});

describe("formatSignedChange", () => {
  it("marks gains with + and ▲", () => {
    expect(formatSignedChange(1234.5, "thb")).toEqual({
      text: "+1,234.50 บาท",
      arrow: "▲",
      direction: "up",
    });
  });

  it("marks losses with − and ▼", () => {
    expect(formatSignedChange(-0.055, "percent")).toEqual({
      text: "−5.50%",
      arrow: "▼",
      direction: "down",
    });
  });

  it("treats values that round to zero as flat", () => {
    expect(formatSignedChange(0)).toEqual({ text: "0.00", arrow: "", direction: "flat" });
    expect(formatSignedChange(-0.001)).toEqual({ text: "0.00", arrow: "", direction: "flat" });
    expect(formatSignedChange(0.004)).toEqual({ text: "0.00", arrow: "", direction: "flat" });
  });

  it("returns a placeholder for invalid input", () => {
    expect(formatSignedChange(undefined)).toEqual({ text: "—", arrow: "", direction: "flat" });
  });
});

describe("formatDate", () => {
  it("formats in Bangkok time with a Buddhist-era year", () => {
    // 17:30 UTC on 10 Dec is already 11 Dec in Bangkok (UTC+7).
    expect(formatDate("2026-12-10T17:30:00Z")).toBe("11 ธ.ค. 2569");
  });

  it("returns the placeholder for missing or invalid input", () => {
    expect(formatDate(null)).toBe("—");
    expect(formatDate("not a date")).toBe("—");
  });
});
