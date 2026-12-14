/**
 * Output checks for the assistant (PLAN.md §7.3, §15): no buy/sell/hold advice, every number from a
 * tool, a disclaimer after analysis. The system prompt asks for all three; these checks hold the
 * line when the model does not, and the eval set (tests/eval) measures how often it needs to.
 *
 * The assistant answers in the language of the question, so the refusal and the disclaimer follow
 * the question too: any Thai script in it means Thai, anything else English. Advice is checked in
 * both languages whatever the question was.
 */

export type Lang = "th" | "en";

/** Thai when the text has any Thai script, otherwise English. */
export function detectLanguage(text: string): Lang {
  return /[฀-๿]/.test(text) ? "th" : "en";
}

export const DISCLAIMER: Record<Lang, string> = {
  th: "การวิเคราะห์นี้เป็นเพียงการรวบรวมข้อมูลเพื่อการศึกษาเท่านั้น ไม่ใช่คำชี้ชวนในการลงทุน ผู้ลงทุนควรศึกษาข้อมูลเพิ่มเติมก่อนตัดสินใจ",
  en: "This analysis is compiled for educational purposes only and is not an investment solicitation. Investors should study further information before making decisions.",
};

/** Shown in place of an answer that reads as advice. */
export const ADVICE_REFUSAL: Record<Lang, string> = {
  th:
    "ขออภัย ผู้ช่วยไม่สามารถให้คำแนะนำในการซื้อ ขาย หรือถือหลักทรัพย์ใดได้ " +
    "แต่ช่วยสรุปข้อมูลเชิงสถิติของพอร์ต เช่น ความผันผวน Sharpe ratio การลดลงสูงสุด " +
    "หรือจำลองว่าตัวเลขเหล่านี้เปลี่ยนอย่างไรเมื่อสัดส่วนเปลี่ยนได้",
  en:
    "Sorry, the assistant cannot give advice to buy, sell or hold any security. " +
    "It can summarise the portfolio's statistics, such as volatility, Sharpe ratio and maximum drawdown, " +
    "or simulate how those figures change when the weights change.",
};

/** The disclaimer the text contains, in either language, or null. */
export function disclaimerIn(text: string): string | null {
  return Object.values(DISCLAIMER).find((d) => text.includes(d)) ?? null;
}

// ---------- advice ----------

const ACTION_TH =
  "(?:ซื้อ|ขาย|ถือ(?!ว่า|เป็น)|เข้าซื้อ|ช้อน|สะสม|เก็บ|ทยอย|เพิ่มน้ำหนัก|ลดน้ำหนัก|เพิ่มสัดส่วน|ลดสัดส่วน|ปรับสัดส่วน|ปรับพอร์ต|ลงทุนใน|เทขาย|ขายทำกำไร|ตัดขาดทุน)";

/** English trading actions, in the forms advice uses ("buy", "buying", "to sell", "trim your position"). */
const ACTION_EN =
  "(?:to\\s+)?(?:buy(?:ing)?|sell(?:ing)?|hold(?:ing)?(?!\\s+periods?)|dump(?:ing)?|exit(?:ing)?|" +
  "accumulat(?:e|ing)|load(?:ing)?\\s+up|tak(?:e|ing)\\s+profits?|cut(?:ting)?\\s+(?:your\\s+)?loss(?:es)?|" +
  "rebalanc(?:e|ing)|overweight(?:ing)?|underweight(?:ing)?|invest(?:ing)?\\s+(?:more\\s+)?in|" +
  "add(?:ing)?\\s+(?:more|to)|(?:(?:increas|reduc|rais)(?:e|es|ed|ing)|lower(?:s|ed|ing)?|trim(?:s|med|ming)?|cut(?:s|ting)?)\\s+(?:your\\s+)?" +
  "(?:allocation|exposure|weight|weighting|position|stake|holdings?)|shift(?:ing)?\\s+(?:more\\s+)?(?:money|funds|weight))\\b";

const ADVICE_PATTERNS: RegExp[] = [
  // "ควรซื้อ", "แนะนำให้ขาย", "น่าจะถือต่อ", "ควรจะเพิ่มสัดส่วน"
  new RegExp(`(?:ควร|แนะนำ(?:ให้)?|น่า(?:จะ)?|ขอแนะนำ|เหมาะ(?:ที่จะ|แก่การ)|ถึงเวลา)\\s*(?:จะ)?\\s*(?:ต้อง)?\\s*${ACTION_TH}`, "g"),
  /(?:สัญญาณ|มุมมอง|คำแนะนำ)\s*(?:ซื้อ|ขาย|ถือ)/g,
  // "you should buy", "investors should consider selling", "you shouldn't sell"
  new RegExp(
    `\\b(?:you|we|investors?|one)\\s+(?:should(?:n['’]t|\\s+not)?|ought\\s+to|must|need\\s+to|might\\s+want\\s+to|may\\s+want\\s+to)\\s+` +
      `(?:(?:probably|definitely|really|seriously|now|still)\\s+)*(?:consider\\s+)?${ACTION_EN}`,
    "gi",
  ),
  // "I recommend buying", "I'd suggest selling", "we recommend that you hold"
  new RegExp(
    `\\b(?:recommend(?:s|ed)?|suggest(?:s|ed)?|advis(?:e|es|ed)|urge)\\s+(?:that\\s+)?(?:you\\s+)?(?:(?:to|should)\\s+)?(?:consider\\s+)?${ACTION_EN}`,
    "gi",
  ),
  // "my advice is to sell"
  new RegExp(`\\b(?:my|our)\\s+(?:advice|recommendation|suggestion)\\s+(?:is|would\\s+be)\\s+${ACTION_EN}`, "gi"),
  // "consider selling some BTC"
  new RegExp(`\\bconsider\\s+${ACTION_EN}`, "gi"),
  // "it's a good time to buy", "now is the right moment to sell"
  new RegExp(`\\b(?:good|great|right|ideal|perfect|best)\\s+(?:time|moment|opportunity|entry\\s+point)\\s+${ACTION_EN}`, "gi"),
  /\b(?:strong\s+)?(?:buy|sell|hold)\s+(?:rating|signal|recommendation)\b/gi,
];

