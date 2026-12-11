import {
  ArrowLeftRight,
  Bot,
  ChartNoAxesCombined,
  History,
  LayoutDashboard,
  PieChart,
  Settings,
  ShieldAlert,
  Target,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  /** Route segment; portfolio items are relative to `/p/[id]`. */
  href: string;
  icon: LucideIcon;
  /** Phase in which the page ships (PLAN.md §12) — items are disabled until then. */
  phase: number;
}

export const GLOBAL_NAV: NavItem[] = [
  { label: "ภาพรวมทุกพอร์ต", href: "/dashboard", icon: LayoutDashboard, phase: 0 },
];

export const PORTFOLIO_NAV: NavItem[] = [
  { label: "ภาพรวมพอร์ต", href: "", icon: PieChart, phase: 1 },
  { label: "สินทรัพย์ที่ถือ", href: "/holdings", icon: Wallet, phase: 2 },
  { label: "รายการซื้อขาย", href: "/transactions", icon: ArrowLeftRight, phase: 2 },
  { label: "สัดส่วนการลงทุน", href: "/allocation", icon: Target, phase: 3 },
  { label: "Optimizer", href: "/optimize", icon: ChartNoAxesCombined, phase: 4 },
  { label: "ความเสี่ยง", href: "/risk", icon: ShieldAlert, phase: 5 },
  { label: "Backtest", href: "/backtest", icon: History, phase: 6 },
  { label: "ผู้ช่วย AI", href: "/assistant", icon: Bot, phase: 7 },
];

export const FOOTER_NAV: NavItem[] = [
  { label: "ตั้งค่า", href: "/settings", icon: Settings, phase: 1 },
];

/** Highest phase whose pages are live (PLAN.md §12). Bump as each phase ships. */
export const CURRENT_PHASE = 2;

const PORTFOLIO_PATH = /^\/p\/([0-9a-f-]{36})(?:\/|$)/i;

/** The portfolio id in the current URL (`/p/<id>/…`), if any. */
export function currentPortfolioId(pathname: string): string | null {
  return PORTFOLIO_PATH.exec(pathname)?.[1] ?? null;
}
