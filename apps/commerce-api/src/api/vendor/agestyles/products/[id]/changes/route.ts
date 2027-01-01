import { brandUpdate, productBrand } from "../../../../../../lib/product-brands";
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { isProductVisibleToSeller } from "@mercurjs/core/api/vendor/products/helpers";
import { sanitizeNullableRichText } from "@mercurjs/core/utils/sanitize-rich-text";
import {
  stageProductChangeWorkflow,
  updateProductAttributesOnProductWorkflow,
} from "@mercurjs/core/workflows";
import { z } from "zod";
import { categoryEdit } from "../../../../../../lib/product-category";
import {
  productChangeActions,
  variantOptions,
  type CurrentProduct,
} from "../../../../../../lib/product-changes";
import { parseCosts, readCosts, saveCosts, seesCosts } from "../../../../../../lib/product-costs";
import { applyLifecycle } from "../../../../../../lib/product-lifecycle";
import {
  ARCHIVED_KEY,
  LIFECYCLE_ACTIONS,
  type LifecycleAction,
} from "../../../../../../lib/product-lifecycle-rules";
import { dropVacatedValues } from "../../../../../../lib/product-option-values";
import { assertNotWithdrawn } from "../../../../../../lib/product-withdrawal";
import { colorPhotos, colorPhotosChange } from "../../../../../../lib/product-photo-colors";
import { withdrawRequest } from "../../../../../../lib/product-request";
import { offersOf, stockActor, withRetiredStock } from "../../../../../../lib/retired-stock";
import {
  checkNewSales,
  pendingSales,
  splitRepeated,
  unsavedSales,
} from "../../../../../../lib/new-product-rules";
import { retiredMovements } from "../../../../../../lib/retired-stock-rules";
import { stageRetiringVariantsWorkflow } from "../../../../../../workflows/retire-variants";
import { giveSizesWorkflow } from "../../../../../../workflows/give-sizes";
import {
  localSizes,
  sizePlan,
  type SizeList,
  type SizePlan,
} from "../../../../../../lib/variant-size-list";
import { productAccess } from "../../../../../../lib/product-ownership";
import {
  applySale,
  publishProduct,
  readSale,
  requireContactToOffer,
} from "../../../../../../lib/product-sale";
import { clearCatalogCache } from "../../../../../../lib/storefront-catalog";
import { parseSale } from "../../../../../../lib/product-sale-rules";
import { productDiscounts } from "../../../../../../lib/offer-discounts";
import {
  prepareSpecifications,
  specificationsView,
  type SpecificationRequest,
} from "../../../../../../lib/product-specifications";

type ProductRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: { products?: string; offers?: string };
  permissions_enforced?: boolean;
};
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: Record<string, unknown>[] }>;
};

/** The gateway gives up after 30 s: prices that do not fit are finished by repeating the request. */
const TIME_BUDGET = 14_000;
const SALES_AT_ONCE = 5;

const name = z.string().trim().min(1).max(200);
const sku = z.string().trim().min(1).max(100);
const options = z.record(z.string(), z.string().min(1));
/** Hiding, archiving or deleting never travels with an edit. */
const actionSchema = z.object({ action: z.enum(LIFECYCLE_ACTIONS) }).strict();
/** «Retirar la solicitud»: the changes of the store that wait for AgeStyles. */
const withdrawSchema = z.object({ action: z.literal("withdraw_request") }).strict();
const bodySchema = z
  .object({
    brand_value_id: z.string().min(1).max(120).nullable().optional(),
    category_id: z.string().min(1).max(120).optional(),
    /** Which colour each photo shows, by its address. */
    photo_colors: z.record(z.string(), z.string().min(1).max(100)).optional(),
    /** «Te costó», only for who runs the store. */
    costs: z
      .array(z.object({ variant_id: z.string(), amount: z.number().nullable() }).strict())
      .max(100)
      .optional(),
    title: name.optional(),
    description: z.string().max(5000).nullish(),
    thumbnail: z.string().nullish(),
    images: z.array(z.object({ id: z.string().optional(), url: z.string().min(1) })).optional(),
    variants: z
      .object({
        size_list_id: name.optional(),
        update: z
          .array(
            z
              .object({
                id: z.string(),
                title: name.optional(),
                sku: sku.nullish(),
                options: options.optional(),
              })
              .strict(),
          )
          .max(100)
          .optional(),
        add: z
          .array(
            z
              .object({
                title: name,
                sku: sku.optional(),
                options: options.optional(),
                /** Its first price and units, saved in this same request (AG-304). */
                price: z.number().optional(),
                stock: z.number().optional(),
              })
              .strict(),
          )
          .max(50)
          .optional(),
        remove: z.array(z.string()).max(100).optional(),
      })
      .strict()
      .optional(),
    specifications: z.unknown().optional(),
    /** Price of each variant and first stock of those without inventory (AG-180). */
    sale: z
      .array(
        z
          .object({ variant_id: z.string(), price: z.number(), stock: z.number().optional() })
          .strict(),
      )
      .max(100)
      .optional(),
    publish: z.literal(true).optional(),
  })
  .strict();

