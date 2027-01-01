import { Publisher } from "./publisher";
import {
  buildSelectionMessage,
  DEFAULT_PHOTO_SETTINGS,
  MAX_PRICE_PHOTOS,
  readPhotoSettings,
  selectionUrl,
  type PhotoCurrency,
  type PhotoSettings,
} from "@agestyles/domain/product-selection";
import { AppSwitch, BottomSheet, Button, PillGroup } from "@agestyles/ui-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Linking,
  Platform,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { AnnounceText } from "./announce-text";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { serverMessage } from "../lib/admin";
import { STORE_WEB_URL } from "../lib/commissions";
import {
  canShareFiles,
  photoFileName,
  savePhotos,
  SAVES_PHOTOS,
  sharePhotos,
  SHARES_TOGETHER,
  type PricePhoto,
} from "../lib/price-photos";

const REMEMBERED = "agestyles.business.price-photo";
export type SharedProduct = { id: string; title: string; price?: string };

/**
 * «Compartir» in Productos (AG-227): one photo per product with its price on it, or a link to the
 * Tienda that shows only these products.
 */
export function ShareProducts({
  products: all,
  option,
  onClose,
}: {
  products: SharedProduct[];
  option?: { key: "talla" | "color"; label: string };
  onClose: () => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const [mode, setMode] = useState<"photos" | "link">("photos");
  const { seller } = useBusiness();
  const [page, setPage] = useState(0);
  const pages = Math.ceil(all.length / MAX_PRICE_PHOTOS);
  const current = Math.min(page, pages - 1);
  const products = all.slice(current * MAX_PRICE_PHOTOS, (current + 1) * MAX_PRICE_PHOTOS);
  if (!seller) return null;
  const link = selectionUrl(
    STORE_WEB_URL,
    seller,
    products.map((p) => p.id),
    option,
  );
  const label = option ? `${option.key === "talla" ? "Talla" : "Color"}: ${option.label}` : "";
  const message = buildSelectionMessage({
    store: [seller.name, label].filter(Boolean).join(" · "),
    products,
    link,
  });
  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={
        products.length === 1 ? "Compartir 1 producto" : `Compartir ${products.length} productos`
      }
    >
      <View style={styles.body}>
        {label ? <Text style={styles.hint}>{label}</Text> : null}
        {pages > 1 ? (
          <View style={styles.pager}>
            <Button
              variant="secondary"
              title="Anterior"
              disabled={!current}
              onPress={() => setPage(current - 1)}
            />
            <Text style={styles.hint}>
              Grupo {current + 1} de {pages}
            </Text>
            <Button
              variant="secondary"
              title="Siguiente"
              disabled={current + 1 >= pages}
              onPress={() => setPage(current + 1)}
            />
          </View>
        ) : null}
        <PillGroup
          accessibilityLabel="Qué compartir"
          value={mode}
          onChange={setMode}
          options={[
            { value: "photos", label: "Fotos con precio" },
            { value: "link", label: "Enlace" },
          ]}
        />
        {mode === "link" ? (
          <>
            <SelectionLink products={products} link={link} message={message} />
            <Publisher selection={{ products, message, option: option?.label }} />
          </>
        ) : (
          <PricePhotos
            key={link}
            products={products}
            option={option?.label}
            text={`${seller.name} ${label}\n${link}`}
          />
        )}
      </View>
    </BottomSheet>
  );
}

