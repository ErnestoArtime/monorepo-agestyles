import { useNotice } from "../hooks/use-notice";
import { ChipRow } from "@agestyles/ui-native";
import { Icon } from "@agestyles/icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { COMMISSIONS, commissionError, money, type SalesAgent } from "../lib/commissions";

type StoreOffer = {
  id: string;
  title?: string;
  variant?: string;
  sku?: string;
  price?: number | null;
  available: Record<string, number>;
};
type Line = { offerId: string; title: string; quantity: string; price: string };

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
  const [locations, setLocations] = useState<{ id: string; name?: string }[]>([]);
  const [locationId, setLocationId] = useState("");
  const [payment, setPayment] = useState<"cash" | "transfer">("cash");
  const [note, setNote] = useState("");
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<Line[]>([]);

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
        ),
      ]);
      if (sequence !== version.current) return;
      if (!catalog.offers) throw new Error();
      setAgents(
        who.is_manager
          ? who.sales_agents.filter((agent) => agent.active && agent.id !== who.own_agent_id)
          : [],
      );
      setOffers(catalog.offers);
      const locations = locationData.stock_locations ?? [];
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

  function titleOf(offer: StoreOffer) {
    return [offer.title || "Producto", offer.variant !== "Default" && offer.variant, offer.sku]
      .filter(Boolean)
      .join(" · ");
  }
  const matches = useMemo(() => {
    const text = query.trim().toLowerCase();

    return offers
      .filter((offer) => offer.available[locationId] > 0)
      .filter((offer) => !lines.some((line) => line.offerId === offer.id))
      .filter((offer) => `${titleOf(offer)} ${offer.sku ?? ""}`.toLowerCase().includes(text))
      .slice(0, 8);
  }, [lines, offers, query, locationId]);
  const total = lines.reduce(
    (sum, line) => sum + Number(line.quantity || 0) * Number(line.price.replace(",", ".") || 0),
    0,
  );

  function update(offerId: string, patch: Partial<Line>) {
    setLines((current) =>
      current.map((line) => (line.offerId === offerId ? { ...line, ...patch } : line)),
    );
  }

  async function submit() {
    setError("");
    if (submitting.current || loading) return;
    setResult("");
    if (agentId && !agents.some((agent) => agent.id === agentId)) {
      setError("Vuelve a elegir el gestor del pedido.");
      return;
    }
    for (const line of lines) {
      const available =
        offers.find((offer) => offer.id === line.offerId)?.available[locationId] ?? 0;
      const units = Number(line.quantity);
      if (!Number.isSafeInteger(units) || units < 1 || units > available) {
        setError(`${line.title} · Cantidad no válida. Disponibles en este almacén: ${available}.`);
        return;
      }
      if (!/^\d+([.,]\d{1,2})?$/.test(line.price.trim())) {
        setError("Indica el precio por unidad en USD.");
        return;
      }
    }
    if (!lines.length) {
      setError("Añade al menos un producto.");
      return;
    }
    submitting.current = true;
    setSaving(true);
    try {
      const data = await request<{ commission: number }>(COMMISSIONS.sales, "POST", {
        agent_id: agentId || undefined,
        location_id: locationId,
        payment_method: payment,
        note: note.trim() || undefined,
        lines: lines.map((line) => ({
          offer_id: line.offerId,
          quantity: Number(line.quantity),
          unit_price: Number(line.price.replace(",", ".")),
        })),
      });
      setResult(
        data.commission > 0
          ? `Venta registrada. Comisión generada: ${money(data.commission)}.`
          : "Venta registrada. Esta venta aún no genera comisión.",
      );
      setAgentId("");
      setLines([]);
      setQuery("");
      setNote("");
      await load();
    } catch (cause) {
      setError(commissionError(cause, "No se pudo registrar la venta."));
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
        <Section title="Productos">
          <View style={styles.block}>
            <TextInput
              value={query}
              onChangeText={setQuery}
              accessibilityLabel="Buscar producto"
              placeholder="Busca por nombre o SKU"
              placeholderTextColor={theme.placeholderText}
              style={styles.input}
            />
            {!loading && !matches.length && (!lines.length || !!query) && (
              <Text style={styles.muted}>No hay más coincidencias con stock en este almacén.</Text>
            )}
            {matches.map((offer) => (
              <Pressable
                key={offer.id}
                onPress={() => {
                  setLines((current) => [
                    ...current,
                    {
                      offerId: offer.id,
                      title: titleOf(offer),
                      quantity: "1",
                      price: String(offer.price ?? ""),
                    },
                  ]);
                  setQuery("");
                }}
                accessibilityRole="button"
                style={styles.match}
              >
                <Icon name="plus" size={16} color={theme.action} />
                <Text style={[styles.text, styles.flex]}>
                  {titleOf(offer)} · {offer.available[locationId]} disponibles
                </Text>
                <Text style={styles.muted}>
                  {offer.price == null ? "Sin precio" : money(offer.price)}
                </Text>
              </Pressable>
            ))}
          </View>
          {!!lines.length && (
            <Text style={styles.muted}>Variante · Cantidad · Precio unitario (USD)</Text>
          )}
          {lines.map((line) => (
            <View key={line.offerId} style={styles.line}>
              <Text style={[styles.text, styles.flex]}>{line.title}</Text>
              <TextInput
                value={line.quantity}
                onChangeText={(quantity) => update(line.offerId, { quantity })}
                keyboardType="number-pad"
                inputMode="numeric"
                accessibilityLabel={`Cantidad de ${line.title}`}
                style={[styles.input, styles.small]}
              />
              <TextInput
                placeholder="USD"
                placeholderTextColor={theme.placeholderText}
                value={line.price}
                onChangeText={(price) => update(line.offerId, { price })}
                keyboardType="decimal-pad"
                inputMode="decimal"
                accessibilityLabel={`Precio por unidad de ${line.title}`}
                style={[styles.input, styles.price]}
              />
              <Pressable
                onPress={() =>
                  setLines((current) => current.filter((item) => item.offerId !== line.offerId))
                }
                accessibilityRole="button"
                accessibilityLabel={`Quitar ${line.title}`}
                style={styles.remove}
              >
                <Icon name="minus" size={18} color={theme.error} />
              </Pressable>
            </View>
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
              onPress={() => void submit()}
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
    </OperationList>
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
    small: { width: 56, textAlign: "center" },
    price: { width: 84, textAlign: "right" },
    match: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 },
    line: {
      minHeight: 60,
      paddingHorizontal: 14,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    remove: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      minHeight: 40,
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