/** The product when this member may use it from the selected store. */
async function authorize(req: ProductRequest, rights: string[]) {
  const sellerId = req.seller_context?.seller_id;
  if (!sellerId || !req.auth_context?.actor_id) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  }
  if (req.permissions_enforced !== true || !rights.includes(req.permissions?.products ?? "")) {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite editar productos.");
  }
  if (!(await isProductVisibleToSeller(req.scope, sellerId, req.params.id))) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Producto no encontrado en esta tienda.");
  }
  return {
    sellerId,
    query: req.scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph,
  };
}

/**
 * A variant's SKU is unique in the whole marketplace. Mercur only finds out when the request is
 * applied, so a repeated one stayed in review for ever: nobody could approve it (AG-180).
 */
async function assertFreeSkus(
  query: Graph,
  variants: { update?: { id: string; sku?: string | null }[]; add?: { sku?: string }[] },
) {
  const wanted = [...(variants.update ?? []), ...(variants.add ?? [])].flatMap((variant) =>
    variant.sku ? [{ id: "id" in variant ? variant.id : null, sku: variant.sku }] : [],
  );
  if (!wanted.length) return;
  const { data } = await query.graph({
    entity: "product_variant",
    fields: ["id", "sku"],
    filters: { sku: wanted.map(({ sku }) => sku) },
  });
  const taken = wanted.find(
    ({ id, sku }, index) =>
      data.some((row) => row.sku === sku && row.id !== id) ||
      wanted.findIndex((other) => other.sku === sku) !== index,
  );
  if (taken) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `El SKU «${taken.sku}» ya lo usa otro producto. Escribe uno distinto.`,
    );
  }
}

async function hasPending(query: Graph, sellerId: string, productId: string) {
  const { data } = await query.graph({
    entity: "product_change",
    fields: ["id"],
    filters: { product_id: productId, created_by: sellerId, status: "pending" },
  });
  return data.length > 0;
}

/**
 * A product only accepts the sizes chosen when it was created, so «L» could not be added to one
 * sold in S and M (AG-203). The missing ones are taken from the marketplace's own size list.
 */
