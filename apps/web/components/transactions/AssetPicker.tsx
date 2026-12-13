"use client";

import { LoaderCircle, Search } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { Input } from "@/components/ui/input";
import { ASSET_CLASS_BG, ASSET_CLASS_LABEL, type AssetClass, type Currency } from "@/lib/assets/meta";
import { cn } from "@/lib/utils";

export interface PickedAsset {
  assetId: string | null;
  providerSymbol: string;
  displaySymbol: string;
  name: string;
  assetClass: AssetClass;
  currency: Currency;
}

type Status = "idle" | "loading" | "done" | "error";

const CATALOG_DEBOUNCE_MS = 120;
/** Yahoo is slow (0.4-3 s): wait for a typing pause before asking it. */
const PROVIDER_DEBOUNCE_MS = 350;

/** Per-tab cache: backspacing or re-typing a query is instant. */
const cache = new Map<string, PickedAsset[]>();

async function fetchHits(q: string, source: "catalog" | "provider", signal: AbortSignal): Promise<PickedAsset[]> {
  const key = `${source}:${q.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const url = `/api/assets/search?q=${encodeURIComponent(q)}${source === "provider" ? "&source=provider" : ""}`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(String(res.status));
  const body = (await res.json()) as { results: PickedAsset[] };
  cache.set(key, body.results);
  return body.results;
}

/** Catalog hits first; provider hits not already listed after them. */
function merge(catalog: PickedAsset[], provider: PickedAsset[]): PickedAsset[] {
  const seen = new Set(catalog.map((c) => c.providerSymbol));
  return [...catalog, ...provider.filter((p) => !seen.has(p.providerSymbol))];
}

/**
 * Combobox over /api/assets/search (catalog first, then the provider). Writes three hidden
 * inputs for the form action: assetId (catalog), symbol (a provider hit not in the catalog yet)
 * and assetLabel (to restore the field after a failed submit).
 */
export function AssetPicker({
  id,
  value,
  onChange,
  invalid,
  describedBy,
}: {
  id: string;
  value: PickedAsset | null;
  onChange: (asset: PickedAsset | null) => void;
  invalid?: boolean;
  describedBy?: string;
}) {
  const listId = useId();
  const [query, setQuery] = useState(value?.displaySymbol ?? "");
  const [results, setResults] = useState<PickedAsset[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  /** Yahoo search still running for the current query. */
  const [searchingMore, setSearchingMore] = useState(false);
  /** Yahoo search failed for the current query (rate limit, timeout): not the same as "not found". */
  const [moreFailed, setMoreFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const q = query.trim();
    if (!open || q === "" || q === value?.displaySymbol) return;
    const controller = new AbortController();
    const { signal } = controller;
    let providerTimer: ReturnType<typeof setTimeout> | undefined;

    const catalogTimer = setTimeout(async () => {
      setStatus("loading");
      setMoreFailed(false);
      let catalog: PickedAsset[] = [];
      try {
        catalog = await fetchHits(q, "catalog", signal);
        setResults(catalog);
        setActive(0);
        setStatus("done");
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setStatus("error");
      }
      // An exact symbol in the catalog answers the query; otherwise look further on Yahoo.
      const exact = catalog.some((c) => c.displaySymbol === q.toUpperCase() || c.providerSymbol === q.toUpperCase());
      if (q.length < 2 || exact) return;
      setSearchingMore(true);
      providerTimer = setTimeout(async () => {
        try {
          const more = await fetchHits(q, "provider", signal);
          setResults(merge(catalog, more));
          setStatus("done");
        } catch (e) {
          if ((e as Error).name === "AbortError") return;
          setMoreFailed(true);
        } finally {
          if (!signal.aborted) setSearchingMore(false);
        }
      }, PROVIDER_DEBOUNCE_MS);
    }, CATALOG_DEBOUNCE_MS);

    return () => {
      clearTimeout(catalogTimer);
      clearTimeout(providerTimer);
      controller.abort();
      setSearchingMore(false);
    };
  }, [query, open, value?.displaySymbol]);

  const choose = (asset: PickedAsset) => {
    onChange(asset);
    setQuery(asset.displaySymbol);
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, Math.max(results.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && open && results[active]) {
      e.preventDefault();
      choose(results[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const showList = open && query.trim() !== "" && query.trim() !== value?.displaySymbol;
  const optionId = (i: number) => `${listId}-opt-${i}`;

  return (
    <div className="relative">
      <input type="hidden" name="assetId" value={value?.assetId ?? ""} />
      <input type="hidden" name="symbol" value={value && !value.assetId ? value.providerSymbol : ""} />
      <input type="hidden" name="assetLabel" value={value ? JSON.stringify(value) : ""} />
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          id={id}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && results[active] ? optionId(active) : undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          autoComplete="off"
          spellCheck={false}
          placeholder="ชื่อหรือสัญลักษณ์ เช่น PTT, AAPL, BTC"
          className="pl-8"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            if (value) onChange(null);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={onKeyDown}
        />
        {status === "loading" && (
          <LoaderCircle
            className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground motion-reduce:animate-none"
            aria-label="กำลังค้นหา"
          />
        )}
      </div>

      {value && (
        <p className="mt-1 flex items-center gap-1.5 type-caption text-muted-foreground">
          <span className={cn("size-2 shrink-0 rounded-[2px]", ASSET_CLASS_BG[value.assetClass])} aria-hidden />
          <span className="truncate">
            {value.name}, {ASSET_CLASS_LABEL[value.assetClass]}, ราคาเป็น{value.currency === "THB" ? "บาท" : "ดอลลาร์"}
          </span>
        </p>
      )}

      {showList && (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-md border bg-surface-raised py-1 shadow-overlay"
        >
          {status === "error" && <li className="px-2.5 py-2 type-caption text-danger">ค้นหาไม่สำเร็จ ลองใหม่อีกครั้ง</li>}
          {status === "done" && results.length === 0 && !searchingMore && !moreFailed && (
            <li className="px-2.5 py-2 type-caption text-muted-foreground">
              ไม่พบสินทรัพย์ที่รองรับ (หุ้นไทย หุ้นสหรัฐ คริปโตที่ซื้อขายเป็นดอลลาร์ และทองคำ)
            </li>
          )}
          {results.map((r, i) => (
            <li
              key={r.providerSymbol}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              className={cn(
                "flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-sm",
                i === active && "bg-surface-hover",
              )}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(r)}
            >
              <span className={cn("size-2 shrink-0 rounded-[2px]", ASSET_CLASS_BG[r.assetClass])} aria-hidden />
              <span className="w-20 shrink-0 font-medium">{r.displaySymbol}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{r.name}</span>
              {r.assetId === null && <span className="shrink-0 type-caption text-brand">เพิ่มใหม่</span>}
            </li>
          ))}
          {moreFailed && !searchingMore && (
            <li className="px-2.5 py-2 type-caption text-muted-foreground">
              ค้นหาเพิ่มเติมจาก Yahoo Finance ไม่สำเร็จ ลองพิมพ์ใหม่อีกครั้งในอีกสักครู่
            </li>
          )}
          {searchingMore && (
            <li className="flex items-center gap-2 px-2.5 py-1.5 type-caption text-muted-foreground" aria-live="polite">
              <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
              กำลังค้นหาเพิ่มเติมจาก Yahoo Finance…
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
