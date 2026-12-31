import { Icon } from "@agestyles/icons";
import { Button, PillGroup } from "@agestyles/ui-native";
import { useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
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
type Piece = { inventory_item_id: string } | { variant_id: string };
type Props = { piece: Piece; name: string; disabled?: boolean; onSaved: () => void };
const idOf = (piece: Piece) => ("variant_id" in piece ? piece.variant_id : piece.inventory_item_id);

// Inventory keeps its controls inline. The product sheet owns one entry across all rows
// so it can pin the same controls above the keyboard and lock navigation while saving.
export function FirstEntry({ piece, name, disabled, onSaved }: Props) {
  const theme = useBusinessTheme();
  const entry = useFirstEntry(!!disabled, onSaved);
  return (
    <View style={{ gap: 10 }}>
      {entry.field(piece, name)}
      {entry.error ? (
        <Text accessibilityRole="alert" style={{ color: theme.error }}>
          {entry.error}
        </Text>
      ) : null}
      {entry.actions}
    </View>
  );
}

export function useFirstEntry(disabled: boolean, onSaved: () => void) {
  const [target, setTarget] = useState<Piece | null>(null);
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

  function cancel() {
    setTarget(null);
    setWarehouses(null);
    setUnits("");
    setPlace("");
    setError("");
  }

  async function open(piece: Piece) {
    if (submitting.current || disabled || warehouses) return;
    submitting.current = true;
    setTarget(piece);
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
      submitting.current = false;
      setBusy(false);
    }
  }

  const valid =
    !!warehouses && !disabled && Number(units) > 0 && (warehouses.length <= 1 || !!place);
  async function save() {
    if (submitting.current || !valid || !target) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await request(
        MOVEMENT_PATH,
        "POST",
        attempt.mark({
          first_entry: true,
          ...target,
          ...(place ? { location_id: place } : {}),
          quantity: Number(units),
        }),
      );
      attempt.done();
      cancel();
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

  const actions = warehouses ? (
    <View style={styles.actions}>
      <Button title="Cancelar" variant="secondary" disabled={busy} onPress={cancel} />
      <Button
        title="Registrar entrada"
        loading={busy}
        disabled={!valid}
        onPress={() => void save()}
        style={styles.flex}
      />
    </View>
  ) : null;
  function field(piece: Piece, name: string) {
    const selected = target && idOf(target) === idOf(piece);
    const blocked = disabled || busy || !!warehouses;
    return (
      <View style={styles.box}>
        {selected && warehouses ? (
          <>
            {warehouses.length > 1 ? (
              <View style={styles.field}>
                <Text style={styles.label}>¿A qué almacén entran?</Text>
                <PillGroup
                  accessibilityLabel={`Almacén de ${name}`}
                  value={place || null}
                  options={warehouses.map((row) => ({
                    value: row.id,
                    label: row.name || "Almacén",
                  }))}
                  onChange={(id) => {
                    if (!busy) setPlace(id);
                  }}
                />
              </View>
            ) : null}
            <View style={styles.field}>
              <Text style={styles.label}>Unidades que tienes</Text>
              <TextInput
                accessibilityLabel={`Unidades de la primera entrada de ${name}`}
                onFocus={(event) => {
                  if (Platform.OS === "web") {
                    (event.currentTarget as unknown as HTMLElement).scrollIntoView?.({
                      block: "center",
                    });
                  }
                }}
                value={units}
                onChangeText={(text) => setUnits(unitsText(text))}
                editable={!busy && !disabled}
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
          </>
        ) : (
          <Pressable
            onPress={() => void open(piece)}
            disabled={blocked}
            accessibilityRole="button"
            accessibilityLabel={`Registrar primera entrada de ${name}`}
            accessibilityState={{ disabled: !!blocked, busy }}
            style={({ pressed }) => [styles.link, (pressed || blocked) && styles.dim]}
          >
            <Icon name="plus" size={18} color={theme.action} />
            <Text style={styles.linkText}>Registrar primera entrada</Text>
          </Pressable>
        )}
        {selected && error && !warehouses ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}
      </View>
    );
  }
  return {
    field,
    actions,
    active: busy || !!warehouses,
    busy,
    cancel,
    dirty: !!units,
    error: warehouses ? error : "",
  };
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
