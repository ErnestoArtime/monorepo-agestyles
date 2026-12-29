import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { updateShippingOptionsWorkflow, updateStoresWorkflow } from "@medusajs/medusa/core-flows";
import { updateSellersWorkflow } from "@mercurjs/core/workflows";
import type {
  DeliveryQuote,
  DeliverySettings,
  StoreDelivery,
} from "@agestyles/domain/delivery" with { "resolution-mode": "import" };
import type { CartDelivery } from "./delivery-quote";
import { loadDeliveryRules } from "./delivery-quote";
import { readStoreCurrency } from "./store-currency";
import { fullStoreInfo } from "./store-info";

/**
 * AG-77: delivery prices. The marketplace settings live in the base store's metadata and a
 * store's own amounts in its seller metadata (no migration). Home delivery options priced by
 * these rules use the `agestyles_delivery` fulfillment provider (calculated price).
 */
const KEY = "agestyles_delivery";
export const DELIVERY_PROVIDER = "agestyles_delivery";
const MANUAL_PROVIDER = "manual_manual";

type Scope = Pick<MedusaContainer, "resolve">;
type Row = Record<string, unknown> & { id: string; metadata?: Record<string, unknown> | null };
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: unknown[] }>;
};

const graph = (scope: Scope) => scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;

async function baseStore(scope: Scope): Promise<Row> {
  const { data } = await graph(scope).graph({ entity: "store", fields: ["id", "metadata"] });
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Base store not found.");
  return data[0] as Row;
}

async function sellers(scope: Scope, ids: string[]): Promise<Row[]> {
  if (!ids.length) return [];
  const { data } = await graph(scope).graph({
    entity: "seller",
    fields: ["id", "metadata"],
    filters: { id: ids },
  });
  return data as Row[];
}

/** Domain validation errors become a 400 with their Spanish message. */
async function validated<T>(run: (rules: Awaited<ReturnType<typeof loadDeliveryRules>>) => T) {
  const rules = await loadDeliveryRules();
  try {
    return run(rules);
  } catch (error) {
    if (error instanceof rules.DeliveryValidationError)
      throw new MedusaError(MedusaError.Types.INVALID_DATA, error.message);
    throw error;
  }
}

export async function readDeliverySettings(scope: Scope): Promise<DeliverySettings> {
  const stored = (await baseStore(scope)).metadata?.[KEY] as Partial<DeliverySettings> | undefined;
  const { DEFAULT_DELIVERY_SETTINGS } = await loadDeliveryRules();
  return { ...DEFAULT_DELIVERY_SETTINGS, ...(stored ?? {}) };
}

export async function writeDeliverySettings(
  scope: Scope,
  body: unknown,
): Promise<DeliverySettings> {
  const settings = await validated((rules) => rules.parseDeliverySettings(body));
  const store = await baseStore(scope);
  await updateStoresWorkflow(scope as MedusaContainer).run({
    input: {
      selector: { id: store.id },
      update: { metadata: { ...(store.metadata ?? {}), [KEY]: settings } },
    },
  });
  return settings;
}

const emptyStore = (): StoreDelivery => ({
  use_own: false,
  municipality_fees: {},
  distance: { base: 0, per_km: 0, max_km: null },
});

const storedDelivery = (seller: Row | undefined): StoreDelivery => ({
  ...emptyStore(),
  ...((seller?.metadata?.[KEY] as Partial<StoreDelivery> | undefined) ?? {}),
});

/** The store's map point (AG-55), also when buyers do not see it (AG-178). */
async function storeOrigin(seller: Row | undefined) {
  if (!seller) return null;
  const info = await fullStoreInfo(seller.id, seller.metadata?.agestyles_info);
  return (await loadDeliveryRules()).validPoint(info.location);
}

