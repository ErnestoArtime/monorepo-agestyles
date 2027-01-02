import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
  ProductStatus,
} from "@medusajs/framework/utils";
import { VendorCreateProduct } from "@mercurjs/core/api/vendor/products/validators";
import { createProductsWorkflow } from "@mercurjs/core/workflows";
import { z } from "zod";
import { freeHandle } from "../../../../lib/product-handle";
import { firstPublicationPatch, hasPublicationMetadata } from "../../../../lib/product-publication";
import { applySale, readSale, requireContactToOffer } from "../../../../lib/product-sale";
import { MAX_COLORS } from "../../../../lib/color-rules";
import { prepareColors } from "../../../../lib/color-list";
import { checkNewSales, newVariantsProblem, pendingSales } from "../../../../lib/new-product-rules";
import { clearCatalogCache } from "../../../../lib/storefront-catalog";
import { runsStore } from "../../../../lib/product-ownership";
import { requireProductCreationWithinPlan } from "../../../../lib/plans";
import {
  resolveFamilyVersion,
  validateSpecifications,
} from "../../../../lib/catalog-family-resolution";

type ProductRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: { products?: string; offers?: string };
  permissions_enforced?: boolean;
};

const createProductSchema = VendorCreateProduct();

/** What «Productos desde fotos» adds to a new product (AG-228). */
const extrasSchema = z.object({
  /** Marks the attempt: the same one again answers with the product already created. */
  request_id: z
    .string()
    .regex(/^[\w-]{8,64}$/)
    .optional(),
  /** Stays as a draft for the store to look at, instead of being published or sent to review. */
  draft: z.boolean().optional(),
  /** Price and first stock of its only variant. */
  sale: z.object({ price: z.number(), stock: z.number().optional() }).strict().optional(),
  /** The same of each variant, by its title (AG-250). */
  sales: z
    .array(
      z.object({ title: z.string(), price: z.number(), stock: z.number().optional() }).strict(),
    )
    .optional(),
  /** Colours of the shared list, by name: it is created or completed when first used. */
  colors: z.array(z.string().trim().min(1).max(60)).max(MAX_COLORS).optional(),
});
/** The gateway gives up after 30 s: prices that do not fit are finished by repeating the request. */
const TIME_BUDGET = 14_000;
const SALES_AT_ONCE = 5;
const REQUEST_KEY = "agestyles_request_id";

async function createdBefore(req: ProductRequest, mark: string) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "title", "status", "metadata"],
    filters: { metadata: { [REQUEST_KEY]: mark } },
  } as never);
  return (
    data as { id: string; title: string; status: string; metadata: Record<string, unknown> }[]
  ).find((product) => product.metadata?.[REQUEST_KEY] === mark);
}

/** A variant's SKU is unique in the whole marketplace; said in words before creating anything. */
async function requireFreeSkus(req: ProductRequest, skus: string[]) {
  if (!skus.length) return;
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_variant",
    fields: ["sku"],
    filters: { sku: skus },
  });
  if (data[0])
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `El SKU «${data[0].sku}» ya lo usa otro producto. Escribe uno distinto.`,
    );
}

