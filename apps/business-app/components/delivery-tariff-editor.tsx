import { HAVANA_MUNICIPALITIES } from "@agestyles/api-client/havana";
import { StyleSheet, Text, TextInput, View } from "react-native";
import type { DeliveryMode, DeliveryTariff } from "@agestyles/api-client/delivery";
import { useBusinessTheme } from "../hooks/use-business-theme";

/** The amounts as typed (text), so a decimal comma or an empty box survives editing. */
export type TariffDraft = {
  municipality_fees: Record<string, string>;
  base: string;
  per_km: string;
  max_km: string;
};

const text = (value: number | null | undefined) =>
  value === null || value === undefined ? "" : String(value).replace(".", ",");

export function tariffToDraft(tariff?: Partial<DeliveryTariff> | null): TariffDraft {
  return {
    municipality_fees: Object.fromEntries(
      Object.entries(tariff?.municipality_fees ?? {}).map(([name, fee]) => [name, text(fee)]),
    ),
    base: text(tariff?.distance?.base),
    per_km: text(tariff?.distance?.per_km),
    max_km: text(tariff?.distance?.max_km),
  };
}

/** Body for the API; the server validates every amount again and answers in Spanish. */
export function draftToBody(draft: TariffDraft) {
  return {
    municipality_fees: draft.municipality_fees,
    distance: { base: draft.base || 0, per_km: draft.per_km || 0, max_km: draft.max_km || null },
  };
}

/**
 * Amounts of home delivery in US$ for the active mode: one box per municipality of La Habana
 * (empty means «no entregamos allí»), or a base price plus a price per kilometre.
 */
export function DeliveryTariffEditor({
  mode,
  value,
  onChange,
  editable = true,
}: {
  mode: DeliveryMode;
  value: TariffDraft;
  onChange: (next: TariffDraft) => void;
  editable?: boolean;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);

  if (mode === "fixed") {
    return (
      <Text style={styles.hint}>
        Cada tienda cobra el precio fijo de su opción «Entrega a domicilio».
      </Text>
    );
  }

  if (mode === "municipality") {
    return (
      <View style={styles.grid}>
        <Text style={styles.hint}>
          Precio de la entrega a cada municipio, en US$. Déjalo vacío si no se entrega allí.
        </Text>
        {HAVANA_MUNICIPALITIES.map((name) => (
          <View key={name} style={styles.row}>
            <Text style={styles.label}>{name}</Text>
            <TextInput
              value={value.municipality_fees[name] ?? ""}
              editable={editable}
              keyboardType="decimal-pad"
              placeholder="—"
              placeholderTextColor={theme.muted}
              accessibilityLabel={`Precio de entrega a ${name}`}
              onChangeText={(fee) =>
                onChange({
                  ...value,
                  municipality_fees: { ...value.municipality_fees, [name]: fee },
                })
              }
              style={styles.input}
            />
          </View>
        ))}
      </View>
    );
  }

  const fields: [keyof Omit<TariffDraft, "municipality_fees">, string, string][] = [
    ["base", "Precio base (US$)", "Se cobra siempre, p. ej. 1"],
    ["per_km", "Precio por kilómetro (US$)", "p. ej. 0,5"],
    ["max_km", "Distancia máxima (km)", "Vacío = sin límite"],
  ];
  return (
    <View style={styles.grid}>
      <Text style={styles.hint}>
        Precio = base + kilómetros × precio por km. La distancia es en línea recta entre la tienda y
        el punto que el comprador marca en el mapa.
      </Text>
      {fields.map(([key, label, placeholder]) => (
        <View key={key} style={styles.row}>
          <Text style={styles.label}>{label}</Text>
          <TextInput
            value={value[key]}
            editable={editable}
            keyboardType="decimal-pad"
            placeholder={placeholder}
            placeholderTextColor={theme.muted}
            accessibilityLabel={label}
            onChangeText={(next) => onChange({ ...value, [key]: next })}
            style={styles.input}
          />
        </View>
      ))}
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    grid: { gap: 10 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    row: { flexDirection: "row", alignItems: "center", gap: 12, justifyContent: "space-between" },
    label: { color: theme.text, fontSize: 15, flex: 1 },
    input: {
      width: 130,
      minHeight: 42,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      color: theme.text,
      backgroundColor: theme.surface,
      fontSize: 15,
      textAlign: "right",
    },
  });
