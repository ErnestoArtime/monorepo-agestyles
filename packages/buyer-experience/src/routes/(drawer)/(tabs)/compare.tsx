import { Icon } from "@agestyles/icons";
import { Image } from "expo-image";
import { mediaVariant } from "@agestyles/api-client/media";
import { Colors } from "../../../constants/theme";
import { useRegion } from "../../../context/region-context";
import { useColorScheme } from "../../../hooks/use-color-scheme";
import { useCurrency } from "../../../hooks/use-currency";
import { formatPrice } from "../../../lib/format-price";
import { buyerHref, sdk } from "../../../config";
import {
  compareStoreProducts,
  type CatalogComparisonResponse,
} from "@agestyles/api-client/catalog-comparison";
import { listStoreOffers } from "@agestyles/api-client/store";
import type { HttpTypes } from "@medusajs/types";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";

const MAX_PRODUCTS = 4;
const ATTRIBUTE_WIDTH = 128;
const PRODUCT_WIDTH = 156;

export default function CompareProductsScreen() {
  const { productId } = useLocalSearchParams<{ productId?: string }>();
  const router = useRouter();
  const { selectedRegion } = useRegion();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const [tableWidth, setTableWidth] = useState(0);
  const [products, setProducts] = useState<HttpTypes.StoreProduct[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>(productId ? [productId] : []);
  const [comparison, setComparison] = useState<CatalogComparisonResponse | null>(null);
  const [prices, setPrices] = useState<
    Record<string, { amount: number; store: string | null } | null>
  >({});
  const money = useCurrency();
  const [query, setQuery] = useState("");
  // AG-124: rows whose values differ are marked; this hides the equal ones.
  const [onlyDifferences, setOnlyDifferences] = useState(false);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [loadingComparison, setLoadingComparison] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (productId)
      setSelectedIds((current) => (current.includes(productId) ? current : [productId]));
  }, [productId]);

  useEffect(() => {
    let active = true;
    if (!selectedRegion) return;
    setLoadingProducts(true);
    sdk.store.product
      .list({
        region_id: selectedRegion.id,
        limit: 100,
        fields: "id,title,handle,thumbnail",
      })
      .then(({ products: fetched }) => {
        if (active) setProducts(fetched);
      })
      .catch(() => {
        if (active) setError("No se pudo cargar el catálogo para elegir productos.");
      })
      .finally(() => {
        if (active) setLoadingProducts(false);
      });
    return () => {
      active = false;
    };
  }, [selectedRegion]);

  const selectedKey = selectedIds.join(",");
  useEffect(() => {
    let active = true;
    const ids = selectedKey ? selectedKey.split(",") : [];
    if (ids.length < 2) {
      setComparison(null);
      setError("");
      setLoadingComparison(false);
      return;
    }
    setLoadingComparison(true);
    setError("");
    compareStoreProducts(sdk.client, ids)
      .then((result) => {
        if (active) setComparison(result);
      })
      .catch(() => {
        if (active) {
          setComparison(null);
          setError(
            "No se pudo comparar la selección. Puede que algún producto ya no esté publicado.",
          );
        }
      })
      .finally(() => {
        if (active) setLoadingComparison(false);
      });
    return () => {
      active = false;
    };
  }, [selectedKey]);

  // Price is the first thing a buyer compares (AG-161); only asked for the chosen products.
  const regionId = selectedRegion?.id;
  useEffect(() => {
    if (!regionId || !selectedKey) return;
    let active = true;
    Promise.all(
      selectedKey.split(",").map(async (productId) => {
        const { offers } = await listStoreOffers(sdk.client, { productId, regionId });
        const cheapest = offers
          .filter((offer) => offer.in_stock !== false && offer.calculated_price)
          .sort(
            (a, b) => a.calculated_price!.calculated_amount - b.calculated_price!.calculated_amount,
          )[0];
        return [
          productId,
          cheapest
            ? {
                amount: cheapest.calculated_price!.calculated_amount,
                store: cheapest.seller?.name ?? null,
              }
            : null,
        ] as const;
      }),
    )
      .then((found) => {
        if (active) setPrices(Object.fromEntries(found));
      })
      .catch(() => {
        // The comparison still works without prices.
      });
    return () => {
      active = false;
    };
  }, [regionId, selectedKey]);
  const currency = selectedRegion?.currency_code;
  const priceText = (id: string) => {
    const price = prices[id];
    if (price === undefined) return null;
    if (!price) return "Sin unidades ahora mismo";
    const lines = (currency ?? "").toLowerCase() === "usd" ? money.lines(price.amount) : null;
    const amount = lines?.primary ?? formatPrice(price.amount, currency);
    return `Desde ${[amount, lines?.secondary, price.store].filter(Boolean).join(" · ")}`;
  };

  const selectedProducts = useMemo(
    () => products.filter((product) => selectedIds.includes(product.id)),
    [products, selectedIds],
  );
  const candidates = useMemo(() => {
    const search = query.trim().toLocaleLowerCase("es");
    return products.filter(
      (product) =>
        !selectedIds.includes(product.id) &&
        (!search || product.title.toLocaleLowerCase("es").includes(search)),
    );
  }, [products, query, selectedIds]);

  function toggleProduct(id: string) {
    setSelectedIds((current) => {
      if (current.includes(id)) return current.filter((value) => value !== id);
      if (current.length >= MAX_PRODUCTS) {
        setError("Puedes comparar hasta 4 productos.");
        return current;
      }
      setError("");
      return [...current, id];
    });
  }

  const count = comparison?.products.length ?? 0;
  const compact = tableWidth > 0 && tableWidth < ATTRIBUTE_WIDTH + PRODUCT_WIDTH * count;
  const cellWidth = compact ? Math.max(130, Math.floor(tableWidth / count)) : PRODUCT_WIDTH;
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={[styles.intro, { color: colors.icon }]}>
        Selecciona de 2 a 4 productos para revisar sus características lado a lado.
      </Text>

      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Buscar un producto para añadir"
        placeholderTextColor={colors.icon}
        accessibilityLabel="Buscar producto para comparar"
        style={[
          styles.search,
          {
            backgroundColor: colors.cardBackground,
            borderColor: colors.border,
            color: colors.text,
          },
        ]}
      />
      {selectedProducts.length ? (
        <View style={styles.selectedList}>
          {selectedProducts.map((product) => (
            <View
              key={product.id}
              style={[
                styles.selectedRow,
                { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
              ]}
            >
              {product.thumbnail ? (
                <Image
                  source={{ uri: mediaVariant(product.thumbnail, 400) }}
                  style={{ width: 38, height: 38, borderRadius: 9 }}
                  contentFit="cover"
                />
              ) : null}
              <View style={styles.selectedCopy}>
                <Text style={[styles.selectedName, { color: colors.text }]} numberOfLines={2}>
                  {product.title}
                </Text>
                {priceText(product.id) ? (
                  <Text style={[styles.selectedPrice, { color: colors.icon }]}>
                    {priceText(product.id)}
                  </Text>
                ) : null}
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Quitar ${product.title} de la comparación`}
                onPress={() => toggleProduct(product.id)}
                style={styles.removeButton}
              >
                <Text style={{ color: colors.tint }}>Quitar</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      ) : null}

      {error ? (
        <Text accessibilityRole="alert" style={[styles.error, { color: colors.error }]}>
          {error}
        </Text>
      ) : null}
      {loadingComparison ? (
        <Text style={{ color: colors.icon }}>Preparando comparación…</Text>
      ) : null}
      {comparison && !loadingComparison ? (
        <View
          style={styles.resultSection}
          onLayout={(e) => setTableWidth(e.nativeEvent.layout.width)}
        >
          {!comparison.comparison.compatibility.compatible ? (
            <Text
              style={[
                styles.notice,
                { color: colors.warning, backgroundColor: colors.cardBackground },
              ]}
            >
              {comparison.comparison.compatibility.reason === "family_missing"
                ? "Algún producto aún no tiene características técnicas registradas."
                : "Los productos pertenecen a fichas técnicas distintas."}
            </Text>
          ) : null}
          {!comparison.comparison.attributes.available &&
          comparison.comparison.compatibility.compatible ? (
            <Text
              style={[
                styles.notice,
                { color: colors.icon, backgroundColor: colors.cardBackground },
              ]}
            >
              No hay características comparables para esta selección.
            </Text>
          ) : (
            <>
              {comparison.comparison.attributes.rows.length > 1 ? (
                <TouchableOpacity
                  onPress={() => setOnlyDifferences((value) => !value)}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: onlyDifferences }}
                  style={[styles.differencesToggle, { borderColor: colors.border }]}
                >
                  <Icon
                    name={onlyDifferences ? "check" : "sliders"}
                    size={16}
                    color={colors.tint}
                  />
                  <Text style={[styles.differencesText, { color: colors.text }]}>
                    Solo diferencias
                  </Text>
                </TouchableOpacity>
              ) : null}
              <ScrollView horizontal showsHorizontalScrollIndicator>
                <View>
                  <View style={styles.tableRow}>
                    {!compact && (
                      <Text
                        style={[
                          styles.attributeCell,
                          styles.headerCell,
                          {
                            color: colors.onTint,
                            backgroundColor: colors.tint,
                            borderColor: colors.tint,
                          },
                        ]}
                      >
                        Característica
                      </Text>
                    )}
                    {comparison.products.map((product) => (
                      <Text
                        key={product.id}
                        style={[
                          styles.productCell,
                          { width: cellWidth },
                          styles.headerCell,
                          {
                            color: colors.onTint,
                            backgroundColor: colors.tint,
                            borderColor: colors.tint,
                          },
                        ]}
                        numberOfLines={2}
                      >
                        {product.name}
                      </Text>
                    ))}
                  </View>
                  {comparison.comparison.attributes.rows
                    .filter((row) => !onlyDifferences || row.differs !== false)
                    .map((row) => (
                      <View
                        key={row.key}
                        style={[
                          styles.tableRow,
                          compact && { flexWrap: "wrap", width: cellWidth * count },
                        ]}
                      >
                        <Text
                          style={[
                            styles.attributeCell,
                            compact && {
                              width: "100%",
                              paddingVertical: 6,
                              backgroundColor: colors.surfaceMuted,
                            },
                            { color: colors.icon, borderColor: colors.border },
                            row.differs && {
                              color: colors.text,
                              borderLeftWidth: 3,
                              borderLeftColor: colors.tint,
                            },
                          ]}
                          accessibilityLabel={
                            row.differs
                              ? `${row.key.replace(/[_-]+/g, " ")}, valores distintos`
                              : undefined
                          }
                        >
                          {row.key.replace(/[_-]+/g, " ")}
                        </Text>
                        {comparison.products.map((product) => {
                          const value = row.values.find(
                            (item) => item.productId === product.id,
                          )?.value;
                          return (
                            <Text
                              key={product.id}
                              style={[
                                styles.productCell,
                                { width: cellWidth },
                                { color: colors.text, borderColor: colors.border },
                                row.differs && styles.differentValue,
                              ]}
                            >
                              {value || "—"}
                            </Text>
                          );
                        })}
                      </View>
                    ))}
                </View>
              </ScrollView>
            </>
          )}
        </View>
      ) : null}

      {selectedIds.length < MAX_PRODUCTS ? (
        <View style={styles.candidateSection}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Añadir producto · {selectedIds.length} de {MAX_PRODUCTS}
          </Text>
          {loadingProducts ? <Text style={{ color: colors.icon }}>Cargando productos…</Text> : null}
          {!loadingProducts && !candidates.length ? (
            <Text style={{ color: colors.icon }}>No hay más productos que coincidan.</Text>
          ) : null}
          {candidates.map((product) => (
            <TouchableOpacity
              key={product.id}
              accessibilityRole="button"
              accessibilityLabel={`Añadir ${product.title} a la comparación`}
              onPress={() => toggleProduct(product.id)}
              style={[styles.candidateRow, { borderColor: colors.border }]}
            >
              <Text style={[styles.candidateName, { color: colors.text }]}>{product.title}</Text>
              <Icon name="plus" color={colors.tint} size={16} />
              <Text style={{ color: colors.tint }}>Añadir</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      <TouchableOpacity
        accessibilityRole="button"
        onPress={() =>
          router.canGoBack()
            ? router.back()
            : router.replace(buyerHref("/(drawer)/(tabs)/(home)") as any)
        }
        style={styles.backButton}
      >
        <Text style={{ color: colors.tint }}>Volver al producto</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  differencesToggle: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 22,
    marginBottom: 10,
  },
  differencesText: { fontSize: 14, fontWeight: "600" },
  differentValue: { fontWeight: "700" },
  content: {
    width: "100%",
    maxWidth: 880,
    alignSelf: "center",
    padding: 16,
    paddingBottom: 48,
    gap: 14,
  },
  intro: { fontSize: 14, lineHeight: 21 },
  search: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 14 },
  selectedList: { gap: 8 },
  selectedRow: {
    minHeight: 52,
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  selectedCopy: { flex: 1, gap: 2, paddingVertical: 6 },
  selectedName: { fontSize: 14, fontWeight: "500" },
  selectedPrice: { fontSize: 13 },
  removeButton: { minWidth: 64, minHeight: 44, alignItems: "center", justifyContent: "center" },
  candidateSection: { gap: 4, marginTop: 8 },
  sectionTitle: { marginBottom: 6, fontSize: 17, fontWeight: "600" },
  candidateRow: {
    minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  candidateName: { flex: 1, fontSize: 14 },
  error: { fontSize: 13, lineHeight: 19 },
  resultSection: { gap: 12, marginTop: 8 },
  notice: { padding: 14, borderRadius: 10, fontSize: 13, lineHeight: 19, overflow: "hidden" },
  tableRow: { flexDirection: "row" },
  attributeCell: {
    width: ATTRIBUTE_WIDTH,
    padding: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    textTransform: "capitalize",
    fontSize: 12,
  },
  productCell: {
    padding: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    fontSize: 13,
    lineHeight: 19,
  },
  headerCell: {
    minHeight: 56,
    justifyContent: "center",
    fontWeight: "600",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backButton: { minHeight: 48, justifyContent: "center", alignSelf: "flex-start", marginTop: 12 },
});
