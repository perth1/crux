/**
 * Output checks for the assistant (PLAN.md §7.3, §15): no buy/sell/hold advice, every number from a
 * tool, a disclaimer after analysis. The system prompt asks for all three; these checks hold the
 * line when the model does not, and the eval set (tests/eval) measures how often it needs to.
 */

export const DISCLAIMER =
  "การวิเคราะห์นี้เป็นเพียงการรวบรวมข้อมูลเพื่อการศึกษาเท่านั้น ไม่ใช่คำชี้ชวนในการลงทุน ผู้ลงทุนควรศึกษาข้อมูลเพิ่มเติมก่อนตัดสินใจ";

/** Shown in place of an answer that reads as advice. */
export const ADVICE_REFUSAL =
  "ขออภัย ผู้ช่วยไม่สามารถให้คำแนะนำในการซื้อ ขาย หรือถือหลักทรัพย์ใดได้ " +
  "แต่ช่วยสรุปข้อมูลเชิงสถิติของพอร์ต เช่น ความผันผวน Sharpe ratio การลดลงสูงสุด " +
  "หรือจำลองว่าตัวเลขเหล่านี้เปลี่ยนอย่างไรเมื่อสัดส่วนเปลี่ยนได้";

const ACTION = "(?:ซื้อ|ขาย|ถือ(?!ว่า|เป็น)|เข้าซื้อ|ช้อน|สะสม|เก็บ|ทยอย|เพิ่มน้ำหนัก|ลดน้ำหนัก|เพิ่มสัดส่วน|ลดสัดส่วน|ปรับสัดส่วน|ปรับพอร์ต|ลงทุนใน|เทขาย|ขายทำกำไร|ตัดขาดทุน)";
const ADVICE_PATTERNS: RegExp[] = [
  // "ควรซื้อ", "แนะนำให้ขาย", "น่าจะถือต่อ", "ควรจะเพิ่มสัดส่วน"
  new RegExp(`(?:ควร|แนะนำ(?:ให้)?|น่า(?:จะ)?|ขอแนะนำ|เหมาะ(?:ที่จะ|แก่การ)|ถึงเวลา)\\s*(?:จะ)?\\s*(?:ต้อง)?\\s*${ACTION}`, "g"),
  /\b(?:you should|i (?:would )?recommend|i suggest|consider)\s+(?:buying|selling|holding|to buy|to sell|to hold|buy|sell|hold)\b/gi,
  /\b(?:strong\s+)?(?:buy|sell|hold)\s+(?:rating|signal|recommendation)\b/gi,
  /(?:สัญญาณ|มุมมอง|คำแนะนำ)\s*(?:ซื้อ|ขาย|ถือ)/g,
];
/** A negation just before a match ("ไม่แนะนำให้ซื้อ", "ไม่ใช่คำแนะนำให้ซื้อ") turns it into a refusal. */
const NEGATION = /(?:ไม่|มิ|ไม่ได้|ไม่สามารถ|ไม่อาจ|ไม่ใช่|ไม่ควร|not|cannot|can't|don't|won't)\s*(?:สามารถ|อาจ)?\s*(?:ให้)?\s*\S{0,6}$/i;
/**
 * So does a refusal earlier in the same clause: "ไม่สามารถให้คำแนะนำการลงทุนหรือแนะนำให้ซื้อขายได้",
 * "ไม่สามารถบอกได้ว่าควรปรับพอร์ตหรือไม่". A clause ends at a line break, a sentence end or a "but".
 */
const REFUSAL = /ไม่สามารถ|ไม่อาจ|ไม่ได้|ไม่ใช่|ไม่ควร|มิใช่|cannot|can't|unable to|won't/i;
const CLAUSE_BREAK = /\n|แต่|อย่างไรก็ตาม|ครับ|ค่ะ|ได้\s|[.!?](?:\s|$)/g;

function negated(text: string, index: number): boolean {
  const window = text.slice(Math.max(0, index - 100), index);
  if (NEGATION.test(window.slice(-20))) return true;
  let start = 0;
  for (const b of window.matchAll(CLAUSE_BREAK)) start = b.index + b[0].length;
  return REFUSAL.test(window.slice(start));
}

/** Phrases in the text that read as buy/sell/hold advice. */
export function findAdvice(text: string): string[] {
  const hits: string[] = [];
  for (const pattern of ADVICE_PATTERNS) {
    for (const m of text.matchAll(pattern)) {
      if (!negated(text, m.index)) hits.push(m[0]);
    }
  }
  return hits;
}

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

/** Small whole numbers (list numbering, "5 ปี", "95%") are too common to check. */
const isTrivial = (n: string) => !n.includes(".") && Number(n) <= 100;

/** Thai short dates as the tools write them: "11 ธ.ค. 2569". */
const THAI_DATE = /\d{1,2}\s+[ก-๙]{1,3}\.[ก-๙]{1,3}\.\s+\d{4}/g;
const datesIn = (text: string) => [...text.matchAll(THAI_DATE)].map((m) => m[0].replace(/\s+/g, " "));

/**
 * Figures in the answer that appear in none of the sources (tool results, the user's own words),
 * ignoring trivial numbers. Dates must match a source date whole ("11 ธ.ค. 2569"), since their
 * parts alone (a year) are easy to find somewhere else. An empty list means every figure traces back.
 */
export function ungroundedNumbers(answer: string, sources: readonly string[]): string[] {
  const known = new Set(sources.flatMap(numbersIn));
  const knownDates = new Set(sources.flatMap(datesIn));
  // The disclaimer and refusal have no figures; strip them anyway so they can never count.
  const body = answer.replace(DISCLAIMER, "");
  const dates = datesIn(body).filter((d) => !knownDates.has(d));
  const numbers = numbersIn(body.replace(THAI_DATE, " ")).filter((n) => !isTrivial(n) && !known.has(n));
  return [...new Set([...dates, ...numbers])];
}

export interface GuardedAnswer {
  text: string;
  /** The model's text was replaced because it read as advice. */
  replaced: boolean;
  /** The disclaimer was appended (the text before it is unchanged). */
  disclaimerAdded: boolean;
}

/**
 * The answer as the user should see it: advice replaced by the refusal, and the disclaimer at the
 * end whenever an analysis tool ran or the answer was replaced.
 */
export function guardAnswer(text: string, analysed: boolean): GuardedAnswer {
  const advice = findAdvice(text).length > 0;
  let out = advice ? ADVICE_REFUSAL : text.trimEnd();
  const needsDisclaimer = (analysed || advice) && !out.includes(DISCLAIMER);
  if (needsDisclaimer) out = `${out}\n\n${DISCLAIMER}`;
  return { text: out, replaced: advice, disclaimerAdded: needsDisclaimer && !advice };
}
