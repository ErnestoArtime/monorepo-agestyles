import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { updateSellersWorkflow } from "@mercurjs/core/workflows";
import type { StoreTemplate } from "@agestyles/domain/store-template" with {
  "resolution-mode": "import",
};

/**
 * AG-80: the look of a store's public page (structure, accent, product card, header), kept in
 * the seller's metadata like the rest of its page (no migration). The rules live in
 * `@agestyles/domain/store-template`; this file only reads and writes them.
 */
const KEY = "agestyles_template";

type Rules = {
  parseStoreTemplate(body: unknown): StoreTemplate;
  readStoreTemplate(stored: unknown): StoreTemplate;
  StoreTemplateError: new (message?: string) => Error;
};
let rules: Promise<Rules> | undefined;
const loadRules = () =>
  (rules ??= import("@agestyles/domain/store-template") as unknown as Promise<Rules>);

type Scope = Pick<MedusaContainer, "resolve">;
type SellerRow = {
  id: string;
  status?: string | null;
  metadata?: Record<string, unknown> | null;
};

async function findSeller(
  scope: Scope,
  filters: Record<string, unknown>,
): Promise<SellerRow | null> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as {
    graph(input: {
      entity: string;
      fields: string[];
      filters: Record<string, unknown>;
    }): Promise<{ data: SellerRow[] }>;
  };
  const { data } = await query.graph({
    entity: "seller",
    fields: ["id", "status", "metadata"],
    filters,
  });
  return data[0] ?? null;
}

export async function readSellerTemplate(scope: Scope, sellerId: string): Promise<StoreTemplate> {
  const seller = await findSeller(scope, { id: sellerId });
  if (!seller) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found.");
  return (await loadRules()).readStoreTemplate(seller.metadata?.[KEY]);
}

/** Turns the domain's validation error into a 400 with its Spanish message. */
export async function parseTemplateBody(body: unknown): Promise<StoreTemplate> {
  const { parseStoreTemplate, StoreTemplateError } = await loadRules();
  try {
    return parseStoreTemplate(body);
  } catch (error) {
    if (error instanceof StoreTemplateError) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, error.message);
    }
    throw error;
  }
}

export async function writeSellerTemplate(
  scope: Scope,
  sellerId: string,
  template: StoreTemplate,
): Promise<StoreTemplate> {
  const seller = await findSeller(scope, { id: sellerId });
  if (!seller) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found.");
  await updateSellersWorkflow(scope as MedusaContainer).run({
    input: {
      selector: { id: sellerId },
      update: { metadata: { ...(seller.metadata ?? {}), [KEY]: template } },
    },
  });
  return template;
}

/** What buyers see: only an open store has a public look; any other gets the default. */
export async function readPublicTemplate(
  scope: Scope,
  by: { sellerId?: string; handle?: string },
): Promise<StoreTemplate | null> {
  const seller = await findSeller(
    scope,
    by.sellerId ? { id: by.sellerId } : { handle: by.handle ?? "" },
  );
  if (!seller || seller.status !== "open") return null;
  // A store whose plan no longer includes the design keeps its choice saved but shows the default.
  if (!(await sellerHasModule(scope, seller, "store_design"))) return null;
  return (await loadRules()).readStoreTemplate(seller.metadata?.[KEY]);
}

/** Whether a seller's plan includes a module (AG-82), from the base store's plan list. */
async function sellerHasModule(
  scope: Scope,
  seller: SellerRow,
  module: "store_design",
): Promise<boolean> {
  const { accessFromMetadata, hasModule } = await import("@agestyles/domain/plans");
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as {
    graph(input: { entity: string; fields: string[] }): Promise<{ data: SellerRow[] }>;
  };
  const { data } = await query.graph({ entity: "store", fields: ["id", "metadata"] });
  const access = accessFromMetadata(
    data[0]?.metadata?.agestyles_plans,
    seller.metadata?.agestyles_plan,
  );
  return hasModule(access, module);
}
