"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth";
import { PortfolioId } from "@/lib/portfolios/schema";
import { createClient } from "@/lib/supabase/server";

export type DeleteResult = { status: "success" } | { status: "error"; message: string };

/** Deletes one of the user's conversations with its messages (RLS: own only). */
export async function deleteConversation(portfolioId: string, conversationId: string): Promise<DeleteResult> {
  await getCurrentUser();
  if (!PortfolioId.safeParse(portfolioId).success || !z.uuid().safeParse(conversationId).success) {
    return { status: "error", message: "Could not delete the conversation" };
  }
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("ai_conversations")
    .delete({ count: "exact" })
    .eq("id", conversationId)
    .eq("portfolio_id", portfolioId);
  if (error || count === 0) return { status: "error", message: "Could not delete the conversation. Please try again." };
  revalidatePath(`/p/${portfolioId}/assistant`);
  return { status: "success" };
}
