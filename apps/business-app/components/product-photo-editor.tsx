import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { mediaVariant } from "@agestyles/api-client/media";
import { motion, palette } from "@agestyles/design-tokens";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";
import { aiErrorMessage } from "../lib/ai-errors";
import { photoAction } from "../lib/photo-action";
import { Icon, type IconName } from "@agestyles/icons";
import { Button, PillGroup, useReducedMotion } from "@agestyles/ui-native";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import {
  replaceProcessedPhoto,
  movePhoto,
  movePhotoTo,
  photoColorsUpdate,
  productMediaUpdate,
  productPhotos,
  uniqueProductPhotos,
  type ProductMediaUpdate,
  type ProductPhoto,
} from "../lib/product-media";

import {
  PHOTO_THUMB_SIZE,
  photoColumns,
  photoGridHeight,
  photoDragIdentity,
  photoOrderAfterDrop,
  photoDropFrame,
  photoDragOriginalIndex,
  photoSlot,
  photoDragTarget,
  displacedPhotoIndex,
} from "../lib/photo-drag";

type DragState = {
  phase: "idle" | "dragging" | "released" | "returning";
  identity: string;
  nextIdentity: string;
  order: readonly string[];
  from: number;
  to: number;
  x: number;
  y: number;
};
const idleDrag: DragState = {
  phase: "idle",
  identity: "",
  nextIdentity: "",
  order: [],
  from: -1,
  to: -1,
  x: 0,
  y: 0,
};

