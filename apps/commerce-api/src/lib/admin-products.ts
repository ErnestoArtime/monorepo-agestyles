import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows";
import { sanitizeNullableRichText } from "@mercurjs/core/utils/sanitize-rich-text";
import {
  recordProductAuditChangeWorkflow,
  updateProductAttributesOnProductWorkflow,
} from "@mercurjs/core/workflows";
import { z } from "zod";
import {
  parseProductQuery,
  PRODUCT_PAGE,
  saleByProduct,
  visibilityStep,
} from "./admin-products-rules";
import { notifySafely, notifySellerMembers } from "./notifications";
import { parseReason } from "./order-reason";
import { HIDDEN_FLAG } from "./plans";
import { brandList, brandUpdate, productBrand } from "./product-brands";
import { categoryEdit } from "./product-category";
import { productChangeActions, type CurrentProduct } from "./product-changes";
import { ARCHIVED_KEY } from "./product-lifecycle-rules";
import { publishProduct, readSale } from "./product-sale";
import { summarizeOffers } from "./product-sale-rules";
import { readWithdrawal, WITHDRAWN_KEY, type Withdrawal } from "./product-withdrawal";
import { clearCatalogCache } from "./storefront-catalog";

type Row = Record<string, any>;
type Sql = { raw(sql: string, bindings?: Record<string, unknown>): Promise<{ rows: Row[] }> };
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: Row[] }>;
};
const database = (scope: MedusaContainer) =>
  scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Sql;
const graphOf = (scope: MedusaContainer) =>
  scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;

const plain = (value: string) =>
  `translate(lower(coalesce(${value}, '')), 'áàéèíìóòúùüñç', 'aaeeiioouuunc')`;

/** Stores of a product: those it was assigned to, those that sell it and the one that created it. */
const STORES = `
  select ps.product_id, ps.seller_id from product_seller ps where ps.deleted_at is null
  union select o.product_id, o.seller_id from offer o where o.deleted_at is null
  union select c.product_id, c.created_by from product_change c
    join product_change_action a on a.product_change_id = c.id and a.action = 'PRODUCT_ADD'
    where c.deleted_at is null and c.created_by like 'sel%'`;

const LISTED = `
  with recursive stores as (${STORES}), tree as (
    select id from product_category where id = :category
    union select c.id from product_category c join tree on c.parent_category_id = tree.id
  ), listed as (
    select p.id, p.title, p.thumbnail, p.created_at,
      case when p.metadata->'${WITHDRAWN_KEY}'->>'reason' is not null then 'withdrawn'
        when p.status = 'draft' and p.metadata->>'${ARCHIVED_KEY}' <> '' then 'archived'
        when p.status = 'draft' and p.metadata->'${HIDDEN_FLAG}'->>'at' is not null
          then 'plan_hidden'
        else p.status end as state
    from product p
    where p.deleted_at is null
      and (:seller = '' or p.id in (select product_id from stores where seller_id = :seller))
      and (:category = ''
        or (:category = 'none' and not exists (
          select 1 from product_category_product pc where pc.product_id = p.id))
        or exists (select 1 from product_category_product pc
          where pc.product_id = p.id and pc.product_category_id in (select id from tree)))
      and (:q = '' or p.id = :id or strpos(${plain("p.title")}, :q) > 0 or exists (
        select 1 from product_variant v where v.product_id = p.id and v.deleted_at is null
          and strpos(lower(coalesce(v.sku, '')), :q) > 0)
        or exists (select 1 from offer o where o.product_id = p.id and o.deleted_at is null
          and strpos(lower(o.sku), :q) > 0))
  )`;

