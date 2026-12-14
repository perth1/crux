import { describe, expect, it } from "vitest";

import { currentPortfolioId } from "@/components/layout/nav";
import { PortfolioId, PortfolioInput } from "@/lib/portfolios/schema";
import { percentToRatio, ProfileInput, ratioToPercent } from "@/lib/profile/schema";

describe("PortfolioInput", () => {
  it("trims the name and turns an empty description into null", () => {
    expect(PortfolioInput.parse({ name: "  พอร์ตเกษียณ  ", description: "   " })).toEqual({
      name: "พอร์ตเกษียณ",
      description: null,
    });
  });

  it("rejects blank and over-long names with clear messages", () => {
    const blank = PortfolioInput.safeParse({ name: "   " });
    expect(blank.success).toBe(false);
    expect(blank.error?.issues[0]?.message).toBe("Name the portfolio");
    expect(PortfolioInput.safeParse({ name: "ก".repeat(61) }).success).toBe(false);
    expect(PortfolioInput.safeParse({ name: "ก".repeat(60) }).success).toBe(true);
  });

  it("limits the description to 280 characters", () => {
    expect(PortfolioInput.safeParse({ name: "A", description: "x".repeat(281) }).success).toBe(false);
  });
});

describe("PortfolioId", () => {
  it("accepts UUIDs only", () => {
    expect(PortfolioId.safeParse("aaaaaaaa-0000-4000-8000-000000000001").success).toBe(true);
    expect(PortfolioId.safeParse("1 or 1=1").success).toBe(false);
  });
});

describe("risk-free rate conversion (decimal.js, no float)", () => {
  it("converts percent to a 4-decimal ratio exactly", () => {
    expect(percentToRatio("2.5")).toBe("0.0250");
    expect(percentToRatio("0.07")).toBe("0.0007");
    expect(percentToRatio("20")).toBe("0.2000");
  });

  it("converts a stored ratio back to a 2-decimal percent", () => {
    expect(ratioToPercent(0.02)).toBe("2.00");
    expect(ratioToPercent("0.0725")).toBe("7.25");
  });

  it("validates the input range and precision", () => {
    expect(ProfileInput.parse({ displayName: "", riskFreeRate: "2.25" })).toEqual({
      displayName: null,
      riskFreeRate: "0.0225",
    });
    for (const bad of ["-1", "20.01", "2.255", "abc", ""]) {
      expect(ProfileInput.safeParse({ displayName: "", riskFreeRate: bad }).success, bad).toBe(false);
    }
  });
});

describe("currentPortfolioId", () => {
  const id = "aaaaaaaa-0000-4000-8000-000000000001";
  it("reads the id from portfolio routes", () => {
    expect(currentPortfolioId(`/p/${id}`)).toBe(id);
    expect(currentPortfolioId(`/p/${id}/holdings`)).toBe(id);
  });
  it("returns null elsewhere", () => {
    expect(currentPortfolioId("/dashboard")).toBeNull();
    expect(currentPortfolioId("/p/not-a-uuid")).toBeNull();
  });
});
