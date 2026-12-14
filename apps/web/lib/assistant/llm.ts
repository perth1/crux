import "server-only";

import { ApiError, FunctionCallingConfigMode, GoogleGenAI, type Content, type Part } from "@google/genai";

import type { ToolDeclaration } from "./tools";

/**
 * The LLM layer (PLAN.md §7.4), kept apart from the tools so the model or tier changes through env
 * only: GEMINI_API_KEY (Google AI Studio) and GEMINI_MODEL.
 */

export type { Content, Part };

export interface LlmRequest {
  system: string;
  contents: Content[];
  tools: ToolDeclaration[];
  /** False forces a text answer (the last step of the loop). */
  allowTools: boolean;
  signal?: AbortSignal;
}

export interface LlmUsage {
  input: number;
  output: number;
}

export interface LlmChunk {
  parts: Part[];
  /** Running totals for the request; the last chunk carries the final count. */
  usage?: LlmUsage;
}

export interface Llm {
  model: string;
  stream(request: LlmRequest): AsyncIterable<LlmChunk>;
}

export type LlmErrorKind = "rate_limited" | "unavailable" | "blocked" | "not_configured";

export class LlmError extends Error {
  constructor(
    readonly kind: LlmErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "LlmError";
  }
}

/**
 * Flash-Lite by default: the free tier gives it far more requests per day than Flash, and one
 * message can take several requests (one per tool round).
 */
export const DEFAULT_MODEL = "gemini-3.5-flash-lite";

export function createGemini(env: { apiKey?: string; model?: string } = {}): Llm {
  const apiKey = (env.apiKey ?? process.env.GEMINI_API_KEY)?.trim();
  const model = (env.model ?? process.env.GEMINI_MODEL)?.trim() || DEFAULT_MODEL;
  if (!apiKey) throw new LlmError("not_configured", "GEMINI_API_KEY is not configured");
  const ai = new GoogleGenAI({ apiKey });

  return {
    model,
    async *stream({ system, contents, tools, allowTools, signal }) {
      let responses: AsyncGenerator<Awaited<ReturnType<typeof ai.models.generateContent>>>;
      try {
        responses = await ai.models.generateContentStream({
          model,
          contents,
          config: {
            systemInstruction: system,
            tools: [{ functionDeclarations: tools }],
            toolConfig: {
              functionCallingConfig: { mode: allowTools ? FunctionCallingConfigMode.AUTO : FunctionCallingConfigMode.NONE },
            },
            temperature: 0.2,
            maxOutputTokens: 4096,
            abortSignal: signal,
          },
        });
        for await (const r of responses) {
          const candidate = r.candidates?.[0];
          if (r.promptFeedback?.blockReason || ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"].includes(candidate?.finishReason ?? "")) {
            throw new LlmError("blocked", `blocked: ${r.promptFeedback?.blockReason ?? candidate?.finishReason}`);
          }
          const u = r.usageMetadata;
          yield {
            parts: candidate?.content?.parts ?? [],
            usage: u
              ? {
                  input: (u.promptTokenCount ?? 0) + (u.toolUsePromptTokenCount ?? 0),
                  output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
                }
              : undefined,
          };
        }
      } catch (err) {
        if (err instanceof LlmError) throw err;
        if (err instanceof ApiError) {
          throw new LlmError(err.status === 429 ? "rate_limited" : "unavailable", `Gemini ${err.status}: ${err.message}`);
        }
        throw new LlmError("unavailable", err instanceof Error ? err.message : String(err));
      }
    },
  };
}
