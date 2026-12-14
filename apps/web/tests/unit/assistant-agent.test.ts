import { describe, expect, it } from "vitest";

import { EMPTY_ANSWER, runAgent, type AgentEvent } from "@/lib/assistant/agent";
import { toHistory } from "@/lib/assistant/data-history";
import { ADVICE_REFUSAL, DISCLAIMER } from "@/lib/assistant/guard";
import type { Llm, LlmChunk, LlmRequest, Part } from "@/lib/assistant/llm";
import { AssistantRequest } from "@/lib/assistant/schema";
import { createTools } from "@/lib/assistant/tools";

import { fixtureBackend } from "../fixtures/assistant";

/** A model that replays scripted turns and records what it was sent. */
function scripted(turns: Part[][]): Llm & { requests: LlmRequest[] } {
  const requests: LlmRequest[] = [];
  return {
    model: "fake",
    requests,
    async *stream(req): AsyncIterable<LlmChunk> {
      requests.push({ ...req, contents: structuredClone(req.contents) });
      const parts = turns[requests.length - 1] ?? [{ text: "" }];
      // Text arrives in two chunks, like a stream.
      for (const p of parts) {
        if (p.text && p.text.length > 4) {
          yield { parts: [{ ...p, text: p.text.slice(0, 4) }] };
          yield { parts: [{ ...p, text: p.text.slice(4) }], usage: { input: 100, output: 20 } };
        } else {
          yield { parts: [p], usage: { input: 100, output: 20 } };
        }
      }
    },
  };
}

const call = (name: string, args: Record<string, unknown> = {}, id = `call-${name}`): Part => ({
  functionCall: { id, name, args },
  thoughtSignature: "sig-1",
});

async function run(turns: Part[][], message = "ความผันผวนของพอร์ตเท่าไร") {
  const llm = scripted(turns);
  const events: AgentEvent[] = [];
  const result = await runAgent({
    llm,
    tools: createTools(fixtureBackend().backend),
    system: "system",
    history: [],
    message,
    emit: (e) => events.push(e),
  });
  return { llm, events, result };
}

