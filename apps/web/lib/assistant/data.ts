import "server-only";

import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

import { StoredText, type ChatMessage, type ConversationItem } from "./schema";
import { TOOL_LABEL } from "./tools";

/** Recent conversations about one portfolio (RLS: the user's own only). */
export async function listConversations(portfolioId: string): Promise<ConversationItem[]> {
  await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ai_conversations")
    .select("id, title, updated_at")
    .eq("portfolio_id", portfolioId)
    .order("updated_at", { ascending: false })
    .limit(30);
  if (error) throw new Error(`listConversations: ${error.message}`);
  return data.map((c) => ({ id: c.id, title: c.title, updatedAt: c.updated_at }));
}

/** The user and assistant messages of a conversation, oldest first; null if it is not theirs. */
export async function getConversation(
  portfolioId: string,
  conversationId: string,
): Promise<{ id: string; title: string; messages: ChatMessage[] } | null> {
  await getCurrentUser();
  const supabase = await createClient();
  const { data: conv, error } = await supabase
    .from("ai_conversations")
    .select("id, title")
    .eq("id", conversationId)
    .eq("portfolio_id", portfolioId)
    .maybeSingle();
  if (error) throw new Error(`getConversation: ${error.message}`);
  if (!conv) return null;
  const { data: rows, error: msgError } = await supabase
    .from("ai_messages")
    .select("id, role, content")
    .eq("conversation_id", conv.id)
    .in("role", ["user", "assistant"])
    .order("created_at")
    .limit(200);
  if (msgError) throw new Error(`getConversation: ${msgError.message}`);
  const messages = rows.flatMap((r): ChatMessage[] => {
    const parsed = StoredText.safeParse(r.content);
    if (!parsed.success) return [];
    return [
      {
        id: r.id,
        role: r.role as ChatMessage["role"],
        text: parsed.data.text,
        tools: (parsed.data.tools ?? []).map((t) => TOOL_LABEL[t] ?? t),
      },
    ];
  });
  return { id: conv.id, title: conv.title, messages };
}