function SortableThumb({
  url,
  index,
  order,
  scope,
  identity,
  columns,
  enabled,
  borderColor,
  selected,
  reduced,
  drag,
  progress,
  onSelect,
  onDrop,
}: {
  url: string;
  index: number;
  order: readonly string[];
  scope: string;
  identity: string;
  columns: number;
  enabled: boolean;
  borderColor: string;
  selected: boolean;
  reduced: boolean;
  drag: SharedValue<DragState>;
  progress: SharedValue<number>;
  onSelect: () => void;
  onDrop: (url: string, target: number) => void;
}) {
  function settle(state: DragState, x: number, y: number, target: number, commit: boolean) {
    "worklet";
    // The frame is expressed in the final slot's coordinates, not the old React layout.
    drag.value = {
      ...state,
      phase: commit ? "released" : "returning",
      nextIdentity: commit
        ? photoDragIdentity(scope, photoOrderAfterDrop(state.order, state.from, target))
        : identity,
      to: target,
      x,
      y,
    };
    progress.value = reduced ? 1 : withSpring(1, { ...motion.spring, overshootClamping: true });
    if (commit) runOnJS(onDrop)(url, target);
  }

  const pan = Gesture.Pan()
    .enabled(enabled)
    // Moving immediately is scrolling, not sorting. Only a held photo can lift.
    .activateAfterLongPress(350)
    .maxPointers(1)
    .onStart(() => {
      const state = drag.value;
      // Do not start a second edit before the first drop has committed or settled.
      if (
        state.phase === "dragging" ||
        (state.phase === "released" && state.identity === identity) ||
        (state.phase !== "idle" && progress.value < 1)
      )
        return;
      cancelAnimation(progress);
      progress.value = 0;
      drag.value = {
        phase: "dragging",
        identity,
        nextIdentity: identity,
        order,
        from: index,
        to: index,
        x: 0,
        y: 0,
      };
    })
    .onUpdate(({ translationX: x, translationY: y }) => {
      const state = drag.value;
      if (
        state.phase !== "dragging" ||
        state.identity !== identity ||
        state.order[state.from] !== url
      )
        return;
      drag.value = {
        ...state,
        to: photoDragTarget(state.from, x, y, state.order.length, columns),
        x,
        y,
      };
    })
    .onEnd((event, success) => {
      const state = drag.value;
      if (
        state.phase !== "dragging" ||
        state.identity !== identity ||
        state.order[state.from] !== url
      )
        return;
      const { translationX: x, translationY: y } = event;
      const target = photoDragTarget(state.from, x, y, state.order.length, columns);
      const commit = success && target !== state.from;
      settle(state, x, y, commit ? target : state.from, commit);
    })
    .onFinalize(() => {
      const state = drag.value;
      // Successful releases stay in their final coordinates across React's order commit.
      // A cancelled recognizer returns home without touching the product.
      if (
        state.phase === "dragging" &&
        state.identity === identity &&
        state.order[state.from] === url
      )
        settle(state, state.x, state.y, state.from, false);
    });

  const position = useAnimatedStyle(() => {
    const state = drag.value;
    const originalIndex = photoDragOriginalIndex(
      url,
      identity,
      state.identity,
      state.nextIdentity,
      state.order,
    );
    const active = state.phase !== "idle" && originalIndex >= 0;
    const lifted = active && originalIndex === state.from;
    const slot = photoSlot(index, columns);
    let x = slot.x;
    let y = slot.y;
    let scale = 1;
    let opacity = 1;
    let zIndex = 0;
    if (active && state.phase === "dragging") {
      const target = photoSlot(displacedPhotoIndex(originalIndex, state.from, state.to), columns);
      if (lifted) {
        const origin = photoSlot(originalIndex, columns);
        x = origin.x + state.x;
        y = origin.y + state.y;
        zIndex = 2;
        if (!reduced) {
          scale = withSpring(1.08, motion.spring);
          opacity = 0.88;
        }
      } else {
        x = reduced ? target.x : withSpring(target.x, motion.spring);
        y = reduced ? target.y : withSpring(target.y, motion.spring);
      }
    } else if (active) {
      // Every thumbnail's containing view stays at (0, 0). React can commit the new order
      // before, during or after this spring without adding the old transforms twice.
      const t = reduced ? 1 : progress.value;
      const frame = photoDropFrame(
        originalIndex,
        state.from,
        state.to,
        state.x,
        state.y,
        columns,
        t,
      );
      const returningNeighbour = state.phase === "returning" && !lifted && !reduced;
      x = returningNeighbour ? withSpring(frame.x, motion.spring) : frame.x;
      y = returningNeighbour ? withSpring(frame.y, motion.spring) : frame.y;
      if (lifted && t < 1) {
        zIndex = 2;
        scale = 1 + 0.08 * (1 - t);
        opacity = 1 - 0.12 * (1 - t);
      }
    }
    return {
      zIndex,
      opacity,
      transform: [{ translateX: x }, { translateY: y }, { scale }],
    };
  }, [url, index, identity, columns, reduced]);

  const thumb = (
    <Animated.View style={[styles.thumbSlot, position]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={index === 0 ? "Ver foto 1, portada" : `Ver foto ${index + 1}`}
        accessibilityHint={enabled ? "Mantén pulsado para ordenar" : undefined}
        accessibilityState={{ selected }}
        onPress={onSelect}
        style={[styles.thumb, { borderColor }]}
      >
        <Image source={{ uri: mediaVariant(url, 400) }} style={styles.thumbImage} />
      </Pressable>
    </Animated.View>
  );
  return enabled ? (
    <GestureDetector gesture={pan} touchAction="pan-y">
      {thumb}
    </GestureDetector>
  ) : (
    thumb
  );
}

export type ProductMedia = {
  images: ProductPhoto[];
  thumbnail?: string | null;
  /** Which colour each photo shows, by its address. */
  colors?: Record<string, string>;
};

type Props = {
  canCutout: boolean;
  canStudio: boolean;
  consumeUse: () => void;
  id: string;
  preview?: boolean;
  /** Photos already read with the sheet; null while they come. Without them it asks for its own. */
  loaded?: ProductMedia | null;
  /** The colours of the product, to say which one a photo shows. */
  colors?: string[];
  thumbnail?: string | null;
  disabled: boolean;
  limit?: number | null;
  onChange: (update: ProductMediaUpdate) => void;
  onBusy: (busy: boolean) => void;
  /** Quick view: opens the product editor from the photo. */
  onEdit?: () => void;
};

const NO_COLORS: Record<string, string> = {};

export function ProductPhotoEditor({
  canCutout,
  canStudio,
  consumeUse,
  id,
  disabled,
  limit,
  onChange,
  onBusy,
  preview,
  loaded,
  colors = [],
  thumbnail,
  onEdit,
}: Props) {
  const { request, upload, offline } = useBusiness();
  const theme = useBusinessTheme();
  const [original, setOriginal] = useState<ProductMedia | null>(null);
  const [photos, setPhotos] = useState<ProductPhoto[]>([]);
  const [colorOf, setColorOf] = useState<Record<string, string>>({});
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
  const savedColors = loaded?.colors ?? NO_COLORS;
  const generation = useRef(0);
  const picking = useRef(false);
  const max = Math.min(limit ?? 6, 6);
  const canAdd = photos.length < max && !offline;

  const [candidate, setCandidate] = useState<{
    url: string;
    original: string | null;
    studio: boolean;
  } | null>(null);
  const locked = disabled || busy || !!candidate;
  const reduced = useReducedMotion();
  // This grid is absolutely positioned: guessing one column before layout creates a tall flash.
  const [columns, setColumns] = useState<number | null>(null);
  const drag = useSharedValue<DragState>(idleDrag);
  const progress = useSharedValue(1);
  const canDrag = columns !== null && !preview && !!original && !locked && photos.length > 1;
  // A reload, an edit to membership, a new grid width, or locking the editor invalidates the drop.
  const order = photos.map(({ url }) => url);
  const dragScope = JSON.stringify([id, generation.current, columns]);
  const dragIdentity = photoDragIdentity(dragScope, order);
  const dropState = useRef({ canDrag, dragIdentity });
  const acceptedDrop = useRef<string | null>(null);
  dropState.current = { canDrag, dragIdentity };
  useLayoutEffect(() => {
    if (canDrag && acceptedDrop.current === dragIdentity) {
      // The UI thread already shows the committed target. Keep its landing spring alive.
      acceptedDrop.current = null;
      return;
    }
    acceptedDrop.current = null;
    cancelAnimation(progress);
    drag.value = idleDrag;
    progress.value = 1;
  }, [canDrag, dragIdentity, drag, progress]);

  function dropPhoto(url: string, target: number) {
    if (!dropState.current.canDrag || dropState.current.dragIdentity !== dragIdentity) return;
    const next = movePhotoTo(photos, url, target);
    if (next.every((photo, index) => photo === photos[index])) return;
    acceptedDrop.current = photoDragIdentity(
      dragScope,
      next.map((photo) => photo.url),
    );
    apply(next);
    select(url);
    setMessage("");
  }

  useEffect(() => {
    const version = ++generation.current;
    setOriginal(null);
    setCandidate(null);
    setPhotos([]);
    setColorOf(savedColors);
    select("");
    setFailure("");
    if (!preview) onChange({});
    if (preview && loaded !== undefined && !retry) {
      setOriginal(loaded);
      if (loaded) setPhotos(productPhotos(loaded.images, loaded.thumbnail ?? null));
      return;
    }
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
  }, [id, onChange, request, retry, preview, loaded, savedColors]);

  function apply(next: ProductPhoto[], nextColors = colorOf) {
    if (!original) return;
    setPhotos(next);
    setColorOf(nextColors);
    const photo_colors = photoColorsUpdate(savedColors, nextColors, next);
    onChange({
      ...productMediaUpdate(original.images, original.thumbnail ?? null, next),
      ...(photo_colors ? { photo_colors } : {}),
    });
  }

  async function processPhoto(
    source: string,
    original: string | null,
    studio: boolean,
    version: number,
  ) {
    try {
      const result = await request<{ url: string }>(
        "/vendor/agestyles/ai-studio/remove-background",
        "POST",
        { image_url: source, ...(studio ? { style: "studio" } : {}) },
      );
      if (version !== generation.current) return;
      if (!result.url || result.url === source || photos.some((p) => p.url === result.url))
        throw new Error("Missing processed photo");
      setCandidate({ url: result.url, original, studio });
    } catch (error) {
      if (version === generation.current)
        setFailure(
          aiErrorMessage(
            error,
            "No se pudo tratar la foto. Prueba con la prenda completa sobre un fondo de otro color.",
          ),
        );
    } finally {
      if (version === generation.current) consumeUse();
    }
  }
  async function processSelected(studio: boolean) {
    if (!current || locked || offline || picking.current || !(studio ? canStudio : canCutout))
      return;
    const version = generation.current;
    picking.current = true;
    setBusy(true);
    onBusy(true);
    setFailure("");
    try {
      await processPhoto(current, current, studio, version);
    } finally {
      picking.current = false;
      if (version === generation.current) {
        setBusy(false);
        onBusy(false);
      }
    }
  }
  async function choosePhotos(studio = false) {
    if ((studio ? offline || !canStudio || max < 1 : !canAdd) || locked || picking.current) return;
    const version = generation.current;
    picking.current = true;
    setBusy(true);
    onBusy(true);
    setFailure("");
    try {
      const available = studio ? 1 : max - photos.length;
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: !studio,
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
      if (studio) {
        await processPhoto(files[0].url, photos[0]?.url ?? null, true, version);
        return;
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

  // The frame takes the shape of the photo, so its actions stay on it and not on empty margins.
  const [ratio, setRatio] = useState(1);
  const isCover = current === photos[0]?.url;
  const actions: { icon: IconName; label: string; onPress: () => void }[] = current
    ? [
        ...(onEdit ? [{ icon: "edit" as const, label: "Editar producto", onPress: onEdit }] : []),
        {
          icon: "arrowDown" as const,
          label: "Descargar foto",
          onPress: () => void act("download"),
        },
        { icon: "share" as const, label: "Compartir foto", onPress: () => void act("share") },
        ...(!preview && original
          ? [
              {
                icon: "trash" as const,
                label: "Quitar foto",
                onPress: () => {
                  apply(photos.filter((photo) => photo.url !== current));
                  select("");
                  setMessage("");
                },
              },
            ]
          : []),
      ]
    : [];

  return (
    <View style={styles.section}>
      {current ? (
        // The frame is inside its own box: Yoga ignores maxWidth when it works out aspectRatio.
        <View style={styles.photoBox}>
          <View style={[styles.photo, { aspectRatio: ratio }]}>
            <Image
              source={{ uri: mediaVariant(current, 800) }}
              resizeMode="contain"
              style={StyleSheet.absoluteFill}
              fadeDuration={0}
              onLoad={({ nativeEvent }) => {
                // React Native Web forwards the browser's image load event.
                const image = (nativeEvent as unknown as { target?: HTMLImageElement }).target;
                const width = nativeEvent.source?.width ?? image?.naturalWidth;
                const height = nativeEvent.source?.height ?? image?.naturalHeight;
                if (width && height) setRatio(Math.min(1.6, Math.max(0.75, width / height)));
              }}
              accessibilityLabel="Foto del producto"
            />
            {!preview && original ? (
              <Pressable
                onPress={() =>
                  apply([
                    ...photos.filter((photo) => photo.url === current),
                    ...photos.filter((photo) => photo.url !== current),
                  ])
                }
                disabled={isCover || locked}
                accessibilityRole="button"
                accessibilityState={{ disabled: isCover || locked, selected: isCover }}
                style={styles.cover}
              >
                {isCover ? <Icon name="check" size={16} color={palette.white} /> : null}
                <Text style={styles.coverText}>{isCover ? "Portada" : "Usar de portada"}</Text>
              </Pressable>
            ) : null}
            <View style={styles.photoActions}>
              {actions.map(({ icon, label, onPress }) => {
                const inactive = working || (icon === "trash" && locked);
                return (
                  <Pressable
                    key={icon}
                    onPress={onPress}
                    disabled={inactive}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    accessibilityState={{ disabled: inactive }}
                    style={({ pressed }) => [
                      styles.photoAction,
                      (pressed || inactive) && { opacity: 0.6 },
                    ]}
                  >
                    <Icon name={icon} size={20} color={palette.white} />
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      ) : !failure ? (
        <Text style={{ color: theme.muted }}>{original ? "Sin fotos." : "Cargando fotos…"}</Text>
      ) : null}
      {photos.length > 1 || (!preview && original) ? (
        <View
          testID="product-photo-grid"
          style={[
            styles.grid,
            {
              // Reserve one row, but mount the thumbnails only when the real width is known.
              height:
                columns === null
                  ? PHOTO_THUMB_SIZE
                  : photoGridHeight(photos.length + (preview ? 0 : 1), columns),
            },
          ]}
          onLayout={({ nativeEvent }) => {
            const { width } = nativeEvent.layout;
            if (Number.isFinite(width) && width > 0) setColumns(photoColumns(width));
          }}
        >
          {columns !== null &&
            photos.map(({ url }, i) => (
              <SortableThumb
                key={url}
                url={url}
                index={i}
                order={order}
                scope={dragScope}
                identity={dragIdentity}
                columns={columns}
                enabled={canDrag}
                selected={url === current}
                borderColor={url === current ? theme.action : theme.border}
                reduced={reduced}
                drag={drag}
                progress={progress}
                onSelect={() => {
                  select(url);
                  setMessage("");
                }}
                onDrop={dropPhoto}
              />
            ))}
          {columns !== null && !preview ? (
            <Pressable
              onPress={() => void choosePhotos()}
              disabled={locked || !canAdd}
              accessibilityRole="button"
              accessibilityLabel={busy ? "Subiendo fotos" : "Añadir fotos"}
              accessibilityState={{ disabled: locked || !canAdd, busy }}
              style={[
                styles.thumb,
                styles.add,
                {
                  position: "absolute",
                  left: photoSlot(photos.length, columns).x,
                  top: photoSlot(photos.length, columns).y,
                },
                { borderColor: theme.action },
                (locked || !canAdd) && { opacity: 0.45 },
              ]}
            >
              {busy ? (
                <ActivityIndicator color={theme.action} />
              ) : (
                <Icon name="plus" size={22} color={theme.action} />
              )}
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {!preview && original && current && photos.length > 1 ? (
        <View style={styles.order}>
          {([-1, 1] as const).map((step) => {
            const at = photos.findIndex(({ url }) => url === current);
            const stuck = locked || (step < 0 ? at <= 0 : at === photos.length - 1);
            return (
              <Pressable
                key={step}
                onPress={() => {
                  apply(movePhoto(photos, current, step));
                  select(current);
                }}
                disabled={stuck}
                accessibilityRole="button"
                accessibilityLabel={step < 0 ? "Mover la foto antes" : "Mover la foto después"}
                accessibilityState={{ disabled: stuck }}
                style={[styles.move, stuck && { opacity: 0.45 }]}
              >
                <Icon name={step < 0 ? "arrowLeft" : "arrowRight"} size={18} color={theme.action} />
                <Text style={{ color: theme.action, fontWeight: "600" }}>
                  {step < 0 ? "Mover antes" : "Mover después"}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {!preview && original && current && colors.length > 1 ? (
        <View style={styles.section}>
          <Text style={{ color: theme.text, fontWeight: "600" }}>Color de esta foto</Text>
          <View pointerEvents={locked ? "none" : "auto"}>
            <PillGroup
              accessibilityLabel="Color de esta foto"
              value={colorOf[current] ?? ""}
              options={[
                { value: "", label: "Todos" },
                ...colors.map((value) => ({ value, label: value })),
              ]}
              onChange={(value) => {
                const { [current]: _, ...rest } = colorOf;
                apply(photos, value ? { ...rest, [current]: value } : rest);
              }}
            />
          </View>
        </View>
      ) : null}
      {!preview && original ? (
        <Text style={[styles.hint, { color: theme.muted }]}>
          {offline
            ? "Conéctate para añadir fotos."
            : busy
              ? "Preparando fotos…"
              : `${photos.length} de ${max} fotos.`}
        </Text>
      ) : null}
      {!preview && original && candidate ? (
        <View style={styles.section}>
          <Text style={{ color: theme.text }}>
            {candidate.studio ? "Fondo de estudio" : "Foto sin fondo"}
          </Text>
          <Image
            source={{ uri: candidate.url }}
            resizeMode="contain"
            accessibilityLabel="Vista previa del tratamiento"
            style={[styles.photoBox, { aspectRatio: 1 }]}
          />
          <Text style={{ color: theme.muted }}>
            Revisa los bordes y el estampado. Al guardar se cambiará solo esta foto y se conservarán
            las demás fotos.
          </Text>
          <Button
            title={
              candidate.original === photos[0]?.url || !photos.length
                ? "Usar de portada"
                : "Usar esta foto"
            }
            disabled={disabled}
            onPress={() => {
              const next = replaceProcessedPhoto(
                photos,
                colorOf,
                candidate.original,
                candidate.url,
              );
              if (!next) {
                setFailure("La foto ha cambiado. Vuelve a seleccionarla.");
                setCandidate(null);
                return;
              }
              apply(next.photos, next.colors);
              select(candidate.url);
              setCandidate(null);
            }}
          />
          <Button title="Descartar" variant="secondary" onPress={() => setCandidate(null)} />
        </View>
      ) : !preview && original && canCutout && max > 0 ? (
        <>
          {current ? (
            <Button
              title="Quitar fondo"
              variant="secondary"
              disabled={locked || offline}
              onPress={() => void processSelected(false)}
            />
          ) : null}
          {current && canStudio ? (
            <Button
              title="Fondo de estudio"
              variant="secondary"
              disabled={locked || offline}
              onPress={() => void processSelected(true)}
            />
          ) : null}
          {canStudio ? (
            <Button
              title="Elegir portada de estudio"
              variant="secondary"
              disabled={locked || offline}
              onPress={() => void choosePhotos(true)}
            />
          ) : null}
        </>
      ) : null}
      {message ? (
        <Text accessibilityRole="alert" style={{ color: theme.text }}>
          {message}
        </Text>
      ) : null}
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
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  hint: { fontSize: 13, lineHeight: 18 },
  photoBox: { width: "100%", maxWidth: 320, alignSelf: "center" },
  photo: { width: "100%", borderRadius: 14, overflow: "hidden" },
  photoActions: { position: "absolute", right: 8, bottom: 8, flexDirection: "row", gap: 8 },
  // Dark disc in both themes: the icons sit on photos of any colour.
  photoAction: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.62)",
  },
  cover: {
    position: "absolute",
    left: 8,
    top: 8,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(0, 0, 0, 0.62)",
  },
  coverText: { color: palette.white, fontSize: 13, fontWeight: "600" },
  order: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 16 },
  move: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
  grid: { position: "relative", width: "100%" },
  thumbSlot: {
    position: "absolute",
    left: 0,
    top: 0,
    width: PHOTO_THUMB_SIZE,
    height: PHOTO_THUMB_SIZE,
  },
  thumb: {
    width: PHOTO_THUMB_SIZE,
    height: PHOTO_THUMB_SIZE,
    flexShrink: 0,
    padding: 2,
    borderWidth: 2,
    borderRadius: 10,
  },
  thumbImage: { flex: 1, borderRadius: 6 },
  add: { borderStyle: "dashed", alignItems: "center", justifyContent: "center" },
});
