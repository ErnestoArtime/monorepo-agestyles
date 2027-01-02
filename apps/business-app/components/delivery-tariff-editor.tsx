import { HAVANA_MUNICIPALITIES } from "@agestyles/api-client/havana";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { DeliveryMode, DeliveryTariff } from "@agestyles/api-client/delivery";
import { useBusinessTheme } from "../hooks/use-business-theme";

/** The amounts as typed (text), so a decimal comma or an empty box survives editing. */
export type TariffDraft = {
  currency: "usd" | "cup";
  municipality_fees: Record<string, string>;
  byRoute: boolean;
  base: string;
  per_km: string;
  max_km: string;
};

const text = (value: number | null | undefined) =>
  value === null || value === undefined ? "" : String(value).replace(".", ",");

export function tariffToDraft(tariff?: Partial<DeliveryTariff> | null): TariffDraft {
  return {
    currency: tariff?.currency === "cup" ? "cup" : "usd",
    municipality_fees: Object.fromEntries(
      Object.entries(tariff?.municipality_fees ?? {}).map(([name, fee]) => [name, text(fee)]),
    ),
    byRoute: tariff?.distance?.by_route ?? (!tariff?.distance?.per_km && !tariff?.distance?.base),
    base: text(tariff?.distance?.base),
    per_km: text(tariff?.distance?.per_km),
    max_km: text(tariff?.distance?.max_km),
  };
}

/** Body for the API; the server validates every amount again and answers in Spanish. */
export function draftToBody(draft: TariffDraft) {
  return {
    currency: draft.currency,
    municipality_fees: draft.municipality_fees,
    distance: {
      by_route: draft.byRoute,
      base: draft.base || 0,
      per_km: draft.per_km || 0,
      max_km: draft.max_km || null,
    },
  };
}

/**
 * Amounts of home delivery in USD for the active mode: one box per municipality of La Habana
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
  const unit = value.currency === "cup" ? "CUP" : "USD";
  const picker =
    mode === "fixed" ? null : (
      <View style={styles.row}>
        <Text style={styles.label}>Moneda de los precios</Text>
        {(["usd", "cup"] as const).map((code) => (
          <Pressable
            key={code}
            accessibilityRole="button"
            accessibilityState={{ selected: value.currency === code, disabled: !editable }}
            disabled={!editable}
            onPress={() => onChange({ ...value, currency: code })}
            style={[styles.chip, value.currency === code && styles.chipOn]}
          >
            <Text style={value.currency === code ? styles.chipOnText : styles.chipText}>
              {code === "cup" ? "CUP" : "USD"}
            </Text>
          </Pressable>
        ))}
      </View>
    );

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
        {picker}
        <Text style={styles.hint}>
          Precio de la entrega a cada municipio, en {unit}.
          {value.currency === "cup"
            ? " Se convierte a USD con la tasa vigente en cada pedido."
            : ""}{" "}
          Déjalo vacío si no se entrega allí.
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

  const fields: [keyof Omit<TariffDraft, "municipality_fees" | "byRoute">, string, string][] = [
    ["base", `Precio base (${unit})`, "Se cobra siempre, p. ej. 1"],
    ["per_km", `Precio por kilómetro (${unit})`, "p. ej. 0,5"],
    [
      "max_km",
      value.byRoute ? "Recorrido máximo (km)" : "Radio de entrega (km)",
      "Vacío = sin límite",
    ],
  ];
  return (
    <View style={styles.grid}>
      {picker}
      <Text style={styles.label}>Cómo medir los kilómetros</Text>
      <View style={styles.row}>
        {[true, false].map((route) => (
          <Pressable
            key={String(route)}
            accessibilityRole="radio"
            accessibilityState={{ checked: value.byRoute === route, disabled: !editable }}
            disabled={!editable}
            onPress={() => onChange({ ...value, byRoute: route })}
            style={[styles.chip, value.byRoute === route && styles.chipOn]}
          >
            <Text style={value.byRoute === route ? styles.chipOnText : styles.chipText}>
              {route ? "Por carretera" : "En línea recta"}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.hint}>
        {value.byRoute
          ? "Ruta Habana calcula el recorrido en auto desde el punto fijo hasta el destino. Si no encuentra ruta, la entrega no estará disponible."
          : "Se mide en línea recta desde el punto fijo hasta el destino."}{" "}
        Se cobra la base más el precio por kilómetro, redondeando la distancia hacia arriba a la
        décima. Si supera el límite, no se ofrece el envío.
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
    chip: {
      paddingHorizontal: 14,
      minHeight: 44,
      justifyContent: "center",
      borderRadius: 20,
      borderWidth: 1,
      borderColor: theme.border,
    },
    chipOn: { backgroundColor: theme.action, borderColor: theme.action },
    chipText: { color: theme.text, fontSize: 14 },
    chipOnText: { color: theme.onAction, fontSize: 14, fontWeight: "600" },
    input: { ...theme.field, width: 130, textAlign: "right" },
  });