export async function POST(req: ProductRequest, res: MedusaResponse) {
  const sellerId = req.seller_context?.seller_id;
  if (!sellerId || !req.auth_context?.actor_id) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  }
  const right = req.permissions?.products;
  if (req.permissions_enforced !== true || (right !== "edit" && right !== "manage")) {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite crear productos.");
  }

  // Characteristics of the category's family (AG-124), validated before anything is created.
  // Mercur's schema is strict, so they are taken out of the body before it is checked.
  const {
    specifications: rawSpecifications,
    request_id,
    draft,
    sale: rawSale,
    sales: rawSales,
    colors,
    ...body
  } = (req.body ?? {}) as Record<string, unknown>;
  const extras = extrasSchema.safeParse({
    request_id,
    draft,
    sale: rawSale,
    sales: rawSales,
    colors,
  });
  const parsed = createProductSchema.safeParse(body);
  if (
    !extras.success ||
    !parsed.success ||
    typeof parsed.data.title !== "string" ||
    !parsed.data.title.trim()
  ) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Revisa los datos de la ficha.");
  }
  const title = parsed.data.title.trim();
  const product = parsed.data;
  if (hasPublicationMetadata((product as { metadata?: unknown }).metadata))
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Esos datos solo los cambia AgeStyles.");
  delete product.additional_data;
  const invalid = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message);
  const variants = (
    (product as { variants?: { title: string; sku?: string; options?: Record<string, string> }[] })
      .variants ?? []
  ).map((variant) => ({ ...variant, title: variant.title.trim() }));
  if (extras.data.sale && variants.length !== 1) throw invalid("Pon el precio en cada variante.");
  const typedSales = extras.data.sale
    ? [{ title: variants[0].title, ...extras.data.sale }]
    : (extras.data.sales ?? []);
  const problem = newVariantsProblem(variants, typedSales);
  if (problem) throw invalid(problem);
  // Checked before anything is created, like the contact the buyer needs.
  const sales = checkNewSales(typedSales);
  if (sales.length) {
    if (!["edit", "manage"].includes(req.permissions?.offers ?? "")) {
      throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite cambiar precios.");
    }
    await requireContactToOffer(req.scope, sellerId, "", sales, true);
  }

  let familyMetadata: Record<string, unknown> = {};
  if (rawSpecifications !== undefined && rawSpecifications !== null) {
    const categories = (product as { categories?: { id: string }[] | null }).categories ?? [];
    const categoryIds = categories.map((category) => category.id);
    const version = categoryIds.length
      ? await resolveFamilyVersion(req.scope, null, categoryIds)
      : null;
    if (!version) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "La categoría elegida no tiene características.",
      );
    }
    familyMetadata = {
      catalog_family_id: version.family_id,
      catalog_family_version_id: version.id,
      catalog_specifications: await validateSpecifications(version.fields, rawSpecifications),
    };
  }

  const mark = request_id ? `${sellerId}:${String(request_id)}` : null;
  const ownMetadata = { ...familyMetadata, ...(mark ? { [REQUEST_KEY]: mark } : {}) };
  const create = async () => {
    const previous = mark ? await createdBefore(req, mark) : undefined;
    if (previous) return { product: previous, repeated: true };
    await requireProductCreationWithinPlan(req.scope, sellerId, product);
    await requireFreeSkus(
      req,
      variants.flatMap(({ sku }) => (sku ? [sku] : [])),
    );
    const chosen = extras.data.colors?.length
      ? await prepareColors(req.scope, extras.data.colors)
      : null;
    if (
      chosen &&
      variants.some(({ options }) => !chosen.names.includes(options?.[chosen.name] ?? ""))
    )
      throw invalid("Elige el color de cada variante.");
    const publish =
      !extras.data.draft &&
      right === "manage" &&
      (await runsStore(req.scope, sellerId, req.auth_context.actor_id));
    const publicationMetadata = publish ? firstPublicationPatch({}, undefined) : {};
    const metadataPatch = { ...ownMetadata, ...publicationMetadata };
    const handle = await freeHandle(req.scope, (product as { handle?: string }).handle ?? title);
    const {
      result: [created],
    } = await createProductsWorkflow(req.scope).run({
      input: {
        created_by: sellerId,
        products: [
          {
            ...product,
            title,
            handle,
            ...(variants.length ? { variants } : {}),
            ...(chosen
              ? {
                  attributes: [
                    ...((product as { attributes?: object[] }).attributes ?? []),
                    { id: chosen.id, value_ids: chosen.value_ids },
                  ] as never[],
                }
              : {}),
            ...(Object.keys(metadataPatch).length
              ? {
                  metadata: {
                    ...((product as { metadata?: Record<string, unknown> | null }).metadata ?? {}),
                    ...metadataPatch,
                  },
                }
              : {}),
            status: extras.data.draft
              ? ProductStatus.DRAFT
              : publish
                ? ProductStatus.PUBLISHED
                : ProductStatus.PROPOSED,
            seller_ids: [sellerId],
          },
        ],
      },
    });
    return { product: created, repeated: false };
  };
  const createAndPrice = async () => {
    const started = Date.now();
    const { product: created, repeated } = await create();
    let left = 0;
    if (sales.length) {
      const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
        entity: "product_variant",
        fields: ["id", "title"],
        filters: { product_id: created.id },
      });
      const rows = pendingSales(sales, data, await readSale(req.scope, sellerId, created.id));
      while (rows.length && Date.now() - started < TIME_BUDGET)
        await applySale(
          req.scope,
          { sellerId, memberId: req.auth_context.actor_id },
          { id: created.id, title: created.title },
          rows.splice(0, SALES_AT_ONCE),
        );
      left = rows.length;
      clearCatalogCache();
    }
    return { created, repeated, left };
  };
  // One at a time per store: a second tap finds the first product, and the plan's limit is exact.
  const { created, repeated, left } = mark
    ? await req.scope
        .resolve(Modules.LOCKING)
        .execute(`agestyles-product-create:${sellerId}`, createAndPrice, { timeout: 25 })
    : await createAndPrice();
  res.status(201).json({
    product: { id: created.id, status: created.status },
    // The attempt already existed: what was typed after it was not saved.
    repeated,
    // Prices still to write; the same request again finishes them.
    ...(left ? { pending_sales: left } : {}),
  });
}