function PricePhotos({
  products,
  option,
  text,
}: {
  products: SharedProduct[];
  option?: string;
  text: string;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { requestImage } = useBusiness();
  const [settings, setSettings] = useState<PhotoSettings | null>(null);
  const [index, setIndex] = useState(0);
  // Photos already made, by product and settings: going back to one does not ask for it again.
  const [ready, setReady] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preparing, setPreparing] = useState(0);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    void AsyncStorage.getItem(REMEMBERED)
      .then((saved) => JSON.parse(saved ?? "null"))
      .catch(() => null)
      .then((saved) => alive.current && setSettings(readPhotoSettings(saved)));
    return () => {
      alive.current = false;
    };
  }, []);

  const options = settings
    ? `currency=${settings.currency}&position=${settings.position}&name=${settings.name}&option=${encodeURIComponent(option ?? "")}`
    : "";
  const keyOf = (id: string) => `${id}?${options}`;
  const product = products[index]!;
  const preview = ready[keyOf(product.id)];

  const make = useCallback(
    (id: string) => requestImage(`/vendor/agestyles/products/${id}/photo?${options}`),
    [options, requestImage],
  );

  useEffect(() => {
    if (!options || preview) return;
    let current = true;
    setError("");
    make(product.id)
      .then(
        (image) =>
          current && setReady((known) => ({ ...known, [`${product.id}?${options}`]: image })),
      )
      .catch(
        (cause) =>
          current &&
          setError(serverMessage(cause, "No se pudo preparar la foto de este producto.")),
      );
    return () => {
      current = false;
    };
  }, [make, options, preview, product.id]);

  function change(next: Partial<PhotoSettings>) {
    const changed = { ...(settings ?? DEFAULT_PHOTO_SETTINGS), ...next };
    setSettings(changed);
    setNotice("");
    void AsyncStorage.setItem(REMEMBERED, JSON.stringify(changed)).catch(() => undefined);
  }

  const missing = products.filter(({ id }) => !ready[keyOf(id)]);
  const photos = (list: SharedProduct[], images = ready): PricePhoto[] =>
    list.map((item) => ({
      name: photoFileName(item.title, products.indexOf(item)),
      dataUrl: images[keyOf(item.id)]!,
    }));

  /** One at a time: a browser only shares right after a touch, so they have to be made before. */
  async function prepare() {
    setBusy(true);
    setError("");
    const batch = { ...ready };
    try {
      for (const [at, item] of missing.entries()) {
        if (!alive.current) return;
        setPreparing(at + 1);
        const image = await make(item.id).catch((cause) => {
          throw new Error(`${item.title}: ${serverMessage(cause, "no se pudo preparar su foto.")}`);
        });
        batch[keyOf(item.id)] = image;
        setReady((known) => ({ ...known, [keyOf(item.id)]: image }));
      }
      if (alive.current && Platform.OS === "android" && SHARES_TOGETHER) {
        await sharePhotos(photos(products, batch), text).catch(() => {
          throw Error("No se pudieron compartir las fotos. Guárdalas y envíalas desde tu galería.");
        });
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setPreparing(0);
      setBusy(false);
    }
  }

  async function run(action: () => Promise<string>, failed: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setNotice(await action());
    } catch {
      setError(failed);
    } finally {
      setBusy(false);
    }
  }
  const share = (list: SharedProduct[]) =>
    run(async () => {
      await sharePhotos(photos(list), text);
      // One by one on the phone: the next is already on screen.
      if (!SHARES_TOGETHER && index < products.length - 1) setIndex(index + 1);
      return "";
    }, "No se pudieron compartir. Guárdalas y envíalas desde tu galería.");
  const save = () =>
    run(async () => {
      if (!(await savePhotos(photos(products)))) return "";
      return products.length === 1 ? "Foto guardada." : "Fotos guardadas.";
    }, "No se pudieron guardar las fotos.");

  if (!settings) return null;
  const several = products.length > 1;
  const count = `${products.length} fotos`;
  return (
    <>
      <View style={styles.preview}>
        {preview ? (
          <Image
            source={{ uri: preview }}
            style={StyleSheet.absoluteFill}
            resizeMode="contain"
            accessibilityLabel={`Vista previa de ${product.title}`}
          />
        ) : error ? null : (
          <ActivityIndicator color={theme.action} accessibilityLabel="Preparando la foto" />
        )}
      </View>
      {several ? (
        <View style={styles.pager}>
          <Button
            title="Anterior"
            variant="secondary"
            disabled={busy || index === 0}
            onPress={() => setIndex(index - 1)}
          />
          <Text accessibilityLiveRegion="polite" style={styles.hint}>
            {index + 1} de {products.length}
          </Text>
          <Button
            title="Siguiente"
            variant="secondary"
            disabled={busy || index === products.length - 1}
            onPress={() => setIndex(index + 1)}
          />
        </View>
      ) : null}
      {error || notice ? (
        <Text accessibilityRole="alert" style={error ? styles.error : styles.notice}>
          {error || notice}
        </Text>
      ) : null}

      <View style={styles.setting}>
        <Text style={styles.label}>Precio en</Text>
        <PillGroup<PhotoCurrency>
          accessibilityLabel="Moneda del precio"
          value={settings.currency}
          onChange={(currency) => change({ currency })}
          options={[
            { value: "usd", label: "USD", disabled: busy },
            { value: "cup", label: "CUP", disabled: busy },
            { value: "both", label: "Los dos", disabled: busy },
          ]}
        />
      </View>
      <View style={styles.setting}>
        <Text style={styles.label}>Texto</Text>
        <PillGroup
          accessibilityLabel="Posición del texto"
          value={settings.position}
          onChange={(position) => change({ position })}
          options={[
            { value: "top", label: "Arriba", disabled: busy },
            { value: "bottom", label: "Abajo", disabled: busy },
          ]}
        />
      </View>
      <View style={styles.switchRow}>
        <Text style={styles.label}>Mostrar el nombre</Text>
        <AppSwitch
          value={settings.name}
          disabled={busy}
          onValueChange={(name) => change({ name })}
          accessibilityLabel="Mostrar el nombre"
        />
      </View>

      {SHARES_TOGETHER ? (
        <Text style={styles.hint}>
          Elige WhatsApp para enviar las fotos. Si falta el texto al abrir el chat, usa la pestaña
          Enlace para enviarlo aparte.
        </Text>
      ) : null}
      {!SHARES_TOGETHER ? (
        <Button
          icon="share"
          title={several ? "Compartir esta foto" : "Compartir foto"}
          disabled={!preview || busy}
          onPress={() => void share([product])}
        />
      ) : null}
      {missing.length && several && (SHARES_TOGETHER || SAVES_PHOTOS) ? (
        <Button
          variant={SHARES_TOGETHER ? "primary" : "secondary"}
          title={
            preparing
              ? `Preparando ${preparing} de ${missing.length + preparing - 1}…`
              : Platform.OS === "android" && SHARES_TOGETHER
                ? `Compartir ${count} y enlace`
                : `Preparar las ${count}`
          }
          disabled={busy}
          onPress={() => void prepare()}
        />
      ) : (
        <>
          {SHARES_TOGETHER && canShareFiles() ? (
            <Button
              icon="share"
              title={several ? `Compartir ${count} y enlace` : "Compartir foto y enlace"}
              disabled={missing.length > 0 || busy}
              onPress={() => void share(products)}
            />
          ) : null}
          {SAVES_PHOTOS ? (
            <Button
              icon="arrowDown"
              variant={SHARES_TOGETHER && !canShareFiles() ? "primary" : "secondary"}
              title={
                (Platform.OS === "web" ? "Descargar " : "Guardar ") +
                (several ? `las ${count}` : "foto")
              }
              disabled={missing.length > 0 || busy}
              onPress={() => void save()}
            />
          ) : null}
        </>
      )}
    </>
  );
}

