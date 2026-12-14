/**
 * Terms the assistant explains with `explain_term` (PLAN.md §7.2). Definitions follow how Crux
 * computes each figure, so an explanation matches the numbers on the pages.
 */

export interface GlossaryEntry {
  term: string;
  /** Other names a user might type (lower case). */
  aliases: string[];
  definition: string;
}

export const GLOSSARY: GlossaryEntry[] = [
  {
    term: "ความผันผวน (Volatility)",
    aliases: ["volatility", "vol", "ความผันผวน", "ส่วนเบี่ยงเบนมาตรฐาน", "standard deviation", "sd"],
    definition:
      "ส่วนเบี่ยงเบนมาตรฐานของผลตอบแทนรายช่วง (รายสัปดาห์หรือรายวัน) แปลงเป็นต่อปี " +
      "ยิ่งสูง มูลค่าพอร์ตยิ่งแกว่งขึ้นลงมาก ใช้วัดความเสี่ยงโดยไม่แยกว่าแกว่งขึ้นหรือลง",
  },
  {
    term: "Sharpe ratio",
    aliases: ["sharpe", "ชาร์ป", "sharpe ratio"],
    definition:
      "(ผลตอบแทนต่อปี − อัตราผลตอบแทนไร้ความเสี่ยง) ÷ ความผันผวนต่อปี " +
      "บอกผลตอบแทนส่วนเกินต่อความเสี่ยงหนึ่งหน่วย ใช้เปรียบเทียบพอร์ตหรือสัดส่วนต่าง ๆ ภายใต้ช่วงข้อมูลเดียวกัน " +
      "อัตราไร้ความเสี่ยงตั้งได้ที่หน้าตั้งค่า",
  },
  {
    term: "Sortino ratio",
    aliases: ["sortino", "ซอร์ติโน"],
    definition:
      "คล้าย Sharpe แต่หารด้วยความผันผวนขาลง (downside deviation) เทียบกับอัตราไร้ความเสี่ยงแทนความผันผวนทั้งหมด " +
      "จึงไม่ลงโทษการแกว่งขึ้น",
  },
  {
    term: "การลดลงสูงสุด (Maximum Drawdown)",
    aliases: ["max drawdown", "drawdown", "mdd", "max dd", "การลดลงสูงสุด", "ดรอว์ดาวน์"],
    definition:
      "การลดลงมากที่สุดจากจุดสูงสุดก่อนหน้า (peak) ถึงจุดต่ำสุด (trough) ในช่วงข้อมูล คิดเป็นร้อยละของมูลค่าที่ peak " +
      "พร้อมวันที่ฟื้นกลับถึงระดับเดิม (ถ้ามี)",
  },
  {
    term: "VaR (Value at Risk)",
    aliases: ["var", "value at risk", "มูลค่าความเสี่ยง"],
    definition:
      "VaR 95% คือผลขาดทุนที่ช่วงเวลาส่วนใหญ่ (95%) ไม่เกินไปกว่านี้ ในหน้าความเสี่ยงคำนวณจากผลตอบแทนในอดีต " +
      "ต่อ 1 ช่วง (สัปดาห์หรือวัน) ส่วนใน Monte Carlo คิดจากมูลค่าปลายทางเทียบเงินลงทุนรวม " +
      "ไม่ได้บอกว่าในกรณีที่แย่กว่านั้นจะขาดทุนเท่าไร",
  },
  {
    term: "CVaR (Conditional VaR / Expected Shortfall)",
    aliases: ["cvar", "expected shortfall", "es", "conditional var"],
    definition:
      "ค่าเฉลี่ยของผลขาดทุนในกรณีที่แย่กว่า VaR (5% ที่แย่ที่สุด) จึงสะท้อนความรุนแรงของกรณีเลวร้ายได้ดีกว่า VaR",
  },
  {
    term: "Drift",
    aliases: ["drift", "ดริฟต์", "ส่วนเบี่ยงเบนจากเป้าหมาย", "band", "กรอบ"],
    definition:
      "สัดส่วนจริงของแต่ละกลุ่มสินทรัพย์ลบด้วยสัดส่วนเป้าหมายที่ผู้ใช้ตั้งเอง เช่น จริง 35% เป้าหมาย 30% = drift +5 จุด " +
      "ระบบเตือนเมื่อ drift เกินกรอบ (band) ที่ตั้งไว้ของพอร์ต",
  },
  {
    term: "Rebalance",
    aliases: ["rebalance", "รีบาลานซ์", "ปรับสมดุล", "ปรับพอร์ต"],
    definition:
      "การซื้อขายเพื่อให้สัดส่วนกลับสู่เป้าหมายที่ผู้ใช้ตั้งเอง ทำได้แบบ Full (ทั้งซื้อและขาย) หรือ Contribution-only " +
      "(ใส่เงินเพิ่มอย่างเดียว) ใน Backtest เปรียบเทียบได้ทั้งแบบตามรอบเวลาและแบบเมื่อเบี่ยงเกินกรอบ",
  },
  {
    term: "CAGR (ผลตอบแทนทบต้นต่อปี)",
    aliases: ["cagr", "ผลตอบแทนทบต้น", "annual return", "ผลตอบแทนต่อปี"],
    definition:
      "อัตราผลตอบแทนเฉลี่ยต่อปีแบบทบต้น (geometric) ที่ทำให้มูลค่าเริ่มต้นเติบโตเป็นมูลค่าสุดท้ายในช่วงเวลาเดียวกัน",
  },
  {
    term: "ค่าสหสัมพันธ์ (Correlation)",
    aliases: ["correlation", "สหสัมพันธ์", "ความสัมพันธ์", "corr"],
    definition:
      "วัดว่าผลตอบแทนของสองสินทรัพย์เคลื่อนไหวไปทางเดียวกันแค่ไหน มีค่าตั้งแต่ −1 ถึง 1 " +
      "ค่ายิ่งต่ำ การถือคู่กันยิ่งช่วยลดความผันผวนรวมของพอร์ต",
  },
  {
    term: "ที่มาของความเสี่ยง (Risk Contribution)",
    aliases: ["risk contribution", "contribution", "ที่มาของความเสี่ยง", "สัดส่วนความเสี่ยง"],
    definition:
      "ส่วนของความผันผวนพอร์ตที่มาจากแต่ละสินทรัพย์ (น้ำหนัก × marginal risk) รวมกันเท่ากับความผันผวนพอร์ต " +
      "สินทรัพย์ที่น้ำหนักน้อยแต่ผันผวนสูงอาจเป็นที่มาของความเสี่ยงส่วนใหญ่ได้",
  },
  {
    term: "Efficient Frontier",
    aliases: ["efficient frontier", "frontier", "เส้นพรมแดนประสิทธิภาพ"],
    definition:
      "เส้นของสัดส่วนที่ให้ผลตอบแทนคาดหวังสูงสุดในแต่ละระดับความผันผวน คำนวณจากข้อมูลในอดีต " +
      "หน้า Optimizer แสดงตำแหน่งพอร์ตปัจจุบันเทียบกับเส้นนี้ ค่าคาดหวังจากอดีตคลาดเคลื่อนได้สูง",
  },
  {
    term: "Optimizer (Mean-Variance)",
    aliases: ["optimizer", "mean variance", "markowitz", "max sharpe", "min volatility", "ออปติไมเซอร์"],
    definition:
      "หาสัดส่วนตามเป้าหมายทางคณิตศาสตร์ เช่น Sharpe สูงสุดหรือความผันผวนต่ำสุด ภายใต้ข้อจำกัดน้ำหนัก " +
      "ผลลัพธ์เป็นแบบจำลองจากข้อมูลในอดีต ไม่ใช่คำแนะนำการลงทุน",
  },
  {
    term: "HRP (Hierarchical Risk Parity)",
    aliases: ["hrp", "hierarchical risk parity", "risk parity"],
    definition:
      "จัดกลุ่มสินทรัพย์ตามความสัมพันธ์ แล้วกระจายน้ำหนักให้แต่ละกลุ่มรับความเสี่ยงใกล้เคียงกัน " +
      "ไม่ใช้ผลตอบแทนคาดหวัง จึงอ่อนไหวต่อความคลาดเคลื่อนของข้อมูลน้อยกว่า Mean-Variance",
  },
  {
    term: "Ledoit-Wolf shrinkage",
    aliases: ["ledoit-wolf", "ledoit wolf", "shrinkage", "covariance"],
    definition:
      "วิธีประมาณ covariance matrix ที่ดึงค่าจากข้อมูลเข้าหาโครงสร้างที่เรียบกว่า (constant correlation) " +
      "ลดผลของ noise ในข้อมูลที่มีจำกัด ทำให้ผล Optimizer นิ่งกว่า sample covariance",
  },
  {
    term: "Monte Carlo",
    aliases: ["monte carlo", "มอนติคาร์โล", "simulation", "การจำลอง"],
    definition:
      "สุ่มเส้นทางมูลค่าพอร์ตในอนาคตหลายพันเส้นจากลักษณะผลตอบแทนในอดีต แล้วสรุปเป็นช่วง (P5–P95) ค่ากลาง " +
      "VaR/CVaR และโอกาสขาดทุน มี 2 วิธี: การแจกแจงปกติพร้อมความสัมพันธ์ (GBM, Cholesky) และ Bootstrap",
  },
  {
    term: "Bootstrap",
    aliases: ["bootstrap", "historical bootstrap", "บูตสแตรป"],
    definition:
      "วิธี Monte Carlo ที่สุ่มหยิบผลตอบแทนจริงทั้งสัปดาห์ (ทุกสินทรัพย์พร้อมกัน) จากอดีตมาเรียงใหม่ " +
      "ไม่ต้องสมมติว่าผลตอบแทนแจกแจงแบบปกติ แต่จะไม่เกิดเหตุการณ์ที่ไม่เคยเกิดในข้อมูล",
  },
  {
    term: "Backtest",
    aliases: ["backtest", "แบ็กเทสต์", "ทดสอบย้อนหลัง"],
    definition:
      "จำลองว่าถ้าถือสัดส่วนหนึ่งในอดีตด้วยนโยบายปรับพอร์ตต่าง ๆ (ไม่ปรับ ตามรอบเวลา หรือเมื่อเบี่ยงเกินกรอบ) " +
      "พร้อมค่าธรรมเนียม จะได้ผลอย่างไร ผลในอดีตไม่ได้รับประกันผลในอนาคต",
  },
  {
    term: "Turnover",
    aliases: ["turnover", "อัตราหมุนเวียน"],
    definition:
      "มูลค่าที่ซื้อขายเพื่อปรับพอร์ตเทียบกับมูลค่าพอร์ต (นับครึ่งหนึ่งของมูลค่าที่ซื้อและขายรวมกัน) " +
      "ยิ่งสูง ค่าธรรมเนียมยิ่งมาก",
  },
  {
    term: "อัตราผลตอบแทนไร้ความเสี่ยง (Risk-free rate)",
    aliases: ["risk-free", "risk free", "rf", "อัตราไร้ความเสี่ยง", "ผลตอบแทนไร้ความเสี่ยง"],
    definition:
      "ผลตอบแทนอ้างอิงที่ถือว่าไม่มีความเสี่ยง ใช้ใน Sharpe/Sortino และเป็นผลตอบแทนของเงินสดในแบบจำลอง " +
      "ผู้ใช้ตั้งค่าเองได้ที่หน้าตั้งค่า",
  },
  {
    term: "ต้นทุนเฉลี่ย (Weighted Average Cost)",
    aliases: ["average cost", "ต้นทุนเฉลี่ย", "wac", "cost basis", "ต้นทุน"],
    definition:
      "ต้นทุนต่อหน่วยเฉลี่ยถ่วงน้ำหนักตามจำนวนที่ซื้อ (รวมค่าธรรมเนียม) เมื่อขายบางส่วน ต้นทุนเฉลี่ยของที่เหลือไม่เปลี่ยน " +
      "กำไรที่เกิดจากการขายนับเป็น Realized P/L",
  },
  {
    term: "กำไร/ขาดทุน (Unrealized / Realized P/L)",
    aliases: ["unrealized", "realized", "p/l", "pnl", "กำไรขาดทุน", "กำไรที่ยังไม่รับรู้", "กำไรที่รับรู้แล้ว"],
    definition:
      "Unrealized คือมูลค่าตลาดลบต้นทุนของที่ยังถืออยู่ Realized คือกำไรขาดทุนที่เกิดแล้วจากการขาย " +
      "ทั้งหมดคิดเป็นเงินบาทตามอัตราแลกเปลี่ยนของวันนั้น",
  },
];

const normalise = (s: string) => s.toLowerCase().replace(/[\s_\-()]+/g, " ").trim();

/** The entry for a term (exact alias first, then a partial match), or null. */
export function lookupTerm(query: string): GlossaryEntry | null {
  const q = normalise(query);
  if (!q) return null;
  const exact = GLOSSARY.find((e) => normalise(e.term) === q || e.aliases.some((a) => normalise(a) === q));
  if (exact) return exact;
  // Short aliases ("es", "rf") would match inside unrelated words, so partial matches need 4+ chars.
  const partial = (a: string) => a.length >= 4 && (q.includes(a) || (q.length >= 4 && a.includes(q)));
  return (
    GLOSSARY.find((e) => e.aliases.some((a) => partial(normalise(a)))) ??
    GLOSSARY.find((e) => normalise(e.term).includes(q)) ??
    null
  );
}
