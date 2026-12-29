import { PillGroup, useToast } from "@agestyles/ui-native";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useStockAlert } from "../hooks/use-stock-alert";
import { serverMessage } from "../lib/admin";

const CHOICES = [0, 1, 2, 3, 5, 10];

/** When the team hears about the stock (AG-238); by default, only when something runs out. */
export function StockAlertSetting() {
  const theme = useBusinessTheme();
  const toast = useToast();
  const { threshold, canEdit, save } = useStockAlert();
  const [saving, setSaving] = useState<number | null>(null);
  if (!canEdit) return null;

  async function choose(next: number) {
    if (saving !== null || next === threshold) return;
    setSaving(next);
    try {
      await save(next);
      toast.show("Guardado para todo tu equipo.");
    } catch (cause) {
      toast.show(serverMessage(cause, "No se pudo guardar. Inténtalo de nuevo."), "error");
    } finally {
      setSaving(null);
    }
  }

  const shown = saving ?? threshold;
  return (
    <View style={styles.box}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
        Aviso de existencias
      </Text>
      <Text style={[styles.hint, { color: theme.muted }]}>
        {shown === 0
          ? "Avisamos una vez cuando un artículo se agota."
          : `Avisamos una vez cuando ${shown === 1 ? "queda 1 unidad" : `quedan ${shown} o menos`}, y otra cuando se agota.`}
      </Text>
      <PillGroup
        wrap
        accessibilityLabel="Aviso de existencias"
        value={String(shown)}
        onChange={(value) => void choose(Number(value))}
        options={[...new Set([...CHOICES, threshold])]
          .sort((a, b) => a - b)
          .map((units) => ({
            value: String(units),
            label: units === 0 ? "Solo al agotarse" : units === 1 ? "Queda 1" : `Quedan ${units}`,
            disabled: saving !== null,
          }))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 10, paddingVertical: 16 },
  title: { fontSize: 17, fontWeight: "700" },
  hint: { fontSize: 14, lineHeight: 20 },
});
