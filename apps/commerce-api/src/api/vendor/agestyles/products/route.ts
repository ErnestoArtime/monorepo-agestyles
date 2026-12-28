import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { randomBytes } from "node:crypto";
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
  ProductStatus,
  toHandle,
} from "@medusajs/framework/utils";
import { VendorCreateProduct } from "@mercurjs/core/api/vendor/products/validators";
import { createProductsWorkflow } from "@mercurjs/core/workflows";
import { z } from "zod";
import { applySale, readSale, requireContactToOffer } from "../../../../lib/product-sale";
import { parseSale } from "../../../../lib/product-sale-rules";
import { isStoreOwner } from "../../../../lib/product-ownership";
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
});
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

/**
 * The product's public address. Medusa takes it from the name and refuses a repeated one, so a
 * second «Camiseta deportiva», even from another store, could not be created (AG-180).
 */
async function freeHandle(req: ProductRequest, wanted: string): Promise<string> {
  const base = toHandle(wanted) || "producto";
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "product",
    fields: ["id"],
    filters: { handle: base },
    withDeleted: true,
  } as never);
  return data.length ? `${base}-${randomBytes(3).toString("hex")}` : base;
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
    ...body
  } = (req.body ?? {}) as Record<string, unknown>;
  const extras = extrasSchema.safeParse({ request_id, draft, sale: rawSale });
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
  delete product.additional_data;
  const { sale } = extras.data;
  if (sale) {
    if (!["edit", "manage"].includes(req.permissions?.offers ?? "")) {
      throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite cambiar precios.");
    }
    if ((product as { variants?: unknown[] }).variants?.length !== 1) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Pon el precio en cada variante.");
    }
    // Checked before anything is created, like the contact the buyer needs.
    const row = parseSale([{ variant_id: "new", ...sale }], [{ id: "new" }]);
    await requireContactToOffer(req.scope, sellerId, "", row, true);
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
    if (previous) return previous;
    await requireProductCreationWithinPlan(req.scope, sellerId, product);
    const publish =
      !extras.data.draft &&
      right === "manage" &&
      (await isStoreOwner(req.scope, sellerId, req.auth_context.actor_id));
    const handle = await freeHandle(req, (product as { handle?: string }).handle ?? title);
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
            ...(Object.keys(ownMetadata).length
              ? {
                  metadata: {
                    ...((product as { metadata?: Record<string, unknown> | null }).metadata ?? {}),
                    ...ownMetadata,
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
    return created;
  };
  const createAndPrice = async () => {
    const created = await create();
    if (sale) {
      // On a repeated attempt only what is missing: a price already there is not touched.
      const rows = (await readSale(req.scope, sellerId, created.id))
        .filter(({ price }) => price === null)
        .map(({ variant_id }) => ({ variant_id, ...sale }));
      await applySale(
        req.scope,
        { sellerId, memberId: req.auth_context.actor_id },
        { id: created.id, title: created.title },
        rows,
      );
    }
    return created;
  };
  // One at a time per store: a second tap finds the first product, and the plan's limit is exact.
  const created = mark
    ? await req.scope
        .resolve(Modules.LOCKING)
        .execute(`agestyles-product-create:${sellerId}`, createAndPrice, { timeout: 25 })
    : await createAndPrice();
  res.status(201).json({ product: { id: created.id, status: created.status } });
}