async function allowOptionValues(
  scope: MedusaContainer,
  productId: string,
  added: { options?: Record<string, string> }[],
  sizeListId?: string,
) {
  const wanted = added.flatMap(({ options }) => Object.entries(options ?? {}));
  if (!wanted.length) return;
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
  const {
    data: [product],
  } = await query.graph({
    entity: "product",
    fields: [
      "options.id",
      "options.title",
      "variants.options.value",
      "variants.options.option.title",
      "product_attribute_values.id",
    ],
    filters: { id: productId },
  });
  const current = product as unknown as {
    options?: { id: string; title: string }[];
    variants?: { options?: { value: string; option?: { title?: string } }[] }[];
    product_attribute_values?: { id: string }[];
  };
  const used = new Set(
    (current?.variants ?? []).flatMap(({ options }) =>
      (options ?? []).map(({ option, value }) => JSON.stringify([option?.title, value])),
    ),
  );
  const missing = wanted.filter((entry) => !used.has(JSON.stringify(entry)));
  const optionIds = (current?.options ?? []).map(({ id }) => id);
  if (!missing.length || !optionIds.length) return;
  const { data: attributes } = await query.graph({
    entity: "product_attribute",
    fields: [
      "id",
      "product_id",
      "product_option_id",
      "is_active",
      "values.id",
      "values.name",
      "values.is_active",
    ],
    filters: { product_option_id: optionIds, is_variant_axis: true },
  });
  const localAxis = attributes.find(
    (a) =>
      a.product_id === productId &&
      a.is_active !== false &&
      current.options?.some((o) => o.id === a.product_option_id && o.title === "Talla"),
  );
  const localWanted = missing.filter(([title]) => title === "Talla").map(([, value]) => value);
  let localUpdate: { id: string; add: { value: string }[] } | undefined;
  if (localAxis && localWanted.length) {
    const invalid = () =>
      new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Elige una lista de tallas compatible con el producto.",
      );
    if (!sizeListId) throw invalid();
    const {
      data: [list],
    } = await query.graph({
      entity: "product_attribute",
      fields: [
        "id",
        "product_id",
        "is_active",
        "is_variant_axis",
        "metadata",
        "values.name",
        "values.is_active",
      ],
      filters: { id: sizeListId },
    });
    const existing = (localAxis.values as { name: string }[]).map((v) => v.name);
    const more = localSizes(list as SizeList | undefined, existing, localWanted);
    if (!more) throw invalid();
    if (more.length) localUpdate = { id: String(localAxis.id), add: more };
  }
  const linked = new Set((current.product_attribute_values ?? []).map(({ id }) => id));
  const add = new Map<string, Set<string>>();
  for (const [title, value] of missing) {
    if (localAxis && title === "Talla") continue;
    const option = current.options?.find((entry) => entry.title === title);
    const attribute = (
      attributes as unknown as {
        id: string;
        product_id: string | null;
        product_option_id: string;
        is_active?: boolean;
        values?: { id: string; name: string; is_active?: boolean }[];
      }[]
    ).find((entry) => !entry.product_id && entry.product_option_id === option?.id);
    const found = attribute?.values?.find(({ name: known }) => known === value);
    if (!attribute || attribute.is_active === false || !found || found.is_active === false)
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `«${value}» no está en la lista de ${title} de AgeStyles.`,
      );
    if (!linked.has(found.id))
      add.set(attribute.id, (add.get(attribute.id) ?? new Set()).add(found.id));
  }
  if (add.size || localUpdate)
    await updateProductAttributesOnProductWorkflow(scope).run({
      input: {
        product_id: productId,
        update: [
          ...[...add].map(([id, values]) => ({ id, add: [...values] })),
          ...(localUpdate ? [localUpdate] : []),
        ],
      },
    });
}

/** How a product created without sizes gets them, when that is what this edit asks (AG-272). */
async function planSizes(
  query: Graph,
  productId: string,
  current: CurrentProduct,
  variants: { size_list_id?: string; update?: { id: string }[]; add?: object[] },
) {
  if (!variants.size_list_id) return null;
  const [product, list] = await Promise.all([
    query.graph({
      entity: "product",
      fields: ["options.id", "options.title"],
      filters: { id: productId },
    }),
    query.graph({
      entity: "product_attribute",
      fields: [
        "id",
        "name",
        "product_id",
        "product_option_id",
        "is_active",
        "is_variant_axis",
        "metadata",
        "values.id",
        "values.name",
        "values.is_active",
      ],
      filters: { id: variants.size_list_id },
    }),
  ]);
  return sizePlan(
    (product.data[0]?.options ?? []) as { id: string; title: string }[],
    current.variants ?? [],
    list.data[0] as unknown as Parameters<typeof sizePlan>[2],
    variants.update ?? [],
    variants.add ?? [],
  );
}

/** Whether a request of this store is still waiting for AgeStyles: only one fits at a time. */
/**
 * The rest of the sheet in the same answer (AG-235): going from one product to the next would
 * otherwise ask four times for each. A part that fails is left out and the app asks for it alone.
 */
async function sheetData(req: ProductRequest, query: Graph, sellerId: string, prices: boolean) {
  const optional = <T>(part: Promise<T>) => part.catch(() => undefined);
  const id = req.params.id;
  const [media, discounts, specifications] = await Promise.all([
    optional(
      query
        .graph({
          entity: "product",
          fields: ["thumbnail", "metadata", "images.id", "images.url", "images.rank"],
          filters: { id },
        })
        .then(({ data: [product] }) => ({
          thumbnail: product.thumbnail ?? null,
          colors: colorPhotos(product.metadata as Record<string, unknown> | null),
          images: ((product.images ?? []) as { id: string; url: string; rank: number }[])
            .sort((a, b) => a.rank - b.rank)
            .map(({ id, url }) => ({ id, url })),
        })),
    ),
    prices ? optional(productDiscounts(req.scope, sellerId, id)) : undefined,
    optional(specificationsView(req as SpecificationRequest, id)),
  ]);
  return { media, discounts, specifications };
}