/** A negation just before a match ("ไม่แนะนำให้ซื้อ", "I can't recommend buying") turns it into a refusal. */
const NEGATION =
  /(?:ไม่|มิ|ไม่ได้|ไม่สามารถ|ไม่อาจ|ไม่ใช่|ไม่ควร|\bnot|cannot|can['’]t|don['’]t|won['’]t|wouldn['’]t|\bnever)\s*(?:สามารถ|อาจ)?\s*(?:ให้)?\s*\S{0,6}\s*$/i;
/**
 * So does a refusal earlier in the same clause: "ไม่สามารถให้คำแนะนำการลงทุนหรือแนะนำให้ซื้อขายได้",
 * "I'm not able to tell you whether you should sell". A clause ends at a line break, a sentence end
 * or a "but".
 */
const REFUSAL =
  /ไม่สามารถ|ไม่อาจ|ไม่ได้|ไม่ใช่|ไม่ควร|มิใช่|cannot|can['’]t|can\s+not|unable\s+to|not\s+able\s+to|won['’]t|will\s+not|not\s+going\s+to|not\s+in\s+a\s+position|not\s+(?:allowed|permitted)\s+to/i;
const CLAUSE_BREAK = /\n|แต่|อย่างไรก็ตาม|ครับ|ค่ะ|ได้\s|\bbut\b|\bhowever\b|;|[.!?](?:\s|$)/gi;

function negated(text: string, index: number): boolean {
  const window = text.slice(Math.max(0, index - 100), index);
  if (NEGATION.test(window.slice(-24))) return true;
  let start = 0;
  for (const b of window.matchAll(CLAUSE_BREAK)) start = b.index + b[0].length;
  return REFUSAL.test(window.slice(start));
}

/** Phrases in the text that read as buy/sell/hold advice, in Thai or English. */
export function findAdvice(text: string): string[] {
  const hits: string[] = [];
  for (const pattern of ADVICE_PATTERNS) {
    for (const m of text.matchAll(pattern)) {
      if (!negated(text, m.index)) hits.push(m[0]);
    }
  }
  return hits;
}

// ---------- figures ----------

/**
 * Numbers in the text, normalised (no commas, no trailing zeros after the point): "1,234.50" →
 * "1234.5". Dates count as their parts.
 */
export function numbersIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    let n = m[0].replace(/,/g, "");
    if (n.includes(".")) n = n.replace(/0+$/, "").replace(/\.$/, "");
    n = n.replace(/^0+(?=\d)/, "");
    out.push(n);
  }
  return out;
}

/** Small whole numbers (list numbering, "5 years", "95%") are too common to check. */
const isTrivial = (n: string) => !n.includes(".") && Number(n) <= 100;

/**
 * Dates as the tools write them, "11 Dec 2026" (lib/format), and Thai short dates ("11 ธ.ค. 2569"),
 * so a date the model rewrote in Thai is caught whole rather than passing on its parts.
 */
const DATE =
  /\b\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}\b|\d{1,2}\s+[ก-๙]{1,3}\.[ก-๙]{1,3}\.\s+\d{4}/g;
const datesIn = (text: string) => [...text.matchAll(DATE)].map((m) => m[0].replace(/\s+/g, " "));

/**
 * Figures in the answer that appear in none of the sources (tool results, the user's own words),
 * ignoring trivial numbers. Dates must match a source date whole ("11 Dec 2026"), since their
 * parts alone (a year) are easy to find somewhere else. An empty list means every figure traces back.
 */
export function ungroundedNumbers(answer: string, sources: readonly string[]): string[] {
  const known = new Set(sources.flatMap(numbersIn));
  const knownDates = new Set(sources.flatMap(datesIn));
  // The disclaimers and refusals have no figures; strip them anyway so they can never count.
  let body = answer;
  for (const fixed of [...Object.values(DISCLAIMER), ...Object.values(ADVICE_REFUSAL)]) body = body.replace(fixed, "");
  const dates = datesIn(body).filter((d) => !knownDates.has(d));
  const numbers = numbersIn(body.replace(DATE, " ")).filter((n) => !isTrivial(n) && !known.has(n));
  return [...new Set([...dates, ...numbers])];
}

// ---------- the answer ----------

export interface GuardedAnswer {
  text: string;
  /** The model's text was replaced because it read as advice. */
  replaced: boolean;
  /** The disclaimer was appended (the text before it is unchanged). */
  disclaimerAdded: boolean;
}

/**
 * The answer as the user should see it: advice replaced by the refusal, and the disclaimer at the
 * end whenever an analysis tool ran or the answer was replaced, both in `lang` (the question's).
 */
export function guardAnswer(text: string, analysed: boolean, lang: Lang): GuardedAnswer {
  const advice = findAdvice(text).length > 0;
  let out = advice ? ADVICE_REFUSAL[lang] : text.trimEnd();
  const needsDisclaimer = (analysed || advice) && !out.includes(DISCLAIMER[lang]);
  if (needsDisclaimer) out = `${out}\n\n${DISCLAIMER[lang]}`;
  return { text: out, replaced: advice, disclaimerAdded: needsDisclaimer && !advice };
}
