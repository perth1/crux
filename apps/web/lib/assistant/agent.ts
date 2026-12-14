import { detectLanguage, DISCLAIMER, guardAnswer, ungroundedNumbers, type Lang } from "./guard";
import type { Content, Llm, LlmUsage, Part } from "./llm";
import { ANALYSIS_TOOLS, TOOL_LABEL, type ToolOutcome, type ToolSet } from "./tools";

/**
 * The tool-calling loop (PLAN.md §7.1): send the conversation, run the tools the model asks for,
 * send their results back, until it answers in text. Pure orchestration — the model and the tools
 * come in from outside, so tests and the eval run it with fakes or fixed data.
 */

export type AgentEvent =
  | { type: "text"; delta: string }
  | { type: "tool"; name: string; label: string }
  /** The streamed text is void: show this instead (it read as advice). */
  | { type: "replace"; text: string };

export interface ToolCallRecord {
  name: string;
  args: Record<string, unknown>;
  outcome: ToolOutcome;
}

export interface AgentResult {
  /** What the user sees and what is stored. */
  text: string;
  /** The model's own text before the output checks. */
  raw: string;
  toolCalls: ToolCallRecord[];
  usage: LlmUsage;
  replaced: boolean;
  disclaimerAdded: boolean;
  /** Figures in the answer found in no tool result or user message (should be empty). */
  ungrounded: string[];
  /** The question's language, which the refusal and the disclaimer used. */
  lang: Lang;
}

export interface AgentInput {
  llm: Llm;
  tools: ToolSet;
  system: string;
  /** Earlier turns, oldest first (text only). */
  history: Content[];
  message: string;
  emit?: (event: AgentEvent) => void;
  /** Model requests per message; the last one must answer in text. */
  maxSteps?: number;
  signal?: AbortSignal;
}

/** Shown when the model returns no text, in the question's language. */
export const EMPTY_ANSWER: Record<Lang, string> = {
  th: "ขออภัย ไม่สามารถตอบคำถามนี้ได้ กรุณาลองถามใหม่อีกครั้ง",
  en: "Sorry, the assistant could not answer this question. Please try asking again.",
};

export async function runAgent({
  llm,
  tools,
  system,
  history,
  message,
  emit = () => {},
  maxSteps = 5,
  signal,
}: AgentInput): Promise<AgentResult> {
  const contents: Content[] = [...history, { role: "user", parts: [{ text: message }] }];
  const toolCalls: ToolCallRecord[] = [];
  const usage: LlmUsage = { input: 0, output: 0 };
  let raw = "";

  for (let step = 0; step < maxSteps; step++) {
    const parts: Part[] = [];
    let stepText = false;
    let stepUsage: LlmUsage | undefined;
    for await (const chunk of llm.stream({
      system,
      contents,
      tools: tools.declarations,
      allowTools: step < maxSteps - 1,
      signal,
    })) {
      for (const p of chunk.parts) {
        parts.push(p);
        if (p.text && !p.thought) {
          // Text from a later step (after tools ran) starts a new paragraph.
          const delta = !stepText && raw && !raw.endsWith("\n") ? `\n\n${p.text}` : p.text;
          stepText = true;
          raw += delta;
          emit({ type: "text", delta });
        }
      }
      if (chunk.usage) stepUsage = chunk.usage;
    }
    if (stepUsage) {
      usage.input += stepUsage.input;
      usage.output += stepUsage.output;
    }
    // The model's turn goes back verbatim: Gemini needs its thought signatures on the next request.
    if (parts.length) contents.push({ role: "model", parts });

    const calls = parts.flatMap((p) => (p.functionCall ? [p.functionCall] : []));
    if (calls.length === 0) break;

    const responses: Part[] = [];
    for (const call of calls) {
      const name = call.name ?? "";
      const args = (call.args ?? {}) as Record<string, unknown>;
      emit({ type: "tool", name, label: TOOL_LABEL[name] ?? name });
      const outcome = await tools.run(name, args);
      toolCalls.push({ name, args, outcome });
      responses.push({
        functionResponse: {
          id: call.id,
          name,
          response: outcome.ok ? { output: outcome.output } : { error: outcome.error },
        },
      });
    }
    contents.push({ role: "user", parts: responses });
  }

  const analysed = toolCalls.some((c) => c.outcome.ok && ANALYSIS_TOOLS.has(c.name));
  // The refusal and the disclaimer follow the language of the question, as the answer should.
  const lang = detectLanguage(message);
  const guarded = guardAnswer(raw.trim() ? raw : EMPTY_ANSWER[lang], analysed, lang);
  if (!raw.trim() || guarded.replaced) emit({ type: "replace", text: guarded.text });
  else if (guarded.disclaimerAdded) emit({ type: "text", delta: `\n\n${DISCLAIMER[lang]}` });

  const sources = [
    message,
    ...history.flatMap((c) => (c.role === "user" ? (c.parts ?? []).map((p) => p.text ?? "") : [])),
    ...toolCalls.map((c) => JSON.stringify(c.outcome)),
  ];
  return {
    text: guarded.text,
    raw,
    toolCalls,
    usage,
    replaced: guarded.replaced,
    disclaimerAdded: guarded.disclaimerAdded,
    ungrounded: guarded.replaced ? [] : ungroundedNumbers(guarded.text, sources),
    lang,
  };
}
