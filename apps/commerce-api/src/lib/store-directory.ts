import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { DirectoryStore } from "@agestyles/domain/store-directory" with {
  "resolution-mode": "import",
};
import type { StoreInfo } from "@agestyles/domain/store-info" with { "resolution-mode": "import" };

/**
 * AG-80: the public directory of open stores, with the municipality and map point each one
 * published in its «Información» (AG-55). It exposes only what that page already shows, and only
 * for stores that are open; a store that published nothing still appears, without a location.
 * `@agestyles/domain` is ESM and this app compiles to CommonJS, hence the dynamic imports.
 */
type Rules = {
  readStoreInfo(stored: unknown): StoreInfo;
  storeMunicipality(address: StoreInfo["address"]): DirectoryStore["municipality"];
  storeLocation(value: unknown): DirectoryStore["location"];
  readSalesMode(stored: unknown): DirectoryStore["sales_mode"];
};
let rules: Promise<Rules> | undefined;
const loadRules = () =>
  (rules ??= Promise.all([
    import("@agestyles/domain/store-info"),
    import("@agestyles/domain/store-directory"),
    import("@agestyles/domain/sales-mode"),
  ]).then(([info, directory, sales]) => ({
    readSalesMode: sales.readSalesMode,
    readStoreInfo: info.readStoreInfo,
    storeMunicipality: directory.storeMunicipality,
    storeLocation: directory.storeLocation,
  })));

type SellerRow = {
  id: string;
  name: string;
  handle?: string | null;
  description?: string | null;
  logo?: string | null;
  banner?: string | null;
  metadata?: Record<string, unknown> | null;
};

const MAX_STORES = 300;

/** The number the order links already used, for stores that never filled in their information. */
const legacyWhatsapp = (metadata: Record<string, unknown> | null | undefined) => {
  const value = metadata?.whatsapp_phone;
  return typeof value === "string" && value.trim() ? value.trim() : null;
};

export async function listPublicDirectory(
  scope: Pick<MedusaContainer, "resolve">,
): Promise<DirectoryStore[]> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as {
    graph(input: {
      entity: string;
      fields: string[];
      filters: Record<string, unknown>;
      pagination: { take: number };
    }): Promise<{ data: SellerRow[] }>;
  };
  const { data } = await query.graph({
    entity: "seller",
    fields: ["id", "name", "handle", "description", "logo", "banner", "metadata"],
    filters: { status: "open" },
    pagination: { take: MAX_STORES },
  });
  // What the store really offers at checkout, for the ones that never filled in their information.
  const { data: options } = (await query.graph({
    entity: "shipping_option",
    fields: ["name", "type.code", "seller.id"],
    filters: {},
    pagination: { take: MAX_STORES * 4 },
  })) as unknown as {
    data: { name?: string; type?: { code?: string } | null; seller?: { id?: string } | null }[];
  };
  const offers = (sellerId: string, kind: "pickup" | "delivery") =>
    options.some(
      (option) =>
        option.seller?.id === sellerId &&
        (option.type?.code === kind ||
          (kind === "pickup" ? /recogida/i : /domicilio/i).test(option.name ?? "")),
    );
  const { readStoreInfo, storeMunicipality, storeLocation, readSalesMode } = await loadRules();
  return data.map((seller) => {
    const info = readStoreInfo(seller.metadata?.agestyles_info);
    const { pickup, delivery } = info.fulfillment;
    const said = pickup || delivery;
    return {
      id: seller.id,
      handle: seller.handle ?? null,
      name: seller.name,
      description: seller.description ?? null,
      logo: seller.logo ?? null,
      banner: seller.banner ?? null,
      municipality: storeMunicipality(info.address),
      location: storeLocation(info.location),
      pickup: said ? pickup : offers(seller.id, "pickup"),
      delivery: said ? delivery : offers(seller.id, "delivery"),
      sales_mode: readSalesMode(seller.metadata?.agestyles_sales),
      whatsapp: info.whatsapp ?? legacyWhatsapp(seller.metadata),
    };
  });
}
