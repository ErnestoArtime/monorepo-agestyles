import { closureReturn } from "@agestyles/api-client/store-closure";
import { Button, useToast } from "@agestyles/ui-native";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useStoreClosure } from "../hooks/use-store-closure";
import { serverMessage } from "../lib/admin";

/** Fixed notice of the summary while the store is closed for now (AG-257). */
export function StoreClosedBanner() {
  const theme = useBusinessTheme();
  const toast = useToast();
  const { closure, canEdit, reopen } = useStoreClosure();
  const [busy, setBusy] = useState(false);
  if (!closure) return null;
  const back = closureReturn(closure);

  async function open() {
    setBusy(true);
    try {
      await reopen();
      toast.show("Tu tienda vuelve a admitir pedidos.", "success");
    } catch (cause) {
      toast.show(serverMessage(cause, "No se pudo abrir la tienda. Vuelve a intentarlo."), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View
      accessibilityRole="alert"
      style={[styles.box, { backgroundColor: theme.warningSoft, borderColor: theme.warning }]}
    >
      <Text style={[styles.title, { color: theme.text }]}>Tu tienda está cerrada por ahora</Text>
      <Text style={{ color: theme.text, lineHeight: 20 }}>
        Tus productos se ven, pero nadie puede comprarlos.
        {back ? ` ${back} y se abrirá sola.` : " Seguirá así hasta que la abras."}
      </Text>
      {canEdit ? <Button title="Abrir ahora" loading={busy} onPress={() => void open()} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 10, padding: 16, borderRadius: 16, borderWidth: 1, marginTop: 14 },
  title: { fontSize: 16, fontWeight: "700" },
});