export async function listAdminProducts(scope: MedusaContainer, raw: Record<string, unknown>) {
  const { offset, state, ...values } = parseProductQuery(raw);
  const db = database(scope);
  const [{ rows: states }, { rows }] = await Promise.all([
    db.raw(`${LISTED} select state, count(*)::int as count from listed group by state`, values),
    db.raw(
      `${LISTED} select listed.*,
        (select string_agg(distinct s.name, ', ') from stores join seller s
          on s.id = stores.seller_id where stores.product_id = listed.id) as store,
        (select string_agg(c.name, ', ') from product_category_product pc join product_category c
          on c.id = pc.product_category_id where pc.product_id = listed.id) as category,
        (select min(pc.product_category_id) from product_category_product pc
          where pc.product_id = listed.id having count(*) = 1) as category_id
      from listed where (:state = '' or state = :state)
      order by created_at desc, id desc limit ${PRODUCT_PAGE} offset :offset`,
      { ...values, state, offset },
    ),
  ]);
  const counts: Record<string, number> = Object.fromEntries(
    states.map((row) => [row.state, row.count as number]),
  );
  const sales = await salesOf(
    scope,
    rows.map(({ id }) => id as string),
  );
  return {
    products: rows.map((row) => ({ ...row, sale: sales.get(row.id) ?? null })),
    // The states count what the other filters leave, so each button says what it opens.
    states: counts,
    count: state
      ? (counts[state] ?? 0)
      : Object.values(counts).reduce((total, count) => total + count, 0),
    limit: PRODUCT_PAGE,
    offset,
  };
}

/** The offers of the whole page at once, never one reading per product (AG-304). */
async function salesOf(scope: MedusaContainer, ids: string[]) {
  if (!ids.length) return saleByProduct([]);
  const graph = graphOf(scope);
  const { data: offers } = await graph.graph({
    entity: "offer",
    fields: [
      "product_id",
      "variant_id",
      "seller_id",
      "sku",
      "prices.amount",
      "prices.currency_code",
      "prices.min_quantity",
      "prices.max_quantity",
      "prices.price_rules.attribute",
      "prices.price_rules.value",
      "inventory_item_link.inventory_item.location_levels.location_id",
      "inventory_item_link.inventory_item.location_levels.stocked_quantity",
      "inventory_item_link.inventory_item.location_levels.reserved_quantity",
    ],
    filters: { product_id: ids },
  });
  if (!offers.length) return saleByProduct([]);
  const { data: locations } = await graph.graph({
    entity: "stock_location_seller",
    fields: ["stock_location_id"],
    filters: { seller_id: [...new Set(offers.map(({ seller_id: seller }) => seller))] },
  });
  return saleByProduct(
    summarizeOffers(
      offers as Parameters<typeof summarizeOffers>[0],
      new Set(locations.map((row) => row.stock_location_id)),
    ),
  );
}

type Stored = CurrentProduct & {
  status: string;
  created_at?: string;
  metadata?: Record<string, unknown> | null;
};

async function findProduct(scope: MedusaContainer, id: string) {
  const { data } = await graphOf(scope).graph({
    entity: "product",
    fields: [
      "id",
      "title",
      "description",
      "thumbnail",
      "status",
      "metadata",
      "created_at",
      "categories.id",
      "categories.name",
      "images.url",
      "variants.id",
      "variants.title",
      "variants.sku",
    ],
    filters: { id },
  });
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Producto no encontrado.");
  return data[0] as unknown as Stored;
}

async function storesOf(scope: MedusaContainer, id: string) {
  const { rows } = await database(scope).raw(
    `with stores as (${STORES}) select s.id, s.name, s.status from stores
      join seller s on s.id = stores.seller_id where stores.product_id = :id order by s.name`,
    { id },
  );
  return rows as { id: string; name: string; status: string }[];
}

/** The SKU lives in each store's offer; the variant's own is usually empty (AG-29). */
async function offerSkus(scope: MedusaContainer, id: string) {
  const { rows } = await database(scope).raw(
    "select seller_id, variant_id, sku from offer where product_id = :id and deleted_at is null",
    { id },
  );
  return new Map(rows.map((row) => [`${row.seller_id}:${row.variant_id}`, row.sku as string]));
}

