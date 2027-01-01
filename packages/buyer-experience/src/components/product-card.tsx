import { mediaVariant } from "@agestyles/api-client/media";
import { saleIsLive, saleNote } from "@agestyles/api-client/offer-discounts";
import { ratingLabel, ratingNumber, type Rating } from "@agestyles/api-client/reviews";
import { useCart } from "../context/cart-context";
import { useFavorites } from "../context/favorites-context";
import { useRegion } from "../context/region-context";
import { useCurrency } from "../hooks/use-currency";
import { ShareButton } from "./share-button";
import { ProductCardGallery } from "./product-card-gallery";
import { formatPrice } from "../lib/format-price";
import { Icon } from "@agestyles/icons";
import {
  PopWhen,
  PressScale,
  ProductTile,
  Reveal,
  StatusBadge,
  useUiTheme,
} from "@agestyles/ui-native";
import type { HttpTypes } from "@medusajs/types";
import { useRouter, type Href } from "expo-router";
import React from "react";
import { Platform, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { cardQuantity } from "../lib/card-quantity";
import { cardVariantSummary } from "../lib/card-variant-labels";
import { trackOnce } from "../lib/product-events";
import { buyerHref, buyerPath } from "../config";

const CARD_RADIUS = 16;

interface ProductCardProps {
  product: HttpTypes.StoreProduct;
  /** Opens the product in the catalog's bottom sheet; without it, opens the product page. */
  onOpen?: (product: HttpTypes.StoreProduct) => void;
  /** Columns of the grid this tile sits in (2 on phones, more on wide screens). */
  columns?: number;
  /** Offer to add straight to the cart (single variant, single available offer). */
  directOfferId?: string;
  hideStore?: boolean;
  /** Position in the list: neighbours come in one after another. */
  index?: number;
}

/** Grid tile (reference POS style) with favourite toggle and confirmed available variants. */
export const ProductCard = React.memo(function ProductCard({
  product,
  onOpen,
  columns = 2,
  directOfferId,
  hideStore,
  index = 0,
}: ProductCardProps) {
  const { cart, addToCart, updateItemQuantity, removeItem, loading } = useCart();
  const web = Platform.OS === "web";
  const contentPadding = web ? 9 : 7;
  const { quantity, lineId } = cardQuantity(
    web ? cart?.items : undefined,
    product.id,
    directOfferId,
  );
  const [adding, setAdding] = React.useState<"idle" | "busy" | "done" | "error">("idle");
  const router = useRouter();
  const { color, scheme } = useUiTheme();
  const { width, fontScale } = useWindowDimensions();
  const compact = width / columns < 176 * fontScale;
  const addInk =
    adding === "done" ? color.success : adding === "error" ? color.error : color.onAction;
  const { selectedRegion } = useRegion();
  const money = useCurrency();
  const { isFavorite, toggleFavorite, ready } = useFavorites();
  const favorite = isFavorite(product.id);
  const soldOut = product.metadata?.sold_out === true;
  const rating = product.metadata?.rating as Rating | undefined;

  // Cards are small: the 400 px variant is enough even on dense screens (AG-36).
  const imageUrls = [
    ...new Set(
      [product.thumbnail, ...(product.images ?? []).map((image) => image.url)]
        .map((url) => mediaVariant(url?.trim(), 400))
        .filter((url): url is string => Boolean(url)),
    ),
  ].slice(0, 12);
  const charged = product.variants?.[0]?.calculated_price?.calculated_amount ?? undefined;
  // A list kept on screen (or read from a copy) past the end of a sale goes back to the normal price.
  const listed = product.metadata?.sale as
    { before: number; ends_at: string; hide_end?: true } | undefined;
  const sale = listed && saleIsLive({ starts_at: null, ends_at: listed.ends_at }) ? listed : null;
  const amount = listed && !sale ? listed.before : charged;
  const currency = selectedRegion?.currency_code;
  // The price shown is one store's offer, with that store's rate or fixed CUP price, as its page.
  const priced = product.metadata?.price_offer as { id: string; seller_id: string } | undefined;
  const inUsd = (currency ?? "").toLowerCase() === "usd";
  const lines = inUsd ? money.lines(amount, priced?.seller_id, priced?.id, !!sale) : null;
  const before = sale
    ? ((inUsd ? money.lines(sale.before, priced?.seller_id, priced?.id)?.primary : null) ??
      formatPrice(sale.before, currency))
    : null;
  const byWhatsapp = product.metadata?.catalog_only === true;
  const closed = product.metadata?.store_closed === true;
  async function addDirect(offerId: string) {
    setAdding("busy");
    try {
      await addToCart(offerId, 1);
      setAdding(web ? "idle" : "done");
    } catch {
      setAdding("error");
    } finally {
      setTimeout(() => setAdding((state) => (state === "busy" ? state : "idle")), 2000);
    }
  }
  const countClick = () => {
    // The store whose price the card shows; the favourites do not say which one it is.
    if (priced?.seller_id)
      trackOnce({ product_id: product.id, seller_id: priced.seller_id, type: "product_click" });
  };
  const openPage = () => {
    countClick();
    router.push({
      pathname: buyerPath(`/(drawer)/(tabs)/(home)/product/${product.id}`),
      params: { title: product.title },
    } as unknown as Href);
  };
  const open = () => {
    if (!onOpen) return openPage();
    countClick();
    onOpen(product);
  };

  const busy = loading || adding === "busy";
  const step = (delta: -1 | 1) => {
    const label =
      delta === 1
        ? "Aumentar cantidad"
        : quantity === 1
          ? "Quitar del carrito"
          : "Reducir cantidad";
    return (
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${product.title}`}
        disabled={busy}
        onPress={() => {
          if (!lineId || busy) return;
          const next = quantity + delta;
          const change = next ? updateItemQuantity(lineId, next) : removeItem(lineId);
          void change.catch(() => undefined); // CartProvider reports errors and keeps the last confirmed quantity.
        }}
        style={({ pressed }: { pressed: boolean }) => [
          styles.step,
          pressed && { backgroundColor: color.selectedSurface },
        ]}
      >
        <Icon name={delta === 1 ? "plus" : "minus"} size={17} color={color.action} />
      </PressScale>
    );
  };

  return (
    <Reveal
      id={product.id}
      index={index % (columns * 3)}
      style={[styles.cell, { maxWidth: `${100 / columns}%` }]}
    >
      <View
        style={[
          styles.panel,
          web && styles.webPanel,
          {
            backgroundColor: color.surface,
            borderColor: web && scheme === "light" ? "#CCD8E4" : color.border,
          },
        ]}
      >
        <ProductTile
          title={product.title ?? "Producto"}
          price={
            amount === undefined
              ? "Consultar precio"
              : (product.metadata?.price_from ? "desde " : "") +
                (lines?.primary ?? formatPrice(amount, currency))
          }
          previousPrice={before === lines?.primary ? null : before}
          priceNote={
            sale && amount !== undefined
              ? saleNote(sale.before, amount, sale.hide_end ? null : sale.ends_at)
              : null
          }
          secondaryPrice={
            soldOut ? null : cardVariantSummary(product.metadata?.available_variant_labels)
          }
          store={
            !hideStore && typeof product.metadata?.store_label === "string"
              ? product.metadata.store_label
              : null
          }
          rating={
            rating
              ? {
                  text: `${ratingNumber(rating.average)} (${rating.count})`,
                  label: ratingLabel(rating),
                }
              : null
          }
          imageUrl={imageUrls[0]}
          badge={soldOut ? <StatusBadge label="Agotado" tone="error" /> : undefined}
          media={
            imageUrls.length > 1 ? (
              <ProductCardGallery
                key={JSON.stringify(imageUrls)}
                title={product.title ?? "Producto"}
                images={imageUrls}
                onOpen={open}
              />
            ) : undefined
          }
          edgeToEdge={{
            cornerRadius: CARD_RADIUS - (web ? 1 : StyleSheet.hairlineWidth),
            contentPadding,
          }}
          onPress={open}
          onTitlePress={openPage}
          accessory={
            <PressScale
              scaleTo={0.88}
              accessibilityRole="button"
              accessibilityLabel={
                favorite
                  ? `Quitar ${product.title} de favoritos`
                  : `Guardar ${product.title} en favoritos`
              }
              accessibilityState={{ selected: favorite }}
              disabled={!ready}
              onPress={() => void toggleFavorite(product.id).catch(() => undefined)}
              hitSlop={4}
              style={[
                styles.favorite,
                { backgroundColor: color.surface, borderColor: color.border },
              ]}
            >
              {/* A saved favourite is a filled red heart, as in the legacy catalog. */}
              <PopWhen active={favorite}>
                <Icon
                  name="heart"
                  size={18}
                  color={favorite ? color.error : color.muted}
                  fill={favorite ? color.error : "none"}
                />
              </PopWhen>
            </PressScale>
          }
        />
        <View
          style={[
            styles.actions,
            { paddingHorizontal: contentPadding, paddingBottom: contentPadding },
          ]}
        >
          {quantity > 0 ? (
            lineId ? (
              <View
                style={[
                  styles.counter,
                  {
                    backgroundColor: color.selectedSurface,
                    borderColor: color.action,
                    opacity: busy ? 0.68 : 1,
                  },
                ]}
              >
                {step(-1)}
                <Text
                  accessibilityLiveRegion="polite"
                  style={[styles.count, { color: color.action }]}
                >
                  {quantity}
                </Text>
                {step(1)}
              </View>
            ) : (
              <PressScale
                accessibilityRole="button"
                accessibilityLabel={`Editar ${quantity} unidades de ${product.title} en el carrito`}
                onPress={() => router.push(buyerHref("/carrito"))}
                style={[
                  styles.add,
                  { backgroundColor: color.selectedSurface, borderColor: color.action },
                ]}
              >
                <Text style={[styles.addText, { color: color.action }]}>{quantity} en carrito</Text>
              </PressScale>
            )
          ) : (
            <PressScale
              scaleTo={0.95}
              onPress={directOfferId ? () => void addDirect(directOfferId) : open}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={
                soldOut
                  ? `Avísame cuando vuelva ${product.title ?? "el producto"}`
                  : closed
                    ? `Ver ${product.title ?? "producto"}, tienda cerrada por ahora`
                    : byWhatsapp
                      ? `Ver ${product.title ?? "producto"} y pedir por WhatsApp`
                      : `Agregar ${product.title ?? "producto"} al carrito`
              }
              style={({ pressed }: { pressed: boolean }) => [
                styles.add,
                {
                  borderColor: adding === "error" ? color.error : "transparent",
                  backgroundColor:
                    adding === "done"
                      ? color.successSoft
                      : adding === "error"
                        ? color.errorSoft
                        : pressed
                          ? color.actionHover
                          : color.action,
                },
              ]}
            >
              {compact ? null : (
                <PopWhen active={adding === "done"}>
                  <Icon
                    name={adding === "done" ? "check" : soldOut ? "bell" : "shoppingBag"}
                    size={16}
                    color={addInk}
                  />
                </PopWhen>
              )}
              <Text style={[styles.addText, { color: addInk }]}>
                {adding === "busy"
                  ? "Agregando…"
                  : adding === "done"
                    ? "Agregado"
                    : adding === "error"
                      ? "No se pudo"
                      : soldOut
                        ? "Avísame"
                        : closed
                          ? "Ver"
                          : byWhatsapp
                            ? "Pedir"
                            : "Agregar"}
              </Text>
            </PressScale>
          )}
          {/* Next to «Agregar», not on the photo, so the image keeps all its detail. */}
          <ShareButton
            product={product}
            price={amount === undefined ? undefined : formatPrice(amount, currency)}
            variant="button"
          />
        </View>
      </View>
    </Reveal>
  );
});

const styles = StyleSheet.create({
  cell: { flex: 1, padding: 6 },
  panel: { flex: 1, borderRadius: CARD_RADIUS, borderWidth: StyleSheet.hairlineWidth },
  webPanel: { borderWidth: 1, boxShadow: "0 3px 9px rgba(20,46,74,0.08)" },
  counter: {
    flex: 1,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 10,
    borderWidth: 1,
    overflow: "hidden",
  },
  step: { flex: 1, minHeight: 42, alignItems: "center", justifyContent: "center" },
  count: {
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
    fontVariant: ["tabular-nums"],
    paddingHorizontal: 2,
  },
  actions: { flexDirection: "row", gap: 5, marginTop: 9 },
  add: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  addText: { flexShrink: 1, textAlign: "center", fontSize: 13, fontWeight: "600" },
  favorite: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
});
