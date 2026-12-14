"use server";

import { getCurrentUser } from "@/lib/auth";
import { PortfolioId } from "@/lib/portfolios/schema";

import { computeBacktest, loadBacktestSetup } from "./compute";
import { BacktestParams, type BacktestResult } from "./schema";

/**
 * Backtests the portfolio as it stands now (weights rebuilt on the server from the owner's
 * holdings and targets); only the settings come from the client.
 */
export async function runBacktest(portfolioId: string, input: unknown): Promise<BacktestResult> {
  await getCurrentUser();
  if (!PortfolioId.safeParse(portfolioId).success) return { status: "error", message: "Check the settings" };
  const params = BacktestParams.safeParse(input);
  if (!params.success) return { status: "error", message: params.error.issues[0]?.message ?? "Check the settings" };
  return computeBacktest(await loadBacktestSetup(portfolioId), params.data);
}
