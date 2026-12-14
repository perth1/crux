import {
  ArrowLeftRight,
  Bot,
  ChartNoAxesCombined,
  History,
  LayoutDashboard,
  PieChart,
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
  { label: "All portfolios", href: "/dashboard", icon: LayoutDashboard, phase: 0 },
];

export const PORTFOLIO_NAV: NavItem[] = [
  { label: "Overview", href: "", icon: PieChart, phase: 1 },
  { label: "Holdings", href: "/holdings", icon: Wallet, phase: 2 },
  { label: "Transactions", href: "/transactions", icon: ArrowLeftRight, phase: 2 },
  { label: "Allocation", href: "/allocation", icon: Target, phase: 3 },
  { label: "Optimizer", href: "/optimize", icon: ChartNoAxesCombined, phase: 4 },
  { label: "Risk", href: "/risk", icon: ShieldAlert, phase: 5 },
  { label: "Backtest", href: "/backtest", icon: History, phase: 6 },
  { label: "AI assistant", href: "/assistant", icon: Bot, phase: 7 },
];

/** Highest phase whose pages are live (PLAN.md §12). Bump as each phase ships. */
export const CURRENT_PHASE = 8;

const PORTFOLIO_PATH = /^\/p\/([0-9a-f-]{36})(?:\/|$)/i;

/** The portfolio id in the current URL (`/p/<id>/…`), if any. */
export function currentPortfolioId(pathname: string): string | null {
  return PORTFOLIO_PATH.exec(pathname)?.[1] ?? null;
}
