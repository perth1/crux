import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const quantFetch = vi.fn();
vi.mock("@/lib/quant-client", () => ({ quantFetch: (...args: unknown[]) => quantFetch(...args) }));

const knownRows = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({ select: () => ({ in: async () => ({ data: knownRows() }) }) }),
  }),
}));

const { searchProvider } = await import("@/lib/assets/search");

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("searchProvider", () => {
  beforeEach(() => {
    quantFetch.mockReset();
    knownRows.mockReset().mockReturnValue([]);
  });

  it("returns Yahoo hits, tagging ones already in the catalog", async () => {
    quantFetch.mockResolvedValue(
      json(200, {
        results: [
          {
            provider_symbol: "DFTX",
            display_symbol: "DFTX",
            name: "Definium Therapeutics, Inc.",
            asset_class: "us_equity",
            currency: "USD",
            exchange: "NMS",
          },
        ],
      }),
    );
    expect(await searchProvider("dftx")).toEqual([
      {
        assetId: null,
        providerSymbol: "DFTX",
        displaySymbol: "DFTX",
        name: "Definium Therapeutics, Inc.",
        assetClass: "us_equity",
        currency: "USD",
      },
    ]);
  });

  it("an empty answer is 'not found'", async () => {
    quantFetch.mockResolvedValue(json(200, { results: [] }));
    expect(await searchProvider("zzqqx")).toEqual([]);
  });

  // A failure must not look like "not found": the picker would show that and cache it.
  it("throws when quant reports a provider error", async () => {
    quantFetch.mockResolvedValue(json(502, { error: { code: "PROVIDER_ERROR" } }));
    await expect(searchProvider("DFTX")).rejects.toThrow();
  });

  it("throws when quant cannot be reached", async () => {
    quantFetch.mockRejectedValue(new DOMException("timed out", "TimeoutError"));
    await expect(searchProvider("DFTX")).rejects.toThrow();
  });

  it("skips the call for a one-letter query", async () => {
    expect(await searchProvider("D")).toEqual([]);
    expect(quantFetch).not.toHaveBeenCalled();
  });
});
