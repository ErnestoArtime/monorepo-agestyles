import { Icon } from "@agestyles/icons";
import { Button, PillGroup } from "@agestyles/ui-native";
import { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useBusiness } from "../context/business-context";
import { useAttempt } from "../hooks/use-attempt";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { MOVEMENT_PATH, movementErrorMessage } from "../lib/inventory-movements";
import { mayBeSaved } from "../lib/network";
import { unitsText } from "../lib/stock-edit";

type Warehouse = { id: string; name?: string | null };

/**
 * «Registrar primera entrada» (AG-259): a piece without a level in any warehouse has no units to
 * add to or take from. Somebody writes how many there are; nothing is assumed.
 */
export function FirstEntry({
  piece,
  name,
  disabled,
  onSaved,
}: {
  piece: { inventory_item_id: string } | { variant_id: string };
  name: string;
  disabled?: boolean;
  onSaved: () => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const attempt = useAttempt();
  const submitting = useRef(false);
  /** Null while closed. */
  const [warehouses, setWarehouses] = useState<Warehouse[] | null>(null);
  const [place, setPlace] = useState("");
  const [units, setUnits] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function open() {
    setBusy(true);
    setError("");
    try {
      const { stock_locations = [] } = await request<{ stock_locations?: Warehouse[] }>(
        "/vendor/stock-locations?limit=50&fields=id,name",
      );
      setPlace(stock_locations.length === 1 ? stock_locations[0].id : "");
      setWarehouses(stock_locations);
    } catch (cause) {
      setError(movementErrorMessage(cause, "No se pudieron consultar tus almacenes."));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await request(
        MOVEMENT_PATH,
        "POST",
        attempt.mark({
          first_entry: true,
          ...piece,
          ...(place ? { location_id: place } : {}),
          quantity: Number(units),
        }),
      );
      attempt.done();
      setWarehouses(null);
      setUnits("");
      onSaved();
    } catch (cause) {
      setError(
        mayBeSaved(cause)
          ? "No sabemos si se guardó. Pulsa otra vez «Registrar entrada»: no se contará dos veces."
          : movementErrorMessage(cause, "No se pudo registrar la entrada."),
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <View style={styles.box}>
      {warehouses ? (
        <>
          {warehouses.length > 1 ? (
            <View style={styles.field}>
              <Text style={styles.label}>¿A qué almacén entran?</Text>
              <PillGroup
                accessibilityLabel={`Almacén de ${name}`}
                value={place || null}
                options={warehouses.map((row) => ({ value: row.id, label: row.name || "Almacén" }))}
                onChange={setPlace}
              />
            </View>
          ) : null}
          <View style={styles.field}>
            <Text style={styles.label}>Unidades que tienes</Text>
            <TextInput
              accessibilityLabel={`Unidades de la primera entrada de ${name}`}
              value={units}
              onChangeText={(text) => setUnits(unitsText(text))}
              editable={!busy}
              keyboardType="number-pad"
              inputMode="numeric"
              placeholder="0"
              placeholderTextColor={theme.placeholderText}
              style={styles.input}
            />
            {warehouses.length ? null : (
              <Text style={styles.hint}>Al guardar se crea el almacén de tu tienda.</Text>
            )}
          </View>
          <View style={styles.actions}>
            <Button
              title="Cancelar"
              variant="secondary"
              disabled={busy}
              onPress={() => {
                setWarehouses(null);
                setError("");
              }}
            />
            <Button
              title="Registrar entrada"
              loading={busy}
              disabled={disabled || !Number(units) || (warehouses.length > 1 && !place)}
              onPress={() => void save()}
              style={styles.flex}
            />
          </View>
        </>
      ) : (
        <Pressable
          onPress={() => void open()}
          disabled={disabled || busy}
          accessibilityRole="button"
          accessibilityLabel={`Registrar primera entrada de ${name}`}
          accessibilityState={{ disabled: !!disabled || busy, busy }}
          style={({ pressed }) => [styles.link, (pressed || disabled || busy) && styles.dim]}
        >
          <Icon name="plus" size={18} color={theme.action} />
          <Text style={styles.linkText}>Registrar primera entrada</Text>
        </Pressable>
      )}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    box: { gap: 10 },
    flex: { flex: 1 },
    field: { gap: 6 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    input: theme.field,
    hint: { color: theme.muted, fontSize: 13, lineHeight: 19 },
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
    actions: { flexDirection: "row", gap: 10 },
    link: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
    linkText: { color: theme.action, fontSize: 14, fontWeight: "600", flexShrink: 1 },
    dim: { opacity: 0.5 },
  });
