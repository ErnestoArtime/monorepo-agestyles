/**
 * The public age of a catalog product is not its last edit or its draft age.
 * AgeStyles owns this metadata key and only sets it in a publication workflow.
 */
export const FIRST_PUBLISHED_AT = "agestyles_first_published_at";
export const LEGACY_PUBLISHED_AT = "agestyles_legacy_activated_at";

export function hasPublicationMetadata(metadata: unknown) {
  return (
    !!metadata &&
    typeof metadata === "object" &&
    (FIRST_PUBLISHED_AT in metadata || LEGACY_PUBLISHED_AT in metadata)
  );
}

type ProductDates = {
  created_at?: string | Date | null;
  metadata?: Record<string, unknown> | null;
};
export type PublicationEvidence = { date: string | null; previouslyPublic: boolean };

export function validPublicationDate(value: unknown): string | null {
  if (
    !(value instanceof Date) &&
    (typeof value !== "string" || !/^\d{4}-\d\d-\d\d(?:T.*(?:Z|[+-]\d\d:\d\d))?$/.test(value))
  )
    return null;
  const time = value instanceof Date ? value.getTime() : Date.parse(value as string);
  if (!Number.isFinite(time) || time <= 0) return null;
  if (typeof value === "string") {
    const calendar = value.slice(0, 10);
    const day = Date.parse(calendar);
    if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== calendar) return null;
  }
  return new Date(time).toISOString();
}

export const recordedPublicationDate = (product: ProductDates) =>
  validPublicationDate(product.metadata?.[LEGACY_PUBLISHED_AT]) ??
  validPublicationDate(product.metadata?.[FIRST_PUBLISHED_AT]);

type AuditRow = {
  product_id: string;
  applied?: boolean;
  details?: { status?: string; previous_status?: string } | null;
  product_change?: { status?: string; confirmed_at?: string | Date | null } | null;
};

/**
 * Mercur 2.4.1 confirms a proposed product with an applied STATUS_CHANGE audit
 * and its confirmed_at. Do not mistake a later restoration for its first listing:
 * an older (or undated) record of withdrawal proves it was already public.
 */
export function publicationEvidence(rows: AuditRow[]): Map<string, PublicationEvidence> {
  const events = new Map<
    string,
    { first: string | null; earlierPublic: string | null; unknown: boolean }
  >();
  for (const row of rows) {
    if (!row.applied || row.product_change?.status !== "confirmed") continue;
    const { status, previous_status } = row.details ?? {};
    if (status !== "published" && previous_status !== "published") continue;
    const entry = events.get(row.product_id) ?? {
      first: null,
      earlierPublic: null,
      unknown: false,
    };
    const at = validPublicationDate(row.product_change?.confirmed_at);
    if (!at) entry.unknown = true;
    else if (previous_status === "published") {
      if (!entry.earlierPublic || at < entry.earlierPublic) entry.earlierPublic = at;
    } else if (!entry.first || at < entry.first) entry.first = at;
    events.set(row.product_id, entry);
  }
  return new Map(
    [...events].map(([id, entry]) => [
      id,
      {
        date:
          !entry.unknown &&
          entry.first &&
          (!entry.earlierPublic || entry.first < entry.earlierPublic)
            ? entry.first
            : null,
        previouslyPublic: true,
      },
    ]),
  );
}

type Scope = { resolve(name: string): unknown };

/** One bounded batch per 200 requested products; no buyer-specific or private audit fields escape. */
export async function readPublicationEvidence(scope: Scope, ids: string[]) {
  if (!ids.length) return new Map<string, PublicationEvidence>();
  const query = scope.resolve("query") as {
    graph(input: {
      entity: string;
      fields: string[];
      filters: Record<string, unknown>;
    }): Promise<{ data: AuditRow[] }>;
  };
  const evidence = new Map<string, PublicationEvidence>();
  for (let start = 0; start < ids.length; start += 200) {
    const batch = ids.slice(start, start + 200);
    const { data } = await query.graph({
      entity: "product_change_action",
      fields: [
        "product_id",
        "applied",
        "details",
        "product_change.status",
        "product_change.confirmed_at",
      ],
      filters: { product_id: batch, action: "STATUS_CHANGE", applied: true },
    });
    const allowed = new Set(batch);
    for (const [id, entry] of publicationEvidence(data))
      if (allowed.has(id)) evidence.set(id, entry);
  }
  return evidence;
}

/** Only at an actual draft-to-published transition, never on edits, retries or restocking. */
export function firstPublicationPatch(
  product: ProductDates,
  evidence: PublicationEvidence | undefined,
  now = new Date(),
): Record<string, string> {
  if (recordedPublicationDate(product) || evidence?.previouslyPublic) return {};
  // The plan can hide an already-public product without a status audit.
  const hidden = product.metadata?.agestyles_hidden_by_plan;
  const withdrawn = product.metadata?.agestyles_withdrawn as { was?: string } | undefined;
  if (hidden || withdrawn?.was === "published") return {};
  return { [FIRST_PUBLISHED_AT]: now.toISOString() };
}

/** A missing historical publication stays unknown; created_at is only the stable sort fallback. */
export function publicationDate(
  product: ProductDates,
  evidence?: PublicationEvidence,
): string | null {
  return recordedPublicationDate(product) ?? evidence?.date ?? null;
}

const sortDate = (value: unknown) => {
  const date = validPublicationDate(value);
  return date ? Date.parse(date) : 0;
};

type NoveltyCard = {
  id: string;
  publication_at?: string | null;
  restocked_at?: string | null;
  created_at?: string | null;
};

const noveltyTime = (product: NoveltyCard) =>
  Math.max(
    sortDate(product.restocked_at),
    sortDate(product.publication_at) || sortDate(product.created_at),
  );
const byNovelty = (a: NoveltyCard, b: NoveltyCard, at: (product: NoveltyCard) => number) =>
  at(b) - at(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Stable before pagination even when two products share the same date or lack history. */
export function newestFirst(a: NoveltyCard, b: NoveltyCard) {
  return byNovelty(a, b, noveltyTime);
}

/** Cache parsing only within a single sort, never across publication or restock changes. */
export function catalogNoveltyComparator() {
  const dates = new WeakMap<NoveltyCard, number>();
  const at = (product: NoveltyCard) => {
    const known = dates.get(product);
    if (known !== undefined) return known;
    const time = noveltyTime(product);
    dates.set(product, time);
    return time;
  };
  return (a: NoveltyCard, b: NoveltyCard) => byNovelty(a, b, at);
}
