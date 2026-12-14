/**
 * PostgREST returns at most `max_rows` rows per request (1000 in supabase/config.jsonc and on
 * Supabase cloud) and says nothing when it cuts a result short. Reads that can grow past that —
 * a portfolio's transactions, its daily snapshots — go through here, one page at a time.
 *
 * PAGE_SIZE must not be larger than max_rows: a short page is how the loop knows it is done.
 * The query must have a total order (add a unique column as the last order key).
 */
export const PAGE_SIZE = 1000;

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

export async function fetchAllPages<T>(page: (from: number, to: number) => Page<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const got = data ?? [];
    rows.push(...got);
    if (got.length < PAGE_SIZE) return rows;
  }
}
