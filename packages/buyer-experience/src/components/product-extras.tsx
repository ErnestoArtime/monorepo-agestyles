import { Icon } from "@agestyles/icons";
import { Button, useUiTheme } from "@agestyles/ui-native";
import { useRouter, type Href } from "expo-router";
import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { buyerPath } from "../config";
import { useRegion } from "../context/region-context";
import { useResponsive } from "../hooks/use-responsive";
import { cardAsProduct, fetchCatalog, type CatalogCard } from "../lib/storefront";
import { FeaturedRow } from "./featured-row";
import { ProductCard } from "./product-card";

/** Opens a store's page in the catalog (its cover, banners and products). */
export function useOpenStore() {
  const router = useRouter();
  return (seller: { id: string; name: string }, back: "producto" | "lista") =>
    router.push({
      pathname: buyerPath("/(drawer)/(tabs)/(home)"),
      params: { filtro: "tienda", tienda: seller.id, nombre: seller.name, volver: back },
    } as unknown as Href);
}

/** «Ver la tienda» link used in the product page, the quick view and the sections below. */
export function StoreLink({
  seller,
  label,
  onBeforeOpen,
  inline = false,
  fromQuickView = false,
}: {
  seller: { id: string; name: string };
  label?: string;
  onBeforeOpen?: () => void;
  /** Inside a row («Vendido por … Seguir»): centred with its neighbours instead of on top. */
  inline?: boolean;
  /** The quick view closes, so «volver» leads to the list under it, not to a product page. */
  fromQuickView?: boolean;
}) {
  const { color } = useUiTheme();
  const openStore = useOpenStore();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Ver la tienda ${seller.name}`}
      onPress={() => {
        onBeforeOpen?.();
        openStore(seller, fromQuickView ? "lista" : "producto");
      }}
      hitSlop={{ top: 14, bottom: 14, left: 6, right: 6 }}
      style={[styles.link, inline && styles.linkInline]}
    >
      <Icon name="store" size={16} color={color.action} />
      <Text numberOfLines={2} style={[styles.linkText, { color: color.action }]}>
        {label ?? seller.name}
      </Text>
      <Icon name="arrowRight" size={14} color={color.action} />
    </Pressable>
  );
}

/**
 * Below a product page: matching garments first, then more from the same store (a swipeable row) and related products
 * from the same categories (a grid). Both come from the server catalog, so only what can be
 * bought now appears.
 */
export function ProductExtras({
  onPreview,
  productId,
  categoryIds,
  seller,
}: {
  onPreview: (id: string) => void;
  productId: string;
  categoryIds: string[];
  seller: { id: string; name: string } | null;
}) {
  const { selectedRegion } = useRegion();
  const { isWideWeb, columns } = useResponsive();
  const [storeResults, setStoreResults] = useState<{
    key: string;
    outfit: CatalogCard[];
    more: CatalogCard[];
  }>();
  const [relatedResult, setRelated] = useState<{ key: string; cards: CatalogCard[] }>();
  const regionId = selectedRegion?.id;
  const sellerId = seller?.id;
  const categoriesKey = categoryIds.join(",");

  const relatedKey = JSON.stringify([productId, regionId, sellerId, categoriesKey]);
  const related = relatedResult?.key === relatedKey ? relatedResult.cards : [];
  const storeKey = JSON.stringify([productId, regionId, sellerId]);
  const outfit = storeResults?.key === storeKey ? storeResults.outfit : [];
  const sameStore = storeResults?.key === storeKey ? storeResults.more : [];
  useEffect(() => {
    if (!regionId || !sellerId) return;
    let active = true;
    fetchCatalog({ regionId, sellerId, outfitFor: productId, sort: "featured", limit: 25 })
      .then((page) => {
        if (!active) return;
        const outfit = (page.outfit ?? []).filter(
          (card) => !card.sold_out && card.id !== productId,
        );
        const seen = new Set([productId, ...outfit.map((card) => card.id)]);
        setStoreResults({
          key: storeKey,
          outfit,
          more: page.products.filter((card) => !seen.has(card.id) && !card.sold_out).slice(0, 12),
        });
      })
      .catch(() => {
        if (active) setStoreResults(undefined);
      });
    return () => {
      active = false;
    };
  }, [regionId, sellerId, productId, storeKey]);

  useEffect(() => {
    if (!regionId || !categoriesKey) {
      return;
    }
    let active = true;
    fetchCatalog({ regionId, categoryIds: categoriesKey.split(","), sort: "featured", limit: 25 })
      .then((page) => {
        if (active)
          setRelated({
            key: relatedKey,
            cards: page.products
              .filter((card) => card.id !== productId && !card.sold_out)
              .slice(0, 24),
          });
      })
      .catch(() => active && setRelated(undefined));
    return () => {
      active = false;
    };
  }, [categoriesKey, relatedKey, productId, regionId]);

  // Related products do not repeat what the store row already shows.
  const shown = new Set([...outfit, ...sameStore].map((card) => card.id));
  const relatedOnly = related.filter((card) => !shown.has(card.id));
  if (!outfit.length && !sameStore.length && !relatedOnly.length) return null;
  return (
    <View style={styles.extras}>
      {outfit.length ? (
        <FeaturedRow
          onOpen={(item) => onPreview(item.id)}
          title="Completa el conjunto"
          hideStore
          cards={outfit}
          tileWidth={isWideWeb ? 230 : 168}
        />
      ) : null}
      {seller && sameStore.length ? (
        <FeaturedRow
          onOpen={(item) => onPreview(item.id)}
          title="Más de esta tienda"
          hideStore
          cards={sameStore}
          tileWidth={isWideWeb ? 230 : 168}
          action={<StoreLink seller={seller} label="Ver tienda" />}
        />
      ) : null}
      {relatedOnly.length ? (
        <View style={styles.related}>
          <RelatedTitle />
          <View style={styles.grid}>
            {relatedOnly.slice(0, Math.max(columns * 2, 4)).map((card) => (
              // A fixed width per column: the card itself grows to fill it.
              <View key={card.id} style={{ width: `${100 / columns}%` }}>
                <ProductCard
                  onOpen={(item) => onPreview(item.id)}
                  product={cardAsProduct(card)}
                  columns={1}
                  directOfferId={card.direct_offer_id ?? undefined}
                />
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** The page of a product that is no longer sold: what to do next, and something else to look at. */
export function GoneProduct({ onPreview }: { onPreview: (id: string) => void }) {
  const { color } = useUiTheme();
  const { isWideWeb } = useResponsive();
  const router = useRouter();
  const { selectedRegion } = useRegion();
  const regionId = selectedRegion?.id;
  const [cards, setCards] = useState<CatalogCard[]>([]);
  useEffect(() => {
    if (!regionId) return;
    let active = true;
    fetchCatalog({ regionId, sort: "featured", limit: 12 })
      .then((page) => active && setCards(page.products.filter((card) => !card.sold_out)))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [regionId]);
  return (
    <View>
      <View style={styles.gone}>
        <Text accessibilityRole="header" style={[styles.goneTitle, { color: color.text }]}>
          Este producto ya no está disponible
        </Text>
        <Button
          title="Ver todos los productos"
          onPress={() =>
            router.push({
              pathname: buyerPath("/(drawer)/(tabs)/(home)"),
              params: { filtro: "todos" },
            } as unknown as Href)
          }
        />
      </View>
      <View style={styles.goneRow}>
        <FeaturedRow
          onOpen={(item) => onPreview(item.id)}
          title="Quizá te interese"
          cards={cards}
          tileWidth={isWideWeb ? 230 : 168}
        />
      </View>
    </View>
  );
}

function RelatedTitle() {
  const { color } = useUiTheme();
  return (
    <Text accessibilityRole="header" style={[styles.title, { color: color.text }]}>
      Artículos relacionados
    </Text>
  );
}

const styles = StyleSheet.create({
  link: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" },
  linkInline: { alignSelf: "stretch" },
  linkText: { flexShrink: 1, fontSize: 14, fontWeight: "600" },
  gone: { alignItems: "center", gap: 16, paddingVertical: 32 },
  goneTitle: { fontSize: 20, fontWeight: "700", textAlign: "center" },
  goneRow: { marginHorizontal: -16 },
  extras: { marginTop: 12, paddingBottom: 12 },
  related: { marginTop: 26, gap: 6 },
  title: { fontSize: 21, fontWeight: "600", letterSpacing: -0.35, marginHorizontal: 16 },
  grid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 10 },
});
