import "server-only";

import { notFound } from "next/navigation";
import { cache } from "react";

import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

import { PortfolioId } from "./schema";

/**
 * Portfolio reads for the signed-in user. RLS is the real guard (another user's portfolio is
 * simply invisible); the DAL call makes every read authenticate itself first.
 */
export interface PortfolioSummary {
  id: string;
  name: string;
  description: string | null;
  isArchived: boolean;
  /** The sample portfolio built by create_demo_portfolio(). */
  isDemo: boolean;
  createdAt: string;
}

const COLUMNS = "id, name, description, is_archived, is_demo, created_at";

type Row = {
  id: string;
  name: string;
  description: string | null;
  is_archived: boolean;
  is_demo: boolean;
  created_at: string;
};

const toSummary = (r: Row): PortfolioSummary => ({
  id: r.id,
  name: r.name,
  description: r.description,
  isArchived: r.is_archived,
  isDemo: r.is_demo,
  createdAt: r.created_at,
});

/** All portfolios of the current user (active first, then by creation). Deduped per request. */
export const listPortfolios = cache(async (): Promise<PortfolioSummary[]> => {
  await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("portfolios")
    .select(COLUMNS)
    .order("is_archived")
    .order("created_at");
  if (error) throw new Error(`listPortfolios: ${error.message}`);
  return data.map(toSummary);
});

/** One portfolio, or the 404 page when it does not exist or belongs to someone else. */
export const getPortfolio = cache(async (id: string): Promise<PortfolioSummary> => {
  if (!PortfolioId.safeParse(id).success) notFound();
  await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase.from("portfolios").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`getPortfolio: ${error.message}`);
  if (!data) notFound();
  return toSummary(data);
});
