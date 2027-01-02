import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Button, ChipRow } from "@agestyles/ui-native";
import { useBusinessTheme } from "../hooks/use-business-theme";
import {
  breakdown,
  dimensions,
  totals,
  type Dimension,
  type Filters,
} from "../lib/inventory-analysis";
import type { ExportRow } from "../lib/inventory-workbook";
import { shareInventory } from "../lib/share-inventory";
import { inventoryPricePolicy, type PriceSource } from "../lib/inventory-price-source";

export function InventoryInsights({
  rows,
  filters,
  change,
  analysis,
  setAnalysis,
  filtered,
  priceSource,
  retryPrices,
  partial,
  warning,
  activity,
  loadActivity,
}: {
  rows: ExportRow[];
  filters: Filters;
  change: (f: Filters) => void;
  analysis: boolean;
  setAnalysis: (v: boolean) => void;
  filtered: boolean;
  priceSource: PriceSource;
  retryPrices: () => void;
  partial: boolean;
  warning: string;
  activity: string;
  loadActivity: () => void;
}) {
  const t = useBusinessTheme();
  const [dimension, setDimension] = useState<Dimension>("kind");
  const [exporting, setExporting] = useState(false);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { prices, suspended, exportAllowed } = inventoryPricePolicy(priceSource, filters);
  const canExport = rows.length > 0 && !partial && exportAllowed;
  const sum = totals(rows);
  const groups = analysis ? breakdown(rows, dimension) : [];
  const ink = { color: t.text },
    muted = { color: t.muted };
  const keys = Object.keys(dimensions) as Dimension[];
  const records = rows.length === 1 ? "1 registro" : rows.length + " registros";
  const missing = [
    sum.missingWarehouse && sum.missingWarehouse + " sin almacén",
    sum.unknown > sum.missingWarehouse && sum.unknown - sum.missingWarehouse + " sin cantidad",
  ]
    .filter(Boolean)
    .join(" y ");
  const count = (n: number) => (sum.unknown === rows.length ? "—" : String(n));
  const money = (n: number) =>
    n.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " USD";
  function pill(text: string, active: boolean, press: () => void, tab = false) {
    return (
      <Pressable
        key={text}
        accessibilityRole={tab ? "tab" : "button"}
        accessibilityState={{ selected: active }}
        onPress={press}
        style={({ pressed }) => [
          s.pill,
          { backgroundColor: active ? t.action : t.quietSurface, opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <Text style={{ color: active ? t.onAction : t.text, fontWeight: "600" }}>{text}</Text>
      </Pressable>
    );
  }
  const metric = (label: string, value: string) => (
    <View style={s.metric}>
      <Text style={[s.number, ink]}>{value}</Text>
      <Text style={muted}>{label}</Text>
    </View>
  );
  async function download() {
    if (!canExport || exporting) return;
    setExporting(true);
    setFailed(false);
    try {
      await shareInventory(rows, prices);
    } catch {
      setFailed(true);
    } finally {
      setExporting(false);
    }
  }
  return (
    <View style={s.block}>
      <View style={s.flex} accessibilityRole="tablist">
        {pill("Existencias", !analysis, () => setAnalysis(false), true)}
        {pill("Análisis", analysis, () => setAnalysis(true), true)}
      </View>
      <View style={[s.card, { borderColor: t.border, backgroundColor: t.surface }]}>
        {filtered ? (
          <Text style={muted}>
            {suspended
              ? "Existencias de la selección · precio sin aplicar"
              : "Totales de la selección"}{" "}
            · {records}
          </Text>
        ) : null}
        <View style={s.flex}>
          {metric("Físicas", count(sum.physical))}
          {metric("Reservadas", count(sum.reserved))}
          {metric("Disponibles", count(sum.available))}
        </View>
        {partial ? (
          <Text style={{ color: t.warning }}>
            Informe parcial. Solo se cuentan los registros cargados.
          </Text>
        ) : null}
        {warning ? <Text style={muted}>{warning}</Text> : null}
        {priceSource === "pending" ? <Text style={muted}>Consultando precios…</Text> : null}
        {priceSource === "unavailable" ? (
          <>
            <Text accessibilityRole="alert" style={{ color: t.warning }}>
              No se pudieron verificar los precios. Solo se muestran existencias; no se calcula el
              valor.
            </Text>
            <Button variant="secondary" title="Reintentar precios" onPress={retryPrices} />
          </>
        ) : null}
        {suspended ? (
          <>
            <Text accessibilityRole="alert" style={{ color: t.warning }}>
              El filtro de precio no está aplicado. No se puede exportar la selección hasta
              verificar los precios o quitar ese filtro.
            </Text>
            <Button
              variant="secondary"
              title="Quitar filtro de precio"
              onPress={() => change({ ...filters, min: undefined, max: undefined })}
            />
          </>
        ) : null}
        {sum.unknown ? <Text style={muted}>Sin contar · {missing}.</Text> : null}
        {analysis ? (
          <>
            <Text style={muted}>
              {sum.products === 1
                ? "1 producto identificado"
                : sum.products + " productos identificados"}{" "}
              · {records}
            </Text>
            {prices ? (
              <>
                <Text style={[s.heading, ink]}>
                  Valor a precio de venta ·{" "}
                  {sum.unknown === rows.length ||
                  (sum.unpriced > 0 && sum.unpriced === sum.physical)
                    ? "—"
                    : money(sum.value)}
                </Text>
                <Text style={muted}>
                  Incluye las reservas.{" "}
                  {sum.unpriced ? `${sum.unpriced} uds. sin precio en USD quedan fuera. ` : ""}Sin
                  coste de compra registrado para calcular el beneficio.
                </Text>
              </>
            ) : null}
          </>
        ) : null}
      </View>
      {analysis ? (
        <>
          <Text style={[s.heading, ink]}>Agrupar por</Text>
          <ChipRow wrap>
            {keys.map((k) =>
              pill(dimensions[k], k === dimension, () => {
                setDimension(k);
                setExpanded(false);
                if (k === "activity" && !activity) loadActivity();
              }),
            )}
          </ChipRow>
          {dimension === "activity" ? (
            <>
              <Text style={muted}>
                Movimientos manuales por artículo y almacén en los últimos 30 días. Los pedidos web
                se registran aparte.
              </Text>
              {activity !== "ready" ? (
                <Button
                  variant="secondary"
                  title={activity === "loading" ? "Consultando…" : "Consultar movimientos"}
                  disabled={activity === "loading"}
                  onPress={loadActivity}
                />
              ) : null}
            </>
          ) : null}
          {activity === "error" ? (
            <Text style={{ color: t.error }}>
              Historial incompleto. No se puede determinar la actividad.
            </Text>
          ) : null}
          {dimension !== "activity" || activity === "ready" ? (
            <View style={[s.card, { borderColor: t.border, backgroundColor: t.surface }]}>
              <Text style={muted}>Toca una fila para filtrar. Puedes combinar varios grupos.</Text>
              <View style={s.row}>
                <Text style={[muted, s.name]}>{dimensions[dimension]}</Text>
                <Text style={[s.cell, muted]}>Físicas</Text>
                <Text style={[s.cell, muted]}>Dispon.</Text>
              </View>
              {(expanded ? groups : groups.slice(0, 12)).map((g) => (
                <Pressable
                  key={g.name}
                  accessibilityRole="button"
                  accessibilityLabel={
                    g.unknown === g.count
                      ? g.name + ", sin datos de stock"
                      : g.name +
                        ", " +
                        g.physical +
                        " físicas, " +
                        g.available +
                        " disponibles, " +
                        g.unknown +
                        " sin datos"
                  }
                  accessibilityState={{ selected: filters[dimension] === g.name }}
                  onPress={() => {
                    change({
                      ...filters,
                      [dimension]: filters[dimension] === g.name ? undefined : g.name,
                    });
                    if (dimension === "kind" && filters.kind !== g.name) setDimension("size");
                  }}
                  style={({ pressed }) => [
                    s.row,
                    {
                      borderTopWidth: 1,
                      borderColor: t.border,
                      backgroundColor:
                        pressed || filters[dimension] === g.name ? t.selectedSurface : t.surface,
                    },
                  ]}
                >
                  <View style={s.name}>
                    <Text style={{ fontWeight: "600", color: t.action }}>{g.name}</Text>
                    {g.unknown ? <Text style={muted}>{g.unknown} sin datos</Text> : null}
                  </View>
                  <Text style={[s.cell, ink]}>{g.unknown === g.count ? "—" : g.physical}</Text>
                  <Text style={[s.cell, ink]}>{g.unknown === g.count ? "—" : g.available}</Text>
                </Pressable>
              ))}
              {!rows.length ? (
                <Text style={muted}>Ningún artículo coincide con los filtros.</Text>
              ) : null}
              {groups.length > 12 ? (
                <Button
                  variant="secondary"
                  title={expanded ? "Ver menos" : "Ver todos (" + groups.length + ")"}
                  onPress={() => setExpanded(!expanded)}
                />
              ) : null}
            </View>
          ) : null}
          {prices ? (
            <>
              <Text style={[s.heading, ink]}>Precio por unidad en USD</Text>
              <View style={s.flex}>
                {(["min", "max"] as const).map((k) => (
                  <TextInput
                    key={k}
                    accessibilityLabel={k === "min" ? "Precio mínimo" : "Precio máximo"}
                    placeholder={k === "min" ? "Desde" : "Hasta"}
                    placeholderTextColor={t.muted}
                    style={[t.field, { flex: 1 }]}
                    keyboardType="decimal-pad"
                    value={filters[k] ?? ""}
                    onChangeText={(v) => {
                      if (/^\d*([.,]\d{0,2})?$/.test(v)) change({ ...filters, [k]: v });
                    }}
                  />
                ))}
              </View>
              {filters.min &&
              filters.max &&
              Number(filters.min.replace(",", ".")) > Number(filters.max.replace(",", ".")) ? (
                <Text style={{ color: t.error }}>El mínimo supera el máximo.</Text>
              ) : null}
            </>
          ) : null}
          <Button title={"Ver existencias (" + records + ")"} onPress={() => setAnalysis(false)} />
          <Button
            variant="secondary"
            title={
              exporting
                ? "Preparando…"
                : prices
                  ? "Exportar selección a Excel"
                  : "Exportar existencias a Excel · sin precios"
            }
            disabled={!canExport || exporting}
            onPress={() => void download()}
          />
          {failed ? (
            <Text accessibilityRole="alert" style={{ color: t.error }}>
              No se pudo compartir el archivo de Excel.
            </Text>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
const s = StyleSheet.create({
  block: { gap: 12, marginBottom: 14 },
  flex: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  pill: {
    maxWidth: "100%",
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 24,
    justifyContent: "center",
  },
  card: { borderWidth: 1, borderRadius: 16, padding: 12, gap: 8 },
  metric: { flexGrow: 1, minWidth: 74 },
  number: { fontSize: 23, fontWeight: "700", fontVariant: ["tabular-nums"] },
  heading: { fontWeight: "600", fontSize: 16 },
  row: { flexDirection: "row", alignItems: "center", minHeight: 46, paddingVertical: 6 },
  name: { flex: 1 },
  cell: { width: 66, textAlign: "right", fontVariant: ["tabular-nums"] },
});
