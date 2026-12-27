import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useRef, useState } from "react";
import { Image, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { mediaVariant } from "@agestyles/api-client/media";
import { photoAction } from "../lib/photo-action";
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
  preview?: boolean;
  thumbnail?: string | null;
  disabled: boolean;
  limit?: number | null;
  onChange: (update: ProductMediaUpdate) => void;
  onBusy: (busy: boolean) => void;
};

export function ProductPhotoEditor({
  id,
  disabled,
  limit,
  onChange,
  onBusy,
  preview,
  thumbnail,
}: Props) {
  const { request, upload, offline } = useBusiness();
  const theme = useBusinessTheme();
  const [original, setOriginal] = useState<ProductMedia | null>(null);
  const [photos, setPhotos] = useState<ProductPhoto[]>([]);
  const [selected, select] = useState("");
  const [message, setMessage] = useState("");
  const [working, setWorking] = useState(false);
  const current =
    photos.find((photo) => photo.url === selected)?.url ??
    photos[0]?.url ??
    (!original ? thumbnail : null);
  async function act(action: "share" | "download") {
    if (!current || working) return;
    setWorking(true);
    setMessage("");
    try {
      setMessage((await photoAction(current, action)) ?? "");
    } catch (error) {
      if ((error as Error).name !== "AbortError")
        setMessage("No se pudo completar la acción. Vuelve a intentarlo.");
    } finally {
      setWorking(false);
    }
  }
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
    setPhotos([]);
    select("");
    setFailure("");
    if (!preview) onChange({});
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
  }, [id, onChange, request, retry, preview]);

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
      {current ? (
        <>
          <Image
            source={{ uri: mediaVariant(current, 800) }}
            resizeMode="contain"
            style={{ width: "100%", height: preview ? 235 : 210 }}
            accessibilityLabel="Foto del producto"
          />
          {photos.length > 1 && (
            <View style={styles.grid}>
              {photos.map(({ url }, i) => (
                <Pressable
                  key={url}
                  accessibilityRole="button"
                  accessibilityLabel={`Ver foto ${i + 1}`}
                  accessibilityState={{ selected: url === current }}
                  onPress={() => {
                    select(url);
                    setMessage("");
                  }}
                  style={{
                    padding: 2,
                    borderWidth: 2,
                    borderRadius: 8,
                    borderColor: url === current ? theme.action : theme.border,
                  }}
                >
                  <Image
                    source={{ uri: mediaVariant(url, 400) }}
                    style={{ width: 48, height: 48, borderRadius: 5 }}
                  />
                </Pressable>
              ))}
            </View>
          )}
          <View style={styles.grid}>
            {(["download", "share"] as const).map((action) => (
              <View key={action} style={{ flex: 1, minWidth: 112 }}>
                <Button
                  variant="secondary"
                  disabled={working}
                  title={action === "share" ? "Compartir" : "Descargar"}
                  onPress={() => void act(action)}
                />
              </View>
            ))}
          </View>
          {message && (
            <Text accessibilityRole="alert" style={{ color: theme.text }}>
              {message}
            </Text>
          )}
        </>
      ) : (
        !failure && (
          <Text style={{ color: theme.muted }}>{original ? "Sin fotos" : "Cargando fotos…"}</Text>
        )
      )}
      {!preview && (
        <Text style={[styles.heading, { color: theme.text }]}>
          Fotos{original ? ` (${photos.length})` : ""}
        </Text>
      )}
      {failure ? (
        <Text accessibilityLiveRegion="polite" style={{ color: theme.text }}>
          {failure}
        </Text>
      ) : null}
      {!original && failure ? (
        <Button
          title="Reintentar cargar las fotos"
          variant="secondary"
          disabled={!preview && disabled}
          onPress={() => setRetry((n) => n + 1)}
        />
      ) : null}
      {!preview && original ? (
        <>
          <Text style={{ color: theme.text }}>
            Elige la portada y añade o quita fotos. Los cambios se envían a revisión al guardar.
          </Text>
          {current && (
            <View style={styles.grid}>
              {current === photos[0]?.url ? (
                <Text style={{ color: theme.text, alignSelf: "center" }}>Foto de portada</Text>
              ) : (
                <Button
                  title="Usar de portada"
                  variant="secondary"
                  disabled={locked}
                  onPress={() =>
                    apply([
                      ...photos.filter((photo) => photo.url === current),
                      ...photos.filter((photo) => photo.url !== current),
                    ])
                  }
                />
              )}
              <Button
                title="Quitar foto"
                variant="secondary"
                disabled={locked}
                onPress={() => {
                  apply(photos.filter((photo) => photo.url !== current));
                  select("");
                  setMessage("");
                }}
              />
            </View>
          )}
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
});
