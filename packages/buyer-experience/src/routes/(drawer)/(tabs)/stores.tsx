import { mediaVariant } from "@agestyles/api-client/media";
import {
  distanceLabel,
  listStoreDirectory,
  municipalityCounts,
  searchDirectory,
  type DirectoryEntry,
  type DirectoryStore,
} from "@agestyles/api-client/store-directory";
import type { HavanaMunicipality } from "@agestyles/api-client/havana";
import { isNetworkError } from "@agestyles/api-client/network";
import { Icon } from "@agestyles/icons";
import { currentPosition, PressScale, Reveal, useToast, type MapPoint } from "@agestyles/ui-native";
import { Colors } from "../../../constants/theme";
import { useColorScheme } from "../../../hooks/use-color-scheme";
import { sdk, buyerPath } from "../../../config";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { CONTENT_MAX, useResponsive } from "../../../hooks/use-responsive";
import { OfflineCopyNotice } from "../../../components/offline-copy-notice";
import { loadReadCopy, saveReadCopy } from "../../../lib/read-cache";

/**
 * Store directory, as in the legacy catalog's «Tiendas», which opens the store's products in the
 * catalog. It can be narrowed by municipality of La Habana, by service (delivery, pickup) and by
 * text, and ordered by distance from the buyer once they share their position (AG-80).
 */
export default function StoresScreen() {
  const colors = Colors[useColorScheme() ?? "light"];
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const { isWideWeb, width } = useResponsive();
  const columns = isWideWeb ? (width >= 1180 ? 3 : 2) : 1;
  const toast = useToast();
  const [stores, setStores] = useState<DirectoryStore[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Set while the directory on screen is the last saved copy (AG-126).
  const [copyAt, setCopyAt] = useState<number | null>(null);
  const [municipality, setMunicipality] = useState<HavanaMunicipality | null>(null);
  const [delivery, setDelivery] = useState(false);
  const [pickup, setPickup] = useState(false);
  const [query, setQuery] = useState("");
  const [near, setNear] = useState<MapPoint | null>(null);
  const [locating, setLocating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const fresh = await listStoreDirectory(sdk.client);
      setStores(fresh);
      setCopyAt(null);
      void saveReadCopy("store-directory", fresh);
    } catch (cause) {
      const copy = isNetworkError(cause)
        ? await loadReadCopy<DirectoryStore[]>("store-directory")
        : null;
      if (copy) {
        setStores(copy.data);
        setCopyAt(copy.at);
      } else setError("No se pudieron cargar las tiendas. Inténtalo de nuevo.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const shown: DirectoryEntry[] = useMemo(
    () => searchDirectory(stores, { municipality, delivery, pickup, query, near }),
    [stores, municipality, delivery, pickup, query, near],
  );
  const municipalities = useMemo(() => municipalityCounts(stores), [stores]);
  const filtering = Boolean(municipality || delivery || pickup || query.trim());

  async function locateMe() {
    setLocating(true);
    const result = await currentPosition();
    setLocating(false);
    if (result.ok) {
      setNear({ lat: result.lat, lng: result.lng });
      return toast.show("Ordenadas de la más cercana a la más lejana.", "success");
    }
    toast.show(
      result.reason === "unavailable"
        ? "No se pudo obtener tu ubicación. Elige tu municipio."
        : result.reason === "blocked"
          ? "El permiso de ubicación está bloqueado. Actívalo en los ajustes."
          : "Necesitamos el permiso de ubicación para ordenar por cercanía.",
      "error",
      result.reason === "blocked"
        ? { label: "Ajustes", onPress: () => void Linking.openSettings().catch(() => undefined) }
        : { label: "Reintentar", onPress: () => void locateMe() },
    );
  }

  if (loading && !stores.length) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.tint} />
      </View>
    );
  }

  return (
    <FlatList
      style={styles.page}
      contentContainerStyle={styles.content}
      data={shown}
      key={`stores-${columns}`}
      numColumns={columns}
      columnWrapperStyle={columns > 1 ? styles.row : undefined}
      keyExtractor={(store) => store.id}
      refreshControl={
        <RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.tint} />
      }
      ListHeaderComponent={
        <View style={styles.filters}>
          {copyAt ? <OfflineCopyNotice at={copyAt} onRetry={() => void load()} /> : null}
          {error ? (
            <Pressable onPress={load} accessibilityRole="button" style={styles.message}>
              <Text style={styles.error}>{error}</Text>
              <Text style={styles.retry}>Reintentar</Text>
            </Pressable>
          ) : null}
          <View style={styles.searchBar}>
            <Icon name="search" size={19} color={colors.icon} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Buscar una tienda"
              placeholderTextColor={colors.icon}
              accessibilityLabel="Buscar una tienda"
              returnKeyType="search"
              style={[styles.search, { color: colors.text }]}
            />
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            <Chip
              label={near ? "Cerca de ti ✓" : locating ? "Buscando…" : "Cerca de mí"}
              selected={Boolean(near)}
              onPress={() => (near ? setNear(null) : void locateMe())}
              colors={colors}
            />
            <Chip
              label="Con envío"
              selected={delivery}
              onPress={() => setDelivery(!delivery)}
              colors={colors}
            />
            <Chip
              label="Recogida"
              selected={pickup}
              onPress={() => setPickup(!pickup)}
              colors={colors}
            />
          </ScrollView>
          {municipalities.length ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chips}
            >
              <Chip
                label="Todos los municipios"
                selected={!municipality}
                onPress={() => setMunicipality(null)}
                colors={colors}
              />
              {municipalities.map((entry) => (
                <Chip
                  key={entry.municipality}
                  label={`${entry.municipality} · ${entry.count}`}
                  selected={municipality === entry.municipality}
                  onPress={() =>
                    setMunicipality(municipality === entry.municipality ? null : entry.municipality)
                  }
                  colors={colors}
                />
              ))}
            </ScrollView>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        !error ? (
          <Text style={styles.empty}>
            {filtering
              ? "Ninguna tienda coincide con estos filtros."
              : "Todavía no hay tiendas publicadas."}
          </Text>
        ) : null
      }
      renderItem={({ item, index }) => (
        <Reveal
          id={`store-${item.id}`}
          index={index % (columns * 3)}
          style={{ flex: 1, maxWidth: columns > 1 ? `${100 / columns}%` : undefined }}
        >
          <PressScale
            scaleTo={0.97}
            hoverScale={1.012}
            onPress={() =>
              router.push({
                pathname: buyerPath("/(drawer)/(tabs)/(home)"),
                params: { filtro: "tienda", tienda: item.id, nombre: item.name, volver: "tiendas" },
              })
            }
            accessibilityRole="button"
            accessibilityLabel={`Ver los productos de ${item.name}`}
            style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]}
          >
            {item.banner ? (
              <View style={styles.cover}>
                <Image
                  source={{ uri: mediaVariant(item.banner, 800) }}
                  style={styles.fill}
                  contentFit="cover"
                />
              </View>
            ) : null}
            <View style={styles.body}>
              <View
                style={[
                  styles.logo,
                  styles.logoFallback,
                  item.banner && { marginTop: -30, alignSelf: "flex-start" },
                ]}
              >
                {item.logo ? (
                  <Image
                    source={{ uri: mediaVariant(item.logo, 400) }}
                    style={styles.fill}
                    contentFit="cover"
                  />
                ) : (
                  <Icon name="store" size={22} color={colors.tint} />
                )}
              </View>
              <View style={styles.text}>
                <Text style={styles.name}>{item.name}</Text>
                {item.municipality || item.distance_km !== null ? (
                  <Text style={styles.place} numberOfLines={1}>
                    {[item.municipality, distanceLabel(item.distance_km)]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                ) : null}
                {item.description ? (
                  <Text style={styles.description} numberOfLines={2}>
                    {item.description}
                  </Text>
                ) : null}
              </View>
              <Icon name="chevronRight" size={20} color={colors.icon} />
            </View>
          </PressScale>
        </Reveal>
      )}
    />
  );
}