export async function readStoreDelivery(scope: Scope, sellerId: string) {
  const [seller] = await sellers(scope, [sellerId]);
  if (!seller) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found.");
  return {
    settings: await readDeliverySettings(scope),
    store: storedDelivery(seller),
    has_location: Boolean(await storeOrigin(seller)),
  };
}

export async function writeStoreDelivery(scope: Scope, sellerId: string, body: unknown) {
  const settings = await readDeliverySettings(scope);
  if (!settings.allow_store_prices) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "La administración fija los precios de entrega del marketplace.",
    );
  }
  const store = await validated((rules) => rules.parseStoreDelivery(body, settings.mode));
  const [seller] = await sellers(scope, [sellerId]);
  if (!seller) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found.");
  await updateSellersWorkflow(scope as MedusaContainer).run({
    input: {
      selector: { id: sellerId },
      update: { metadata: { ...(seller.metadata ?? {}), [KEY]: store } },
    },
  });
  return readStoreDelivery(scope, sellerId);
}

/** What the delivery provider needs for a cart: per store location, its mode, amounts and point. */
export async function cartDeliveryContext(scope: Scope, cartId: string): Promise<CartDelivery> {
  const { data: carts } = await graph(scope).graph({
    entity: "cart",
    fields: ["items.offer.seller_id"],
    filters: { id: cartId },
  });
  const cart = carts[0] as { items?: { offer?: { seller_id?: string } | null }[] } | undefined;
  const sellerIds = [
    ...new Set((cart?.items ?? []).flatMap((item) => item.offer?.seller_id ?? [])),
  ];
  const result: CartDelivery = { by_location: {} };
  if (!sellerIds.length) return result;
  const [settings, rows, { data: links }, rules, base, plans] = await Promise.all([
    readDeliverySettings(scope),
    sellers(scope, sellerIds),
    graph(scope).graph({
      entity: "stock_location_seller",
      fields: ["stock_location_id", "seller_id"],
      filters: { seller_id: sellerIds },
    }),
    loadDeliveryRules(),
    baseStore(scope),
    import("@agestyles/domain/plans"),
  ]);
  for (const link of links as { stock_location_id: string; seller_id: string }[]) {
    const seller = rows.find((row) => row.id === link.seller_id);
    // A store whose plan lacks its own delivery prices (AG-82) charges the marketplace's tariff,
    // even if it saved its own before.
    const ownPrices = plans.hasModule(
      plans.accessFromMetadata(base.metadata?.agestyles_plans, seller?.metadata?.agestyles_plan),
      "delivery",
    );
    const own = ownPrices ? storedDelivery(seller) : undefined;
    const chosen = rules.effectiveTariff(settings, own);
    // AG-78: a tariff typed in CUP is converted with the store's rate (its own amounts) or the
    // platform's (the marketplace's). Without a rate there is no price, so no home delivery.
    let tariff = chosen;
    if (chosen.currency === "cup") {
      const view = await readStoreCurrency(scope, link.seller_id);
      const usingOwn = settings.allow_store_prices && own?.use_own;
      const converted = rules.tariffToUsd(
        chosen,
        usingOwn ? (view.effective?.rate ?? null) : view.platform_rate,
      );
      if (!converted) continue;
      tariff = converted;
    }
    result.by_location[link.stock_location_id] = {
      mode: settings.mode,
      tariff,
      origin: await storeOrigin(seller),
    };
  }
  return result;
}

type Option = {
  id: string;
  name: string;
  price_type: "flat" | "calculated";
  provider_id: string;
  data?: Record<string, unknown> | null;
  type?: { code?: string | null } | null;
  prices?: { amount: number; currency_code: string; price_rules?: unknown[] }[];
  service_zone?: { fulfillment_set?: { location?: { id?: string } | null } | null } | null;
};

export const isHomeDelivery = (option: Pick<Option, "name" | "type">) =>
  option.type?.code === "delivery" || option.name === "Entrega a domicilio";