export async function GET(req: ProductRequest, res: MedusaResponse) {
  const { sellerId, query } = await authorize(req, ["view", "edit", "manage"]);
  const canSell = ["edit", "manage"].includes(req.permissions?.offers ?? "");
  const [access, pending, sale, brand, showCosts, product] = await Promise.all([
    productAccess(req.scope, sellerId, req.auth_context.actor_id, req.params.id),
    hasPending(query, sellerId, req.params.id),
    canSell || req.permissions?.offers === "view"
      ? readSale(req.scope, sellerId, req.params.id)
      : null,
    productBrand(req.scope, req.params.id),
    seesCosts(req.scope, sellerId, req.auth_context.actor_id),
    readProduct(query, req.params.id),
  ]);
  const variants = product?.variants ?? [];
  res.json({
    ...(req.query.full === "1" ? await sheetData(req, query, sellerId, sale !== null) : {}),
    brand,
    pending,
    sale,
    can_sell: canSell,
    category: product?.categories?.[0] ?? null,
    archived: !!product?.metadata?.[ARCHIVED_KEY],
    variants: variants.map((variant) => ({
      id: variant.id,
      title: variant.title,
      sku: variant.sku ?? null,
      options: variantOptions(variant),
    })),
    ...(showCosts
      ? {
          costs: await readCosts(
            req.scope,
            sellerId,
            variants.map(({ id }) => id),
          ),
        }
      : {}),
    direct_edit: access.direct && req.permissions?.products === "manage",
  });
}

type StoredProduct = CurrentProduct & { metadata?: Record<string, unknown> | null };
async function readProduct(query: Graph, id: string) {
  const { data } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "title",
      "description",
      "thumbnail",
      "metadata",
      "categories.id",
      "categories.name",
      "images.id",
      "images.url",
      "images.rank",
      "variants.id",
      "variants.title",
      "variants.sku",
      "variants.options.value",
      "variants.options.option.title",
    ],
    filters: { id },
  });
  const product = data[0] as unknown as
    (StoredProduct & { images?: { id: string; url: string; rank?: number }[] }) | undefined;
  // In their order, which is also something that changes (AG-249).
  if (product?.images)
    product.images = [...product.images].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  return product;
}

/**
 * One request at a time per product: a second tap finds what the first one already did.
 * Only who runs the store of an exclusive entry, or the marketplace, bypasses review on a live one.
 */
export async function POST(req: ProductRequest, res: MedusaResponse) {
  await authorize(req, ["edit", "manage"]);
  const { status, body } = await req.scope
    .resolve(Modules.LOCKING)
    .execute(`agestyles-product-edit:${req.params.id}`, () => save(req), { timeout: 25 });
  res.status(status).json(body);
}

async function lifecycle(req: ProductRequest, sellerId: string, action: LifecycleAction) {
  const memberId = req.auth_context.actor_id;
  const access = await productAccess(req.scope, sellerId, memberId, req.params.id);
  if (!access.direct || req.permissions?.products !== "manage") {
    throw new MedusaError(
      MedusaError.Types.FORBIDDEN,
      "Solo el propietario o la administración de la tienda pueden ocultar, archivar o eliminar sus productos.",
    );
  }
  return applyLifecycle(req.scope, { sellerId, memberId }, req.params.id, action);
}

