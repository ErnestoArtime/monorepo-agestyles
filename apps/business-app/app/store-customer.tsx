import { normalizeWhatsAppPhone } from "@agestyles/api-client/whatsapp";
import { Button, useToast } from "@agestyles/ui-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, StyleSheet, Text, TextInput, View } from "react-native";
import { hasPermission, OperationList, Row, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { money, ORDER_STATUS, serverMessage, shortDate } from "../lib/admin";
import {
  customerActivity,
  customerName,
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
          <Section first icon="user" title={customerName(customer)}>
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
          <Section icon="list" title="Pedidos en tu tienda">
            {data.orders.length ? (
              data.orders.map((order) => (
                <Row
                  key={order.id}
                  title={`Pedido #${order.display_id ?? order.id.slice(-6)}`}
                  detail={`${shortDate(order.created_at)} · ${ORDER_STATUS[order.status] ?? "Sin información"}`}
                  trailing={money(order.total, order.currency_code)}
                  action={() =>
                    router.push({ pathname: "/(tabs)/orders", params: { pedido: order.id } })
                  }
                />
              ))
            ) : (
              <Row title="Todavía no ha comprado en tu tienda" />
            )}
          </Section>
        </>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    block: { padding: 14, gap: 10, alignItems: "stretch" },
    note: { minHeight: 96, paddingVertical: 12, textAlignVertical: "top" },
    text: { color: theme.text, fontSize: 15, lineHeight: 21 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
  });
