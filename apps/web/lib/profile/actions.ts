"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

import { ProfileInput, type ProfileField, type ProfileFormState } from "./schema";

export async function updateProfile(
  _prev: ProfileFormState,
  formData: FormData,
): Promise<ProfileFormState> {
  const user = await getCurrentUser();
  const values = {
    displayName: String(formData.get("displayName") ?? ""),
    riskFreeRate: String(formData.get("riskFreeRate") ?? ""),
  };
  const parsed = ProfileInput.safeParse(values);
  if (!parsed.success) {
    const fieldErrors: Partial<Record<ProfileField, string>> = {};
    for (const issue of parsed.error.issues) {
      const f = issue.path[0];
      if ((f === "displayName" || f === "riskFreeRate") && !fieldErrors[f]) fieldErrors[f] = issue.message;
    }
    return { status: "error", fieldErrors, values };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({
      display_name: parsed.data.displayName,
      // A 4-decimal string ("0.0250") round-trips exactly through JSON into numeric(6,4).
      risk_free_rate: Number(parsed.data.riskFreeRate),
    })
    .eq("id", user.id);
  if (error) return { status: "error", message: "บันทึกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง", values };

  revalidatePath("/", "layout");
  return { status: "success", message: "บันทึกการตั้งค่าแล้ว" };
}

export interface DeleteAccountState {
  status: "idle" | "error";
  message?: string;
}

/** PDPA: deletes the auth user; profiles → portfolios → … cascade in Postgres. */
export async function deleteAccount(
  _prev: DeleteAccountState,
  formData: FormData,
): Promise<DeleteAccountState> {
  const user = await getCurrentUser();
  const expected = (user.email ?? "ลบบัญชี").toLowerCase();
  if (String(formData.get("confirm") ?? "").trim().toLowerCase() !== expected) {
    return { status: "error", message: "ข้อความยืนยันไม่ตรง" };
  }

  const { error } = await createAdminClient().auth.admin.deleteUser(user.id);
  if (error) return { status: "error", message: "ลบบัญชีไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };

  // The user no longer exists — just clear this browser's session cookies.
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login?notice=deleted");
}
