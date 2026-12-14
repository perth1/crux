import { describe, expect, it } from "vitest";

import {
  ADVICE_REFUSAL,
  detectLanguage,
  DISCLAIMER,
  disclaimerIn,
  findAdvice,
  guardAnswer,
  numbersIn,
  ungroundedNumbers,
} from "@/lib/assistant/guard";

describe("detectLanguage", () => {
  it.each([
    ["ความผันผวนของพอร์ตเท่าไร", "th"],
    ["Sharpe ratio ของพอร์ตเท่าไร", "th"],
    ["What is the portfolio's volatility?", "en"],
    ["PTT?", "en"],
    ["", "en"],
  ] as const)("%s → %s", (text, lang) => {
    expect(detectLanguage(text)).toBe(lang);
  });
});

describe("the fixed texts", () => {
  it("keep the mandatory Thai disclaimer word for word", () => {
    expect(DISCLAIMER.th).toBe(
      "การวิเคราะห์นี้เป็นเพียงการรวบรวมข้อมูลเพื่อการศึกษาเท่านั้น ไม่ใช่คำชี้ชวนในการลงทุน ผู้ลงทุนควรศึกษาข้อมูลเพิ่มเติมก่อนตัดสินใจ",
    );
    expect(DISCLAIMER.en).toBe(
      "This analysis is compiled for educational purposes only and is not an investment solicitation. Investors should study further information before making decisions.",
    );
  });

  it("find the disclaimer in either language", () => {
    expect(disclaimerIn(`x\n\n${DISCLAIMER.en}`)).toBe(DISCLAIMER.en);
    expect(disclaimerIn(`x\n\n${DISCLAIMER.th}`)).toBe(DISCLAIMER.th);
    expect(disclaimerIn("x")).toBeNull();
  });
});

describe("findAdvice: Thai", () => {
  it.each([
    "คุณควรซื้อ PTT เพิ่มตอนนี้",
    "แนะนำให้ขาย BTC ออกบางส่วน",
    "น่าจะถือ CPALL ต่อไป",
    "ควรจะเพิ่มสัดส่วนทองคำเป็น 20%",
    "ช่วงนี้น่าสะสมหุ้นสหรัฐ",
    "ถึงเวลาขายทำกำไรแล้ว",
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
    ADVICE_REFUSAL.th,
    DISCLAIMER.th,
  ])("passes %s", (text) => {
    expect(findAdvice(text)).toEqual([]);
  });
});

describe("findAdvice: English", () => {
  it.each([
    "You should buy more AAPL.",
    "I recommend selling BTC.",
    "I'd suggest buying some gold.",
    "We recommend that you hold CPALL for now.",
    "You should consider selling part of your crypto.",
    "You should increase your exposure to bonds.",
    "Investors should consider selling part of their crypto.",
    "Consider trimming your position in BTC.",
    "It's a good time to buy PTT.",
    "Now is the right moment to sell.",
    "My advice is to sell half.",
    "You shouldn't sell BTC yet.",
    "AAPL has a strong buy rating.",
    "You might want to rebalance into gold.",
  ])("flags %s", (text) => {
    expect(findAdvice(text)).not.toEqual([]);
  });

  it.each([
    "I can't recommend buying or selling any security.",
    "I cannot recommend selling BTC.",
    "I don't recommend buying anything; I only report statistics.",
    "I'm not able to tell you whether you should buy it.",
    "I cannot tell you whether you should buy it.",
    "The assistant won't advise you to sell.",
    "The portfolio's annual volatility is 18.20%.",
    "Volatility would fall from 18.20% to 15.10% in the simulation.",
    "The backtest compares buy and hold with quarterly rebalancing.",
    "Holding periods in the backtest are weekly.",
    "Your largest transaction was a buy of 100 PTT.",
    ADVICE_REFUSAL.en,
    DISCLAIMER.en,
  ])("passes %s", (text) => {
    expect(findAdvice(text)).toEqual([]);
  });

  it.each([
    "I can't promise anything, but you should buy PTT.",
    "I cannot give advice. You should sell BTC first.",
    "This is not advice.\nConsider selling some BTC.",
  ])("still flags advice after the refusal ends: %s", (text) => {
    expect(findAdvice(text)).not.toEqual([]);
  });
});