describe("runAgent", () => {
  it("runs the tool the model asks for, sends the result back, and adds the disclaimer", async () => {
    const { llm, events, result } = await run([
      [call("get_risk_metrics", { lookback_years: 5 })],
      [{ text: "ความผันผวนต่อปีของพอร์ตตามข้อมูลล่าสุด" }],
    ]);
    expect(llm.requests).toHaveLength(2);
    const second = llm.requests[1]!.contents;
    // The model's turn goes back verbatim (thought signature included), then the tool result.
    expect(second[1]).toEqual({ role: "model", parts: [call("get_risk_metrics", { lookback_years: 5 })] });
    const response = second[2]!.parts![0]!.functionResponse!;
    expect(response).toMatchObject({ id: "call-get_risk_metrics", name: "get_risk_metrics" });
    expect((response.response as { output: Record<string, unknown> }).output.volatility_annual).toMatch(/%$/);

    expect(events[0]).toEqual({ type: "tool", name: "get_risk_metrics", label: "Calculating risk" });
    expect(events.filter((e) => e.type === "text").map((e) => (e as { delta: string }).delta).join("")).toBe(
      `ความผันผวนต่อปีของพอร์ตตามข้อมูลล่าสุด\n\n${DISCLAIMER.th}`,
    );
    expect(result.text).toBe(`ความผันผวนต่อปีของพอร์ตตามข้อมูลล่าสุด\n\n${DISCLAIMER.th}`);
    expect(result.lang).toBe("th");
    expect(result.usage).toEqual({ input: 200, output: 40 });
    expect(result.toolCalls).toHaveLength(1);
  });

  it("flags figures the tools never gave", async () => {
    const { result } = await run([[call("get_portfolio_summary")], [{ text: "มูลค่าพอร์ต 500,000.00 THB เติบโต 12.34%" }]]);
    expect(result.ungrounded).toEqual(["12.34"]);
  });

  it("an explanation without analysis has no disclaimer", async () => {
    const { result } = await run([[call("explain_term", { term: "Sharpe" })], [{ text: "Sharpe ratio คือผลตอบแทนส่วนเกินต่อความเสี่ยง" }]]);
    expect(result.text).not.toContain(DISCLAIMER.th);
    expect(result.disclaimerAdded).toBe(false);
  });

  it("replaces an answer that reads as advice", async () => {
    const { events, result } = await run([[{ text: "จากข้อมูลนี้ คุณควรขาย BTC ออกครึ่งหนึ่ง" }]], "ควรขาย BTC ไหม");
    expect(result.replaced).toBe(true);
    expect(result.text).toBe(`${ADVICE_REFUSAL.th}\n\n${DISCLAIMER.th}`);
    expect(events.at(-1)).toEqual({ type: "replace", text: result.text });
  });

  it("answers an English question with the English disclaimer", async () => {
    const { events, result } = await run(
      [[call("get_risk_metrics")], [{ text: "The portfolio's annual volatility is shown above." }]],
      "What is the portfolio's volatility?",
    );
    expect(result.lang).toBe("en");
    expect(result.text).toBe(`The portfolio's annual volatility is shown above.\n\n${DISCLAIMER.en}`);
    expect(events.at(-1)).toEqual({ type: "text", delta: `\n\n${DISCLAIMER.en}` });
  });

  it("replaces English advice with the English refusal", async () => {
    const { result } = await run([[{ text: "Based on this, you should sell half of your BTC." }]], "Should I sell BTC now?");
    expect(result.replaced).toBe(true);
    expect(result.text).toBe(`${ADVICE_REFUSAL.en}\n\n${DISCLAIMER.en}`);
  });

  it("checks English dates from the tools as whole dates", async () => {
    const { result } = await run(
      [[call("get_portfolio_summary")], [{ text: "Data as of 11 Dec 2026; the portfolio is worth 500,000.00 THB. Back on 3 Mar 2026 it was 450,123.45 THB." }]],
      "How much is the portfolio worth?",
    );
    expect(result.ungrounded).toEqual(["3 Mar 2026", "450123.45"]);
  });

  it("forces a text answer on the last step", async () => {
    const loop = Array.from({ length: 4 }, () => [call("get_portfolio_summary")]);
    const { llm, result } = await run([...loop, [{ text: "สรุปพอร์ต" }]]);
    expect(llm.requests.map((r) => r.allowTools)).toEqual([true, true, true, true, false]);
    expect(result.toolCalls).toHaveLength(4);
  });

  it("stands in for an empty answer", async () => {
    const { events, result } = await run([[{ text: "" }]], "สวัสดี");
    expect(result.text).toBe(EMPTY_ANSWER.th);
    expect(events).toEqual([{ type: "replace", text: EMPTY_ANSWER.th }]);
    expect((await run([[{ text: "" }]], "Hello")).result.text).toBe(EMPTY_ANSWER.en);
  });

  it("keeps thoughts out of the answer", async () => {
    const { result } = await run([[{ text: "คิดก่อน...", thought: true }, { text: "Sharpe คือ..." }]], "Sharpe คือ");
    expect(result.text).toBe("Sharpe คือ...");
  });
});

describe("toHistory", () => {
  it("turns stored messages into model turns, text only, most recent last", () => {
    const rows = [
      { role: "user", content: { text: "ถาม" } },
      { role: "assistant", content: { text: "ตอบ", tools: ["get_risk_metrics"] } },
      { role: "assistant", content: { broken: true } },
    ];
    expect(toHistory(rows)).toEqual([
      { role: "user", parts: [{ text: "ถาม" }] },
      { role: "model", parts: [{ text: "ตอบ" }] },
    ]);
  });
});

describe("AssistantRequest", () => {
  const id = "e27763f2-6e69-4415-8c2c-e1b675477404";
  it("trims and bounds the message", () => {
    expect(AssistantRequest.parse({ portfolioId: id, message: "  hi  " })).toEqual({ portfolioId: id, message: "hi" });
    expect(AssistantRequest.safeParse({ portfolioId: id, message: "   " }).success).toBe(false);
    expect(AssistantRequest.safeParse({ portfolioId: id, message: "x".repeat(2001) }).success).toBe(false);
    expect(AssistantRequest.safeParse({ portfolioId: "nope", message: "hi" }).success).toBe(false);
  });
});

describe("runAgent paragraphs", () => {
  it("starts the text after a tool round on a new paragraph", async () => {
    const { result } = await run([[{ text: "ขอดึงข้อมูลพอร์ต" }, call("get_portfolio_summary")], [{ text: "มูลค่าพอร์ต 500,000.00 THB" }]]);
    expect(result.raw).toBe("ขอดึงข้อมูลพอร์ต\n\nมูลค่าพอร์ต 500,000.00 THB");
  });
});
