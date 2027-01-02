/** Diagnostic own-offer sale badge reader. No duplication of Medusa computed pricing.
 * SQL identifies only lists linked by exact offer_id rule and current price set; Graph reads only
 * those IDs, and the shared saleIsLive determines priority. Unspecified legacy ties fail closed.
 */
import assert from "node:assert/strict";
import { readProductGraphPages, type ProductReadPort } from "./seller-product-graph-probe";
type Row = Record<string, unknown>;
type Sql = { raw(sql: string, bindings?: Record<string, unknown>): Promise<{ rows: Row[] }> };
type Db = Sql & { transaction<T>(f: (tx: Sql) => Promise<T>): Promise<T> };
type Offer = {
  id: string;
  productId: string;
  variantId: string;
  priceSetId: string;
  price: number;
};
type Sale = { offerId: string; amount: number; starts_at: string | null; ends_at: string };
const str = (v: unknown) => {
  assert(typeof v === "string" && v);
  return v;
};
const iso = (v: unknown) => new Date(String(v)).toISOString();
const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v));
export const candidateSaleIdentitySql = `
with verified as (
  select * from jsonb_to_recordset(cast(:offers as jsonb))
    as v(offer_id text, price_set_id text)
)
select distinct p.price_list_id as list_id, v.offer_id
from verified v
join offer o on o.id = v.offer_id and o.seller_id = :seller and o.deleted_at is null
join price_rule r on r.value = v.offer_id and r.attribute = 'offer_id' and r.deleted_at is null
join price p on p.id = r.price_id and p.price_set_id = v.price_set_id
  and p.deleted_at is null and p.price_list_id is not null
order by list_id, v.offer_id
`;
export function prepareCandidateSaleOffers(seller: string, ownGraph: Row[], privateRows: Row[]) {
  const own = new Map<string, Offer>();
  const prices = new Map(privateRows.map((r) => [r.variant_id, r]));
  for (const row of ownGraph) {
    assert(row.seller_id === seller);
    const id = str(row.id),
      variantId = str(row.variant_id),
      productId = str(row.product_id);
    const p = prices.get(variantId);
    assert(p?.product_id === productId && p?.variant_id === variantId);
    if (p.price === null || p.price === undefined) continue;
    assert(
      typeof p.price === "number" &&
        Number.isFinite(p.price) &&
        p.price >= 0 &&
        p.currency_code === "usd",
    );
    const priceSetId = str(row.priceSetId);
    assert(!own.has(id), "Duplicate own offer for sale query");
    own.set(id, { id, productId, variantId, priceSetId, price: p.price });
  }
  return own;
}
export async function projectCandidateSaleBadges(
  own: ReadonlyMap<string, Offer>,
  mapping: ReadonlyMap<string, string>,
  rows: Row[],
  now: Date,
) {
  const { saleIsLive } = await import("@agestyles/domain/discounts");
  const seen = new Set<string>(),
    salesByOffer = new Map<string, Sale[]>();
  for (const row of rows) {
    const lid = str(row.id),
      offerId = mapping.get(lid);
    assert(offerId && own.has(offerId) && !seen.has(lid), "Foreign/duplicate sale list");
    seen.add(lid);
    assert(row.status === "active" && row.type === "sale", "Invalid sale list state");
    const end = iso(row.ends_at);
    assert(new Date(end).getTime() > now.getTime(), "Expired sale list from scoped query");
    assert(
      Array.isArray(row.prices) && row.prices.length === 1,
      "Unsupported sale list price multiplicity",
    );
    const price = row.prices[0] as Row;
    assert(price.price_set_id === own.get(offerId)?.priceSetId, "Sale price set mismatch");
    assert(Array.isArray(price.price_rules), "Missing sale price rules");
    const offerRules = (price.price_rules as Row[]).filter((r) => r.attribute === "offer_id");
    assert(
      offerRules.length === 1 && offerRules[0]?.value === offerId,
      "Sale list not exclusively own offer",
    );
    const before = Number((row.metadata as Row | undefined)?.normal_price);
    if (price.currency_code !== "usd" || !(before > 0)) continue; // exact legacy AgeStyles badge eligibility
    const amount = Number(price.amount);
    assert(Number.isFinite(amount) && amount >= 0, "Invalid sale amount");
    const sale = {
      offerId,
      amount,
      starts_at: row.starts_at ? iso(row.starts_at) : null,
      ends_at: end,
    };
    const found = salesByOffer.get(offerId) ?? [];
    found.push(sale);
    salesByOffer.set(offerId, found);
  }
  const byProduct = new Map<
    string,
    { product_id: string; starts_at: string | null; ends_at: string }
  >();
  for (const [offerId, sales] of salesByOffer) {
    const rank = (a: Sale, b: Sale) =>
      Number(saleIsLive(b, now)) - Number(saleIsLive(a, now)) ||
      (a.starts_at ?? "").localeCompare(b.starts_at ?? "");
    sales.sort(rank);
    const first = sales[0]!;
    for (const tie of sales.filter((s) => rank(first, s) === 0))
      assert(
        tie.amount === first.amount &&
          tie.starts_at === first.starts_at &&
          tie.ends_at === first.ends_at,
        "Ambiguous legacy sale tie",
      );
    const offer = own.get(offerId)!;
    if (!(first.amount < offer.price)) continue;
    const badge = {
      product_id: offer.productId,
      starts_at: first.starts_at,
      ends_at: first.ends_at,
    };
    const previous = byProduct.get(offer.productId);
    if (previous) assert.deepEqual(previous, badge, "Ambiguous product sale badge order");
    else byProduct.set(offer.productId, badge);
  }
  return [...byProduct.values()].sort((a, b) => a.product_id.localeCompare(b.product_id));
}
export async function readCandidateSaleBadges(input: {
  sellerId: string;
  ownGraph: Row[];
  privateRows: Row[];
  db: Db;
  port: ProductReadPort;
  now?: Date;
}) {
  assert.equal(process.env.AGESTYLES_PRODUCT_CANDIDATE_PROBE, "true");
  assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true");
  assert.equal(process.env.EXPO_PUBLIC_MEDUSA_URL, "http://127.0.0.1:19081");
  const connection = new URL(process.env.DATABASE_URL ?? "");
  assert(
    connection.protocol === "postgres:" &&
      connection.hostname === "127.0.0.1" &&
      connection.port === "15472" &&
      connection.pathname === "/agestyles_mercur_lab",
  );
  const start = performance.now(),
    now = input.now ?? new Date(),
    own = prepareCandidateSaleOffers(input.sellerId, input.ownGraph, input.privateRows);
  if (!own.size)
    return {
      sales: [],
      diagnostic: {
        elapsedMs: performance.now() - start,
        sqlRows: 0,
        sqlBytes: 0,
        graphCalls: 0,
        graphBytes: 0,
      },
    };
  assert(own.size <= 60_000);
  const { rows: identity } = await input.db.transaction(async (tx) => {
    await tx.raw("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    await tx.raw("SET LOCAL statement_timeout = '10000ms'");
    return tx.raw(candidateSaleIdentitySql, {
      seller: input.sellerId,
      offers: JSON.stringify(
        [...own.values()].map((o) => ({ offer_id: o.id, price_set_id: o.priceSetId })),
      ),
    });
  });
  const mapping = new Map<string, string>();
  for (const r of identity) {
    const list = str(r.list_id),
      offer = str(r.offer_id);
    assert(
      own.has(offer) && (!mapping.has(list) || mapping.get(list) === offer),
      "Ambiguous/foreign sale identity",
    );
    mapping.set(list, offer);
  }
  assert(mapping.size <= 60_000);
  const ids = [...mapping.keys()].sort(),
    found: Row[] = [];
  let graphCalls = 0,
    graphBytes = 0;
  const traced: ProductReadPort = async (p) => {
    const r = await input.port(p);
    graphCalls++;
    graphBytes += bytes(r.data);
    return r;
  };
  for (let i = 0; i < ids.length; i += 100) {
    const list = ids.slice(i, i + 100),
      allowed = new Set(list);
    const page = await readProductGraphPages(
      traced,
      "price_list",
      [
        "id",
        "status",
        "type",
        "starts_at",
        "ends_at",
        "metadata",
        "prices.amount",
        "prices.currency_code",
        "prices.price_set_id",
        "prices.price_rules.attribute",
        "prices.price_rules.value",
      ],
      { id: list, status: "active", type: "sale", ends_at: { $gt: now } },
      100,
      2000,
    );
    assert(
      page.complete && page.data.every((r) => allowed.has(str(r.id))),
      "Incomplete/foreign sale list query",
    );
    found.push(...page.data);
  }
  const sales = await projectCandidateSaleBadges(own, mapping, found, now);
  return {
    sales,
    diagnostic: {
      elapsedMs: performance.now() - start,
      sqlRows: identity.length,
      sqlBytes: bytes(identity),
      graphCalls,
      graphBytes,
    },
  };
}
