import type { Content } from "./llm";
import { HISTORY_MESSAGES, StoredText } from "./schema";

/** The last messages of a conversation as model turns (text only; tool results are not replayed). */
export function toHistory(rows: { role: string; content: unknown }[]): Content[] {
  return rows.slice(-HISTORY_MESSAGES).flatMap((r): Content[] => {
    const parsed = StoredText.safeParse(r.content);
    if (!parsed.success || !parsed.data.text) return [];
    return [{ role: r.role === "assistant" ? "model" : "user", parts: [{ text: parsed.data.text }] }];
  });
}
