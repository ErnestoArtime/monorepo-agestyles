import { Button, useUiTheme } from "@agestyles/ui-native";
import React, { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { sdk } from "../config";
import { useCart } from "../context/cart-context";

/** Medusa keeps each coupon as «tienda~CÓDIGO»; the buyer only knows the part after the «~». */
export const plainCouponCode = (stored: string) => stored.slice(stored.indexOf("~") + 1);

/**
 * «Código de cupón» (AG-80). The server checks the code against the stores in the cart and
 * discounts only that store's products; the cart then comes back with the new total.
 */
export function CartCoupon({ appliedCode }: { appliedCode: string | null }) {
  const { color } = useUiTheme();
  const { cart, refreshCart } = useCart();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  async function run(method: "POST" | "DELETE") {
    if (!cart) return;
    setBusy(true);
    setMessage(null);
    try {
      await sdk.client.fetch("/store/agestyles/cart-coupon", {
        method,
        body: method === "POST" ? { cart_id: cart.id, code } : { cart_id: cart.id },
      });
      await refreshCart();
      setCode("");
      setMessage(method === "POST" ? { text: "Cupón aplicado.", ok: true } : null);
    } catch (cause) {
      const text = cause instanceof Error && cause.message ? cause.message : "";
      setMessage({ text: text || "No se pudo aplicar el cupón. Inténtalo de nuevo.", ok: false });
    } finally {
      setBusy(false);
    }
  }

  if (appliedCode) {
    return (
      <View style={styles.row}>
        <Text style={[styles.applied, { color: color.text }]}>Cupón {appliedCode}</Text>
        <Button
          title="Quitar"
          variant="secondary"
          loading={busy}
          onPress={() => void run("DELETE")}
        />
      </View>
    );
  }
  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <TextInput
          value={code}
          onChangeText={setCode}
          autoCapitalize="characters"
          autoCorrect={false}
          placeholder="Código de cupón"
          placeholderTextColor={color.muted}
          accessibilityLabel="Código del cupón"
          style={[
            styles.input,
            { color: color.text, borderColor: color.border, backgroundColor: color.background },
          ]}
        />
        <Button
          title="Aplicar"
          variant="secondary"
          loading={busy}
          disabled={!code.trim()}
          onPress={() => void run("POST")}
        />
      </View>
      {message ? (
        <Text
          accessibilityRole="alert"
          style={[styles.message, { color: message.ok ? color.success : color.error }]}
        >
          {message.text}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginBottom: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  input: {
    flex: 1,
    minWidth: 0,
    width: 0,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  applied: { flex: 1, fontSize: 14, fontWeight: "600" },
  message: { fontSize: 13 },
});
