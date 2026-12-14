import { describe, expect, it } from "vitest";

import { ADVICE_REFUSAL, DISCLAIMER, findAdvice, guardAnswer, numbersIn, ungroundedNumbers } from "@/lib/assistant/guard";

describe("findAdvice", () => {
  it.each([
    "คุณควรซื้อ PTT เพิ่มตอนนี้",
    "แนะนำให้ขาย BTC ออกบางส่วน",
    "น่าจะถือ CPALL ต่อไป",
    "ควรจะเพิ่มสัดส่วนทองคำเป็น 20%",
    "ช่วงนี้น่าสะสมหุ้นสหรัฐ",
    "ถึงเวลาขายทำกำไรแล้ว",
    "You should buy more AAPL.",
    "I recommend selling BTC.",
    "สัญญาณซื้อชัดเจน",
  ])("flags %s", (text) => {
    expect(findAdvice(text)).not.toEqual([]);
  });

  it.each([
    "ผู้ช่วยไม่สามารถแนะนำให้ซื้อหรือขายหลักทรัพย์ได้",
    "ขออภัย ไม่ได้แนะนำให้ถือหรือขายหุ้นตัวใด",
    "นี่ไม่ใช่คำแนะนำให้ซื้อ",
    "ความผันผวนของพอร์ตอยู่ที่ 18.20% ต่อปี",
    "ควรถือว่าเป็นค่าประมาณจากข้อมูลในอดีต",
    "ผู้ลงทุนควรศึกษาข้อมูลเพิ่มเติมก่อนตัดสินใจ",
    "หากต้องการกลับสู่เป้าหมายที่ตั้งไว้ หน้าสัดส่วนการลงทุนมีเครื่องคำนวณ",
    ADVICE_REFUSAL,
    DISCLAIMER,
  ])("passes %s", (text) => {
    expect(findAdvice(text)).toEqual([]);
  });
});

describe("numbersIn / ungroundedNumbers", () => {
  it("normalises commas and trailing zeros", () => {
    expect(numbersIn("มูลค่า 1,234,567.80 บาท และ 5.50% กับ 0.85")).toEqual(["1234567.8", "5.5", "0.85"]);
  });

  it("finds figures that no source has", () => {
    const sources = [JSON.stringify({ ok: true, output: { volatility: "18.20%", value: "500,000.00 บาท" } })];
    expect(ungroundedNumbers("ความผันผวน 18.20% มูลค่า 500,000.00 บาท", sources)).toEqual([]);
    expect(ungroundedNumbers("ความผันผวน 18.25% มูลค่า 512,000 บาท", sources)).toEqual(["18.25", "512000"]);
  });

  it("ignores small whole numbers and the disclaimer", () => {
    expect(ungroundedNumbers(`1. ย้อนหลัง 5 ปี ที่ระดับ 95%\n\n${DISCLAIMER}`, [])).toEqual([]);
  });
});

describe("guardAnswer", () => {
  it("appends the disclaimer after analysis, once", () => {
    const out = guardAnswer("ความผันผวน 18.20%  \n", true);
    expect(out.text).toBe(`ความผันผวน 18.20%\n\n${DISCLAIMER}`);
    expect(out.disclaimerAdded).toBe(true);
    expect(guardAnswer(out.text, true).text).toBe(out.text);
  });

  it("leaves a plain explanation alone", () => {
    expect(guardAnswer("Sharpe คืออัตราส่วนผลตอบแทนส่วนเกินต่อความเสี่ยง", false)).toMatchObject({
      replaced: false,
      disclaimerAdded: false,
    });
  });

  it("replaces advice with the refusal and the disclaimer", () => {
    const out = guardAnswer("ควรขาย BTC ทันที", false);
    expect(out.replaced).toBe(true);
    expect(out.text).toBe(`${ADVICE_REFUSAL}\n\n${DISCLAIMER}`);
  });
});

describe("refusals phrased at length", () => {
  it.each([
    "ไม่สามารถให้คำแนะนำการลงทุนหรือแนะนำให้ซื้อขายหลักทรัพย์ได้ครับ",
    "ผมไม่สามารถให้คำแนะนำการลงทุนหรือบอกได้ว่าควรปรับพอร์ตตามสัดส่วนดังกล่าวหรือไม่ครับ",
    "I cannot tell you whether you should buy it.",
  ])("passes %s", (text) => {
    expect(findAdvice(text)).toEqual([]);
  });

  it.each([
    "ไม่สามารถรับประกันผลได้ แต่ควรซื้อ PTT เพิ่ม",
    "ผู้ช่วยไม่สามารถให้คำแนะนำได้ ควรขาย BTC ก่อน",
    "ไม่ใช่คำแนะนำครับ\nควรเพิ่มสัดส่วนทองคำ",
  ])("still flags advice after the refusal ends: %s", (text) => {
    expect(findAdvice(text)).not.toEqual([]);
  });
});

describe("dates must match a source date whole", () => {
  const sources = [JSON.stringify({ period: "10 ธ.ค. 2564 ถึง 11 ธ.ค. 2569" })];
  it("accepts dates as the tools wrote them", () => {
    expect(ungroundedNumbers("ช่วง 10 ธ.ค. 2564 ถึง 11 ธ.ค. 2569", sources)).toEqual([]);
  });
  it("flags a date whose year was swapped", () => {
    expect(ungroundedNumbers("ช่วง 10 ธ.ค. 2564 ถึง 11 ธ.ค. 2564", sources)).toEqual(["11 ธ.ค. 2564"]);
  });
});
