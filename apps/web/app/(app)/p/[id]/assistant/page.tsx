import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";

import { AssistantChat } from "@/components/assistant/AssistantChat";
import { PageHeader, portfolioCrumbs } from "@/components/layout/PageHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { getConversation, listConversations } from "@/lib/assistant/data";
import { getPortfolio } from "@/lib/portfolios/data";
import { createClient } from "@/lib/supabase/server";
import { checkQuota } from "@/lib/usage/quota";

export const metadata: Metadata = { title: "AI assistant" };

export default function AssistantPage({ params, searchParams }: PageProps<"/p/[id]/assistant">) {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
      <Suspense fallback={<AssistantSkeleton />}>
        <Assistant params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Assistant({ params, searchParams }: PageProps<"/p/[id]/assistant">) {
  const { id } = await params;
  const { c } = await searchParams;
  const portfolio = await getPortfolio(id);
  const requested = typeof c === "string" && z.uuid().safeParse(c).success ? c : null;
  const [conversations, conversation, quota] = await Promise.all([
    listConversations(portfolio.id),
    requested ? getConversation(portfolio.id, requested) : Promise.resolve(null),
    createClient().then((supabase) => checkQuota(supabase, "assistant", false)),
  ]);
  if (requested && !conversation) notFound();

  return (
    <>
      <PageHeader
        crumbs={portfolioCrumbs(portfolio)}
        title="AI assistant"
        description={
          <p>
            Ask about this portfolio in English or Thai, such as its risk or &ldquo;how do the figures change if I change
            the weights?&rdquo; The assistant answers in the language you ask in and takes every figure from the app&rsquo;s
            own calculations.
          </p>
        }
      />
      <AssistantChat
        key={conversation?.id ?? "new"}
        portfolioId={portfolio.id}
        conversations={conversations}
        conversation={conversation}
        quota={quota ? { used: quota.used, quota: quota.quota } : null}
      />
    </>
  );
}

function AssistantSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-8 w-56" />
      <div className="grid gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    </div>
  );
}
