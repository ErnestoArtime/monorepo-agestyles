import { Icon } from "@agestyles/icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { Button, PillGroup } from "@agestyles/ui-native";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import {
  deliverCsv,
  formatMovementDate,
  MOVEMENT_PATH,
  MOVEMENT_TYPE_LABEL,
  MOVEMENT_TYPE_OPTIONS,
  movementErrorMessage,
  movementQuery,
  PERIOD_OPTIONS,
  type InventoryMovement,
  type MovementType,
  type Period,
} from "../lib/inventory-movements";

const PAGE_SIZE = 30;

export default function MovementsScreen() {
  const { seller } = useBusiness();
  const params = useLocalSearchParams<{ inventory_item_id?: string; title?: string }>();
  return <StoreMovements key={JSON.stringify([seller?.id, params.inventory_item_id])} />;
}

function StoreMovements() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const { request, requestText, seller } = useBusiness();
  const params = useLocalSearchParams<{ inventory_item_id?: string; title?: string }>();
  const inventoryItemId = params.inventory_item_id || undefined;
  const [type, setType] = useState<MovementType | undefined>();
  const [period, setPeriod] = useState<Period>("30");
  const [actorId, setActorId] = useState<string | undefined>();
  // People seen in the history so far, so the filter survives while it narrows the list.
  const [actors, setActors] = useState<Map<string, string>>(new Map());
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");

  // Keep the time window fixed while paging or exporting the visible history.
  const snapshot = useRef(0);
  const latest = useRef<symbol | null>(null);
  const load = useCallback(
    async (offset = 0) => {
      if (!seller) return;
      const currentRequest = Symbol();
      latest.current = currentRequest;
      if (!offset) {
        snapshot.current = Date.now();
        setMovements([]);
        setCount(0);
      }
      setLoading(true);
      setError("");
      try {
        const data = await request<{ inventory_movements: InventoryMovement[]; count: number }>(
          `${MOVEMENT_PATH}${movementQuery({ asOf: snapshot.current, type, period, inventoryItemId, actorId, limit: PAGE_SIZE, offset })}`,
        );
        if (currentRequest !== latest.current) return;
        setMovements((current) =>
          offset ? [...current, ...data.inventory_movements] : data.inventory_movements,
        );
        setCount(data.count);
        setActors((current) => {
          const next = new Map(current);
          for (const movement of data.inventory_movements) {
            if (movement.actor_id) next.set(movement.actor_id, movement.actor_email ?? "Usuario");
          }
          return next.size === current.size ? current : next;
        });
      } catch (cause) {
        if (currentRequest !== latest.current) return;
        setError(movementErrorMessage(cause, "No se pudo consultar el historial de movimientos."));
      } finally {
        if (currentRequest === latest.current) setLoading(false);
      }
    },
    [actorId, inventoryItemId, period, request, seller, type],
  );

  useEffect(() => {
    void load(0);
    return () => {
      latest.current = null;
    };
  }, [load]);

  async function exportCsv() {
    const currentRequest = latest.current;
    setExporting(true);
    setError("");
    try {
      const csv = await requestText(
        `${MOVEMENT_PATH}/export${movementQuery({ asOf: snapshot.current, type, period, inventoryItemId, actorId })}`,
      );
      if (currentRequest !== latest.current) return;
      await deliverCsv(csv, `movimientos-${new Date().toISOString().slice(0, 10)}.csv`);
    } catch (cause) {
      if (currentRequest !== latest.current) return;
      setError(movementErrorMessage(cause, "No se pudo exportar el historial."));
    } finally {
      setExporting(false);
    }
  }

  const cannotExport = exporting || loading || !movements.length;
  return (
    <OperationList
      title="Movimientos"
      subtitle={
        params.title
          ? `Historial de ${params.title}.`
          : "Altas, bajas, ventas y ajustes que registra tu equipo. Los pedidos en línea también descuentan existencias, pero se consultan en Pedidos."
      }
      loading={loading && !movements.length}
      error={error}
      empty="No hay movimientos en este periodo."
      isEmpty={!movements.length}
      onRefresh={() => void load(0)}
    >
      <View style={styles.toolbar}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Volver al inventario"
          style={styles.toolbarButton}
        >
          <Icon name="arrowLeft" size={18} color={theme.action} />
          <Text style={styles.toolbarText}>Inventario</Text>
        </Pressable>
        <Pressable
          onPress={() => void exportCsv()}
          disabled={cannotExport}
          accessibilityRole="button"
          accessibilityLabel="Exportar movimientos a CSV"
          accessibilityState={{ busy: exporting, disabled: cannotExport }}
          style={[styles.toolbarButton, cannotExport && styles.disabled]}
        >
          <Icon name="arrowDown" size={18} color={theme.action} />
          <Text style={styles.toolbarText}>{exporting ? "Exportando…" : "Exportar CSV"}</Text>
        </Pressable>
      </View>

      <View style={styles.filters}>
        <PillGroup
          accessibilityLabel="Tipo de movimiento"
          value={type ?? "all"}
          onChange={(value) => setType(value === "all" ? undefined : (value as MovementType))}
          options={[{ value: "all", label: "Todos" }, ...MOVEMENT_TYPE_OPTIONS]}
        />
        <PillGroup
          accessibilityLabel="Periodo"
          value={period}
          onChange={setPeriod}
          options={PERIOD_OPTIONS}
        />
        {actors.size > 1 || actorId ? (
          <PillGroup
            accessibilityLabel="Persona"
            value={actorId ?? "all"}
            onChange={(value) => setActorId(value === "all" ? undefined : value)}
            options={[
              { value: "all", label: "Todas las personas" },
              ...[...actors].map(([id, label]) => ({ value: id, label })),
            ]}
          />
        ) : null}
      </View>
      {movements.length ? (
        <Section title={count === 1 ? "1 movimiento" : `${count} movimientos`}>
          {movements.map((movement) => (
            <View key={movement.id} style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>
                  {MOVEMENT_TYPE_LABEL[movement.type]} ·{" "}
                  {movement.title ?? movement.sku ?? "Artículo"}
                </Text>
                <Text style={styles.rowDetail}>
                  {formatMovementDate(movement.created_at)}
                  {movement.location_name ? ` · ${movement.location_name}` : ""}
                  {movement.actor_email ? ` · ${movement.actor_email}` : ""}
                </Text>
                {movement.reason ? (
                  <Text style={styles.rowDetail}>Motivo: {movement.reason}</Text>
                ) : null}
              </View>
              <View style={styles.amounts}>
                <Text
                  style={[styles.delta, movement.delta < 0 ? styles.negative : styles.positive]}
                  accessibilityLabel={`${movement.delta > 0 ? "Más" : "Menos"} ${Math.abs(movement.delta)} unidades`}
                >
                  {movement.delta > 0 ? `+${movement.delta}` : movement.delta}
                </Text>
                <Text style={styles.rowDetail}>
                  {movement.quantity_before} → {movement.quantity_after}
                </Text>
              </View>
            </View>
          ))}
          {movements.length < count ? (
            <Button
              variant="secondary"
              title="Cargar más"
              disabled={exporting || loading}
              loading={loading}
              onPress={() => void load(movements.length)}
              style={styles.more}
            />
          ) : null}
        </Section>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    toolbar: { flexDirection: "row", justifyContent: "space-between", marginBottom: 12 },
    toolbarButton: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 4,
    },
    toolbarText: { color: theme.action, fontSize: 14, fontWeight: "500" },
    disabled: { opacity: 0.5 },
    filters: { gap: 10, marginBottom: 6 },
    row: {
      minHeight: 64,
      paddingHorizontal: 14,
      paddingVertical: 10,
      flexDirection: "row",
      gap: 12,
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    rowText: { flex: 1, gap: 3 },
    rowTitle: { color: theme.text, fontSize: 14, fontWeight: "500" },
    rowDetail: { color: theme.muted, fontSize: 12 },
    amounts: { alignItems: "flex-end", gap: 3 },
    delta: { fontSize: 16, fontWeight: "600" },
    positive: { color: theme.success },
    negative: { color: theme.error },
    more: { margin: 12 },
  });