function SelectionLink({
  products,
  link,
  message,
}: {
  products: SharedProduct[];
  link: string;
  message: string;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const [notice, setNotice] = useState("");
  async function copy(text: string, done: string) {
    try {
      if (Platform.OS === "web") {
        await navigator.clipboard.writeText(text);
        setNotice(done);
      } else await Share.share({ message: text });
    } catch {
      setNotice("No se pudo copiar. Mantén pulsado el texto para copiarlo.");
    }
  }

  return (
    <>
      <Text style={styles.hint}>
        Quien lo abra verá solo estos productos, con su precio y existencias de ese momento. Los que
        se agoten o retires dejan de salir.
      </Text>
      <Text selectable style={styles.message}>
        {message}
      </Text>
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      <Button
        icon="send"
        title="Abrir en WhatsApp"
        onPress={() =>
          void Linking.openURL(`https://wa.me/?text=${encodeURIComponent(message)}`).catch(() =>
            setNotice("No se pudo abrir WhatsApp. Copia el mensaje."),
          )
        }
      />
      <Button
        variant="secondary"
        title={Platform.OS === "web" ? "Copiar mensaje" : "Copiar o compartir mensaje"}
        onPress={() => void copy(message, "Mensaje copiado.")}
      />
      {Platform.OS === "web" ? (
        <Button
          variant="secondary"
          title="Copiar solo el enlace"
          onPress={() => void copy(link, "Enlace copiado.")}
        />
      ) : null}
      {products.length <= 10 ? <AnnounceText productIds={products.map(({ id }) => id)} /> : null}
    </>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    body: { gap: 14 },
    preview: {
      alignSelf: "center",
      width: "72%",
      maxWidth: 320,
      aspectRatio: 1080 / 1350,
      borderRadius: 12,
      overflow: "hidden",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.quietSurface,
    },
    pager: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 14 },
    setting: { gap: 6 },
    switchRow: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
    },
    label: { color: theme.text, fontSize: 15, fontWeight: "600", flexShrink: 1 },
    hint: { color: theme.muted, fontSize: 14, lineHeight: 20 },
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20 },
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
    message: {
      color: theme.text,
      fontSize: 14,
      lineHeight: 20,
      padding: 12,
      borderRadius: 12,
      backgroundColor: theme.quietSurface,
    },
  });
