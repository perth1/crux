"use server";

import { ensureAsset } from "@/lib/assets/search";
import { getCurrentUser } from "@/lib/auth";
import { PortfolioId } from "@/lib/portfolios/schema";
import { createClient } from "@/lib/supabase/server";

import { ASSET_COLUMNS, listCashAssets, listTransactions, toAssetRef, type AssetRef } from "./data";
import { closeGoldPosition, type LedgerTxn } from "./rules";
import { refreshAfterWrite as afterWrite } from "./refresh";
import { amountsOf, dateOf, fxOn, ruleBroken, symbolsOf, toDbRow } from "./write";
import {
  isCashType,
  TXN_TYPES,
  tradedAtOf,
  TransactionId,
  TransactionInput,
  transactionFieldErrors,
  type TransactionFormState,
  type TransactionFormValues,
} from "./schema";

const GENERIC_ERROR = "บันทึกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";
const isFormType = (t: string) => (TXN_TYPES as readonly string[]).includes(t);

function submitted(formData: FormData): TransactionFormValues {
  const get = (k: string) => String(formData.get(k) ?? "");
  return {
    type: get("type"),
    assetId: get("assetId"),
    symbol: get("symbol"),
    assetLabel: get("assetLabel"),
    currency: get("currency"),
    date: get("date"),
    quantity: get("quantity"),
    price: get("price"),
    fee: get("fee"),
    amount: get("amount"),
    fx: get("fx"),
    unit: get("unit"),
    note: get("note"),
  };
}

type Supabase = Awaited<ReturnType<typeof createClient>>;

async function resolveAsset(
  supabase: Supabase,
  input: TransactionInput,
): Promise<{ ok: true; asset: AssetRef } | { ok: false; state: Omit<TransactionFormState, "values"> }> {
  if (isCashType(input.type)) {
    const cash = (await listCashAssets()).find((a) => a.currency === input.currency);
    if (!cash) return { ok: false, state: { status: "error", fieldErrors: { currency: "เลือกสกุลเงิน" } } };
    return { ok: true, asset: cash };
  }

  let assetId = input.assetId;
  if (!assetId && input.symbol) {
    const ensured = await ensureAsset(input.symbol);
    if (!ensured.ok) return { ok: false, state: { status: "error", fieldErrors: { asset: ensured.message } } };
    assetId = ensured.assetId;
  }
  const { data } = assetId
    ? await supabase.from("assets").select(ASSET_COLUMNS).eq("id", assetId).maybeSingle()
    : { data: null };
  if (!data || data.asset_class === "cash") {
    return { ok: false, state: { status: "error", fieldErrors: { asset: "เลือกสินทรัพย์" } } };
  }
  return { ok: true, asset: toAssetRef(data) };
}

