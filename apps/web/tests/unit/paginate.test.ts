import { describe, expect, it } from "vitest";

import { fetchAllPages, PAGE_SIZE } from "@/lib/supabase/paginate";

const table = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("fetchAllPages", () => {
  it.each([0, 1, PAGE_SIZE - 1, PAGE_SIZE, PAGE_SIZE + 1, 3 * PAGE_SIZE + 7])("reads all %i rows", async (n) => {
    const rows = table(n);
    const calls: [number, number][] = [];
    const got = await fetchAllPages((from, to) => {
      calls.push([from, to]);
      return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
    });
    expect(got).toEqual(rows);
    expect(calls.length).toBe(Math.floor(n / PAGE_SIZE) + 1);
  });

  it("throws the error of a failing page", async () => {
    await expect(fetchAllPages(() => Promise.resolve({ data: null, error: { message: "boom" } }))).rejects.toThrow("boom");
  });
});
