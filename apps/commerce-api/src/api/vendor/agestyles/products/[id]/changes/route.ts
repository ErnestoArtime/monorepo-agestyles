import { brandUpdate, productBrand } from "../../../../../../lib/product-brands";
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { isProductVisibleToSeller } from "@mercurjs/core/api/vendor/products/helpers";
import { sanitizeNullableRichText } from "@mercurjs/core/utils/sanitize-rich-text";
import {
  stageProductChangeWorkflow,
  updateProductAttributesOnProductWorkflow,
} from "@mercurjs/core/workflows";
import { z } from "zod";
import { productChangeActions, type CurrentProduct } from "../../../../../../lib/product-changes";
import { localSizes, type SizeList } from "../../../../../../lib/variant-size-list";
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

const name = z.string().trim().min(1).max(200);
const sku = z.string().trim().min(1).max(100);
const bodySchema = z
  .object({
    brand_value_id: z.string().min(1).max(120).nullable().optional(),
    title: name.optional(),
    description: z.string().max(5000).nullish(),
    thumbnail: z.string().nullish(),
    images: z.array(z.object({ id: z.string().optional(), url: z.string().min(1) })).optional(),
    variants: z
      .object({
        size_list_id: name.optional(),
        update: z
          .array(z.object({ id: z.string(), title: name.optional(), sku: sku.nullish() }).strict())
          .max(100)
          .optional(),
        add: z
          .array(
            z
              .object({
                title: name,
                sku: sku.optional(),
                options: z.record(z.string(), z.string().min(1)).optional(),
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
          fields: ["thumbnail", "images.id", "images.url", "images.rank"],
          filters: { id },
        })
        .then(({ data: [product] }) => ({
          thumbnail: product.thumbnail ?? null,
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
  const [access, pending, sale, brand] = await Promise.all([
    productAccess(req.scope, sellerId, req.auth_context.actor_id, req.params.id),
    hasPending(query, sellerId, req.params.id),
    canSell || req.permissions?.offers === "view"
      ? readSale(req.scope, sellerId, req.params.id)
      : null,
    productBrand(req.scope, req.params.id),
  ]);
  res.json({
    ...(req.query.full === "1" ? await sheetData(req, query, sellerId, sale !== null) : {}),
    brand,
    pending,
    sale,
    can_sell: canSell,
    direct_edit: access.direct && req.permissions?.products === "manage",
  });
}

/**
 * Only who runs the store of an exclusive entry, or the marketplace, bypasses review on a live one.
 */
export async function POST(req: ProductRequest, res: MedusaResponse) {
  const { sellerId, query } = await authorize(req, ["edit", "manage"]);
  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Revisa los datos de la ficha.");
  }
  const { variants, specifications, description, sale, publish, brand_value_id, ...product } =
    parsed.data;
  if (variants?.remove?.length && req.permissions?.products !== "manage") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite retirar variantes.");
  }
  if (sale?.length && !["edit", "manage"].includes(req.permissions?.offers ?? "")) {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite cambiar precios.");
  }
  if (publish && req.permissions?.products !== "manage") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite publicar productos.");
  }
  const productId = req.params.id;
  const { data } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "title",
      "description",
      "thumbnail",
      "images.id",
      "images.url",
      "variants.id",
      "variants.title",
      "variants.sku",
    ],
    filters: { id: productId },
  });
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Producto no encontrado.");
  const access = await productAccess(req.scope, sellerId, req.auth_context.actor_id, productId);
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
  const current = data[0] as CurrentProduct;
  const prices = parseSale(sale ?? [], current.variants ?? []).filter(
    (row) => !variants?.remove?.includes(row.variant_id),
  );
  await requireContactToOffer(req.scope, sellerId, productId, prices, publish === true);
  let actions;
  try {
    actions = productChangeActions(current, {
      product: {
        ...product,
        ...(description === undefined
          ? {}
          : { description: sanitizeNullableRichText(description) as string | null }),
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
    await allowOptionValues(req.scope, productId, variants?.add ?? [], variants?.size_list_id);
    const { result } = await stageProductChangeWorkflow(req.scope).run({
      input: {
        product_id: productId,
        created_by: sellerId,
        actions: actions as never,
        auto_confirm:
          access.draft ||
          (access.status === "published" &&
            access.direct &&
            req.permissions?.products === "manage"),
      },
    });
    // Drafts are confirmed inside the workflow, after the returned record was created.
    const { data: changes } = await query.graph({
      entity: "product_change",
      fields: ["status"],
      filters: { id: result.id },
    });
    status = changes[0]?.status === "confirmed" ? "applied" : "pending";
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
    { sellerId, memberId: req.auth_context.actor_id },
    { id: productId, title: product.title ?? current.title ?? "Producto" },
    prices,
  );
  if (prices.length) clearCatalogCache();
  if (publish) await publishProduct(req.scope, sellerId, productId);
  res.status(status === "pending" ? 202 : 200).json({
    status,
    specifications_saved: !!saveSpecifications,
    prices_saved: prices.length > 0,
    published: publish === true,
  });
}
