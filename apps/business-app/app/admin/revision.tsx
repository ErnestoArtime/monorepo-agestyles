import { Suggestions } from "../../components/admin-choices";
import { mediaVariant } from "@agestyles/api-client/media";
import { useNotice } from "../../hooks/use-notice";
import { BottomSheet, Button } from "@agestyles/ui-native";
import { Icon } from "@agestyles/icons";
import { useCallback, useEffect, useState, useRef } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section } from "../../components/operation-list";
import { useAdmin } from "../../context/admin-context";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { adminError, CHANGE_TYPE, money, serverMessage, shortDate } from "../../lib/admin";

type ProductChange = {
  id: string;
  product_id: string;
  status: string;
  type: string;
  action_count?: number;
  product_title?: string | null;
  product_thumbnail?: string | null;
  seller_name?: string | null;
  seller_handle?: string | null;
  external_note?: string | null;
  created_at?: string;
};
type ChangeLine = {
  label: string;
  before?: string | null;
  after?: string | null;
  photos_before?: string[];
  photos_after?: string[];
};
type ChangeDetail = {
  changes: ChangeLine[];
  product: {
    title: string | null;
    description: string | null;
    photos: string[];
    variants: string[];
    category?: string | null;
    prices?: { title: string; price: number | null }[];
  } | null;
};

/** Product requests from every store (new products, changes, removals) waiting for approval. */
export default function AdminReviewScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { adminRequest } = useAdmin();
  const [changes, setChanges] = useState<ProductChange[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();
  const [chosen, setChosen] = useState<ProductChange | null>(null);
  const [detail, setDetail] = useState<ChangeDetail | null>(null);
  const [detailError, setDetailError] = useState("");
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await adminRequest<{ product_changes: ProductChange[] }>(
        "/admin/product-changes?limit=100&order=-created_at",
      );
      setChanges(data.product_changes ?? []);
    } catch (cause) {
      setError(adminError(cause, "No se pudieron cargar los productos en revisión."));
    } finally {
      setLoading(false);
    }
  }, [adminRequest]);

  useEffect(() => {
    void load();
  }, [load]);

  const latest = useRef(0);
  async function open(change: ProductChange) {
    const version = ++latest.current;
    setChosen(change);
    setDetail(null);
    setDetailError("");
    setDeclining(false);
    setNote("");
    try {
      const response = await adminRequest<ChangeDetail>(
        `/admin/agestyles/product-changes/${change.id}`,
      );
      if (latest.current === version) setDetail(response);
    } catch (cause) {
      if (version === latest.current)
        setDetailError(adminError(cause, "No se pudo ver qué cambia. Vuelve a intentarlo."));
    }
  }

  async function decide(change: ProductChange, decision: "approve" | "reject") {
    if (busy || !detail) return;
    if (decision === "reject" && !note.trim()) {
      setDetailError("Escribe por qué no se aprueba: la tienda lo leerá.");
      return;
    }
    setBusy(decision);
    setDetailError("");
    try {
      await adminRequest(`/admin/agestyles/product-changes/${change.id}`, "POST", {
        decision,
        reason: decision === "reject" ? note.trim() : "",
      });
      setChosen(null);
      setNotice(
        `«${change.product_title ?? "Producto"}» ${decision === "approve" ? "aprobado" : "rechazado"}. Hemos avisado a la tienda.`,
      );
      await load();
    } catch (cause) {
      setDetailError(serverMessage(cause, "No se pudo guardar la decisión."));
    } finally {
      setBusy("");
    }
  }

  return (
    <OperationList
      title="Productos en revisión"
      subtitle="Altas, cambios y retiradas de productos que las tiendas envían para aprobar."
      loading={loading}
      error={error}
      empty="No hay productos esperando revisión."
      isEmpty={!changes.length}
      onRefresh={() => void load()}
    >
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {changes.length ? (
        <Section title={`Solicitudes (${changes.length})`}>
          {changes.map((change) => (
            <Pressable
              key={change.id}
              accessibilityRole="button"
              accessibilityLabel={`${change.product_title ?? "Producto"}: ver qué cambia y decidir`}
              onPress={() => void open(change)}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
              <View style={styles.thumb}>
                {change.product_thumbnail ? (
                  <Image
                    source={{ uri: mediaVariant(change.product_thumbnail, 400) }}
                    style={StyleSheet.absoluteFill}
                    resizeMode="cover"
                    accessibilityIgnoresInvertColors
                  />
                ) : (
                  <Icon name="package" size={22} color={theme.muted} />
                )}
              </View>
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>{change.product_title ?? "Producto"}</Text>
                <Text style={styles.muted}>
                  {change.seller_name ?? "Tienda"} · {CHANGE_TYPE[change.type] ?? "Solicitud"}
                  {change.created_at ? ` · ${shortDate(change.created_at)}` : ""}
                </Text>
                {change.external_note ? (
                  <Text style={styles.muted}>Nota: {change.external_note}</Text>
                ) : null}
              </View>
              <Icon name="chevronRight" size={20} color={theme.muted} />
            </Pressable>
          ))}
        </Section>
      ) : null}
      <BottomSheet
        visible={!!chosen}
        onClose={() => {
          if (!busy) {
            latest.current++;
            setChosen(null);
          }
        }}
        title={chosen?.product_title ?? "Solicitud"}
        footer={
          chosen ? (
            declining ? (
              <>
                <Button
                  title="Volver"
                  variant="secondary"
                  style={styles.grow}
                  disabled={!!busy}
                  onPress={() => {
                    setNote("");
                    setDeclining(false);
                  }}
                />
                <Button
                  title="Rechazar"
                  variant="danger"
                  loading={busy === "reject"}
                  style={styles.grow}
                  onPress={() => void decide(chosen, "reject")}
                />
              </>
            ) : (
              <>
                <Button
                  title="Rechazar"
                  variant="secondary"
                  disabled={!!busy || !detail}
                  style={styles.grow}
                  onPress={() => setDeclining(true)}
                />
                <Button
                  title="Aprobar"
                  loading={busy === "approve"}
                  disabled={!detail}
                  style={styles.grow}
                  onPress={() => void decide(chosen, "approve")}
                />
              </>
            )
          ) : undefined
        }
      >
        {chosen ? (
          <>
            <Text style={styles.muted}>
              {chosen.seller_name ?? "Tienda"} · {CHANGE_TYPE[chosen.type] ?? "Solicitud"}
              {chosen.created_at ? ` · ${shortDate(chosen.created_at)}` : ""}
            </Text>
            {detailError ? (
              <Text accessibilityRole="alert" style={styles.danger}>
                {detailError}
              </Text>
            ) : null}
            {declining && !note ? (
              <Suggestions
                label="Motivo"
                disabled={!!busy}
                items={[
                  "Faltan fotos del producto",
                  "Revisa la descripción",
                  "Revisa las variantes",
                ]}
                select={setNote}
              />
            ) : null}
            {declining ? (
              <TextInput
                value={note}
                onChangeText={setNote}
                autoFocus
                multiline
                maxLength={500}
                placeholder="Motivo, para que la tienda sepa qué corregir (p. ej., faltan fotos de la etiqueta)"
                placeholderTextColor={theme.muted}
                accessibilityLabel="Motivo del rechazo"
                style={[styles.input, styles.reason]}
              />
            ) : null}
            {!detail && !detailError ? (
              <Text style={styles.muted}>Cargando los cambios…</Text>
            ) : null}
            {detail?.changes.map((line, index) => (
              <View key={index} style={styles.change}>
                <Text style={styles.rowTitle}>{line.label}</Text>
                {line.photos_after || line.photos_before ? (
                  <>
                    <Photos label="Antes" urls={line.photos_before ?? []} />
                    <Photos label="Después" urls={line.photos_after ?? []} />
                  </>
                ) : (
                  <>
                    {line.before ? <Text style={styles.before}>{line.before}</Text> : null}
                    {line.after ? (
                      <Text style={styles.after}>{line.after}</Text>
                    ) : line.before ? null : (
                      <Text style={styles.muted}>Vacío</Text>
                    )}
                  </>
                )}
              </View>
            ))}
            {detail && !detail.changes.length && detail.product ? (
              <View style={styles.change}>
                <Photos label="Fotos" urls={detail.product.photos} />
                <Text style={styles.after}>{detail.product.description || "Sin descripción"}</Text>
                <Text style={styles.muted}>
                  Categoría: {detail.product.category ?? "sin categoría"}
                </Text>
                {detail.product.prices?.length ? (
                  detail.product.prices.map(({ title, price }, index) => (
                    <Text key={index} style={styles.muted}>
                      {title || "Variante"}: {price === null ? "sin precio" : money(price)}
                    </Text>
                  ))
                ) : detail.product.variants.length ? (
                  <Text style={styles.muted}>Variantes: {detail.product.variants.join(", ")}</Text>
                ) : null}
              </View>
            ) : null}
          </>
        ) : null}
      </BottomSheet>
    </OperationList>
  );
}

