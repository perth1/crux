import "server-only";

import { getTargets } from "@/lib/allocation/data";
import { getPortfolioSummary } from "@/lib/portfolio/data";
import { getProfile } from "@/lib/profile/data";
import { callQuant } from "@/lib/quant-client/call";

import type { AssistantBackend } from "./tools";

/**
 * The signed-in user's portfolio (read under RLS) and the quant service. The caller must have
 * checked that the portfolio is the user's own before handing its id here.
 */
export function serverBackend(portfolioId: string): AssistantBackend {
  return {
    async portfolio() {
      const [summary, targets, profile] = await Promise.all([
        getPortfolioSummary(portfolioId),
        getTargets(portfolioId),
        getProfile(),
      ]);
      return { summary, targets, riskFreeRate: profile.riskFreeRate };
    },
    quant: (path, body, schema) => callQuant(path, body, schema),
  };
}
