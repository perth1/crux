/**
 * Central number formatting (PLAN.md §8.3). All numbers shown in the UI go through here.
 *
 * - Money: `1,234,567.89 THB`
 * - Percent / ratios: 2 decimals — `5.50%`, `0.85`
 * - Signed changes (P/L): always `+` / `−` with ▲ / ▼
 *
 * Inputs accept `number` or a decimal `string` (e.g. `Decimal#toString()`), so money values
 * can be formatted without ever passing through a float.
 */

export type Numeric = number | string;

const PLACEHOLDER = "—";
const MINUS = "−"; // typographic minus "−"

const formatters = new Map<string, Intl.NumberFormat>();

function getFormatter(options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = JSON.stringify(options);
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat("en-US", options);
    formatters.set(key, f);
  }
  return f;
}

function isValid(value: Numeric | null | undefined): value is Numeric {
  if (value === null || value === undefined) return false;
  if (typeof value === "number") return Number.isFinite(value);
  return value.trim() !== "" && Number.isFinite(Number(value));
}

function fmt(value: Numeric, options: Intl.NumberFormatOptions): string {
  // Intl accepts decimal strings exactly (no float conversion).
  return getFormatter(options)
    .format(value as Parameters<Intl.NumberFormat["format"]>[0])
    .replace("-", MINUS);
}

function fixed(decimals: number): Intl.NumberFormatOptions {
  return { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
}

/** `1234567.891` → `1,234,567.89` */
export function formatNumber(value: Numeric | null | undefined, decimals = 2): string {
  if (!isValid(value)) return PLACEHOLDER;
  return fmt(value, fixed(decimals));
}

/**
 * Quantities and unit prices keep the precision the asset trades in, with at least 2 decimals:
 * `1000` → `1,000.00`, `0.01523` BTC → `0.01523`. Trailing zeros past 2 decimals are dropped.
 */
export function formatQuantity(value: Numeric | null | undefined, maxDecimals = 4): string {
  if (!isValid(value)) return PLACEHOLDER;
  return fmt(value, { minimumFractionDigits: 2, maximumFractionDigits: Math.max(2, maxDecimals) });
}

/** `1234567.891` → `1,234,567.89 THB` */
export function formatTHB(value: Numeric | null | undefined, decimals = 2): string {
  if (!isValid(value)) return PLACEHOLDER;
  return `${formatNumber(value, decimals)} THB`;
}

/** Ratio in, percent out: `0.055` → `5.50%` */
export function formatPercent(ratio: Numeric | null | undefined, decimals = 2): string {
  if (!isValid(ratio)) return PLACEHOLDER;
  return fmt(ratio, { style: "percent", ...fixed(decimals) });
}

/** Financial ratios such as Sharpe / Sortino: `0.8512` → `0.85` */
export function formatRatio(value: Numeric | null | undefined, decimals = 2): string {
  return formatNumber(value, decimals);
}

/** Axis labels: `1234567` → `1.2M` (tooltips must use the full formatters). */
export function formatCompact(value: Numeric | null | undefined): string {
  if (!isValid(value)) return PLACEHOLDER;
  return fmt(value, { notation: "compact", maximumFractionDigits: 1 });
}

export type ChangeKind = "thb" | "percent" | "number";
export type Direction = "up" | "down" | "flat";

export interface SignedChange {
  /** e.g. `+1,234.00 THB`, `−5.50%`, `0.00` */
  text: string;
  /** `▲` / `▼`, or empty string when the rounded value is zero */
  arrow: "▲" | "▼" | "";
  direction: Direction;
}

/**
 * P/L and deltas — never rely on color alone (PLAN.md §8.1): always a sign and an arrow.
 * Direction follows the *rounded* value so it always matches the displayed text.
 */
export function formatSignedChange(
  value: Numeric | null | undefined,
  kind: ChangeKind = "number",
  decimals = 2,
): SignedChange {
  if (!isValid(value)) return { text: PLACEHOLDER, arrow: "", direction: "flat" };

  const base: Intl.NumberFormatOptions = { ...fixed(decimals), signDisplay: "exceptZero" };
  const options = kind === "percent" ? { ...base, style: "percent" as const } : base;
  let text = fmt(value, options);
  if (kind === "thb") text = `${text} THB`;

  const direction: Direction = text.startsWith("+")
    ? "up"
    : text.startsWith(MINUS)
      ? "down"
      : "flat";
  const arrow = direction === "up" ? "▲" : direction === "down" ? "▼" : "";
  return { text, arrow, direction };
}

// English month names from en-US ("Sep", never en-GB's "Sept"), arranged day-first: `14 Dec 2026`.
const dateParts = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Bangkok",
});

function part(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  return parts.find((p) => p.type === type)?.value ?? "";
}

function toDate(value: Date | string | number): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Short date in Bangkok time — e.g. `11 Dec 2026`. */
export function formatDate(value: Date | string | null | undefined): string {
  if (value === null || value === undefined) return PLACEHOLDER;
  const date = toDate(value);
  if (!date) return PLACEHOLDER;
  const parts = dateParts.formatToParts(date);
  return `${part(parts, "day")} ${part(parts, "month")} ${part(parts, "year")}`;
}

/** Chart axis month — e.g. `Dec '26`. Accepts a timestamp, Date or ISO string. */
export function formatMonth(value: Date | string | number): string {
  const date = toDate(value);
  if (!date) return PLACEHOLDER;
  const parts = dateParts.formatToParts(date);
  return `${part(parts, "month")} '${part(parts, "year").slice(-2)}`;
}

/** Chart axis day — e.g. `12 Dec`. */
export function formatDayMonth(value: Date | string | number): string {
  const date = toDate(value);
  if (!date) return PLACEHOLDER;
  const parts = dateParts.formatToParts(date);
  return `${part(parts, "day")} ${part(parts, "month")}`;
}
