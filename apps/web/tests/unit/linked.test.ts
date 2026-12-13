import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";

import {
  initialTrade,
  withPrice,
  withQuantity,
  withValue,
  type TradeField,
  type TradeInputs,
} from "@/lib/transactions/linked";

const empty: TradeInputs = { value: "", price: "", quantity: "", typed: [] };
const state = (value: string, price: string, quantity: string, typed: TradeField[]): TradeInputs => ({
  value,
  price,
  quantity,
  typed,
});
const fields = ({ value, price, quantity }: TradeInputs) => ({ value, price, quantity });

describe("linked trade inputs", () => {
  it("value then price gives the quantity", () => {
    let t = withValue(empty, "35,500");
    expect(t.quantity).toBe("");
    t = withPrice(t, "35.50");
    expect(fields(t)).toEqual({ value: "35,500", price: "35.50", quantity: "1000" });
  });

  it("changing the value recomputes the computed quantity", () => {
    const t = withValue(state("35500", "35.50", "1000", ["price", "value"]), "71000");
    expect(t.quantity).toBe("2000");
  });

  it("changing the price recomputes the quantity from a typed value", () => {
    const t = withPrice(state("10000", "40", "250", ["price", "value"]), "50");
    expect(fields(t)).toEqual({ value: "10000", price: "50", quantity: "200" });
  });

  it("changing a typed quantity recomputes the value when the value was computed", () => {
    const t = withQuantity(state("10000", "40", "250", ["quantity", "price"]), "300");
    expect(t.value).toBe("12000");
  });

  it("quantity then price fills the value", () => {
    const t = withPrice(withQuantity(empty, "10"), "300.10");
    expect(fields(t)).toEqual({ value: "3001", price: "300.10", quantity: "10" });
  });

  // SOFI on a broker slip: paid 236.13 USD for 14.0760059 shares, printed price 16.775 (rounded).
  it("value and quantity from a slip give the exact price, in either order", () => {
    const valueFirst = withQuantity(withValue(empty, "236.13"), "14.0760059");
    const quantityFirst = withValue(withQuantity(empty, "14.0760059"), "236.13");
    for (const t of [valueFirst, quantityFirst]) {
      expect(fields(t)).toEqual({ value: "236.13", price: "16.7753552873", quantity: "14.0760059" });
      // quantity x price comes back to the amount paid, so cash and cost match the slip
      expect(new Decimal(t.quantity).mul(t.price).toDecimalPlaces(2).toFixed(2)).toBe("236.13");
    }
  });

  it("correcting the quantity after value and rounded price keeps the value and fixes the price", () => {
    let t = withPrice(withValue(empty, "236.13"), "16.775");
    expect(t.quantity).toBe("14.07630402"); // drifts from the broker's 14.0760059
    t = withQuantity(t, "14.0760059");
    expect(fields(t)).toEqual({ value: "236.13", price: "16.7753552873", quantity: "14.0760059" });
  });

  it("editing the price after value and quantity recomputes the one typed earlier", () => {
    const t = withPrice(state("236.13", "16.7753552873", "14.0760059", ["quantity", "value"]), "16.775");
    expect(fields(t)).toEqual({ value: "236.12", price: "16.775", quantity: "14.0760059" });
  });

  it("rounds the quantity down to 8 decimals and never uses exponent notation", () => {
    expect(withPrice(withValue(empty, "1000"), "46831.52").quantity).toBe("0.02135313");
    expect(withPrice(withValue(empty, "0.01"), "100000").quantity).toBe("0.0000001");
  });

  it("clearing a field clears what was computed from it; invalid input leaves it alone", () => {
    const full = state("100", "10", "10", ["price", "value"]);
    expect(withValue(full, "").quantity).toBe("");
    expect(withValue(full, "1x").quantity).toBe("10");
    expect(withPrice(full, "0").quantity).toBe("10");
  });

  it("restores the value from a saved quantity and price", () => {
    expect(initialTrade("10", "338.65").value).toBe("3386.5");
    expect(initialTrade("14.0760059", "16.7753552873").value).toBe("236.13");
    expect(initialTrade("", "").value).toBe("");
  });

  it("a saved trade is anchored on value and quantity", () => {
    // fixing a quantity saved from the rounded slip price keeps the amount paid
    const fixed = withQuantity(initialTrade("14.07630402", "16.775"), "14.0760059");
    expect(fields(fixed)).toEqual({ value: "236.13", price: "16.7753552873", quantity: "14.0760059" });
    expect(fields(withValue(initialTrade("10", "338.65"), "3390"))).toEqual({
      value: "3390",
      price: "339",
      quantity: "10",
    });
    // editing the price keeps the quantity
    expect(fields(withPrice(initialTrade("10", "338.65"), "340"))).toEqual({
      value: "3400",
      price: "340",
      quantity: "10",
    });
  });
});
