/**
 * Terms the assistant explains with `explain_term` (PLAN.md §7.2). Definitions follow how Crux
 * computes each figure, so an explanation matches the numbers on the pages. Definitions are English;
 * Thai aliases stay so a Thai question finds the same entry (the model answers in the user's language).
 */

export interface GlossaryEntry {
  term: string;
  /** Other names a user might type (lower case). */
  aliases: string[];
  definition: string;
}

export const GLOSSARY: GlossaryEntry[] = [
  {
    term: "Volatility",
    aliases: ["volatility", "vol", "ความผันผวน", "ส่วนเบี่ยงเบนมาตรฐาน", "standard deviation", "sd"],
    definition:
      "The standard deviation of periodic (weekly or daily) returns, annualised. The higher it is, the more the portfolio's value swings. It measures risk without distinguishing upward from downward moves.",
  },
  {
    term: "Sharpe ratio",
    aliases: ["sharpe", "ชาร์ป", "sharpe ratio"],
    definition:
      "(Annual return − risk-free rate) ÷ annual volatility: the excess return per unit of risk. Use it to compare portfolios or allocations over the same data period. The risk-free rate is set on the Settings page.",
  },
  {
    term: "Sortino ratio",
    aliases: ["sortino", "ซอร์ติโน"],
    definition:
      "Like Sharpe, but divided by downside deviation (below the risk-free rate) instead of total volatility, so upward swings are not penalised.",
  },
  {
    term: "Maximum drawdown",
    aliases: ["max drawdown", "maximum drawdown", "drawdown", "mdd", "max dd", "การลดลงสูงสุด", "ดรอว์ดาวน์"],
    definition:
      "The largest fall from a previous peak to a trough within the data period, as a percentage of the peak value, with the date the portfolio got back to that peak (if it has).",
  },
  {
    term: "VaR (Value at Risk)",
    aliases: ["var", "value at risk", "มูลค่าความเสี่ยง"],
    definition:
      "VaR 95% is the loss that 95% of periods do not exceed. On the Risk page it comes from past returns, per period (week or day); in Monte Carlo it compares the final value with the total invested. It says nothing about how large the loss is in the worse cases.",
  },
  {
    term: "CVaR (Conditional VaR / Expected Shortfall)",
    aliases: ["cvar", "expected shortfall", "es", "conditional var"],
    definition:
      "The average loss in the cases worse than VaR (the worst 5%), so it reflects how severe the bad cases are better than VaR does.",
  },
  {
    term: "Drift",
    aliases: ["drift", "ดริฟต์", "ส่วนเบี่ยงเบนจากเป้าหมาย", "band", "กรอบ"],
    definition:
      "An asset class's actual weight minus the target weight the user set, e.g. 35% actual vs 30% target = drift of +5 points. The app flags drift beyond the portfolio's band.",
  },
  {
    term: "Rebalance",
    aliases: ["rebalance", "rebalancing", "รีบาลานซ์", "ปรับสมดุล", "ปรับพอร์ต"],
    definition:
      "Trading to bring weights back to the user's own targets: Full (buys and sells) or Contribution-only (new money only). The Backtest compares calendar and drift-band rebalancing.",
  },
  {
    term: "CAGR (compound annual growth rate)",
    aliases: ["cagr", "ผลตอบแทนทบต้น", "annual return", "ผลตอบแทนต่อปี"],
    definition:
      "The compound (geometric) average annual return that grows the starting value into the final value over the same period.",
  },
  {
    term: "Correlation",
    aliases: ["correlation", "สหสัมพันธ์", "ความสัมพันธ์", "ค่าสหสัมพันธ์", "corr"],
    definition:
      "How closely two assets' returns move together, from −1 to 1. The lower it is, the more holding both reduces the portfolio's overall volatility.",
  },
  {
    term: "Risk contribution",
    aliases: ["risk contribution", "contribution", "ที่มาของความเสี่ยง", "สัดส่วนความเสี่ยง"],
    definition:
      "The part of portfolio volatility that comes from each asset (weight × marginal risk); the parts add up to the portfolio's volatility. A small but very volatile holding can be the source of most of the risk.",
  },
  {
    term: "Efficient frontier",
    aliases: ["efficient frontier", "frontier", "เส้นพรมแดนประสิทธิภาพ"],
    definition:
      "The curve of allocations with the highest expected return at each level of volatility, estimated from past data. The Optimizer page shows the current portfolio against it. Expected values from the past are highly uncertain.",
  },
  {
    term: "Optimizer (mean-variance)",
    aliases: ["optimizer", "mean variance", "markowitz", "max sharpe", "min volatility", "ออปติไมเซอร์"],
    definition:
      "Finds weights for a mathematical objective, such as maximum Sharpe or minimum volatility, within weight limits. The result is a model based on past data, not investment advice.",
  },
  {
    term: "HRP (Hierarchical Risk Parity)",
    aliases: ["hrp", "hierarchical risk parity", "risk parity"],
    definition:
      "Groups assets by correlation, then spreads weight so each group carries similar risk. It does not use expected returns, so it is less sensitive to estimation error than mean-variance.",
  },
  {
    term: "Ledoit-Wolf shrinkage",
    aliases: ["ledoit-wolf", "ledoit wolf", "shrinkage", "covariance"],
    definition:
      "A covariance estimate that pulls the sample values towards a smoother structure (constant correlation), reducing noise from limited data so Optimizer results are more stable than with the sample covariance.",
  },
  {
    term: "Monte Carlo",
    aliases: ["monte carlo", "มอนติคาร์โล", "simulation", "การจำลอง"],
    definition:
      "Simulates thousands of future paths of the portfolio value from the behaviour of past returns, then summarises the range (P5–P95), median, VaR/CVaR and probability of a loss. Two methods: correlated normal returns (GBM, Cholesky) and bootstrap.",
  },
  {
    term: "Bootstrap",
    aliases: ["bootstrap", "historical bootstrap", "บูตสแตรป"],
    definition:
      "A Monte Carlo method that resamples whole real weeks of returns (all assets together) from the past. It needs no normality assumption, but it cannot produce events that never happened in the data.",
  },
  {
    term: "Backtest",
    aliases: ["backtest", "แบ็กเทสต์", "ทดสอบย้อนหลัง"],
    definition:
      "Simulates holding an allocation in the past under different rebalancing policies (none, calendar, drift band) with transaction costs. Past results do not guarantee future results.",
  },
  {
    term: "Turnover",
    aliases: ["turnover", "อัตราหมุนเวียน"],
    definition:
      "The value traded to rebalance relative to the portfolio's value (half of buys plus sells). The higher it is, the more costs.",
  },
  {
    term: "Risk-free rate",
    aliases: ["risk-free", "risk free", "rf", "risk-free rate", "อัตราไร้ความเสี่ยง", "ผลตอบแทนไร้ความเสี่ยง", "อัตราผลตอบแทนไร้ความเสี่ยง"],
    definition:
      "The reference return treated as riskless. It is used in Sharpe and Sortino and as the return on cash in the models. Users set it on the Settings page.",
  },
  {
    term: "Weighted average cost",
    aliases: ["average cost", "weighted average cost", "ต้นทุนเฉลี่ย", "wac", "cost basis", "ต้นทุน"],
    definition:
      "The cost per unit averaged over the quantities bought (fees included). Selling part of a position leaves the average cost of the rest unchanged; the gain on the sale counts as realized P/L.",
  },
  {
    term: "Unrealized / realized P/L",
    aliases: ["unrealized", "realized", "p/l", "pnl", "profit and loss", "กำไรขาดทุน", "กำไรที่ยังไม่รับรู้", "กำไรที่รับรู้แล้ว"],
    definition:
      "Unrealized is market value minus cost of what is still held; realized is the profit or loss already made by selling. Both are in THB at that day's exchange rate.",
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
