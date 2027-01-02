/** Diagnostic SQL for product visibility/text only. Not a runtime route.
 * Static table names pinned to Medusa 2.22.3 and Mercur 2.4.1, checked against disposable PG.
 */
import type { ProductPageQuery } from "./seller-product-page";
export const REQUIRED_PRODUCT_COLUMNS = {
  product: ["id", "title", "status", "metadata", "created_at", "deleted_at"],
  product_seller: ["product_id", "seller_id", "deleted_at"],
  product_change_action: ["id", "product_id", "product_change_id", "action", "deleted_at"],
  product_change: ["id", "created_by", "deleted_at"],
  product_variant: ["id", "product_id", "title", "sku", "deleted_at"],
  product_category: ["id", "name", "deleted_at"],
  product_category_product: ["product_id", "product_category_id"],
  offer: ["id", "seller_id", "product_id", "variant_id", "sku", "deleted_at"],
} as const;
type Table = keyof typeof REQUIRED_PRODUCT_COLUMNS;
type Shape = "actual" | "synthetic";
const table = (name: Table, shape: Shape) =>
  shape === "actual" ? `"${name}"` : `pg_temp."agprod_${name}"`;
/** The SQL receives q tokens from the shared JS normalizer, never a raw SQL identifier. */
export async function productSqlBindings(seller: string, q: ProductPageQuery) {
  if (!seller || q.filters.stock || q.sort === "price" || q.sort === "stock")
    throw Error("SQL diagnostics do not claim price/stock capability");
  const { plain } = await import("@agestyles/domain/product-list");
  const sizes = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"];
  const tokens = plain(q.q).split(/\s+/).filter(Boolean);
  const words = tokens.filter(
    (word, i) => word !== "talla" || !sizes.includes(tokens[i + 1]?.toUpperCase()),
  );
  return {
    seller,
    category: q.filters.category ?? "",
    kind: q.filters.kind ?? "",
    option: q.filters.option ?? "",
    status: q.status,
    words: JSON.stringify(
      words.map((word) => ({
        value: word,
        kind: /^(pullover|pulover)(es|s)?$|^camisetas?$/.test(word)
          ? "alias"
          : sizes.includes(word.toUpperCase())
            ? "size"
            : "word",
      })),
    ),
    limit: q.limit,
    offset: q.offset,
  };
}
const norm = (expression: string) =>
  `regexp_replace(lower(regexp_replace(normalize(coalesce(${expression}, ''), NFD), '[̀-ͯ]', '', 'g')), '^[[:space:]]+|[[:space:]]+$', '', 'g')`;
/** Scope first: the upstream Graph visibility branches, exact seller binding, soft-delete guards.
 * Do not use the SQL candidate until tested against upstream Graph/HTTP on real migrated lab.
 */
