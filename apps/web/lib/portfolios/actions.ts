"use server";

import type { PostgrestError } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

import { fieldErrorsOf, PortfolioId, PortfolioInput, type PortfolioFormState } from "./schema";

const GENERIC_ERROR = "Couldn't save. Please try again.";

function submitted(formData: FormData) {
  return {
    name: String(formData.get("name") ?? ""),
    description: String(formData.get("description") ?? ""),
  };
}

function fromDbError(error: PostgrestError, formData?: FormData): PortfolioFormState {
  const values = formData ? submitted(formData) : undefined;
  if (error.code === "23505") {
    return { status: "error", fieldErrors: { name: "A portfolio with this name already exists" }, values };
  }
  return { status: "error", message: GENERIC_ERROR, values };
}

function readForm(formData: FormData) {
  return PortfolioInput.safeParse(submitted(formData));
}

function invalid(error: Parameters<typeof fieldErrorsOf>[0], formData: FormData): PortfolioFormState {
  return { status: "error", fieldErrors: fieldErrorsOf(error), values: submitted(formData) };
}

/** Switcher, sidebar and dashboard all list portfolios — refresh every page of the app. */
function refreshApp() {
  revalidatePath("/", "layout");
}

export async function createPortfolio(
  _prev: PortfolioFormState,
  formData: FormData,
): Promise<PortfolioFormState> {
  const user = await getCurrentUser();
  const parsed = readForm(formData);
  if (!parsed.success) return invalid(parsed.error, formData);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("portfolios")
    .insert({ user_id: user.id, ...parsed.data })
    .select("id")
    .single();
  if (error) return fromDbError(error, formData);

  refreshApp();
  redirect(`/p/${data.id}`);
}

export async function updatePortfolio(
  _prev: PortfolioFormState,
  formData: FormData,
): Promise<PortfolioFormState> {
  await getCurrentUser();
  const id = PortfolioId.safeParse(formData.get("id"));
  if (!id.success) return { status: "error", message: "Portfolio not found" };
  const parsed = readForm(formData);
  if (!parsed.success) return invalid(parsed.error, formData);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("portfolios")
    .update(parsed.data)
    .eq("id", id.data)
    .select("id");
  if (error) return fromDbError(error, formData);
  if (data.length === 0) return { status: "error", message: "Portfolio not found" };

  refreshApp();
  return { status: "success", message: "Changes saved" };
}

export async function setPortfolioArchived(id: string, archived: boolean): Promise<PortfolioFormState> {
  await getCurrentUser();
  const parsedId = PortfolioId.safeParse(id);
  if (!parsedId.success) return { status: "error", message: "Portfolio not found" };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("portfolios")
    .update({ is_archived: archived })
    .eq("id", parsedId.data)
    .select("id");
  if (error) return fromDbError(error);
  if (data.length === 0) return { status: "error", message: "Portfolio not found" };

  refreshApp();
  return {
    status: "success",
    message: archived ? "Portfolio archived" : "Portfolio restored",
  };
}

export async function deletePortfolio(
  _prev: PortfolioFormState,
  formData: FormData,
): Promise<PortfolioFormState> {
  await getCurrentUser();
  const id = PortfolioId.safeParse(formData.get("id"));
  if (!id.success) return { status: "error", message: "Portfolio not found" };

  const supabase = await createClient();
  const { data: current } = await supabase
    .from("portfolios")
    .select("name")
    .eq("id", id.data)
    .maybeSingle();
  if (!current) return { status: "error", message: "Portfolio not found" };
  // Server-side check of the typed confirmation, not just the disabled button.
  if (String(formData.get("confirm") ?? "").trim() !== current.name) {
    return { status: "error", message: "Type the portfolio name exactly to confirm deletion" };
  }

  const { error } = await supabase.from("portfolios").delete().eq("id", id.data);
  if (error) return fromDbError(error);

  refreshApp();
  redirect("/dashboard");
}