function Photos({ label, urls }: { label: string; urls: string[] }) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  return (
    <View style={styles.photos}>
      <Text style={styles.muted}>{urls.length ? label : `${label}: sin fotos`}</Text>
      <View style={styles.photoRow}>
        {urls.map((url) => (
          <Image
            key={url}
            source={{ uri: mediaVariant(url, 400) }}
            style={styles.photo}
            resizeMode="cover"
            accessibilityIgnoresInvertColors
          />
        ))}
      </View>
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    row: {
      minHeight: 76,
      paddingHorizontal: 14,
      paddingVertical: 12,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    thumb: {
      width: 56,
      height: 56,
      borderRadius: 10,
      overflow: "hidden",
      backgroundColor: theme.quietSurface,
      alignItems: "center",
      justifyContent: "center",
    },
    flex: { flex: 1, gap: 3 },
    pressed: { backgroundColor: theme.quietSurface },
    grow: { flex: 1 },
    rowTitle: { color: theme.text, fontSize: 15, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    danger: { color: theme.error, fontSize: 14, fontWeight: "600" },
    change: {
      gap: 6,
      paddingTop: 12,
      borderTopColor: theme.border,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
    before: {
      color: theme.muted,
      fontSize: 15,
      lineHeight: 21,
      textDecorationLine: "line-through",
    },
    after: { color: theme.text, fontSize: 15, lineHeight: 21 },
    photos: { gap: 6 },
    photoRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    photo: { width: 76, height: 76, borderRadius: 10, backgroundColor: theme.quietSurface },
    reason: { minHeight: 96, paddingTop: 12, textAlignVertical: "top" },
    input: theme.field,
  });
