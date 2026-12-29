import { apiMessage, explainError } from "@agestyles/api-client/error-cause";
import { BottomSheet, Button, useDialog } from "@agestyles/ui-native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { shortDate } from "../lib/admin";
import { canReduce, isPickup, type BusinessOrder } from "../lib/order-details";
import { variantLabel } from "../lib/variants";
import { Row, Section } from "./operation-list";

type Note = { note: string; by: string | null; at: string };
type Sheet = "note" | "contact" | "items";
const TITLE: Record<Sheet, string> = {
  note: "Nota interna",
  contact: "Corregir la entrega",
  items: "Quitar artículos",
};

/** What the store may write and correct in an order without canceling it (AG-251). */
export function OrderEditor({
  order,
  canEdit,
  onChanged,
}: {
  order: BusinessOrder;
  canEdit: boolean;
  /** The order changed: it has to be read again. */
  onChanged: (message: string) => void;
}) {
  const { request } = useBusiness();
  const theme = useBusinessTheme();
  const dialog = useDialog();
  const [note, setNote] = useState<Note | null>();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const path = `/vendor/agestyles/orders/${order.id}`;
  const pickup = isPickup(order);
  const address = order.shipping_address;
  const delivered = order.fulfillments?.some((entry) => !entry.canceled_at && entry.delivered_at);

  const readNote = useCallback(
    () =>
      request<{ note: Note | null }>(`${path}/note`)
        .then((data) => setNote(data.note))
        .catch(() => setNote(undefined)),
    [path, request],
  );
  useEffect(() => {
    setNote(undefined);
    void readNote();
  }, [readNote]);

  function open(next: Sheet) {
    setError("");
    setDraft(
      next === "note"
        ? { note: note?.note ?? "" }
        : {
            first_name: address?.first_name ?? "",
            last_name: address?.last_name ?? "",
            phone: address?.phone ?? "",
            address_1: address?.address_1 ?? "",
            address_2: address?.address_2 ?? "",
            city: address?.city ?? "",
          },
    );
    setQuantities(
      Object.fromEntries((order.items ?? []).map(({ id, quantity }) => [id, quantity])),
    );
    setSheet(next);
  }

  const removed = (order.items ?? []).filter(({ id, quantity }) => quantities[id] < quantity);
  const left = (order.items ?? []).some(({ id }) => quantities[id] > 0);

  async function save() {
    if (!sheet || saving) return;
    if (sheet === "items") {
      const accepted = await dialog.confirm({
        tone: "warning",
        title: "¿Quitar estos artículos?",
        message:
          "El comprador recibirá un aviso con el nuevo total. Las unidades vuelven a estar a la venta: si no las tienes, corrígelas en Inventario. Para añadirlas otra vez haría falta un pedido nuevo.",
        confirmLabel: "Quitar",
      });
      if (!accepted) return;
    }
    setSaving(true);
    setError("");
    try {
      if (sheet === "note") {
        const data = await request<{ note: Note | null }>(`${path}/note`, "POST", {
          note: draft.note,
        });
        setNote(data.note);
      } else if (sheet === "contact") {
        const { changed } = await request<{ changed: boolean }>(`${path}/address`, "POST", draft);
        if (changed) onChanged("Datos de entrega corregidos. Hemos avisado al comprador.");
      } else {
        await request(`${path}/items`, "POST", {
          items: removed.map(({ id }) => ({ id, quantity: quantities[id] })),
        });
        onChanged("Artículos quitados. Hemos avisado al comprador del nuevo total.");
      }
      setSheet(null);
    } catch (cause) {
      setError(apiMessage(cause) ?? explainError(cause, "No se pudo guardar. Inténtalo de nuevo."));
    } finally {
      setSaving(false);
    }
  }

  const field = (label: string, key: string, props: Partial<TextInputProps> = {}) => (
    <View style={styles.field}>
      <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
      <TextInput
        value={draft[key] ?? ""}
        onChangeText={(value) => setDraft((current) => ({ ...current, [key]: value }))}
        accessibilityLabel={label}
        placeholderTextColor={theme.placeholderText}
        {...props}
        style={[theme.field, props.multiline && styles.long]}
      />
    </View>
  );

  if (!note && !canEdit) return null;
  return (
    <Section title="Notas y cambios">
      {note ? (
        <Row
          title={note.note}
          detail={["Solo la ve tu tienda", note.by, shortDate(note.at)].filter(Boolean).join(" · ")}
        />
      ) : null}
      {canEdit ? (
        <View style={styles.actions}>
          <Button
            title={note ? "Cambiar la nota" : "Añadir una nota interna"}
            icon="edit"
            variant="secondary"
            // Without having read it, saving would write over the one there is.
            disabled={note === undefined}
            onPress={() => open("note")}
          />
          {!delivered && order.status === "pending" ? (
            <Button
              title={pickup ? "Corregir nombre o teléfono" : "Corregir dirección o teléfono"}
              icon="mapPin"
              variant="secondary"
              onPress={() => open("contact")}
            />
          ) : null}
          {canReduce(order) ? (
            <Button
              title="Quitar artículos"
              icon="minus"
              variant="secondary"
              onPress={() => open("items")}
            />
          ) : null}
        </View>
      ) : null}
      <BottomSheet
        visible={sheet !== null}
        editor
        onClose={() => {
          if (!saving) setSheet(null);
        }}
        title={sheet ? TITLE[sheet] : ""}
        footer={
          <Button
            title={sheet === "items" ? "Quitar del pedido" : "Guardar"}
            loading={saving}
            disabled={sheet === "items" && (!removed.length || !left)}
            style={styles.grow}
            onPress={() => void save()}
          />
        }
      >
        <View style={styles.form}>
          {error ? (
            <Text accessibilityRole="alert" style={[styles.hint, { color: theme.error }]}>
              {error}
            </Text>
          ) : null}
          {sheet === "note" ? (
            <>
              {field("Nota", "note", { multiline: true, maxLength: 1000 })}
              <Text style={[styles.hint, { color: theme.muted }]}>
                Solo la ve tu tienda. Déjala vacía para quitarla.
              </Text>
            </>
          ) : null}
          {sheet === "contact" ? (
            <>
              {field("Nombre", "first_name", { maxLength: 80, autoCapitalize: "words" })}
              {field("Apellidos", "last_name", { maxLength: 80, autoCapitalize: "words" })}
              {field("Teléfono", "phone", { maxLength: 30, keyboardType: "phone-pad" })}
              {pickup ? null : (
                <>
                  {field("Dirección", "address_1", { maxLength: 200 })}
                  {field("Apartamento, entrecalles…", "address_2", { maxLength: 200 })}
                  {field("Municipio", "city", { maxLength: 80 })}
                  <Text style={[styles.hint, { color: theme.muted }]}>
                    El envío no se vuelve a calcular. Si cambias la dirección se quita el punto del
                    mapa.
                  </Text>
                </>
              )}
            </>
          ) : null}
          {sheet === "items" ? (
            <>
              {(order.items ?? []).map((item) => {
                const quantity = quantities[item.id] ?? 0;
                const name = [item.title ?? "Artículo", variantLabel(item.variant_title)]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <View key={item.id} style={[styles.line, { borderColor: theme.border }]}>
                    <View style={styles.grow}>
                      <Text style={[styles.label, { color: theme.text }]}>{name}</Text>
                      <Text style={[styles.hint, { color: theme.muted }]}>
                        {quantity ? `Quedan ${quantity} de ${item.quantity}` : "Sale del pedido"}
                      </Text>
                    </View>
                    <Button
                      title="Quitar 1"
                      variant="secondary"
                      accessibilityLabel={`Quitar una unidad de ${name}`}
                      disabled={!quantity}
                      onPress={() =>
                        setQuantities((current) => ({ ...current, [item.id]: quantity - 1 }))
                      }
                    />
                  </View>
                );
              })}
              {removed.length ? (
                <Button
                  title="Empezar otra vez"
                  variant="secondary"
                  onPress={() => open("items")}
                />
              ) : null}
              {!left ? (
                <Text style={[styles.hint, { color: theme.muted }]}>
                  El pedido se quedaría vacío. Si no puedes servirlo, cancélalo.
                </Text>
              ) : null}
            </>
          ) : null}
        </View>
      </BottomSheet>
    </Section>
  );
}

const styles = StyleSheet.create({
  actions: { padding: 14, gap: 10 },
  form: { gap: 14 },
  field: { gap: 6 },
  label: { fontSize: 15, fontWeight: "600" },
  hint: { fontSize: 14, lineHeight: 20 },
  long: { minHeight: 110, paddingVertical: 12, textAlignVertical: "top" },
  line: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  grow: { flex: 1 },
});
