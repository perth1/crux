import { describe, expect, it } from "vitest";

import { initialTrade, withPrice, withQuantity, withValue, type TradeInputs } from "@/lib/transactions/linked";

const empty: TradeInputs = { value: "", price: "", quantity: "" };

describe("linked trade inputs", () => {
  it("value then price gives the quantity", () => {
    let t = withValue(empty, "35,500");
    expect(t.quantity).toBe("");
    t = withPrice(t, "35.50");
    expect(t).toEqual({ value: "35,500", price: "35.50", quantity: "1000" });
  });

  it("changing the value recomputes the quantity", () => {
    const t = withValue({ value: "35500", price: "35.50", quantity: "1000" }, "71000");
    expect(t.quantity).toBe("2000");
  });

  it("changing the price recomputes the quantity from the value", () => {
    const t = withPrice({ value: "10000", price: "40", quantity: "250" }, "50");
    expect(t.quantity).toBe("200");
    expect(t.value).toBe("10000");
  });

  it("changing the quantity recomputes the value", () => {
    const t = withQuantity({ value: "10000", price: "40", quantity: "250" }, "300");
    expect(t.value).toBe("12000");
  });

  it("quantity then price fills the value when none was typed", () => {
    const t = withPrice(withQuantity(empty, "10"), "300.10");
    expect(t).toEqual({ value: "3001", price: "300.10", quantity: "10" });
  });

  it("rounds the quantity down to 8 decimals and never uses exponent notation", () => {
    expect(withPrice(withValue(empty, "1000"), "46831.52").quantity).toBe("0.02135313");
    expect(withPrice(withValue(empty, "0.01"), "100000").quantity).toBe("0.0000001");
  });

  it("clearing the value clears the quantity; invalid input leaves the other field alone", () => {
    const full = { value: "100", price: "10", quantity: "10" };
    expect(withValue(full, "").quantity).toBe("");
    expect(withValue(full, "1x").quantity).toBe("10");
    expect(withPrice(full, "0").quantity).toBe("10");
  });

  it("restores the value from a saved quantity and price", () => {
    expect(initialTrade("10", "338.65").value).toBe("3386.5");
    expect(initialTrade("", "").value).toBe("");
  });
});
