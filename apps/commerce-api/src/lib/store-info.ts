import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { updateSellersWorkflow } from "@mercurjs/core/workflows";
import type { StoreInfo } from "@agestyles/domain/store-info" with { "resolution-mode": "import" };
import { NO_PLACE } from "./home-delivery-rules";
import { storeFulfillment, type Fulfillment } from "./store-fulfillment";

/**
 * AG-55: a store's public «Información» (pickup/delivery, contacts, address, hours, social
 * networks), kept in the seller's metadata like the home and sections (no migration). The
 * rules live in `@agestyles/domain/store-info`; this file only reads and writes them.
 */
const KEY = "agestyles_info";

/**
 * `@agestyles/domain` is ESM and this app compiles to CommonJS, so the pure rules are loaded
 * with a cached dynamic import instead of a value import (same approach as the PIM routes).
 */
type Rules = {
  parseStoreInfo(body: unknown): StoreInfo;
  readStoreInfo(stored: unknown): StoreInfo;
  hasStoreInfo(info: StoreInfo): boolean;
  StoreInfoError: new (message?: string) => Error;
};
let rules: Promise<Rules> | undefined;
const loadRules = () =>
  (rules ??= import("@agestyles/domain/store-info") as unknown as Promise<Rules>);

type Scope = Pick<MedusaContainer, "resolve">;
type SellerRow = {
  id: string;
  handle?: string | null;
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
    fields: ["id", "handle", "status", "metadata"],
    filters,
  });
  return data[0] ?? null;
}

/**
 * AG-178: Mercur publishes the whole seller metadata at `/store/sellers`, so hiding the place on
 * screen would not hide it. When the store keeps it private, the point, the street and the
 * reference are stored encrypted (AES-256-GCM, key derived from JWT_SECRET) and every public
 * reader finds only the municipality. If the secret is ever rotated, the store marks it again.
 */
type PrivatePlace = {
  location: StoreInfo["location"];
  line: string | null;
  reference: string | null;
};
const placeKey = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is required to keep a store's place private.");
  return Buffer.from(hkdfSync("sha256", secret, "", "agestyles-store-place", 32));
};

