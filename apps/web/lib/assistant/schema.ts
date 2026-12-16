import { z } from "zod";

/** Assistant request and stored-message shapes, shared by the route, the page and the client. */

export const MAX_MESSAGE_CHARS = 2000;
/** Earlier messages sent back to the model with each new one. */
export const HISTORY_MESSAGES = 20;

export const AssistantRequest = z.object({
  portfolioId: z.uuid(),
  conversationId: z.uuid().nullish(),
  message: z
    .string()
    .trim()
    .min(1, "Type a question first")
    .max(MAX_MESSAGE_CHARS, `At most ${MAX_MESSAGE_CHARS.toLocaleString("en-US")} characters`),
});
export type AssistantRequest = z.infer<typeof AssistantRequest>;

/** What the route streams back, one JSON object per line. */
export type StreamEvent =
  | { type: "start"; conversationId: string; used: number; quota: number }
  | { type: "text"; delta: string }
  | { type: "tool"; name: string; label: string }
  | { type: "replace"; text: string }
  | { type: "done"; text: string; tools: string[] }
  | { type: "error"; message: string };

/** A message as the page shows it. */
export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** Sources of the figures in the answer: TOOL_SOURCE names of the tools it used. */
  tools: string[];
}

/** What each tool's figures are, for the "Sources" line under an answer (TOOL_LABEL says what is running). */
export const TOOL_SOURCE: Record<string, string> = {
  get_portfolio_summary: "Portfolio summary",
  get_risk_metrics: "Risk metrics",
  simulate_allocation_change: "What-if simulation",
  run_optimizer: "Optimizer",
  run_monte_carlo: "Monte Carlo simulation",
  run_backtest: "Backtest",
  explain_term: "Glossary",
};

export const StoredText = z.object({ text: z.string(), tools: z.array(z.string()).optional() });

export interface ConversationItem {
  id: string;
  title: string;
  updatedAt: string;
}