async function deliveryOptions(scope: Scope, sellerId?: string): Promise<Option[]> {
  const { data } = await graph(scope).graph({
    entity: "shipping_option",
    fields: [
      "id",
      "name",
      "price_type",
      "provider_id",
      "data",
      "type.code",
      "prices.amount",
      "prices.currency_code",
      "service_zone.fulfillment_set.location.id",
    ],
  });
  const options = (data as Option[]).filter(isHomeDelivery);
  if (!sellerId) return options;
  const { data: links } = await graph(scope).graph({
    entity: "stock_location_seller",
    fields: ["stock_location_id"],
    filters: { seller_id: sellerId },
  });
  const own = new Set(
    (links as { stock_location_id: string }[]).map((row) => row.stock_location_id),
  );
  return options.filter((option) =>
    own.has(option.service_zone?.fulfillment_set?.location?.id ?? ""),
  );
}

export async function deliveryOptionsStatus(scope: Scope) {
  const options = await deliveryOptions(scope);
  const calculated = options.filter((option) => option.provider_id === DELIVERY_PROVIDER).length;
  return { total: options.length, calculated, fixed: options.length - calculated };
}

/**
 * `apply` makes every home delivery option follow the delivery rules, remembering its fixed
 * price (used while the mode is «fixed»). `restore` returns them to that flat price. Pickup
 * options are never touched. Safe to repeat. `sellerId` limits it to one store.
 */
export async function switchDeliveryOptions(
  scope: Scope,
  action: "apply" | "restore",
  sellerId?: string,
) {
  const options = await deliveryOptions(scope, sellerId);
  const link = scope.resolve(ContainerRegistrationKeys.LINK) as unknown as {
    create(input: unknown): Promise<unknown>;
  };
  const skipped: string[] = [];
  let changed = 0;
  for (const option of options) {
    const ours = option.provider_id === DELIVERY_PROVIDER;
    if (action === "apply" ? ours : !ours) continue;
    const locationId = option.service_zone?.fulfillment_set?.location?.id;
    if (action === "apply") {
      const price =
        option.prices?.find((item) => item.currency_code === "usd") ?? option.prices?.[0];
      if (!locationId || option.price_type !== "flat" || !price) {
        skipped.push(option.id);
        continue;
      }
      try {
        await link.create({
          [Modules.STOCK_LOCATION]: { stock_location_id: locationId },
          [Modules.FULFILLMENT]: { fulfillment_provider_id: DELIVERY_PROVIDER },
        });
      } catch (error) {
        // The location may already have the provider enabled.
        if (!/exist|duplicate|multiple/i.test(String((error as Error).message))) throw error;
      }
      await updateShippingOptionsWorkflow(scope as MedusaContainer).run({
        input: [
          {
            id: option.id,
            price_type: "calculated",
            provider_id: DELIVERY_PROVIDER,
            data: {
              id: "agestyles-delivery",
              fixed_amount: Number(price.amount),
              fixed_currency: price.currency_code,
            },
          },
        ],
      });
    } else {
      const fixed = Number(option.data?.fixed_amount);
      if (!Number.isFinite(fixed)) {
        skipped.push(option.id);
        continue;
      }
      await updateShippingOptionsWorkflow(scope as MedusaContainer).run({
        input: [
          {
            id: option.id,
            price_type: "flat",
            provider_id: MANUAL_PROVIDER,
            data: { id: "manual-fulfillment" },
            prices: [
              { currency_code: String(option.data?.fixed_currency ?? "usd"), amount: fixed },
            ],
          },
        ],
      });
    }
    changed += 1;
  }
  return { changed, skipped, ...(await deliveryOptionsStatus(scope)) };
}

/** A store that opens gets the common tariff without anybody applying it again (AG-254). */
export async function applyCommonTariff(scope: Scope, sellerId: string) {
  if ((await readDeliverySettings(scope)).mode === "fixed") return null;
  return switchDeliveryOptions(scope, "apply", sellerId);
}

export type { DeliveryQuote };
