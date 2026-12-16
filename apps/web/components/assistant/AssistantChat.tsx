"use client";

import { ArrowUp, MessageSquarePlus, Square, Trash2, Wrench } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { deleteConversation } from "@/lib/assistant/actions";
import { disclaimerIn } from "@/lib/assistant/guard";
import { MAX_MESSAGE_CHARS, TOOL_SOURCE, type ChatMessage, type ConversationItem, type StreamEvent } from "@/lib/assistant/schema";
import { formatDate, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

import { AiOrb } from "./AiOrb";
import { Markdown } from "./Markdown";

const SUGGESTIONS = [
  "Give me an overview of this portfolio",
  "What are the portfolio's volatility and Sharpe ratio now?",
  "If I cut crypto to 5%, how does the portfolio's volatility change?",
  "What is the difference between VaR and CVaR?",
];

interface Props {
  portfolioId: string;
  conversations: ConversationItem[];
  conversation: { id: string; messages: ChatMessage[] } | null;
  quota: { used: number; quota: number } | null;
}

interface Pending {
  text: string;
  tool: string | null;
  tools: string[];
}

export function AssistantChat({ portfolioId, conversations, conversation, quota: initialQuota }: Props) {
  const router = useRouter();
  const base = `/p/${portfolioId}/assistant`;
  const [messages, setMessages] = useState<ChatMessage[]>(conversation?.messages ?? []);
  const [conversationId, setConversationId] = useState<string | null>(conversation?.id ?? null);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [quota, setQuota] = useState(initialQuota);
  const [toDelete, setToDelete] = useState<ConversationItem | null>(null);
  const [deleting, startDelete] = useTransition();
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages, pending?.text, pending?.tool]);
  useEffect(() => () => abort.current?.abort(), []);

  const busy = pending !== null;
  const outOfQuota = quota !== null && quota.used >= quota.quota;

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    if (message.length > MAX_MESSAGE_CHARS) {
      toast.error(`The message is longer than ${formatNumber(MAX_MESSAGE_CHARS, 0)} characters`);
      return;
    }
    const started = conversationId;
    setMessages((m) => [...m, { id: `local-${Date.now()}`, role: "user", text: message, tools: [] }]);
    setInput("");
    setPending({ text: "", tool: null, tools: [] });
    const controller = new AbortController();
    abort.current = controller;
    let convId = started;
    let final: { text: string; tools: string[] } | null = null;
    let streamed = "";
    const labels: string[] = [];
    let failure: string | null = null;
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ portfolioId, conversationId: started, message }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "Could not send the message. Please try again.");
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const e = JSON.parse(line) as StreamEvent;
          if (e.type === "start") {
            convId = e.conversationId;
            setConversationId(e.conversationId);
            setQuota({ used: e.used, quota: e.quota });
          } else if (e.type === "text") {
            streamed += e.delta;
            setPending((p) => p && { ...p, text: streamed, tool: null });
          } else if (e.type === "tool") {
            const source = TOOL_SOURCE[e.name] ?? e.label;
            if (!labels.includes(source)) labels.push(source);
            setPending((p) => p && { ...p, tool: e.label, tools: [...labels] });
          } else if (e.type === "replace") {
            streamed = e.text;
            setPending((p) => p && { ...p, text: streamed, tool: null });
          } else if (e.type === "done") {
            final = { text: e.text, tools: [...labels] };
          } else if (e.type === "error") {
            failure = e.message;
          }
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) failure = err instanceof Error ? err.message : "Could not send the message";
    } finally {
      abort.current = null;
    }
    const answer = (final as { text: string; tools: string[] } | null) ?? { text: streamed, tools: labels };
    if (answer.text) {
      setMessages((m) => [...m, { id: `local-a-${Date.now()}`, role: "assistant", text: answer.text, tools: answer.tools }]);
    }
    setPending(null);
    if (failure) toast.error(failure);
    // A new conversation gets its own URL, and the list on the left picks it up.
    if (convId && convId !== started) router.replace(`${base}?c=${convId}`, { scroll: false });
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(input);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(input);
    }
  }

  function confirmDelete() {
    const item = toDelete;
    if (!item) return;
    startDelete(async () => {
      const result = await deleteConversation(portfolioId, item.id);
      if (result.status === "error") {
        toast.error(result.message);
        return;
      }
      setToDelete(null);
      toast.success("Conversation deleted");
      if (item.id === conversationId) router.replace(base, { scroll: false });
      else router.refresh();
    });
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <nav aria-label="Conversations" className="flex flex-col gap-1 lg:sticky lg:top-4 lg:self-start">
        <Button asChild variant="outline" className="justify-start">
          <Link href={base} scroll={false}>
            <MessageSquarePlus aria-hidden />
            New conversation
          </Link>
        </Button>
        {conversations.length > 0 && (
          <ul className="mt-2 flex max-h-64 flex-col gap-0.5 overflow-y-auto lg:max-h-[60vh]">
            {conversations.map((c) => (
              <li key={c.id} className="group flex items-center gap-1">
                <Link
                  href={`${base}?c=${c.id}`}
                  scroll={false}
                  aria-current={c.id === conversationId ? "page" : undefined}
                  className={cn(
                    "flex min-w-0 flex-1 flex-col rounded-md px-2 py-1.5 hover:bg-surface-hover",
                    c.id === conversationId && "bg-surface-selected",
                  )}
                >
                  <span className="truncate text-sm">{c.title}</span>
                  <span className="type-caption text-muted-foreground">{formatDate(c.updatedAt)}</span>
                </Link>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete conversation ${c.title}`}
                  className="opacity-60 group-hover:opacity-100 focus-visible:opacity-100"
                  onClick={() => setToDelete(c)}
                >
                  <Trash2 aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </nav>

      <section aria-label="Chat with the AI assistant" className="flex min-w-0 flex-col gap-4">
        <div className="rounded-md border border-info-border bg-info-subtle px-4 py-3 type-caption">
          The assistant uses Google&rsquo;s Gemini API (free tier): your questions and the portfolio figures needed to
          answer them (never your name, email or portfolio name) are sent to Google for processing, where they may be
          used to improve the service and read by human reviewers. Do not type personal information. Every figure in
          an answer comes from the app&rsquo;s own calculations, and the assistant does not give advice to buy, sell
          or hold securities.
        </div>

        <div className="flex min-h-[40vh] flex-col gap-5" aria-live="polite" aria-busy={busy}>
          {messages.length === 0 && !busy && (
            <div className="flex flex-col items-start gap-3 py-6">
              <p className="flex items-center gap-2 type-h3">
                <AiOrb size={28} />
                Ask anything about this portfolio
              </p>
              <p className="text-muted-foreground">For example its overview, its risk, a what-if on the weights or what a term means. English or Thai.</p>
              <div className="flex flex-wrap gap-2">
                {SUGGESTIONS.map((s) => (
                  <Button key={s} variant="outline" size="sm" disabled={outOfQuota} onClick={() => void send(s)}>
                    {s}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m) => (
            <Message key={m.id} message={m} />
          ))}
          {pending && (
            <div className="flex flex-col gap-2">
              {pending.text ? (
                <Answer text={pending.text} />
              ) : null}
              {(pending.tool || !pending.text) && (
                <p className="flex items-center gap-3 type-caption text-muted-foreground">
                  <AiOrb size={pending.text ? 28 : 56} active />
                  {pending.tool ? `${pending.tool}…` : "Thinking…"}
                </p>
              )}
            </div>
          )}
          <div ref={bottom} />
        </div>

        <form onSubmit={onSubmit} className="sticky bottom-0 flex flex-col gap-1.5 bg-background pt-2 pb-3">
          <div className="flex items-end gap-2">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={outOfQuota ? "You have used today's quota" : "Ask a question (Enter to send, Shift+Enter for a new line)"}
              aria-label="Question for the AI assistant"
              maxLength={MAX_MESSAGE_CHARS}
              disabled={outOfQuota}
              className="max-h-48 min-h-control-lg"
            />
            {busy ? (
              <Button type="button" variant="outline" size="icon-lg" aria-label="Stop" onClick={() => abort.current?.abort()}>
                <Square aria-hidden />
              </Button>
            ) : (
              <Button type="submit" size="icon-lg" aria-label="Send" disabled={!input.trim() || outOfQuota}>
                <ArrowUp aria-hidden />
              </Button>
            )}
          </div>
          <p className="flex justify-between gap-3 type-caption text-muted-foreground">
            <span>
              {quota
                ? `${formatNumber(quota.used, 0)} of ${formatNumber(quota.quota, 0)} messages used today`
                : "Messages are limited per day"}
            </span>
            {input.length > MAX_MESSAGE_CHARS * 0.8 && (
              <span className="num">
                {formatNumber(input.length, 0)}/{formatNumber(MAX_MESSAGE_CHARS, 0)}
              </span>
            )}
          </p>
        </form>
      </section>

      <AlertDialog open={toDelete !== null} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              “{toDelete?.title}” and all its messages will be deleted permanently.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <Button variant="destructive" onClick={confirmDelete} disabled={deleting}>
              Delete
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Message({ message }: { message: ChatMessage }) {
  if (message.role === "user") {
    return (
      <div className="ml-auto max-w-[85%] rounded-lg bg-primary-subtle px-4 py-2.5 whitespace-pre-wrap text-primary-subtle-foreground">
        {message.text}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <Answer text={message.text} />
      {message.tools.length > 0 && (
        <p className="flex items-center gap-1.5 type-caption text-muted-foreground">
          <Wrench className="size-3" aria-hidden />
          Sources: {message.tools.join(", ")}
        </p>
      )}
    </div>
  );
}

/** The answer, with the disclaimer (Thai or English, as the question was) set apart as a caption. */
function Answer({ text }: { text: string }) {
  const disclaimer = disclaimerIn(text);
  const at = disclaimer ? text.lastIndexOf(disclaimer) : -1;
  const body = at >= 0 ? text.slice(0, at).trimEnd() : text;
  return (
    <div className="max-w-[80ch]">
      <Markdown text={body} />
      {at >= 0 && <p className="mt-3 border-t border-border pt-2 type-caption text-muted-foreground">{disclaimer}</p>}
    </div>
  );
}