/** Create (no `id`) or edit (with `id`) a transaction. */
export async function saveTransaction(
  _prev: TransactionFormState,
  formData: FormData,
): Promise<TransactionFormState> {
  await getCurrentUser();
  const values = submitted(formData);
  const fail = (state: Omit<TransactionFormState, "values">): TransactionFormState => ({ ...state, values });

  const portfolioId = PortfolioId.safeParse(formData.get("portfolioId"));
  if (!portfolioId.success) return fail({ status: "error", message: "ไม่พบพอร์ต" });
  const rawId = formData.get("id");
  const editId = rawId ? TransactionId.safeParse(rawId) : null;
  if (editId && !editId.success) return fail({ status: "error", message: "ไม่พบรายการ" });

  const parsed = TransactionInput.safeParse(values);
  if (!parsed.success) {
    const fieldErrors = transactionFieldErrors(parsed.error);
    const message = Object.keys(fieldErrors).length ? undefined : "ข้อมูลไม่ครบถ้วน กรุณาตรวจสอบอีกครั้ง";
    return fail({ status: "error", fieldErrors, message });
  }
  const input = parsed.data;

  const supabase = await createClient();
  const resolved = await resolveAsset(supabase, input);
  if (!resolved.ok) return fail(resolved.state);
  const asset = resolved.asset;

  let fx = "1";
  if (asset.currency !== "THB") {
    const rate = input.fx ?? (await fxOn(supabase, input.date));
    if (!rate) {
      return fail({
        status: "error",
        fieldErrors: { fx: "ไม่พบอัตราแลกเปลี่ยนของวันนั้น กรุณากรอกเอง (บาทต่อ 1 ดอลลาร์)" },
      });
    }
    fx = rate;
  }

  const existing = await listTransactions(portfolioId.data);
  const editing = editId ? existing.find((t) => t.id === editId.data) : undefined;
  if (editId && !editing) return fail({ status: "error", message: "ไม่พบรายการ" });

  const record = {
    asset_id: asset.id,
    type: input.type,
    ...amountsOf(input, asset),
    fx_rate_to_thb: fx,
    traded_at: tradedAtOf(input.date),
    note: input.note,
  };

  if (editing && (editing.isAuto || !isFormType(editing.type))) {
    return fail({ status: "error", message: "รายการนี้แก้ไขไม่ได้" });
  }

  const candidate: LedgerTxn = {
    id: editing?.id ?? "new",
    isAuto: false,
    type: record.type,
    asset,
    quantity: record.quantity,
    price: record.price,
    fee: record.fee,
    amount: record.amount,
    fxRateToThb: record.fx_rate_to_thb,
    tradedAt: record.traded_at,
    createdAt: editing?.createdAt ?? new Date().toISOString(),
  };
  const others = existing.filter((t) => t.id !== editing?.id);
  record.quantity = candidate.quantity = closeGoldPosition(others, candidate);
  const broken = ruleBroken(existing, [...others, candidate], symbolsOf(existing, asset));
  if (broken?.field === "quantity") return fail({ status: "error", fieldErrors: { quantity: broken.message } });
  if (broken) {
    return isCashType(input.type)
      ? fail({ status: "error", fieldErrors: { amount: broken.message } })
      : fail({ status: "error", message: broken.message });
  }

  const row = toDbRow(record);
  const { error } = editing
    ? await supabase.from("transactions").update(row).eq("id", editing.id).eq("portfolio_id", portfolioId.data)
    : await supabase.from("transactions").insert({ ...row, portfolio_id: portfolioId.data });
  if (error) return fail({ status: "error", message: GENERIC_ERROR });

  const from = editing && dateOf(editing.tradedAt) < input.date ? dateOf(editing.tradedAt) : input.date;
  const warning = await afterWrite(supabase, portfolioId.data, from);
  return { status: "success", message: editing ? "บันทึกการแก้ไขแล้ว" : "บันทึกรายการแล้ว", warning };
}

export async function deleteTransaction(portfolioId: string, id: string): Promise<TransactionFormState> {
  await getCurrentUser();
  const pid = PortfolioId.safeParse(portfolioId);
  const tid = TransactionId.safeParse(id);
  if (!pid.success || !tid.success) return { status: "error", message: "ไม่พบรายการ" };

  const existing = await listTransactions(pid.data);
  const target = existing.find((t) => t.id === tid.data);
  if (!target) return { status: "error", message: "ไม่พบรายการ" };
  if (target.isAuto) return { status: "error", message: "เงินปันผลอัตโนมัติลบไม่ได้" };

  const broken = ruleBroken(
    existing,
    existing.filter((t) => t.id !== target.id),
    symbolsOf(existing),
  );
  if (broken) return { status: "error", message: `ลบรายการนี้ไม่ได้: ${broken.message}` };

  const supabase = await createClient();
  const { error } = await supabase.from("transactions").delete().eq("id", target.id).eq("portfolio_id", pid.data);
  if (error) return { status: "error", message: "ลบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };

  const warning = await afterWrite(supabase, pid.data, dateOf(target.tradedAt));
  return { status: "success", message: "ลบรายการแล้ว", warning };
}