function sealPlace(sellerId: string, place: PrivatePlace): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", placeKey(), iv).setAAD(Buffer.from(sellerId));
  const data = Buffer.concat([cipher.update(JSON.stringify(place), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

function openPlace(sellerId: string, sealed: unknown): PrivatePlace | null {
  if (typeof sealed !== "string") return null;
  try {
    const raw = Buffer.from(sealed, "base64");
    const decipher = createDecipheriv("aes-256-gcm", placeKey(), raw.subarray(0, 12))
      .setAAD(Buffer.from(sellerId))
      .setAuthTag(raw.subarray(12, 28));
    const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
    return JSON.parse(text.toString("utf8")) as PrivatePlace;
  } catch {
    return null;
  }
}

/** The stored information with its private place, for the store's team and the delivery price. */
export async function fullStoreInfo(sellerId: string, stored: unknown): Promise<StoreInfo> {
  const info = (await loadRules()).readStoreInfo(stored);
  if (info.location_public) return info;
  const place = openPlace(sellerId, (stored as { private_place?: unknown }).private_place);
  return place
    ? {
        ...info,
        location: place.location,
        address: { ...info.address, line: place.line, reference: place.reference },
      }
    : info;
}

/** What is written in the (public) metadata. */
export function storedStoreInfo(sellerId: string, info: StoreInfo) {
  if (info.location_public) return info;
  const { location, address } = info;
  return {
    ...info,
    location: null,
    address: { ...address, line: null, reference: null },
    private_place: sealPlace(sellerId, {
      location,
      line: address.line,
      reference: address.reference,
    }),
  };
}

/**
 * `metadata.whatsapp_phone` already feeds the WhatsApp links of orders (public through
 * `/store/sellers`). The information's WhatsApp is the same number: it is kept in sync on write,
 * and an existing one pre-fills the editor and the public page.
 */
const LEGACY_WHATSAPP = "whatsapp_phone";
function withLegacyWhatsapp(info: StoreInfo, metadata: Record<string, unknown> | null | undefined) {
  const legacy = metadata?.[LEGACY_WHATSAPP];
  return !info.whatsapp && typeof legacy === "string" && legacy.trim()
    ? { ...info, whatsapp: legacy.trim() }
    : info;
}

/** The WhatsApp of a store read from its metadata, for a list of them (AG-304). */
export function publicWhatsapp(metadata: Record<string, unknown> | null | undefined) {
  const info = metadata?.[KEY] as { whatsapp?: unknown } | null | undefined;
  for (const said of [info?.whatsapp, metadata?.[LEGACY_WHATSAPP]])
    if (typeof said === "string" && said.trim()) return said.trim();
  return null;
}

/** Pickup and delivery as the checkout offers them, whatever the information said (AG-257). */
const asOffered = (info: StoreInfo, offered: Fulfillment | null): StoreInfo =>
  offered ? { ...info, fulfillment: { ...info.fulfillment, ...offered } } : info;

/** Whether the buyer will know where to pick the order up, or that the store tells it itself. */
export const hasPickupPlace = ({
  location_public,
  address,
}: Pick<StoreInfo, "location_public" | "address">) =>
  location_public === false || Boolean(address.area && address.reference);

export const isSellerId = (value: unknown): value is string =>
  typeof value === "string" && /^sel_[A-Za-z0-9]+$/.test(value);

const NO_CONTACT = "Añade un WhatsApp o un teléfono en «Información de la tienda»";
/** What a buyer can use to agree the payment; the email alone is not enough (AG-213). */
export const hasSalesContact = (info: Pick<StoreInfo, "whatsapp" | "phones">) =>
  Boolean(info.whatsapp || info.phones.length);

/** Before a product is offered for the first time. What is already on sale is not touched. */
export async function requireSalesContact(scope: Scope, sellerId: string) {
  if (!hasSalesContact(await readSellerInfo(scope, sellerId)))
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${NO_CONTACT} para poder vender: el comprador lo necesita para acordar el pago.`,
    );
}

/** New editors choose a mode explicitly. Older stores can still edit unrelated information. */
export function validatePickupMode(info: StoreInfo, mode: unknown) {
  if (mode === undefined) return;
  const invalid = (message: string) => {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
  };
  if (mode !== "exact" && mode !== "approximate" && mode !== "whatsapp")
    invalid("Elige cómo mostrar la ubicación.");
  if (
    info.location_public !== (mode === "exact") ||
    Boolean(info.pickup_reference) !== (mode === "approximate")
  )
    invalid("Revisa la modalidad y la referencia pública.");
  if (!info.fulfillment.pickup) return;
  if (!info.address.area) invalid("Indica el municipio o barrio.");
  if (mode === "exact" && !(info.address.line && info.location && info.address.reference))
    invalid("Escribe la calle, el número y una referencia y marca el punto en el mapa.");
  if (mode === "whatsapp" && !info.whatsapp)
    invalid("Añade el WhatsApp de la tienda para coordinar la recogida.");
}

/** Turns the domain's validation error into a 400 with its Spanish message. */
export async function parseInfoBody(body: unknown): Promise<StoreInfo> {
  const { parseStoreInfo, StoreInfoError } = await loadRules();
  try {
    return parseStoreInfo(body);
  } catch (error) {
    if (error instanceof StoreInfoError)
      throw new MedusaError(MedusaError.Types.INVALID_DATA, error.message);
    throw error;
  }
}

export async function readSellerInfo(scope: Scope, sellerId: string): Promise<StoreInfo> {
  const [seller, offered] = await Promise.all([
    findSeller(scope, { id: sellerId }),
    storeFulfillment(scope, sellerId),
  ]);
  if (!seller) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found.");
  const info = await fullStoreInfo(sellerId, seller.metadata?.[KEY]);
  return asOffered(withLegacyWhatsapp(info, seller.metadata), offered);
}

async function sells(scope: Scope, sellerId: string) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as {
    graph(input: Record<string, unknown>): Promise<{ data: unknown[] }>;
  };
  const { data } = await query.graph({
    entity: "offer",
    fields: ["id"],
    filters: { seller_id: sellerId },
    pagination: { take: 1 },
  });
  return data.length > 0;
}

/**
 * What an editor of the information sends, without what is not decided there (AG-257): pickup and
 * delivery belong to «Entrega y recogida». Apps from before still send their switches.
 */
export async function writeEditedInfo(
  scope: Scope,
  sellerId: string,
  body: unknown,
): Promise<StoreInfo> {
  const parsed = await parseInfoBody(body);
  const current = await readSellerInfo(scope, sellerId);
  const sent = body as { fulfillment?: unknown; location_public?: unknown; pickup_mode?: unknown };
  const info = {
    ...parsed,
    pickup_reference:
      sent.pickup_mode === undefined &&
      !(sent.location_public === undefined ? current.location_public : parsed.location_public)
        ? current.pickup_reference
        : parsed.pickup_reference,
    // Apps from before AG-178 do not send the choice: saving from one must not publish the place.
    location_public:
      sent.location_public === undefined ? current.location_public : parsed.location_public,
    fulfillment: {
      ...current.fulfillment,
      ...(sent.fulfillment ? { delivery_note: parsed.fulfillment.delivery_note } : {}),
    },
  };
  // Editing hours or a contact must not force a legacy shop to complete its pickup details.
  const changedPlace =
    current.location_public !== info.location_public ||
    (current.pickup_reference ?? null) !== (info.pickup_reference ?? null) ||
    current.address.area !== info.address.area ||
    current.address.line !== info.address.line ||
    current.address.reference !== info.address.reference ||
    current.location?.lat !== info.location?.lat ||
    current.location?.lng !== info.location?.lng;
  if (changedPlace || (current.whatsapp && !info.whatsapp && sent.pickup_mode === "whatsapp"))
    validatePickupMode(info, sent.pickup_mode);
  // A store that already had no place is not stopped from changing its phone.
  if (info.fulfillment.pickup && hasPickupPlace(current) && !hasPickupPlace(info))
    throw new MedusaError(MedusaError.Types.INVALID_DATA, NO_PLACE);
  return writeSellerInfo(scope, sellerId, info);
}

export async function writeSellerInfo(
  scope: Scope,
  sellerId: string,
  info: StoreInfo,
): Promise<StoreInfo> {
  const seller = await findSeller(scope, { id: sellerId });
  if (!seller) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found.");
  const stored = seller.metadata?.[KEY];
  if (
    !hasSalesContact(info) &&
    hasSalesContact(withLegacyWhatsapp(await fullStoreInfo(sellerId, stored), seller.metadata)) &&
    (await sells(scope, sellerId))
  )
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Deja al menos un WhatsApp o un teléfono: tu tienda tiene productos a la venta.",
    );
  const metadata: Record<string, unknown> = {
    ...(seller.metadata ?? {}),
    [KEY]: storedStoreInfo(sellerId, info),
  };
  if (info.whatsapp) metadata[LEGACY_WHATSAPP] = info.whatsapp;
  else delete metadata[LEGACY_WHATSAPP];
  await updateSellersWorkflow(scope as MedusaContainer).run({
    input: { selector: { id: sellerId }, update: { metadata } },
  });
  return info;
}

/**
 * What buyers may see: only for an open store and only when something was published, so a
 * suspended or pending store shows nothing. By seller id (Tienda) or handle (Catálogo).
 */
export async function readPublicInfo(
  scope: Scope,
  by: { sellerId?: string; handle?: string },
): Promise<{ seller_id: string; info: StoreInfo } | null> {
  const seller = await findSeller(
    scope,
    by.sellerId ? { id: by.sellerId } : { handle: by.handle ?? "" },
  );
  if (!seller || seller.status !== "open") return null;
  const { readStoreInfo, hasStoreInfo } = await loadRules();
  const info = asOffered(
    withLegacyWhatsapp(readStoreInfo(seller.metadata?.[KEY]), seller.metadata),
    await storeFulfillment(scope, seller.id),
  );
  // Project only the explicitly public landmark, even if a legacy record still has a street.
  if (!info.location_public) {
    info.location = null;
    info.address = { ...info.address, line: null, reference: info.pickup_reference ?? null };
  }
  return hasStoreInfo(info) ? { seller_id: seller.id, info } : null;
}