export async function readAdminProduct(scope: MedusaContainer, id: string) {
  const product = await findProduct(scope, id);
  const [stores, brand, brands, skus] = await Promise.all([
    storesOf(scope, id),
    productBrand(scope, id),
    brandList(scope),
    offerSkus(scope, id),
  ]);
  const sales = await Promise.all(
    stores.map(async (store) => ({ ...store, sale: await readSale(scope, store.id, id) })),
  );
  const { metadata } = product;
  return {
    id,
    title: product.title ?? "",
    description: product.description ?? "",
    status: product.status,
    created_at: product.created_at,
    photos: [...new Set([product.thumbnail, ...(product.images ?? []).map(({ url }) => url)])]
      .filter(Boolean)
      .slice(0, 12),
    category: product.categories?.[0] ?? null,
    brand,
    brands: (brands?.values ?? [])
      .filter((value) => value.is_active !== false || value.id === brand?.id)
      .map(({ id: value, name }) => ({ id: value, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "es")),
    withdrawn: readWithdrawal(metadata),
    archived: !!metadata?.[ARCHIVED_KEY],
    hidden_by_plan: !!metadata?.[HIDDEN_FLAG],
    stores: sales.map(({ sale, ...store }) => ({
      ...store,
      variants: (product.variants ?? []).flatMap((variant) => {
        const row = sale.find(({ variant_id: other }) => other === variant.id);
        return row && row.price !== null
          ? [
              {
                id: variant.id,
                title: variant.title,
                sku: skus.get(`${store.id}:${variant.id}`) ?? variant.sku ?? null,
                price: row.price,
                available: row.available,
              },
            ]
          : [];
      }),
    })),
    variants: (product.variants ?? []).map(({ id: variant, title, sku }) => ({
      id: variant,
      title,
      sku: sku ?? null,
    })),
  };
}

/** The same key as the store's own sheet: they never write the same product at once. */
const locked = <T>(scope: MedusaContainer, id: string, run: () => Promise<T>) =>
  scope
    .resolve(Modules.LOCKING)
    .execute(`agestyles-product-edit:${id}`, run, { timeout: 25 }) as Promise<T>;

const audit = (
  scope: MedusaContainer,
  actorId: string,
  productId: string,
  note: string,
  actions: { action: string; details: Record<string, unknown> }[],
) =>
  recordProductAuditChangeWorkflow(scope).run({
    input: {
      actor_id: actorId,
      changes: [
        {
          product_id: productId,
          internal_note: note,
          actions: actions.map((action) => ({ product_id: productId, ...action })),
        },
      ],
    } as never,
  });

const editSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(5000).optional(),
    category_id: z.string().min(1).max(120).optional(),
    brand_value_id: z.string().min(1).max(120).nullable().optional(),
  })
  .strict();

/** Name, description, category and brand of any product, applied at once. */
export async function editAdminProduct(
  scope: MedusaContainer,
  actorId: string,
  id: string,
  body: unknown,
) {
  const parsed = editSchema.safeParse(body ?? {});
  if (!parsed.success)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Revisa los datos del producto.");
  const { title, description, category_id: categoryId, brand_value_id: brandId } = parsed.data;
  return locked(scope, id, async () => {
    const current = await findProduct(scope, id);
    const [category, brand] = await Promise.all([
      categoryId && !(current.categories?.length === 1 && current.categories[0].id === categoryId)
        ? categoryEdit(scope, current.metadata ?? null, categoryId)
        : null,
      brandId === undefined ? null : brandUpdate(scope, brandId),
    ]);
    const actions = productChangeActions(current, {
      product: {
        title,
        ...(description === undefined
          ? {}
          : { description: sanitizeNullableRichText(description) as string | null }),
        ...(category ? { category: category.category, metadata: category.metadata } : {}),
      },
      update: [],
      add: [],
      remove: [],
    });
    if (actions.length) {
      const value = (field: string) =>
        actions.find(({ details }) => details.field === field)?.details.value;
      await updateProductsWorkflow(scope).run({
        input: {
          products: [
            {
              id,
              ...(value("title") === undefined ? {} : { title: value("title") as string }),
              ...(value("description") === undefined
                ? {}
                : { description: value("description") as string }),
              ...(category
                ? { category_ids: [category.category.id], metadata: category.metadata }
                : {}),
            },
          ],
        },
      });
      await audit(scope, actorId, id, "edit · AgeStyles", actions);
    }
    if (brand)
      await updateProductAttributesOnProductWorkflow(scope).run({
        input: { product_id: id, update: [brand] },
      });
    if (actions.length || brand) clearCatalogCache();
    return { changed: actions.length > 0 || !!brand };
  });
}

