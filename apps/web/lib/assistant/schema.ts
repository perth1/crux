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
    .min(1, "พิมพ์คำถามก่อนส่ง")
    .max(MAX_MESSAGE_CHARS, `ไม่เกิน ${MAX_MESSAGE_CHARS.toLocaleString("en-US")} ตัวอักษร`),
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
  /** Labels of the tools the answer used. */
  tools: string[];
}

export const StoredText = z.object({ text: z.string(), tools: z.array(z.string()).optional() });

export interface ConversationItem {
  id: string;
  title: string;
  updatedAt: string;
}
