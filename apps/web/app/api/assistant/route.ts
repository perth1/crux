import { connection, NextResponse } from "next/server";

import { runAgent } from "@/lib/assistant/agent";
import { serverBackend } from "@/lib/assistant/backend";
import { toHistory } from "@/lib/assistant/data-history";
import { createGemini, LlmError, type Llm } from "@/lib/assistant/llm";
import { systemPrompt } from "@/lib/assistant/prompt";
import { AssistantRequest, HISTORY_MESSAGES, type StreamEvent } from "@/lib/assistant/schema";
import { createTools } from "@/lib/assistant/tools";
import { createClient } from "@/lib/supabase/server";
import { checkQuota, quotaMessage } from "@/lib/usage/quota";

/** A message can take a few model rounds and quant calls (each capped at 30 s). */
export const maxDuration = 120;

const LLM_ERROR: Record<string, string> = {
  rate_limited: "The AI assistant is busy right now (the provider's quota is used up). Please try again in a moment.",
  unavailable: "The AI assistant is not responding. Please try again.",
  blocked: "The assistant cannot answer this question. Try rephrasing it.",
  not_configured: "The AI assistant is not available yet.",
};

const fail = (status: number, message: string) =>
  NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "private, no-store" } });

/** "14 December 2026" in Bangkok time (the prompt is English; the model replies in the user's language). */
const today = () =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "Asia/Bangkok" }).format(new Date());

/**
 * The assistant (PLAN.md §7.1): checks the session, the portfolio and the daily quota, runs the
 * tool-calling loop and streams NDJSON events back (see StreamEvent). The user's message, the tool
 * results and the answer are stored in the user's own conversation (RLS).
 */
export async function POST(request: Request) {
  await connection();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims?.sub) return fail(401, "Please sign in.");

  const parsed = AssistantRequest.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(400, parsed.error.issues[0]?.message ?? "Invalid request.");
  const { portfolioId, conversationId, message } = parsed.data;

  const { data: portfolio } = await supabase.from("portfolios").select("id").eq("id", portfolioId).maybeSingle();
  if (!portfolio) return fail(404, "Portfolio not found.");
  if (conversationId) {
    const { data: conv } = await supabase
      .from("ai_conversations")
      .select("id")
      .eq("id", conversationId)
      .eq("portfolio_id", portfolioId)
      .maybeSingle();
    if (!conv) return fail(404, "Conversation not found.");
  }

  let llm: Llm;
  try {
    llm = createGemini();
  } catch (err) {
    console.error("assistant:", err instanceof Error ? err.message : err);
    return fail(503, LLM_ERROR.not_configured!);
  }

  // The quota guards the provider's free-tier limits, so without a counter there is no answer.
  const quota = await checkQuota(supabase, "assistant");
  if (!quota) return fail(503, "The service is temporarily unavailable. Please try again.");
  if (!quota.allowed) return fail(429, quotaMessage("assistant", quota));

  let convId = conversationId ?? null;
  let history: { role: string; content: unknown }[] = [];
  if (convId) {
    const { data: rows, error } = await supabase
      .from("ai_messages")
      .select("role, content")
      .eq("conversation_id", convId)
      .in("role", ["user", "assistant"])
      .order("created_at", { ascending: false })
      .limit(HISTORY_MESSAGES);
    if (error) return fail(500, "Could not load the conversation.");
    history = rows.reverse();
  } else {
    const { data: created, error } = await supabase
      .from("ai_conversations")
      .insert({ portfolio_id: portfolioId, title: message.slice(0, 60) })
      .select("id")
      .single();
    if (error) return fail(500, "Could not start the conversation.");
    convId = created.id;
  }
  const userInsert = await supabase
    .from("ai_messages")
    .insert({ conversation_id: convId, role: "user", content: { text: message } });
  if (userInsert.error) return fail(500, "Could not save the message.");

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: StreamEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
        } catch {
          // The client went away; the answer is still stored.
        }
      };
      send({ type: "start", conversationId: convId, used: quota.used, quota: quota.quota });
      try {
        const result = await runAgent({
          llm,
          tools: createTools(serverBackend(portfolioId)),
          system: systemPrompt(today()),
          history: toHistory(history),
          message,
          emit: send,
          signal: request.signal,
        });
        if (result.ungrounded.length || result.replaced) {
          console.warn("assistant output check", { ungrounded: result.ungrounded, replaced: result.replaced });
        }

        const toolRows = result.toolCalls.map((c) => ({
          conversation_id: convId,
          role: "tool",
          content: { name: c.name, args: c.args, ...c.outcome } as never,
        }));
        if (toolRows.length) {
          const { error } = await supabase.from("ai_messages").insert(toolRows);
          if (error) console.error("assistant: storing tool results failed", error.message);
        }
        const tools = [...new Set(result.toolCalls.map((c) => c.name))];
        const { error } = await supabase.from("ai_messages").insert({
          conversation_id: convId,
          role: "assistant",
          content: {
            text: result.text,
            tools,
            model: llm.model,
            ...(result.replaced ? { replaced: true } : {}),
            ...(result.ungrounded.length ? { ungrounded: result.ungrounded } : {}),
          },
          tokens_in: result.usage.input,
          tokens_out: result.usage.output,
        });
        if (error) console.error("assistant: storing the answer failed", error.message);
        send({ type: "done", text: result.text, tools });
      } catch (err) {
        if (request.signal.aborted) return;
        const kind = err instanceof LlmError ? err.kind : "unavailable";
        console.error("assistant:", err instanceof Error ? err.message : err);
        send({ type: "error", message: LLM_ERROR[kind] ?? LLM_ERROR.unavailable! });
      } finally {
        try {
          controller.close();
        } catch {
          // The client went away; the stream is already closed.
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
