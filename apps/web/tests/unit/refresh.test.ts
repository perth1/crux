import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const { refreshAfterWrite, SNAPSHOT_STALE_WARNING } = await import("@/lib/transactions/refresh");

type Call = [string, Record<string, unknown>];

function fakeClient(fail: Set<string>) {
  const calls: Call[] = [];
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    calls.push([fn, args]);
    return fail.has(fn) ? { data: null, error: { message: "canceling statement due to statement timeout" } } : { data: 1, error: null };
  });
  return { client: { rpc } as never, calls };
}

describe("refreshAfterWrite", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

  it("refreshes from the trade date and says nothing when it works", async () => {
    const { client, calls } = fakeClient(new Set());
    expect(await refreshAfterWrite(client, "p1", "2023-04-03")).toBeUndefined();
    expect(calls).toEqual([["refresh_portfolio_snapshots", { p_portfolio_id: "p1", p_from: "2023-04-03" }]]);
  });

  it("marks the portfolio stale from that date and warns when the refresh fails", async () => {
    const { client, calls } = fakeClient(new Set(["refresh_portfolio_snapshots"]));
    expect(await refreshAfterWrite(client, "p1", "2023-04-03")).toBe(SNAPSHOT_STALE_WARNING);
    expect(calls[1]).toEqual(["mark_snapshots_stale", { p_portfolio_id: "p1", p_from: "2023-04-03" }]);
  });

  it("still warns when marking fails too", async () => {
    const { client } = fakeClient(new Set(["refresh_portfolio_snapshots", "mark_snapshots_stale"]));
    expect(await refreshAfterWrite(client, "p1", "2023-04-03")).toBe(SNAPSHOT_STALE_WARNING);
  });
});
