import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { updateSellersWorkflow } from "@mercurjs/core/workflows";
import type { SalesMode } from "@agestyles/domain/sales-mode" with { "resolution-mode": "import" };

/**
 * AG-80: how a store takes orders — the normal checkout or «solo catálogo + WhatsApp» — kept in
 * the seller's metadata (no migration). The rules live in `@agestyles/domain/sales-mode`; this
 * file reads, writes and enforces them on the server, so hiding the button in an app is never
 * the only protection.
 */
const KEY = "agestyles_sales";

type Rules = {
  readSalesMode(stored: unknown): SalesMode;
  parseSalesModeInput(body: unknown, whatsapp: string | null | undefined): SalesMode;
  SalesModeError: new (message?: string) => Error;
  CATALOG_ONLY_CART_MESSAGE: string;
};
let rules: Promise<Rules> | undefined;
const loadRules = () =>
  (rules ??= import("@agestyles/domain/sales-mode") as unknown as Promise<Rules>);

type Scope = Pick<MedusaContainer, "resolve">;
type Row = { id: string; handle?: string | null; metadata?: Record<string, unknown> | null };
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters: Record<string, unknown>;
  }): Promise<{ data: Row[] }>;
};
const graphOf = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;

async function findSeller(scope: Scope, sellerId: string): Promise<Row> {
  const { data } = await graphOf(scope).graph({
    entity: "seller",
    fields: ["id", "handle", "metadata"],
    filters: { id: sellerId },
  });
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found.");
  return data[0];
}

/** The store's WhatsApp: the one in its information, or the legacy order-link number. */
export function storeWhatsapp(seller: Row): string | null {
  const info = seller.metadata?.agestyles_info as { whatsapp?: unknown } | undefined;
  const value = info?.whatsapp ?? seller.metadata?.whatsapp_phone;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function readSalesMode(scope: Scope, sellerId: string) {
  const seller = await findSeller(scope, sellerId);
  const { readSalesMode } = await loadRules();
  return {
    mode: readSalesMode(seller.metadata?.[KEY]),
    handle: seller.handle ?? null,
    has_whatsapp: Boolean(storeWhatsapp(seller)),
  };
}

export async function writeSalesMode(scope: Scope, sellerId: string, body: unknown) {
  const seller = await findSeller(scope, sellerId);
  const { parseSalesModeInput, SalesModeError } = await loadRules();
  let mode: SalesMode;
  try {
    mode = parseSalesModeInput(body, storeWhatsapp(seller));
  } catch (error) {
    if (error instanceof SalesModeError) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, error.message);
    }
    throw error;
  }
  await updateSellersWorkflow(scope as MedusaContainer).run({
    input: {
      selector: { id: sellerId },
      update: { metadata: { ...(seller.metadata ?? {}), [KEY]: { mode } } },
    },
  });
  return readSalesMode(scope, sellerId);
}

/**
 * Rejects adding an offer of a catalog-only store to a cart. The buyer's app hides the button,
 * but the cart accepts any offer id, so the rule is enforced here too.
 */
export async function assertOfferCanBeCarted(scope: Scope, offerId: unknown): Promise<void> {
  if (typeof offerId !== "string" || !offerId) return; // not ours to judge; Medusa validates it
  const { data: offers } = await graphOf(scope).graph({
    entity: "offer",
    fields: ["id", "seller_id"],
    filters: { id: offerId },
  });
  const sellerId = (offers[0] as unknown as { seller_id?: string } | undefined)?.seller_id;
  if (!sellerId) return;
  const seller = await findSeller(scope, sellerId);
  const { readSalesMode, CATALOG_ONLY_CART_MESSAGE } = await loadRules();
  if (readSalesMode(seller.metadata?.[KEY]) === "catalog_whatsapp") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, CATALOG_ONLY_CART_MESSAGE);
  }
}
