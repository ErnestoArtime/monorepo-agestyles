import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { mediaBaseUrl, readOwnMedia } from "../../../../../../lib/ai-studio";
import { pricePhoto } from "../../../../../../lib/price-photo";
import { readStoreCurrency } from "../../../../../../lib/store-currency";
import { matchesVariant, publicOffers } from "../../../../../../lib/storefront-catalog";

type Request = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: Record<string, string | undefined>;
  permissions_enforced?: boolean;
};

const MAX_BYTES = 8 * 1024 * 1024;

/** In memory, like the other limits of the API: each photo costs a moment of processor. */
const WINDOW_MS = 10 * 60_000;
const MAX_PER_WINDOW = 150;
const used = new Map<string, { count: number; until: number }>();
function limited(sellerId: string) {
  const now = Date.now();
  const current = used.get(sellerId);
  if (!current || current.until <= now) {
    used.set(sellerId, { count: 1, until: now + WINDOW_MS });
    return false;
  }
  return ++current.count > MAX_PER_WINDOW;
}

/**
 * The photo's bytes. Products from the old catalog keep theirs in Supabase; any other address is
 * refused, so a store cannot make the server open a page of its choosing.
 */
async function readPhoto(req: Request, url: string): Promise<Buffer | null> {
  const own = await readOwnMedia(req, url).catch(() => null);
  if (own) return own.bytes;
  const base = mediaBaseUrl();
  const address = URL.canParse(url) ? new URL(url) : null;
  if (
    address?.protocol !== "https:" ||
    !(
      (base && url.startsWith(`${base}/`)) ||
      (/^[a-z0-9]{20}\.supabase\.co$/.test(address.hostname) &&
        address.pathname.startsWith("/storage/v1/object/public/"))
    )
  )
    return null;
  const response = await fetch(address, {
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!response?.ok || Number(response.headers.get("content-length") ?? 0) > MAX_BYTES) return null;
  const bytes = Buffer.from(await response.arrayBuffer());
  return bytes.length <= MAX_BYTES ? bytes : null;
}

/** «Foto con precio» (AG-227): a JPEG with the store's current price. Nothing is stored. */
export async function GET(req: Request, res: MedusaResponse) {
  const sellerId = req.seller_context?.seller_id;
  if (!sellerId || !req.auth_context?.actor_id)
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  if (
    req.permissions_enforced !== true ||
    !["view", "edit", "manage"].includes(req.permissions?.products ?? "")
  )
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite ver los productos.");
  const key = req.headers["x-publishable-api-key"];
  if (typeof key !== "string")
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Falta la clave de la aplicación.");

  const { photoPrices, readPhotoSettings } = await import("@agestyles/domain/product-selection");
  const settings = readPhotoSettings(req.query);
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const [{ data: products }, { data: sellers }] = await Promise.all([
    query.graph({
      entity: "product",
      fields: ["title", "thumbnail", "status", "images.url", "variants.id", "variants.title"],
      filters: { id: req.params.id },
    }),
    query.graph({ entity: "seller", fields: ["name"], filters: { id: sellerId } }),
  ]);
  const product = products[0];
  const option = typeof req.query.option === "string" ? req.query.option.trim() : "";
  const rows: ({ id: string; title?: string | null } | null)[] = product?.variants ?? [];
  const variants = option
    ? new Set(rows.flatMap((v) => (v && matchesVariant(v.title, option) ? [v.id] : [])))
    : undefined;
  const offers = await publicOffers(key, sellerId, req.params.id, variants);
  // Another store's product and one that does not exist look the same.
  if (!product || product.status !== "published" || !offers.length)
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Ese producto no está publicado con precio en tu tienda.",
    );
  if (limited(sellerId)) {
    res.setHeader("retry-after", "600");
    res.status(429).json({ message: "Has preparado muchas fotos seguidas. Espera unos minutos." });
    return;
  }
  const url = product.thumbnail || product.images?.[0]?.url;
  const photo = url ? await readPhoto(req, url) : null;
  if (!photo)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "No se pudo leer la foto de este producto. Súbela otra vez desde su ficha.",
    );
  const currency = await readStoreCurrency(req.scope, sellerId);
  const image = await pricePhoto({
    photo,
    name: settings.name ? product.title : undefined,
    prices: photoPrices(
      offers,
      {
        rate: currency.effective?.rate ?? null,
        rounding: currency.settings.rounding,
        cup_prices: currency.settings.cup_prices,
      },
      settings.currency,
    ),
    store: String(sellers[0]?.name ?? ""),
    position: settings.position,
  });
  res.setHeader("content-type", "image/jpeg");
  res.setHeader("cache-control", "private, no-store");
  res.send(image);
}
