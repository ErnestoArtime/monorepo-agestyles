type Request = <T>(path: string, method?: string, body?: unknown) => Promise<T>;

/**
 * Every row of a paged list (AG-179): a screen that searches or counts on the device cannot stop
 * at the first page. `complete` is false when the list is longer than `max`.
 */
export async function fetchAll<T extends { id: string }>(
  request: Request,
  path: string,
  key: string,
  { size = 100, max = 2000 }: { size?: number; max?: number } = {},
): Promise<{ rows: T[]; complete: boolean }> {
  const rows = new Map<string, T>();
  const join = path.includes("?") ? "&" : "?";
  for (let offset = 0; offset < max;) {
    const page = await request<Record<string, unknown> & { count?: number }>(
      `${path}${join}limit=${size}&offset=${offset}`,
    );
    const found = (page[key] as T[] | undefined) ?? [];
    for (const row of found) rows.set(row.id, row);
    offset += found.length;
    const more = typeof page.count === "number" ? offset < page.count : found.length >= size;
    if (!found.length || !more) return { rows: [...rows.values()], complete: true };
  }
  return { rows: [...rows.values()], complete: false };
}
