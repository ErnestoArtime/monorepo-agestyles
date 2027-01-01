import { normalizeWhatsAppPhone } from "@agestyles/api-client/whatsapp";
import { BottomSheet, Button, useDialog, useToast } from "@agestyles/ui-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, StyleSheet, Text, TextInput, View } from "react-native";
import { hasPermission, OperationList, Row, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { money, serverMessage, shortDate } from "../lib/admin";
import {
  customerActivity,
  customerName,
  customerOrderStatus,
  customerProblem,
  customerSpent,
  CUSTOMERS,
  type CustomerDetail,
} from "../lib/customers";

/** One buyer of the store (AG-227): the orders placed in it and the store's private note. */
export default function StoreCustomerScreen() {
  const { key } = useLocalSearchParams<{ key?: string }>();
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const toast = useToast();
  const { request, seller, member } = useBusiness();
  const [data, setData] = useState<CustomerDetail | null>(null);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [, setNotice] = useNotice();
  const dialog = useDialog();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ name: "", phone: "" });
  const [draftError, setDraftError] = useState("");
  const [removed, setRemoved] = useState(false);
  const canEdit = hasPermission(member, "orders", "edit");
  const path = `${CUSTOMERS}/${encodeURIComponent(key ?? "")}`;

  const show = useCallback((next: CustomerDetail) => {
    setData(next);
    setNote(next.customer.note ?? "");
  }, []);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      show(await request<CustomerDetail>(path));
    } catch (cause) {
      setData(null);
      setError(serverMessage(cause, "No se pudo abrir este cliente."));
    } finally {
      setLoading(false);
    }
  }, [path, request, show]);
  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    setSaving(true);
    setError("");
    try {
      show(await request<CustomerDetail>(path, "POST", { note }));
      setNotice("Nota guardada.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar la nota."));
    } finally {
      setSaving(false);
    }
  }

  async function saveDetails() {
    if (saving || !data) return;
    const problem = customerProblem(draft);
    if (problem) return setDraftError(problem);
    setSaving(true);
    setDraftError("");
    try {
      const next = await request<CustomerDetail>(path, "POST", draft);
      setEditing(false);
      // A note being written stays as it is.
      setData(next);
      setNotice("Datos guardados.");
      // Its page goes by the phone.
      if (next.customer.key !== key) router.setParams({ key: next.customer.key });
    } catch (cause) {
      setDraftError(serverMessage(cause, "No se pudieron guardar los datos."));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (saving || !data) return;
    const kept = [
      data.manual_sales?.length ? "Sus ventas manuales seguirán en tus cuentas, sin cliente." : "",
      data.orders.length ? "Seguirá en la lista por sus pedidos en línea." : "",
    ].filter(Boolean);
    const accepted = await dialog.confirm({
      tone: "danger",
      title: `¿Borrar a ${customerName(data.customer)}?`,
      message: ["Se borrarán el nombre, el teléfono y la nota que guardaste.", ...kept].join(" "),
      confirmLabel: "Borrar cliente",
    });
    if (!accepted) return;
    setSaving(true);
    setError("");
    try {
      await request(path, "DELETE");
      setNotice("Cliente borrado.");
      // With a note half written the way out would ask about it.
      setNote(data.customer.note ?? "");
      setRemoved(true);
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo borrar el cliente."));
    } finally {
      setSaving(false);
    }
  }
  useEffect(() => {
    if (removed) router.back();
  }, [removed, router]);

  const customer = data?.customer;
  const whatsapp = normalizeWhatsAppPhone(customer?.phone);
  const greeting = `Hola${customer?.name ? `, ${customer.name.split(" ")[0]}` : ""}. Te escribo de ${seller?.name ?? "la tienda"}.`;

  return (
    <OperationList
      title={customer ? customerName(customer) : "Cliente"}
      subtitle=""
      loading={loading}
      error={error}
      isEmpty={false}
      onRefresh={() => void load()}
      save={
        canEdit && customer
          ? {
              title: "Guardar nota",
              dirty: note.trim() !== (customer.note ?? ""),
              saving,
              onSave: () => void save(),
            }
          : undefined
      }
    >
      {customer ? (
        <>
          <Section first icon="user" title="Contacto y compras">
            <Row
              title={customer.phone ?? "Sin teléfono"}
              detail={customerActivity(customer)}
              trailing={customerSpent(customer)}
            />
            {whatsapp ? (
              <View style={styles.block}>
                <Button
                  icon="send"
                  variant="secondary"
                  title="Escribir por WhatsApp"
                  onPress={() =>
                    void Linking.openURL(
                      `https://wa.me/${whatsapp}?text=${encodeURIComponent(greeting)}`,
                    ).catch(() => toast.show("No se pudo abrir WhatsApp.", "error"))
                  }
                />
              </View>
            ) : null}
          </Section>
          {canEdit || customer.note ? (
            <Section icon="edit" title="Nota privada">
              <View style={styles.block}>
                {canEdit ? (
                  <TextInput
                    value={note}
                    onChangeText={setNote}
                    multiline
                    maxLength={500}
                    accessibilityLabel="Nota privada"
                    placeholder="Prefiere talla M, paga en efectivo…"
                    placeholderTextColor={theme.placeholderText}
                    style={[theme.field, styles.note]}
                  />
                ) : (
                  <Text style={styles.text}>{customer.note}</Text>
                )}
                <Text style={styles.hint}>Solo la ve el equipo de tu tienda.</Text>
              </View>
            </Section>
          ) : null}
          {data.manual_sales?.length ? (
            <Section icon="shoppingCart" title="Ventas manuales">
              {data.manual_sales.map((sale) => (
                <Row
                  key={sale.id}
                  title={sale.title}
                  detail={`${shortDate(sale.created_at)}${sale.status === "reversed" ? " · Anulada" : ""}`}
                  trailing={money(sale.total, sale.currency_code)}
                  action={() => router.push({ pathname: "/manual-sale", params: { id: sale.id } })}
                />
              ))}
            </Section>
          ) : null}
          <Section icon="list" title="Pedidos en línea">
            {data.orders.length ? (
              data.orders.map((order) => (
                <Row
                  key={order.id}
                  title={`Pedido #${order.display_id ?? order.id.slice(-6)}`}
                  detail={[shortDate(order.created_at), customerOrderStatus(order)]
                    .filter(Boolean)
                    .join(" · ")}
                  trailing={money(order.total, order.currency_code)}
                  action={() =>
                    router.push({ pathname: "/(tabs)/orders", params: { pedido: order.id } })
                  }
                />
              ))
            ) : (
              <Row title="Todavía no ha comprado por Tienda" />
            )}
          </Section>
          {canEdit && customer.by_hand ? (
            <Section title="Datos del cliente">
              <View style={styles.block}>
                <Button
                  icon="edit"
                  variant="secondary"
                  title="Cambiar nombre o teléfono"
                  onPress={() => {
                    setDraft({ name: customer.name ?? "", phone: customer.phone ?? "" });
                    setDraftError("");
                    setEditing(true);
                  }}
                />
                <Button
                  icon="trash"
                  variant="secondary"
                  title="Borrar cliente"
                  disabled={saving}
                  onPress={() => void remove()}
                />
              </View>
            </Section>
          ) : null}
        </>
      ) : null}
      <BottomSheet
        visible={editing}
        editor
        title="Datos del cliente"
        onClose={() => {
          if (!saving) setEditing(false);
        }}
        footer={
          <Button
            title="Guardar"
            loading={saving}
            onPress={() => void saveDetails()}
            style={{ flex: 1 }}
          />
        }
      >
        <View style={{ gap: 14 }}>
          {(["name", "phone"] as const).map((field) => (
            <View key={field} style={{ gap: 6 }}>
              <Text style={styles.label}>{field === "name" ? "Nombre" : "Teléfono"}</Text>
              <TextInput
                value={draft[field]}
                onChangeText={(text) => setDraft((current) => ({ ...current, [field]: text }))}
                accessibilityLabel={field === "name" ? "Nombre" : "Teléfono"}
                keyboardType={field === "phone" ? "phone-pad" : "default"}
                autoCapitalize="words"
                maxLength={field === "phone" ? 24 : 80}
                placeholderTextColor={theme.placeholderText}
                style={theme.field}
              />
            </View>
          ))}
          {draftError ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {draftError}
            </Text>
          ) : null}
        </View>
      </BottomSheet>
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    block: { padding: 14, gap: 10, alignItems: "stretch" },
    note: { minHeight: 96, paddingVertical: 12, textAlignVertical: "top" },
    text: { color: theme.text, fontSize: 15, lineHeight: 21 },
    label: { color: theme.text, fontSize: 15, fontWeight: "600" },
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
  });