export function productFilterSql(shape: Shape = "actual") {
  const t = (name: Table) => table(name, shape);
  return `
with visible as materialized (
  select p.id,p.title,p.status::text as status,p.metadata,p.created_at
  from ${t("product")} p
  where p.deleted_at is null and (
    (p.status in ('draft','proposed') and exists (
      select 1 from ${t("product_change_action")} a
      join ${t("product_change")} c on c.id=a.product_change_id and c.deleted_at is null
      where a.product_id=p.id and a.deleted_at is null and a.action='PRODUCT_ADD' and c.created_by=:seller
    )) or
    (p.status='published' and (
      not exists(select 1 from ${t("product_seller")} s where s.product_id=p.id and s.deleted_at is null)
      or exists(select 1 from ${t("product_seller")} s where s.product_id=p.id and s.seller_id=:seller and s.deleted_at is null)
    ))
  )
), master_owner as materialized (
  select a.product_id,bool_and(c.created_by is not distinct from :seller) as authored_here
  from ${t("product_change_action")} a
  join visible p on p.id=a.product_id
  join ${t("product_change")} c on c.id=a.product_change_id and c.deleted_at is null
  where a.action='PRODUCT_ADD' and a.deleted_at is null group by a.product_id
), own_offer as materialized (
  select o.product_id,o.variant_id,
    case when count(*)=1 then min(o.sku) else null end as sku,count(*) as offer_count
  from ${t("offer")} o join visible p on p.id=o.product_id
  where o.seller_id=:seller and o.deleted_at is null
  group by o.product_id,o.variant_id
), scoped_variants as materialized (
  select v.product_id,v.id,v.title,
    -- Only exclusive author provenance for master SKU; assignment/visibility alone is not authorship.
    case when owner.authored_here then nullif(v.sku,'') else null end as master_sku,
    own.sku as own_sku,coalesce(own.offer_count,0) as offer_count
  from ${t("product_variant")} v
  join visible p on p.id=v.product_id
  left join master_owner owner on owner.product_id=v.product_id
  left join own_offer own on own.product_id=v.product_id and own.variant_id=v.id
  where v.deleted_at is null
), cats as materialized (
  select cp.product_id, c.id, c.name from ${t("product_category_product")} cp
  join visible p on p.id=cp.product_id
  join ${t("product_category")} c on c.id=cp.product_category_id and c.deleted_at is null
), options as materialized (
  select distinct v.product_id, ${norm("trim(opt)")} as label
  from scoped_variants v cross join lateral unnest(string_to_array(v.title,'/')) opt
  where trim(coalesce(v.title,''))<>'' and lower(trim(v.title)) not in ('default','default variant') and trim(opt)<>''
), vt as (
  select product_id,string_agg(concat_ws(' ',title,coalesce(master_sku,own_sku)), ' ' order by id) val
  from scoped_variants group by product_id
), ct as (
  select product_id,string_agg(name,' ' order by id) val from cats group by product_id
), base as materialized (
  select p.id,p.status,p.created_at,p.title,
    ${norm("concat_ws(' ', p.title, ct.val, vt.val)")} as searchable,
    substring(${norm("p.title")} from '^[a-zñ]{3,}') as firstword,
    (p.status='draft' and coalesce(to_jsonb(p.metadata)->'agestyles_archived_at','null'::jsonb)
      not in ('null'::jsonb,'false'::jsonb,'0'::jsonb,'""'::jsonb)) as archived
  from visible p left join vt on vt.product_id=p.id left join ct on ct.product_id=p.id
  where (:category='' or exists(select 1 from cats c where c.product_id=p.id and c.id=:category))
), wordset as (
  select distinct firstword from base where firstword is not null
), kinded as (
  select b.*,case
    when b.firstword<>regexp_replace(b.firstword,'es$','') and exists(select 1 from wordset w where w.firstword=regexp_replace(b.firstword,'es$','')) then regexp_replace(b.firstword,'es$','')
    when b.firstword<>regexp_replace(b.firstword,'s$','') and exists(select 1 from wordset w where w.firstword=regexp_replace(b.firstword,'s$','')) then regexp_replace(b.firstword,'s$','')
    else coalesce(b.firstword,'') end as kind
  from base b
), matches as (
  select b.id from kinded b
  where (:kind='' or b.kind=:kind)
    and (:option='' or exists(select 1 from options o where o.product_id=b.id and o.label=:option))
    and ((:status='archived' and b.archived) or (:status<>'archived' and not b.archived and (:status='all' or b.status=:status)))
    and not exists(
      select 1 from jsonb_array_elements(cast(:words as jsonb)) word
      where not (case word->>'kind'
        when 'size' then exists(select 1 from options o where o.product_id=b.id and o.label=word->>'value')
        when 'alias' then b.searchable ~ '(^|[^a-z0-9_])(pullover|pullovers|pulloveres|pulover|pulovers|puloveres)([^a-z0-9_]|$)' or b.searchable ~ '(^|[^a-z0-9_])(camiseta|camisetas)([^a-z0-9_]|$)'
        else strpos(b.searchable,word->>'value')>0
      end)
    )
)
`;
}
/** Diagnostic only: ID order makes SQL paging measurable without claiming Spanish numeric collation
 * parity. A runtime product sort needs a separately proven exact collation/order contract.
 */
export const productSqlIds = (shape: Shape = "actual") =>
  productFilterSql(shape) + 'select id from matches order by id collate "C"';
export const productSqlPage = (shape: Shape = "actual") =>
  productFilterSql(shape) +
  ' select (select count(*)::int from matches) as count, (select count(*)::int from scoped_variants where offer_count>1) as ambiguous, coalesce((select json_agg(t.id order by t.id collate "C") from (select id from matches order by id collate "C" limit :limit offset :offset) t),\'[]\'::json) as ids';

export const productSqlVisibilityIds = (shape: Shape = "actual") =>
  productFilterSql(shape) + 'select id from visible order by id collate "C"';

/** Compact structural input, never full product metadata or image payload.
 * Group variants/categories in sets; keep author and own-offer identity independent.
 * Diagnostic cap is enforced on the returned count; cap+1 fails closed.
 */
export const productSqlCompact = (shape: Shape = "actual") =>
  productFilterSql(shape) +
  `
, cv as (
  select product_id,
    jsonb_agg(jsonb_build_array(id,title,master_sku,own_sku,offer_count) order by id collate "C") variants
  from scoped_variants group by product_id
), cc as (
  select product_id,jsonb_agg(jsonb_build_array(id,name) order by id collate "C") categories
  from cats group by product_id
)
select p.id,p.title,p.status,p.created_at,
  (p.status='draft' and coalesce(to_jsonb(p.metadata)->'agestyles_archived_at','null'::jsonb)
    not in ('null'::jsonb,'false'::jsonb,'0'::jsonb,'""'::jsonb)) as archived,
  coalesce(owner.authored_here,false) as authored,
  coalesce(cv.variants,'[]'::jsonb) as variants,
  coalesce(cc.categories,'[]'::jsonb) as categories,
  count(*) over()::int as total
from visible p left join master_owner owner on owner.product_id=p.id
left join cv on cv.product_id=p.id left join cc on cc.product_id=p.id
order by p.id collate "C" limit :compactLimit
`;
