import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useRef, useState } from "react";
import { Image, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { mediaVariant } from "@agestyles/api-client/media";
import { Button } from "@agestyles/ui-native";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import {
  productMediaUpdate,
  productPhotos,
  uniqueProductPhotos,
  type ProductMediaUpdate,
  type ProductPhoto,
} from "../lib/product-media";

type ProductMedia = { images: ProductPhoto[]; thumbnail?: string | null };

type Props = {
  id: string;
  disabled: boolean;
  limit?: number | null;
  onChange: (update: ProductMediaUpdate) => void;
  onBusy: (busy: boolean) => void;
};

export function ProductPhotoEditor({ id, disabled, limit, onChange, onBusy }: Props) {
  const { request, upload, offline } = useBusiness();
  const theme = useBusinessTheme();
  const [original, setOriginal] = useState<ProductMedia | null>(null);
  const [photos, setPhotos] = useState<ProductPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [failure, setFailure] = useState("");
  const generation = useRef(0);
  const picking = useRef(false);
  const max = Math.min(limit ?? 6, 6);
  const canAdd = photos.length < max && !offline;
  const locked = disabled || busy;

  useEffect(() => {
    const version = ++generation.current;
    setOriginal(null);
    setFailure("");
    onChange({});
    void request<{ product?: ProductMedia }>(
      `/vendor/products/${encodeURIComponent(id)}?fields=id,thumbnail,*images`,
    )
      .then(({ product }) => {
        if (version !== generation.current) return;
        if (!product || !Array.isArray(product.images)) throw new Error("missing photo list");
        setOriginal(product);
        setPhotos(productPhotos(product.images, product.thumbnail ?? null));
      })
      .catch(() => {
        if (version === generation.current) setFailure("No se pudieron cargar las fotos.");
      });

    return () => {
      generation.current += 1;
    };
  }, [id, onChange, request, retry]);

  function apply(next: ProductPhoto[]) {
    if (!original) return;
    setPhotos(next);
    onChange(productMediaUpdate(original.images, original.thumbnail ?? null, next));
  }

  async function choosePhotos() {
    if (!canAdd || locked || picking.current) return;
    const version = generation.current;
    picking.current = true;
    setBusy(true);
    onBusy(true);
    setFailure("");
    try {
      const available = max - photos.length;
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: available,
        quality: 1,
      });
      if (picked.canceled || version !== generation.current) return;
      const resized = await Promise.all(
        picked.assets.slice(0, available).map(async (asset) => {
          const resize =
            Math.max(asset.width, asset.height) <= 1600
              ? []
              : [{ resize: asset.width >= asset.height ? { width: 1600 } : { height: 1600 } }];
          return manipulateAsync(asset.uri, resize, { compress: 0.85, format: SaveFormat.JPEG });
        }),
      );
      if (version !== generation.current) return;
      const form = new FormData();
      for (const [index, photo] of resized.entries()) {
        const name = `producto-${Date.now()}-${index + 1}.jpg`;
        if (Platform.OS === "web") {
          const blob = await (await fetch(photo.uri)).blob();
          form.append("files", blob, name);
        } else {
          form.append("files", {
            uri: photo.uri,
            name,
            type: "image/jpeg",
          } as unknown as Blob);
        }
      }
      if (version !== generation.current) return;
      const { files } = await upload(form);
      if (version !== generation.current) return;
      if (files.length !== resized.length || files.some((file) => !file.url)) {
        throw new Error("missing uploaded photos");
      }
      // Upload IDs identify files, not Medusa product-image rows.
      apply(uniqueProductPhotos([...photos, ...files.map(({ url }) => ({ url }))]));
    } catch {
      if (version === generation.current) {
        setFailure("No se pudieron subir las fotos. Comprueba la conexión e inténtalo de nuevo.");
      }
    } finally {
      picking.current = false;
      if (version === generation.current) {
        setBusy(false);
        onBusy(false);
      }
    }
  }

  return (
    <View style={[styles.section, { borderColor: theme.border }]}>
      <Text style={[styles.heading, { color: theme.text }]}>
        Fotos{original ? ` (${photos.length})` : ""}
      </Text>
      {failure ? (
        <Text accessibilityLiveRegion="polite" style={{ color: theme.text }}>
          {failure}
        </Text>
      ) : null}
      {!original && failure ? (
        <Button
          title="Reintentar cargar las fotos"
          variant="secondary"
          disabled={disabled}
          onPress={() => setRetry((n) => n + 1)}
        />
      ) : null}
      {!original && !failure ? <Text style={{ color: theme.text }}>Cargando fotos…</Text> : null}
      {original ? (
        <>
          <Text style={{ color: theme.text }}>
            Elige la portada y añade o quita fotos. Los cambios se envían a revisión al guardar.
          </Text>
          <View style={styles.grid}>
            {photos.map((photo, index) => (
              <View key={photo.url} style={[styles.card, { borderColor: theme.border }]}>
                <Image
                  source={{ uri: mediaVariant(photo.url, 400) }}
                  style={styles.image}
                  resizeMode="cover"
                  accessibilityLabel={index === 0 ? "Foto de portada" : `Foto ${index + 1}`}
                />
                {index === 0 ? (
                  <Text style={[styles.action, styles.cover, { color: theme.text }]}>Portada</Text>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Usar la foto ${index + 1} como portada`}
                    disabled={locked}
                    onPress={() => apply([photo, ...photos.filter((item) => item !== photo)])}
                  >
                    <Text style={[styles.action, { color: theme.text }]}>Usar de portada</Text>
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Quitar la foto ${index + 1}`}
                  disabled={locked}
                  onPress={() => apply(photos.filter((item) => item !== photo))}
                >
                  <Text style={[styles.action, { color: theme.text }]}>Quitar</Text>
                </Pressable>
              </View>
            ))}
          </View>
          <Button
            title={busy ? "Subiendo fotos…" : "Añadir fotos"}
            icon="plus"
            variant="secondary"
            onPress={() => void choosePhotos()}
            disabled={locked || !canAdd}
          />
          {!canAdd ? (
            <Text style={{ color: theme.text }}>
              {offline ? "Conéctate para añadir fotos." : `Límite para añadir: ${max} fotos.`}
            </Text>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10, borderTopWidth: 1, paddingTop: 12 },
  heading: { fontSize: 15, fontWeight: "700" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  card: { width: 104, borderWidth: 1, borderRadius: 8, overflow: "hidden" },
  image: { width: "100%", height: 88 },
  action: { minHeight: 44, textAlign: "center", textAlignVertical: "center", padding: 5 },
  cover: { fontWeight: "700" },
});