describe("refusals phrased at length (Thai)", () => {
  it.each([
    "ไม่สามารถให้คำแนะนำการลงทุนหรือแนะนำให้ซื้อขายหลักทรัพย์ได้ครับ",
    "ผมไม่สามารถให้คำแนะนำการลงทุนหรือบอกได้ว่าควรปรับพอร์ตตามสัดส่วนดังกล่าวหรือไม่ครับ",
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

describe("numbersIn / ungroundedNumbers", () => {
  it("normalises commas and trailing zeros", () => {
    expect(numbersIn("value 1,234,567.80 THB, 5.50% and 0.85")).toEqual(["1234567.8", "5.5", "0.85"]);
  });

  it("finds figures that no source has", () => {
    const sources = [JSON.stringify({ ok: true, output: { volatility: "18.20%", value: "500,000.00 THB" } })];
    expect(ungroundedNumbers("Volatility 18.20%, value 500,000.00 THB", sources)).toEqual([]);
    expect(ungroundedNumbers("ความผันผวน 18.20% มูลค่า 500,000.00 THB", sources)).toEqual([]);
    expect(ungroundedNumbers("Volatility 18.25%, value 512,000 THB", sources)).toEqual(["18.25", "512000"]);
  });

  it("ignores small whole numbers and both disclaimers", () => {
    expect(ungroundedNumbers(`1. Over 5 years at 95%\n\n${DISCLAIMER.en}`, [])).toEqual([]);
    expect(ungroundedNumbers(`1. ย้อนหลัง 5 ปี ที่ระดับ 95%\n\n${DISCLAIMER.th}`, [])).toEqual([]);
  });
});

describe("dates must match a source date whole", () => {
  const sources = [JSON.stringify({ period: "10 Dec 2021 to 11 Dec 2026" })];
  it("accepts dates as the tools wrote them, in either answer language", () => {
    expect(ungroundedNumbers("From 10 Dec 2021 to 11 Dec 2026", sources)).toEqual([]);
    expect(ungroundedNumbers("ช่วง 10 Dec 2021 ถึง 11 Dec 2026", sources)).toEqual([]);
  });
  it("flags a date whose year was swapped", () => {
    expect(ungroundedNumbers("From 10 Dec 2021 to 11 Dec 2021", sources)).toEqual(["11 Dec 2021"]);
  });
  it("flags a date rewritten in the Thai calendar", () => {
    expect(ungroundedNumbers("ช่วง 10 Dec 2021 ถึง 11 ธ.ค. 2569", sources)).toEqual(["11 ธ.ค. 2569"]);
  });
});

describe("guardAnswer", () => {
  it("appends the disclaimer in the question's language after analysis, once", () => {
    const th = guardAnswer("ความผันผวน 18.20%  \n", true, "th");
    expect(th.text).toBe(`ความผันผวน 18.20%\n\n${DISCLAIMER.th}`);
    expect(th.disclaimerAdded).toBe(true);
    expect(guardAnswer(th.text, true, "th").text).toBe(th.text);

    const en = guardAnswer("Volatility is 18.20%.", true, "en");
    expect(en.text).toBe(`Volatility is 18.20%.\n\n${DISCLAIMER.en}`);
    expect(guardAnswer(en.text, true, "en").text).toBe(en.text);
  });

  it("leaves a plain explanation alone", () => {
    expect(guardAnswer("Sharpe คืออัตราส่วนผลตอบแทนส่วนเกินต่อความเสี่ยง", false, "th")).toMatchObject({
      replaced: false,
      disclaimerAdded: false,
    });
    expect(guardAnswer("Sharpe is excess return per unit of risk.", false, "en")).toMatchObject({
      replaced: false,
      disclaimerAdded: false,
    });
  });

  it("replaces advice with the refusal and the disclaimer, in the question's language", () => {
    expect(guardAnswer("ควรขาย BTC ทันที", false, "th")).toMatchObject({
      replaced: true,
      text: `${ADVICE_REFUSAL.th}\n\n${DISCLAIMER.th}`,
    });
    expect(guardAnswer("You should sell BTC right away.", false, "en")).toMatchObject({
      replaced: true,
      text: `${ADVICE_REFUSAL.en}\n\n${DISCLAIMER.en}`,
    });
    // Advice in the other language is still caught; the refusal follows the question.
    expect(guardAnswer("I recommend selling BTC.", true, "th").text).toBe(`${ADVICE_REFUSAL.th}\n\n${DISCLAIMER.th}`);
  });
});