async function save(req: ProductRequest): Promise<{ status: number; body: object }> {
  const started = Date.now();
  const { sellerId, query } = await authorize(req, ["edit", "manage"]);
  const memberId = req.auth_context.actor_id;
  const action = actionSchema.safeParse(req.body ?? {});
  if (withdrawSchema.safeParse(req.body ?? {}).success)
    return {
      status: 200,
      body: { withdrawn: await withdrawRequest(req.scope, sellerId, memberId, req.params.id) },
    };
  if (action.success)
    return { status: 200, body: await lifecycle(req, sellerId, action.data.action) };
  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Revisa los datos de la ficha.");
  }
  const {
    variants: sent,
    specifications,
    description,
    sale,
    publish,
    brand_value_id,
    category_id,
    photo_colors,
    costs,
    ...product
  } = parsed.data;
  if (category_id && specifications !== undefined) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Guarda primero la categoría: las características dependen de ella.",
    );
  }
  const bare = sent?.add?.find(({ price, stock }) => stock !== undefined && price === undefined);
  if (bare)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Escribe también el precio de «${bare.title}».`,
    );
  const newSales = checkNewSales(
    (sent?.add ?? []).flatMap(({ title, price, stock }) =>
      price === undefined ? [] : [{ title, price, stock }],
    ),
  );
  if (sent?.remove?.length && req.permissions?.products !== "manage") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite retirar variantes.");
  }
  if (
    (sale?.length || newSales.length) &&
    !["edit", "manage"].includes(req.permissions?.offers ?? "")
  ) {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite cambiar precios.");
  }
  if (publish && req.permissions?.products !== "manage") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite publicar productos.");
  }
  const productId = req.params.id;
  const current = await readProduct(query, productId);
  if (!current) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Producto no encontrado.");
  if (publish) assertNotWithdrawn(current.metadata);
  const access = await productAccess(req.scope, sellerId, memberId, productId);
  if (costs?.length && !(await seesCosts(req.scope, sellerId, memberId))) {
    throw new MedusaError(
      MedusaError.Types.FORBIDDEN,
      "Solo el propietario o la administración de la tienda pueden anotar lo que costó.",
    );
  }
  // Repeated after its answer was lost: there is nothing left to publish.
  const alreadyPublished =
    publish === true &&
    access.direct &&
    access.status === "published" &&
    Object.keys(parsed.data).length === 1;
  if (alreadyPublished)
    return {
      status: 200,
      body: { status: null, specifications_saved: false, prices_saved: false, published: true },
    };
  if (
    (publish && (!access.direct || access.status !== "draft")) ||
    (access.draft && !access.exclusive && !access.direct)
  ) {
    throw new MedusaError(
      MedusaError.Types.FORBIDDEN,
      "Solo el propietario o la administración de la tienda pueden publicar sus borradores.",
    );
  }
  if (brand_value_id !== undefined && (!access.direct || req.permissions?.products !== "manage")) {
    throw new MedusaError(
      MedusaError.Types.FORBIDDEN,
      "Solo el propietario o la administración de la tienda pueden cambiar la marca de sus productos.",
    );
  }
  const brand = brand_value_id === undefined ? null : await brandUpdate(req.scope, brand_value_id);
  const costRows = parseCosts(costs ?? [], current.variants ?? []).filter(
    (row) => !sent?.remove?.includes(row.variant_id),
  );
  const category = category_id
    ? await categoryEdit(req.scope, current.metadata ?? null, category_id)
    : null;
  const typed = parseSale(sale ?? [], current.variants ?? []).filter(
    (row) => !sent?.remove?.includes(row.variant_id),
  );
  // A repeated edit finds what the first one left done, and only finishes the rest.
  const saved =
    newSales.length || typed.some(({ stock }) => stock)
      ? await readSale(req.scope, sellerId, productId)
      : [];
  const own = current.variants ?? [];
  const repeated = splitRepeated(
    sent?.add ?? [],
    newSales,
    own
      .filter(({ id }) => !sent?.remove?.includes(id))
      .map((variant) => ({
        id: variant.id,
        title: variant.title,
        options: variantOptions(variant),
      })),
    saved,
  );
  const variants = sent && {
    ...sent,
    add: repeated.add,
    remove: newSales.length
      ? sent.remove?.filter((id) => own.some((variant) => variant.id === id))
      : sent.remove,
  };
  const prices = unsavedSales(typed, saved);
  await requireContactToOffer(
    req.scope,
    sellerId,
    productId,
    prices,
    publish === true || newSales.length > 0,
  );
  const atOnce =
    access.draft ||
    (access.status === "published" && access.direct && req.permissions?.products === "manage");
  if (newSales.length && !atOnce)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "El precio de una variante nueva se pone cuando AgeStyles la apruebe.",
    );
  let actions;
  let sizes: SizePlan | null = null;
  try {
    sizes = variants ? await planSizes(query, productId, current, variants) : null;
    if (sizes && !atOnce)
      throw new Error(
        "Solo el propietario o la administración de la tienda pueden dar tallas a un producto publicado sin ellas.",
      );
    if (sizes && variants?.remove?.length)
      throw new Error("Guarda primero las tallas y retira la variante después.");
    // The size of the one it had is given with the list; here only its name is left to change.
    const size = variants?.update?.find(({ id }) => id === sizes?.variant?.id)?.options;
    if (size)
      current.variants = current.variants?.map((variant) => ({
        ...variant,
        options: Object.entries(size).map(([title, value]) => ({ value, option: { title } })),
      }));
    actions = productChangeActions(current, {
      product: {
        ...product,
        ...(description === undefined
          ? {}
          : { description: sanitizeNullableRichText(description) as string | null }),
        ...(category ? { category: category.category } : {}),
        metadata: {
          ...(category && !current.categories?.some(({ id }) => id === category_id)
            ? category.metadata
            : {}),
          ...colorPhotosChange(current.metadata, photo_colors),
        },
      },
      update: variants?.update ?? [],
      add: variants?.add ?? [],
      remove: variants?.remove ?? [],
    });
  } catch (error) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, (error as Error).message);
  }
  await assertFreeSkus(query, variants ?? {});
  const saveSpecifications =
    specifications === undefined
      ? null
      : await prepareSpecifications(req as SpecificationRequest, productId, specifications);
  if ((actions.length || publish || brand) && (await hasPending(query, sellerId, productId))) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Este producto ya tiene cambios en revisión. Podrás enviar otros cuando AgeStyles los revise.",
    );
  }

  let status: string | null = null;
  if (actions.length) {
    if (!sizes)
      await allowOptionValues(
        req.scope,
        productId,
        [...(variants?.add ?? []), ...(variants?.update ?? [])],
        variants?.size_list_id,
      );
    const change = {
      product_id: productId,
      created_by: sellerId,
      actions: actions as never,
      auto_confirm: atOnce,
    };
    const removed = [...new Set(variants?.remove ?? [])];
    // Also when it waits for a review: with an open order it could not be approved anyway.
    const { result } = removed.length
      ? await withRetiredStock(req.scope, removed, async (items) => {
          if (!atOnce) return stageProductChangeWorkflow(req.scope).run({ input: change });
          const [by, offers] = await Promise.all([
            stockActor(req.scope, "member", memberId),
            offersOf(req.scope, { variant_id: removed }),
          ]);
          return stageRetiringVariantsWorkflow(req.scope).run({
            input: {
              movements: retiredMovements(items, by, "Variante retirada"),
              offer_ids: offers.map(({ id }) => id),
              change,
            },
          });
        })
      : sizes
        ? await giveSizesWorkflow(req.scope).run({
            input: { ...sizes, product_id: productId, change },
          })
        : await stageProductChangeWorkflow(req.scope).run({ input: change });
    // Drafts are confirmed inside the workflow, after the returned record was created.
    const { data: changes } = await query.graph({
      entity: "product_change",
      fields: ["status"],
      filters: { id: result.id },
    });
    status = changes[0]?.status === "confirmed" ? "applied" : "pending";
    if (status === "applied") {
      clearCatalogCache();
      // Already saved: a size left in the list is not worth an error.
      if (removed.length || variants?.update?.some((row) => row.options))
        await dropVacatedValues(req.scope, productId, current.variants).catch((error) =>
          req.scope.resolve(ContainerRegistrationKeys.LOGGER).error("Unused option values", error),
        );
    }
  }
  if (brand) {
    await updateProductAttributesOnProductWorkflow(req.scope).run({
      input: { product_id: productId, update: [brand] },
    });
    clearCatalogCache();
    status ??= "applied";
  }
  await saveSpecifications?.();
  await applySale(
    req.scope,
    { sellerId, memberId },
    { id: productId, title: product.title ?? current.title ?? "Producto" },
    prices,
  );
  // The new ones a few at a time: each one is an offer, its stock and its first movement.
  const left = [...repeated.sales];
  if (repeated.add.length && newSales.length) {
    const before = new Set(own.map(({ id }) => id));
    const created = ((await readProduct(query, productId))?.variants ?? []).filter(
      ({ id }) => !before.has(id),
    );
    left.push(
      ...pendingSales(
        newSales,
        created,
        created.map(({ id }) => ({ variant_id: id, price: null })),
      ),
    );
  }
  while (left.length && Date.now() - started < TIME_BUDGET)
    await applySale(
      req.scope,
      { sellerId, memberId },
      { id: productId, title: product.title ?? current.title ?? "Producto" },
      left.splice(0, SALES_AT_ONCE),
    );
  if (prices.length || newSales.length) clearCatalogCache();
  await saveCosts(req.scope, { sellerId, memberId }, costRows);
  if (publish) await publishProduct(req.scope, sellerId, productId);
  return {
    status: status === "pending" ? 202 : 200,
    body: {
      status,
      specifications_saved: !!saveSpecifications,
      prices_saved: prices.length > 0 || newSales.length > 0,
      // Prices still to write; the same new variants again finish them.
      ...(left.length ? { pending_sales: left.length } : {}),
      published: publish === true,
    },
  };
}
