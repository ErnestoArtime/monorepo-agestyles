import { apiMessage, explainError } from "@agestyles/api-client/error-cause";
import { Button, useToast, useUiTheme } from "@agestyles/ui-native";
import React, { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { sdk } from "../config";
import { useCart } from "../context/cart-context";

/**
 * «Código de cupón» (AG-80). The server checks the code against the stores in the cart and
 * discounts only that store's products; the cart then comes back with the new total.
 */
export function CartCoupon({
  appliedCode,
  busy,
  setBusy,
}: {
  appliedCode: string | null;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const { color } = useUiTheme();
  const { cart, refreshCart, loading } = useCart();
  const [code, setCode] = useState("");
  const toast = useToast();

  async function run(method: "POST" | "DELETE") {
    if (!cart || loading || busy) return;
    setBusy(true);

    try {
      await sdk.client.fetch("/store/agestyles/cart-coupon", {
        method,
        body: method === "POST" ? { cart_id: cart.id, code } : { cart_id: cart.id },
      });
      await refreshCart();
      setCode("");
      toast.show(method === "POST" ? "Cupón aplicado." : "Cupón eliminado.", "success");
    } catch (cause) {
      toast.show(
        apiMessage(cause) ??
          explainError(
            cause,
            method === "POST"
              ? "No se pudo aplicar el cupón. Comprueba que esté bien escrito y siga vigente."
              : "No se pudo quitar el cupón. Inténtalo de nuevo.",
          ),
        "error",
      );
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
          disabled={loading}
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
          returnKeyType="go"
          onSubmitEditing={() => {
            if (code.trim()) void run("POST");
          }}
          style={[
            styles.input,
            { color: color.text, borderColor: color.border, backgroundColor: color.background },
          ]}
        />
        <Button
          title="Aplicar"
          variant="secondary"
          loading={busy}
          disabled={loading || !code.trim()}
          onPress={() => void run("POST")}
        />
      </View>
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
});