function Chip({
  label,
  selected,
  onPress,
  colors,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  colors: (typeof Colors)[keyof typeof Colors];
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[
        chipStyles.chip,
        {
          borderColor: selected ? colors.tint : colors.border,
          backgroundColor: selected ? colors.tint : colors.cardBackground,
        },
      ]}
    >
      <Text style={[chipStyles.label, { color: selected ? colors.onTint : colors.text }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const chipStyles = StyleSheet.create({
  chip: {
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
  },
  label: { fontSize: 13, fontWeight: "600" },
});

const createStyles = (colors: (typeof Colors)[keyof typeof Colors]) =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: colors.background },
    content: { padding: 16, gap: 16, width: "100%", maxWidth: CONTENT_MAX, alignSelf: "center" },
    row: { gap: 16 },
    center: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.background,
    },
    card: {
      flex: 1,
      overflow: "hidden",
      borderRadius: 18,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.cardBackground,
    },
    cover: { aspectRatio: 16 / 5, backgroundColor: colors.surfaceMuted },
    fill: { width: "100%", height: "100%" },
    body: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
    logo: {
      width: 56,
      height: 56,
      borderRadius: 18,

      overflow: "hidden",
      borderWidth: 3,
      borderColor: colors.cardBackground,
    },
    logoFallback: {
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.surfaceMuted,
    },
    text: { flex: 1, gap: 4 },
    name: { color: colors.text, fontSize: 17, fontWeight: "700" },
    description: { color: colors.icon, fontSize: 13 },
    filters: { gap: 10, marginBottom: 4 },
    searchBar: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 14,
      gap: 10,
      backgroundColor: colors.cardBackground,
      borderWidth: 1,
      borderRadius: 16,
      borderColor: colors.border,
    },
    search: { flex: 1, minHeight: 48, fontSize: 15 },
    chips: { gap: 8, paddingVertical: 2 },
    place: { color: colors.tint, fontSize: 12, fontWeight: "600" },
    message: { gap: 6, marginBottom: 12 },
    error: { color: colors.text, fontSize: 14 },
    retry: { color: colors.tint, fontSize: 14, fontWeight: "600" },
    empty: { color: colors.icon, fontSize: 14, textAlign: "center", marginTop: 24 },
  });