/** Takes a product off sale with a reason, or puts it back; its stores hear about it. */
export async function changeAdminVisibility(
  scope: MedusaContainer,
  actorId: string,
  id: string,
  action: "withdraw" | "publish",
  rawReason?: unknown,
) {
  const reason = parseReason(rawReason);
  if (action === "withdraw" && !reason)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Escribe por qué lo retiras: la tienda lo leerá.",
    );
  const result = await locked(scope, id, async () => {
    const product = await findProduct(scope, id);
    const step = visibilityStep(action, {
      status: product.status,
      withdrawn: readWithdrawal(product.metadata),
      hiddenByPlan: !!product.metadata?.[HIDDEN_FLAG],
    });
    if ("problem" in step) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, step.problem);
    const stores = await storesOf(scope, id);
    if (!step.changes) return { changed: false, status: product.status, product, stores };
    if (step.to === "sale") {
      if (stores.length !== 1)
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "Este borrador no es de una sola tienda: tiene que publicarlo quien lo vende.",
        );
      await publishProduct(scope, stores[0].id, id);
      return { changed: true, status: "published", product, stores };
    }
    if (action === "withdraw") await keepVisibleToItsStores(scope, id);
    await updateProductsWorkflow(scope).run({
      input: {
        products: [
          {
            id,
            status: step.to,
            // Medusa merges the metadata: an empty value removes the key.
            metadata:
              action === "withdraw"
                ? {
                    [WITHDRAWN_KEY]: {
                      reason,
                      at: new Date().toISOString(),
                      by: actorId,
                      was: step.was,
                    } as Withdrawal,
                    // Or the plan would put it back on sale by itself.
                    [HIDDEN_FLAG]: "",
                  }
                : {
                    [WITHDRAWN_KEY]: "",
                    ...(step.to === "published" ? { [ARCHIVED_KEY]: "" } : {}),
                  },
          },
        ],
      },
    });
    await audit(scope, actorId, id, `${action} · AgeStyles`, [
      { action: "STATUS_CHANGE", details: { status: step.to, previous_status: product.status } },
    ]);
    clearCatalogCache();
    return { changed: true, status: step.to as string, product, stores };
  });
  if (result.changed)
    for (const store of result.stores)
      await notifySafely("seller_product_withdrawn", () =>
        notifySellerMembers(scope, {
          event_code:
            action === "withdraw" ? "seller_product_withdrawn" : "seller_product_restored",
          seller_id: store.id,
          params: { product: result.product.title, reason, published: result.status },
          key: [`seller_product_${action}`, id, new Date().toISOString()],
        }),
      );
  return { id, status: result.status, changed: result.changed };
}

/**
 * A store only sees the drafts Mercur knows it created: without this, one that AgeStyles assigned
 * to it would disappear from Negocio when it is withdrawn (as in `product-lifecycle`).
 */
async function keepVisibleToItsStores(scope: MedusaContainer, id: string) {
  const query = graphOf(scope);
  const [{ data: links }, { data: created }] = await Promise.all([
    query.graph({ entity: "product_seller", fields: ["seller_id"], filters: { product_id: id } }),
    query.graph({
      entity: "product_change_action",
      fields: ["product_change.created_by"],
      filters: { product_id: id, action: "PRODUCT_ADD" },
    }),
  ]);
  if (links.length !== 1) return;
  const seller = links[0].seller_id as string;
  if (created.some(({ product_change: change }) => change?.created_by === seller)) return;
  await audit(scope, seller, id, "withdraw · AgeStyles", [{ action: "PRODUCT_ADD", details: {} }]);
}
