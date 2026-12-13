import { confirmedStoreCount } from "../lib/purchase-confirmation";
import { useCustomer } from "../context/customer-context";
import { orderWhatsAppLinks } from "../lib/order-whatsapp";
import { Icon } from "@agestyles/icons";
import { Button, Card, KeyValueRow, useUiTheme } from "@agestyles/ui-native";
import { Stack, useLocalSearchParams, useRouter, type Href } from "expo-router";
import { Linking, ScrollView, StyleSheet, Text, View } from "react-native";
import { buyerHref } from "../config";

/** Purchase confirmation (reference POS style): success notice, reference and next actions. */
export default function MarketplaceConfirmation() {
  const { groupId } = useLocalSearchParams<{ groupId?: string }>();
  const { color } = useUiTheme();
  const router = useRouter();
  const { customer } = useCustomer();
  const stores = confirmedStoreCount(groupId);
  if (!stores) {
    return (
      <ScrollView
        style={{ backgroundColor: color.background }}
        contentContainerStyle={styles.content}
      >
        <Stack.Screen options={{ title: "Estado del pedido" }} />
        <Card style={styles.card}>
          <Text accessibilityRole="header" style={[styles.heading, { color: color.text }]}>
            No podemos confirmar este pedido
          </Text>
          <Text style={[styles.help, { color: color.text }]}>
            {customer
              ? "Revisa Mis pedidos antes de volver a comprar."
              : "Si ya realizaste la compra, consulta tu correo antes de repetirla."}
          </Text>
          {customer ? (
            <Button
              title="Ver mis pedidos"
              onPress={() => router.replace(buyerHref("/(drawer)/(tabs)/account/orders") as Href)}
            />
          ) : null}
          <Button
            title="Volver al catálogo"
            variant="secondary"
            onPress={() => router.replace(buyerHref("/(drawer)/(tabs)/(home)") as Href)}
          />
        </Card>
      </ScrollView>
    );
  }
  const whatsappLinks = orderWhatsAppLinks(groupId);

  return (
    <ScrollView
      style={{ backgroundColor: color.background }}
      contentContainerStyle={styles.content}
    >
      <Stack.Screen options={{ title: "Compra confirmada" }} />
      <Card style={styles.card}>
        <View
          style={{
            alignSelf: "center",
            padding: 13,
            borderRadius: 28,
            backgroundColor: color.successSoft,
          }}
        >
          <Icon name="check" size={28} color={color.success} />
        </View>
        <Text accessibilityRole="header" style={[styles.heading, { color: color.text }]}>
          ¡Pedido confirmado!
        </Text>
        <View
          accessibilityRole="alert"
          style={[styles.notice, { backgroundColor: color.quietSurface }]}
        >
          <Text style={[styles.noticeText, { color: color.text }]}>
            {stores > 1
              ? `Dividimos tu compra en ${stores} pedidos, uno por tienda, para que cada una prepare su parte.`
              : "La tienda lo preparará en breve."}
          </Text>
        </View>
        <KeyValueRow label="Referencia">
          <Text selectable style={[styles.reference, { color: color.text }]}>
            {groupId}
          </Text>
        </KeyValueRow>
        <KeyValueRow label="Tiendas" value={String(stores)} />

        {customer ? (
          <Text style={[styles.help, { color: color.muted }]}>
            Consulta cómo pagar con cada tienda y adjunta el comprobante en Mis pedidos.
          </Text>
        ) : null}
        {whatsappLinks.length > 0 ? (
          <View style={styles.block}>
            {whatsappLinks.map((link) => (
              <Button
                key={link.sellerId}
                icon="send"
                title={
                  whatsappLinks.length > 1
                    ? `Consultar a ${link.sellerName} por WhatsApp`
                    : "Consultar por WhatsApp"
                }
                accessibilityLabel={`Consultar a ${link.sellerName} por WhatsApp`}
                onPress={() => {
                  Linking.openURL(link.url).catch(() => undefined);
                }}
              />
            ))}
          </View>
        ) : null}

        <View style={styles.block}>
          {customer ? (
            <Button
              title="Ver mis pedidos"
              variant={whatsappLinks.length ? "secondary" : "primary"}
              onPress={() => router.replace(buyerHref("/(drawer)/(tabs)/account/orders") as Href)}
            />
          ) : null}
          <Button
            title="Seguir comprando"
            variant="secondary"
            onPress={() => router.replace(buyerHref("/(drawer)/(tabs)/(home)") as Href)}
          />
        </View>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: "center", padding: 16 },
  card: { width: "100%", maxWidth: 480, alignSelf: "center", padding: 18, gap: 14 },
  heading: { textAlign: "center", fontSize: 24, fontWeight: "700" },
  notice: { flexDirection: "row", gap: 10, borderRadius: 12, padding: 14 },
  noticeText: { textAlign: "center", flex: 1, fontSize: 14, lineHeight: 20 },
  reference: { fontSize: 13, fontWeight: "600", flexShrink: 1, textAlign: "right" },
  block: { gap: 10, marginTop: 4 },
  help: { fontSize: 14, lineHeight: 20 },
});
