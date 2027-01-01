import { apiMessage, explainError } from "@agestyles/api-client/error-cause";
import { Icon } from "@agestyles/icons";
import { AppSwitch, Button, Card, useToast } from "@agestyles/ui-native";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Image, StyleSheet, Text, TextInput, View } from "react-native";
import { CardGrid } from "../components/card-grid";
import { CategoryPicker, type CategoryNode } from "../components/category-picker";
import { hasPermission, OperationList } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { usePlan } from "../hooks/use-plan";
import { aiErrorMessage } from "../lib/ai-errors";
import {
  draftBody,
  joinCandidate,
  joinRows,
  MAX_BATCH_PHOTOS,
  photoRow,
  rowProblem,
  separateRow,
  type PhotoRow,
} from "../lib/photo-products";
import { photoForm, preparePhoto } from "../lib/photo-upload";

type AiStatus = { allowed: boolean; photo_products?: boolean; used: number; limit: number };
type Proposal = Pick<PhotoRow, "title" | "description" | "look" | "review"> & {
  category_id: string | null;
};

const newId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12).padEnd(10, "0")}`;

/**
 * «Productos desde fotos» (AG-228): up to ten photos, a proposal for each one and a list to
 * correct before creating the drafts. The price is always typed here, never proposed.
 */
export default function ProductPhotosScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const toast = useToast();
  const plan = usePlan();
  const { request, upload, member, seller } = useBusiness();
  const canEdit = hasPermission(member, "products", "edit");
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [left, setLeft] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [rows, setRows] = useState<PhotoRow[]>([]);
  const [busy, setBusy] = useState<"reading" | "creating" | null>(null);
  // State arrives late to a second tap; this does not.
  const working = useRef(false);
  const photoLimit = Math.min(plan.access?.limits.images_per_product ?? 6, 6);

  const loadStatus = useCallback(async () => {
    const status = await request<AiStatus>("/vendor/agestyles/ai-studio");
    setAi(status);
    setLeft(Math.max(status.limit - status.used, 0));
  }, [request]);

  useEffect(() => {
    if (!seller) return;
    setRows([]);
    setLoading(true);
    setError("");
    Promise.all([
      loadStatus(),
      request<{ product_categories: (CategoryNode & { is_active?: boolean })[] }>(
        "/vendor/product-categories?limit=500&fields=id,name,parent_category_id,is_active",
      ).then((data) =>
        setCategories((data.product_categories ?? []).filter((c) => c.is_active !== false)),
      ),
    ])
      .catch((cause) => setError(explainError(cause, "No se pudo abrir esta herramienta.")))
      .finally(() => setLoading(false));
  }, [loadStatus, request, seller]);

  const patch = (id: string, change: Partial<PhotoRow>) =>
    setRows((all) => all.map((row) => (row.id === id ? { ...row, ...change } : row)));

  /** Uploads one photo and asks what it shows; a failure stays in its own row. */
  async function read(row: PhotoRow) {
    const photo = row.photos[0]!;
    let url = photo.url;
    patch(row.id, { state: "reading", error: "" });
    try {
      if (!url) {
        const { files } = await upload(await photoForm(photo.uri));
        url = files[0]?.url ?? "";
        if (!url) throw new Error("missing uploaded photo");
        patch(row.id, { photos: [{ uri: photo.uri, url }] });
      }
      const { proposal, left: remaining } = await request<{ proposal: Proposal; left: number }>(
        "/vendor/agestyles/ai-studio/photo-product",
        "POST",
        { image_url: url },
      );
      setLeft(remaining);
      patch(row.id, {
        state: "ready",
        title: proposal.title,
        description: proposal.description,
        categoryId: proposal.category_id,
        look: proposal.look,
        review: proposal.review,
      });
    } catch (cause) {
      patch(row.id, {
        state: "failed",
        error: url
          ? aiErrorMessage(cause, "La IA no reconoció esta foto. Reinténtalo o escribe los datos.")
          : explainError(cause, "No se pudo subir esta foto. Reinténtalo."),
      });
      // A failed call may have counted too.
      await loadStatus().catch(() => undefined);
    }
  }

  async function readAll(pending: PhotoRow[]) {
    if (working.current) return;
    working.current = true;
    setBusy("reading");
    try {
      // One by one: the free AI plans limit the calls per minute.
      for (const row of pending) await read(row);
    } finally {
      working.current = false;
      setBusy(null);
    }
  }

  const used = rows.reduce((total, row) => total + row.photos.length, 0);
  const room = Math.min(MAX_BATCH_PHOTOS - used, left);

  async function choose() {
    if (working.current || room <= 0) return;
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: room,
      quality: 1,
    });
    if (picked.canceled) return;
    // The browser's chooser does not limit how many are chosen.
    if (picked.assets.length > room)
      toast.show(`Se añaden solo ${room === 1 ? "1 foto" : `${room} fotos`}.`, "info");
    try {
      const added: PhotoRow[] = [];
      for (const asset of picked.assets.slice(0, room))
        added.push(photoRow(newId(), await preparePhoto(asset)));
      setRows((all) => [...all, ...added]);
      await readAll(added);
    } catch {
      setError("No se pudieron preparar las fotos. Prueba con otras.");
    }
  }

  const pending = rows.filter((row) => row.include && row.state !== "created");
  const created = rows.filter((row) => row.state === "created").length;
  const blocked = pending.find(rowProblem);

  async function create() {
    if (working.current || !pending.length || blocked) return;
    working.current = true;
    setBusy("creating");
    setError("");
    let done = 0;
    try {
      for (const row of pending) {
        patch(row.id, { state: "creating", error: "" });
        try {
          await request("/vendor/agestyles/products", "POST", draftBody(row));
          patch(row.id, { state: "created" });
          done += 1;
        } catch (cause) {
          const reason = apiMessage(cause);
          patch(row.id, {
            state: "ready",
            error: reason ?? explainError(cause, "No se pudo crear. Inténtalo de nuevo."),
          });
          // The plan's limit or a missing contact stop all the others too.
          if (reason && /^Tu plan|WhatsApp|^Tu rol/.test(reason)) {
            setError(reason);
            break;
          }
        }
      }
    } finally {
      working.current = false;
      setBusy(null);
    }
    if (done)
      toast.show(done === 1 ? "Borrador creado." : `${done} borradores creados.`, "success");
  }

  const included = plan.has("ai_studio");
  const available = canEdit && included && !!ai?.allowed && !!ai.photo_products;
  const reason = !canEdit
    ? "Tu rol no permite crear productos."
    : !included
      ? "El Estudio con IA no está incluido en el plan de tu tienda. Mira qué incluye en Mi plan."
      : ai && !ai.allowed
        ? "La IA está disponible para el propietario y la administración de la tienda."
        : "La lectura de fotos con IA todavía no está activada en el servidor.";
  const finished = rows.length > 0 && !pending.length && created > 0;

  return (
    <OperationList
      title="Productos desde fotos"
      subtitle="Elige las fotos, revisa lo que propone la IA y crea los borradores de una vez."
      loading={loading}
      error={error}
      isEmpty={false}
      save={
        available && pending.length
          ? {
              dirty: true,
              saving: busy === "creating",
              onSave: () => void create(),
              title: pending.length === 1 ? "Crear borrador" : `Crear ${pending.length} borradores`,
              problem:
                busy === "reading"
                  ? "Leyendo las fotos…"
                  : blocked
                    ? `${blocked.title.trim() || `Producto ${rows.indexOf(blocked) + 1}`}: ${rowProblem(blocked)}`
                    : undefined,
            }
          : undefined
      }
    >
      {loading || (error && !ai) ? null : !available ? (
        <Card>
          <Text style={styles.text}>{reason}</Text>
        </Card>
      ) : (
        <View style={styles.page}>
          {finished ? (
            <Card style={styles.card}>
              <Text accessibilityRole="header" style={styles.heading}>
                {created === 1 ? "Borrador creado" : `${created} borradores creados`}
              </Text>
              <Text style={styles.text}>
                Ábrelos en Productos para revisarlos. No se ven en la Tienda hasta que los
                publiques.
              </Text>
              <Button title="Ver productos" onPress={() => router.replace("/(tabs)/products")} />
              <Button title="Cargar más fotos" variant="secondary" onPress={() => setRows([])} />
            </Card>
          ) : (
            <Card style={styles.card}>
              <Text style={styles.text}>
                La IA propone el nombre, la descripción y la categoría de cada foto. Puede
                equivocarse: revísalo todo. El precio lo pones tú.
              </Text>
              <Text accessibilityLiveRegion="polite" style={styles.hint}>
                {left === 0
                  ? "Ya no quedan usos de la IA este mes."
                  : `Cada foto gasta un uso de la IA. ${left === 1 ? "Queda 1" : `Quedan ${left}`} este mes.`}
              </Text>
              <Button
                icon="plus"
                title={rows.length ? "Añadir fotos" : `Elegir fotos (hasta ${Math.max(room, 1)})`}
                variant={rows.length ? "secondary" : "primary"}
                disabled={!!busy || room <= 0}
                onPress={() => void choose()}
              />
            </Card>
          )}
          {finished ? null : (
            <CardGrid maxColumns={2}>
              {rows.map((row, index) => {
                const same = busy ? null : joinCandidate(rows, row, photoLimit);
                const locked = !!busy || row.state === "created";
                const name = row.title.trim() || `producto ${index + 1}`;
                return (
                  <Card key={row.id} style={styles.card}>
                    <View style={styles.head}>
                      <View style={styles.photos}>
                        {row.photos.map((photo) => (
                          <Image
                            key={photo.uri}
                            source={{ uri: photo.uri }}
                            style={styles.photo}
                            resizeMode="cover"
                            accessibilityLabel={`Foto de ${name}`}
                          />
                        ))}
                      </View>
                      {row.state === "created" ? (
                        <View style={styles.done}>
                          <Icon name="check" size={18} color={theme.successText} />
                          <Text style={styles.doneText}>Creado</Text>
                        </View>
                      ) : (
                        <View style={styles.include}>
                          <Text style={styles.label}>Crear</Text>
                          <AppSwitch
                            value={row.include}
                            disabled={locked}
                            onValueChange={(include) => patch(row.id, { include })}
                            accessibilityLabel={`Crear ${name}`}
                          />
                        </View>
                      )}
                    </View>
                    {row.state === "reading" || row.state === "waiting" ? (
                      <Text accessibilityLiveRegion="polite" style={styles.hint}>
                        {row.state === "reading" ? "Leyendo la foto…" : "En espera…"}
                      </Text>
                    ) : null}
                    {row.error ? (
                      <Text accessibilityRole="alert" style={styles.error}>
                        {row.error}
                      </Text>
                    ) : null}
                    {row.state === "failed" ? (
                      <Button
                        icon="refresh"
                        title="Reintentar"
                        variant="secondary"
                        disabled={!!busy || left === 0}
                        onPress={() => void readAll([row])}
                      />
                    ) : null}
                    {same ? (
                      <View style={styles.notice}>
                        <Text style={styles.text}>
                          Parece el mismo producto que «{same.title}». ¿Lo dejamos en uno con las
                          dos fotos?
                        </Text>
                        <View style={styles.pair}>
                          <Button
                            title="Unir"
                            style={styles.flex}
                            onPress={() => setRows((all) => joinRows(all, row.id, same.id))}
                          />
                          <Button
                            title="Son distintos"
                            variant="secondary"
                            style={styles.flex}
                            onPress={() => patch(row.id, { apart: true })}
                          />
                        </View>
                      </View>
                    ) : null}
                    {row.joined && !locked ? (
                      <Button
                        title="Separar las fotos"
                        variant="secondary"
                        onPress={() => setRows((all) => separateRow(all, row.id))}
                      />
                    ) : null}
                    {row.include && !["reading", "waiting", "created"].includes(row.state) ? (
                      <>
                        {row.review.length ? (
                          <Text style={styles.warning}>
                            Comprueba:{" "}
                            {row.review
                              .map(({ rule, detail }) => `${rule} («${detail}»)`)
                              .join(", ")}
                            .
                          </Text>
                        ) : null}
                        <Labelled label="Nombre" styles={styles}>
                          <TextInput
                            value={row.title}
                            onChangeText={(title) => patch(row.id, { title })}
                            editable={!locked}
                            maxLength={120}
                            accessibilityLabel={`Nombre, producto ${index + 1}`}
                            style={styles.input}
                          />
                        </Labelled>
                        <Labelled label="Descripción" styles={styles}>
                          <TextInput
                            value={row.description}
                            onChangeText={(description) => patch(row.id, { description })}
                            editable={!locked}
                            multiline
                            maxLength={5000}
                            textAlignVertical="top"
                            accessibilityLabel={`Descripción, producto ${index + 1}`}
                            style={[styles.input, styles.multiline]}
                          />
                        </Labelled>
                        <CategoryPicker
                          label="Categoría"
                          categories={categories}
                          value={row.categoryId}
                          onChange={(categoryId) => patch(row.id, { categoryId })}
                        />
                        <View style={styles.pair}>
                          <Labelled label="Precio (USD)" styles={styles} flex>
                            <TextInput
                              value={row.price}
                              onChangeText={(price) => patch(row.id, { price })}
                              editable={!locked}
                              keyboardType="decimal-pad"
                              placeholder="0,00"
                              placeholderTextColor={theme.placeholderText}
                              accessibilityLabel={`Precio en USD, producto ${index + 1}`}
                              style={styles.input}
                            />
                          </Labelled>
                          <Labelled label="Existencias" styles={styles} flex>
                            <TextInput
                              value={row.stock}
                              onChangeText={(stock) => patch(row.id, { stock })}
                              editable={!locked}
                              keyboardType="number-pad"
                              placeholder="0"
                              placeholderTextColor={theme.placeholderText}
                              accessibilityLabel={`Existencias, producto ${index + 1}`}
                              style={styles.input}
                            />
                          </Labelled>
                        </View>
                      </>
                    ) : null}
                  </Card>
                );
              })}
            </CardGrid>
          )}
        </View>
      )}
    </OperationList>
  );
}

function Labelled({
  label,
  children,
  styles,
  flex,
}: {
  label: string;
  children: React.ReactNode;
  styles: ReturnType<typeof createStyles>;
  flex?: boolean;
}) {
  return (
    <View style={[styles.field, flex && styles.flex]}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    page: { gap: 14 },
    card: { gap: 12 },
    heading: { color: theme.text, fontSize: 18, fontWeight: "700" },
    text: { color: theme.text, fontSize: 14, lineHeight: 20 },
    hint: { color: theme.muted, fontSize: 14, lineHeight: 20 },
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
    warning: { color: theme.warning, fontSize: 14, lineHeight: 20 },
    head: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
    photos: { flex: 1, flexDirection: "row", flexWrap: "wrap", gap: 8 },
    photo: { width: 88, height: 88, borderRadius: 10, backgroundColor: theme.quietSurface },
    include: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 },
    done: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
    doneText: { color: theme.successText, fontSize: 14, fontWeight: "600" },
    notice: {
      gap: 10,
      padding: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.action,
    },
    pair: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    flex: { flex: 1, minWidth: 120 },
    field: { gap: 6 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    input: { ...theme.field, paddingVertical: 11 },
    multiline: { minHeight: 88, lineHeight: 21 },
  });
