import { useNotice } from "../hooks/use-notice";
import { mediaVariant } from "@agestyles/api-client/media";
import { ChipRow, ConfirmDialog, SearchField, Stepper } from "@agestyles/ui-native";
import { Icon } from "@agestyles/icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useAttempt } from "../hooks/use-attempt";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { COMMISSIONS, commissionError, money, type SalesAgent } from "../lib/commissions";
import { isNetworkError } from "../lib/network";

type StoreOffer = {
  id: string;
  title?: string;
  thumbnail?: string | null;
  variant?: string;
  sku?: string;
  price?: number | null;
  available: Record<string, number>;
};
type Line = { offerId: string; quantity: number; price: string };

const titleOf = ({ title, variant }: StoreOffer) =>
  [title || "Producto", variant && !/^default( variant)?$/i.test(variant) ? variant : null]
    .filter(Boolean)
    .join(" · ");

export default function AgentSaleScreen() {
  const { seller } = useBusiness();
  return seller ? <SaleForm key={seller.id} /> : null;
}

function SaleForm() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const { request, seller } = useBusiness();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useNotice();
  const [offers, setOffers] = useState<StoreOffer[]>([]);
  const [agents, setAgents] = useState<SalesAgent[]>([]);
  const [agentId, setAgentId] = useState("");
  const version = useRef(0);
  const submitting = useRef(false);
  const attempt = useAttempt();
  const [locations, setLocations] = useState<{ id: string; name?: string }[]>([]);
  const [locationId, setLocationId] = useState("");
  const [payment, setPayment] = useState<"cash" | "transfer">("cash");
  const [note, setNote] = useState("");
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [confirming, setConfirming] = useState(false);

  const load = useCallback(async () => {
    if (!seller) return;
    const sequence = ++version.current;
    setLoading(true);
    setError("");
    try {
      const [catalog, who, locationData] = await Promise.all([
        request<{ offers: StoreOffer[] }>(COMMISSIONS.sales + "?view=catalog"),
        request<{ sales_agents: SalesAgent[]; is_manager: boolean; own_agent_id: string | null }>(
          COMMISSIONS.agents,
        ),
        request<{ stock_locations: { id: string; name?: string }[] }>(
          "/vendor/stock-locations?limit=50&fields=id,name",
        ).catch((cause: { status?: number }) => {
          // A sales agent's role may not read the warehouses; the products say where they are.
          if (cause.status !== 403) throw cause;
          return null;
        }),
      ]);
      if (sequence !== version.current) return;
      if (!catalog.offers) throw new Error();
      setAgents(
        who.is_manager
          ? who.sales_agents.filter((agent) => agent.active && agent.id !== who.own_agent_id)
          : [],
      );
      setOffers(catalog.offers);
      const known = [...new Set(catalog.offers.flatMap(({ available }) => Object.keys(available)))];
      const locations: { id: string; name?: string }[] =
        locationData?.stock_locations ??
        known.map((id, index) => ({
          id,
          name: known.length > 1 ? `Almacén ${index + 1}` : "Almacén",
        }));
      setLocations(locations);
      setLocationId((current) =>
        locations.some((loc) => loc.id === current) ? current : (locations[0]?.id ?? ""),
      );
      if (!locations.length) setError("Configura un almacén para registrar pedidos.");
    } catch (cause) {
      if (sequence !== version.current) return;
      setOffers([]);
      setError(commissionError(cause, "No se pudieron cargar los productos de la tienda."));
    } finally {
      if (sequence === version.current) setLoading(false);
    }
  }, [request, seller]);

  useEffect(() => {
    void load();
  }, [load]);

  const stockOf = (offer?: StoreOffer) => offer?.available[locationId] ?? 0;
  const chosen = lines.flatMap((line) => {
    const offer = offers.find(({ id }) => id === line.offerId);
    return offer ? [{ ...line, offer }] : [];
  });
  const matches = useMemo(() => {
    const text = query.trim().toLowerCase();

    return offers
      .filter((offer) => offer.available[locationId] > 0)
      .filter((offer) => !lines.some((line) => line.offerId === offer.id))
      .filter((offer) => `${titleOf(offer)} ${offer.sku ?? ""}`.toLowerCase().includes(text))
      .slice(0, 8);
  }, [lines, offers, query, locationId]);
  const total = lines.reduce(
    (sum, line) => sum + line.quantity * Number(line.price.replace(",", ".") || 0),
    0,
  );

  function update(offerId: string, patch: Partial<Line>) {
    setLines((current) =>
      current.map((line) => (line.offerId === offerId ? { ...line, ...patch } : line)),
    );
  }

  /** Checks everything and asks: the sale is recorded as paid and takes the stock at once. */
  function review() {
    setError("");
    if (submitting.current || loading) return;
    setResult("");
    if (agentId && !agents.some((agent) => agent.id === agentId)) {
      setError("Vuelve a elegir el gestor del pedido.");
      return;
    }
    if (!chosen.length) {
      setError("Añade al menos un producto.");
      return;
    }
    for (const { offer, quantity, price } of chosen) {
      const available = stockOf(offer);
      if (quantity < 1 || quantity > available) {
        setError(`${titleOf(offer)}: quedan ${available} en este almacén.`);
        return;
      }
      if (!/^\d+([.,]\d{1,2})?$/.test(price.trim())) {
        setError(`${titleOf(offer)}: indica el precio por unidad en USD.`);
        return;
      }
    }
    setConfirming(true);
  }

  async function submit() {
    setConfirming(false);
    if (submitting.current) return;
    submitting.current = true;
    setSaving(true);
    try {
      const data = await request<{ commission: number }>(
        COMMISSIONS.sales,
        "POST",
        attempt.mark({
          agent_id: agentId || undefined,
          location_id: locationId,
          payment_method: payment,
          note: note.trim() || undefined,
          lines: lines.map((line) => ({
            offer_id: line.offerId,
            quantity: line.quantity,
            unit_price: Number(line.price.replace(",", ".")),
          })),
        }),
      );
      attempt.done();
      setResult(
        data.commission > 0
          ? `Venta registrada. Comisión generada: ${money(data.commission)}.`
          : agentId
            ? "Venta registrada. Esta venta no genera comisión."
            : "Venta registrada.",
      );
      setAgentId("");
      setLines([]);
      setQuery("");
      setNote("");
      await load();
    } catch (cause) {
      setError(
        isNetworkError(cause)
          ? "No sabemos si la venta quedó registrada. Cuando vuelva la conexión, regístrala otra vez sin cambiar nada: no se cobrará ni descontará dos veces."
          : commissionError(cause, "No se pudo registrar la venta."),
      );
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <OperationList
      title="Nuevo pedido manual"
      subtitle="Registra una venta ya cobrada en tienda o por WhatsApp."
      loading={loading}
      error={lines.length ? "" : error}
      onRefresh={() => void load()}
    >
      <Pressable
        onPress={() => router.back()}
        accessibilityRole="button"
        accessibilityLabel="Volver"
        style={styles.back}
      >
        <Icon name="arrowLeft" size={18} color={theme.action} />
        <Text style={styles.link}>Volver</Text>
      </Pressable>
      {result ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {result}
        </Text>
      ) : null}
      <View pointerEvents={saving ? "none" : "auto"}>
        <Section title="Pedido a nombre de">
          <View style={styles.block}>
            <View style={styles.chips} accessibilityRole="radiogroup">
              {[{ id: "", member_email: "A mi nombre", code: "" }, ...agents].map((agent) => (
                <Pressable
                  key={agent.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: agentId === agent.id }}
                  onPress={() => setAgentId(agent.id)}
                  style={[styles.chip, agentId === agent.id && styles.chipSelected]}
                >
                  <Text style={[styles.chipText, agentId === agent.id && styles.chipTextSelected]}>
                    {agent.member_email || agent.code}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.text}>
              Almacén · {locations.find((loc) => loc.id === locationId)?.name ?? "Sin seleccionar"}
            </Text>
            {locations.length > 1 ? (
              <ChipRow accessibilityRole="radiogroup" accessibilityLabel="Almacén">
                {locations.map((location) => {
                  const selected = locationId === location.id;
                  return (
                    <Pressable
                      key={location.id}
                      onPress={() => setLocationId(location.id)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      style={[styles.chip, selected && styles.chipSelected]}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                        {location.name ?? "Almacén"}
                      </Text>
                    </Pressable>
                  );
                })}
              </ChipRow>
            ) : null}
          </View>
        </Section>
        {chosen.length ? (
          <Section title={`En este pedido · ${chosen.length}`}>
            {chosen.map(({ offer, offerId, quantity, price }) => (
              <View key={offerId} style={styles.line}>
                <View style={styles.product}>
                  <Thumb uri={offer.thumbnail} styles={styles} color={theme.muted} />
                  <View style={styles.flex}>
                    <Text style={styles.name}>{titleOf(offer)}</Text>
                    <Text style={styles.muted}>Quedan {stockOf(offer)}</Text>
                  </View>
                  <Pressable
                    onPress={() =>
                      setLines((current) => current.filter((item) => item.offerId !== offerId))
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`Quitar ${titleOf(offer)}`}
                    style={styles.remove}
                  >
                    <Icon name="trash" size={19} color={theme.error} />
                  </Pressable>
                </View>
                <View style={styles.amounts}>
                  <Stepper
                    value={quantity}
                    onChange={(next) => update(offerId, { quantity: next })}
                    min={1}
                    max={Math.max(1, stockOf(offer))}
                    label={`Cantidad de ${titleOf(offer)}`}
                  />
                  <View style={styles.priceBox}>
                    <Text style={styles.muted}>USD c/u</Text>
                    <TextInput
                      placeholder="0,00"
                      placeholderTextColor={theme.placeholderText}
                      value={price}
                      onChangeText={(next) => update(offerId, { price: next })}
                      keyboardType="decimal-pad"
                      inputMode="decimal"
                      accessibilityLabel={`Precio por unidad de ${titleOf(offer)} en USD`}
                      style={[styles.input, styles.price]}
                    />
                  </View>
                </View>
              </View>
            ))}
          </Section>
        ) : null}
        <Section title={chosen.length ? "Añadir otro producto" : "Productos"}>
          <View style={styles.block}>
            <SearchField
              value={query}
              onChangeText={setQuery}
              placeholder="Busca por nombre o SKU"
              accessibilityLabel="Buscar producto"
            />
            {!loading && !matches.length ? (
              <Text style={styles.muted}>
                {query.trim()
                  ? "Ningún producto con existencias coincide en este almacén."
                  : "No quedan más productos con existencias en este almacén."}
              </Text>
            ) : null}
          </View>
          {matches.map((offer) => (
            <Pressable
              key={offer.id}
              onPress={() => {
                setError("");
                setLines((current) => [
                  ...current,
                  { offerId: offer.id, quantity: 1, price: String(offer.price ?? "") },
                ]);
                setQuery("");
              }}
              accessibilityRole="button"
              accessibilityLabel={`Añadir ${titleOf(offer)}, quedan ${stockOf(offer)}`}
              style={({ pressed }) => [styles.match, pressed && styles.disabled]}
            >
              <Thumb uri={offer.thumbnail} styles={styles} color={theme.muted} />
              <View style={styles.flex}>
                <Text style={styles.name}>{titleOf(offer)}</Text>
                <Text style={styles.muted} numberOfLines={1}>
                  {[`Quedan ${stockOf(offer)}`, offer.sku].filter(Boolean).join(" · ")}
                </Text>
              </View>
              <Text style={styles.amount}>
                {offer.price == null ? "Sin precio" : money(offer.price)}
              </Text>
              <Icon name="plus" size={20} color={theme.action} />
            </Pressable>
          ))}
        </Section>
        <Section title="Cobro">
          <View style={styles.block}>
            <View
              style={styles.chips}
              accessibilityRole="radiogroup"
              accessibilityLabel="Forma de pago"
            >
              {(["cash", "transfer"] as const).map((method) => {
                const selected = payment === method;
                return (
                  <Pressable
                    key={method}
                    onPress={() => setPayment(method)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    style={[styles.chip, selected && styles.chipSelected]}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                      {method === "cash" ? "Efectivo" : "Transferencia"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <TextInput
              value={note}
              onChangeText={setNote}
              maxLength={300}
              accessibilityLabel="Nota de la venta"
              placeholder="Nota (opcional): cliente, referencia…"
              placeholderTextColor={theme.placeholderText}
              style={styles.input}
            />
            <Text style={styles.text}>
              Al confirmar, el pedido quedará cobrado y se descontará el stock del almacén elegido.
            </Text>
            <Text style={styles.total}>
              Total:{" "}
              {Number.isFinite(total) && lines.every((line) => line.price.trim())
                ? money(total)
                : "Pendiente de precio"}
            </Text>
            {error && !!lines.length && (
              <Text accessibilityRole="alert" style={{ color: theme.error }}>
                {error}
              </Text>
            )}
            <Pressable
              disabled={saving || loading || !lines.length || !locationId}
              onPress={review}
              accessibilityRole="button"
              style={[styles.primary, (saving || !lines.length || !locationId) && styles.disabled]}
            >
              <Text style={styles.primaryText}>
                {saving ? "Registrando…" : "Confirmar pedido cobrado"}
              </Text>
            </Pressable>
          </View>
        </Section>
      </View>
      <ConfirmDialog
        visible={confirming}
        tone="warning"
        title={`¿Registrar la venta de ${money(total)}?`}
        message={`${chosen.map(({ offer, quantity }) => `${quantity} × ${titleOf(offer)}`).join(", ")}. Quedará cobrada ${payment === "cash" ? "en efectivo" : "por transferencia"} y se descontarán las existencias.`}
        primary={{ label: "Sí, registrar", onPress: () => void submit() }}
        secondary={{ label: "Revisar", onPress: () => setConfirming(false) }}
        onClose={() => setConfirming(false)}
      />
    </OperationList>
  );
}

function Thumb({
  uri,
  styles,
  color,
}: {
  uri?: string | null;
  styles: ReturnType<typeof createStyles>;
  color: string;
}) {
  return (
    <View style={styles.thumb}>
      {uri ? (
        <Image
          source={{ uri: mediaVariant(uri, 400) }}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <Icon name="package" size={20} color={color} />
      )}
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    back: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
    link: { color: theme.action, fontSize: 14, fontWeight: "500" },
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    block: { padding: 14, gap: 8 },
    flex: { flex: 1 },
    text: { color: theme.text, fontSize: 14 },
    muted: { color: theme.muted, fontSize: 12 },
    total: { color: theme.text, fontSize: 17, fontWeight: "700", marginTop: 6 },
    input: theme.field,
    price: { width: 104, textAlign: "right" },
    priceBox: { flexDirection: "row", alignItems: "center", gap: 8, marginLeft: "auto" },
    name: { color: theme.text, fontSize: 15, fontWeight: "600" },
    amount: { color: theme.text, fontSize: 14, fontVariant: ["tabular-nums"] },
    thumb: {
      width: 48,
      height: 48,
      borderRadius: 10,
      overflow: "hidden",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.quietSurface,
    },
    match: {
      minHeight: 64,
      paddingHorizontal: 14,
      paddingVertical: 8,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    line: {
      padding: 14,
      gap: 10,
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    product: { flexDirection: "row", alignItems: "center", gap: 12 },
    amounts: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 12 },
    remove: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      minHeight: 44,
      paddingHorizontal: 14,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      justifyContent: "center",
    },
    chipSelected: { backgroundColor: theme.action, borderColor: theme.action },
    chipText: { color: theme.text, fontSize: 13 },
    chipTextSelected: { color: theme.onAction, fontWeight: "600" },
    primary: {
      minHeight: 48,
      borderRadius: 12,
      backgroundColor: theme.action,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 4,
    },
    primaryText: { color: theme.onAction, fontSize: 15, fontWeight: "600" },
    disabled: { opacity: 0.45 },
  });
