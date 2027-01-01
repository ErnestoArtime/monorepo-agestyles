import { useNotice } from "../hooks/use-notice";
import { mediaVariant } from "@agestyles/api-client/media";
import { Button, ChipRow, ConfirmDialog, SearchField, Stepper } from "@agestyles/ui-native";
import { Icon } from "@agestyles/icons";
import { priceLines } from "@agestyles/domain/currency";
import { useIsFocused } from "@react-navigation/native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { SaleCustomerField, type ChosenCustomer } from "../components/sale-customer-field";
import { useBusiness } from "../context/business-context";
import { useSalesQueue } from "../context/sales-queue";
import { newAttemptId } from "../hooks/use-attempt";
import { useLeaveGuard } from "../hooks/use-leave-guard";
import { useResponsive } from "../hooks/use-responsive";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { commissionError, money, unitPrice, type SalesAgent } from "../lib/commissions";
import { customerProblem, type SaleCustomer } from "../lib/customers";
import { isNetworkError, withTimeout } from "../lib/network";
import {
  readCopy,
  removeCopy,
  saveCopy,
  type SaleOffer as StoreOffer,
  type TillCopy,
} from "../lib/offline-store";
import { fetchTill, toCopy } from "../lib/till-copy";
import { isTooOld, outcomeOf, pricesDate, withoutSold, type QueuedSale } from "../lib/sales-queue";

type Line = { offerId: string; quantity: number; price: string };

const titleOf = ({ title, variant }: StoreOffer) =>
  [title || "Producto", variant && !/^default( variant)?$/i.test(variant) ? variant : null]
    .filter(Boolean)
    .join(" · ");

export default function AgentSaleScreen() {
  const { seller } = useBusiness();
  const { ready, review } = useSalesQueue();
  /** A sale the server refused, to correct it and send it again (AG-226). */
  const { venta } = useLocalSearchParams<{ venta?: string }>();
  if (!seller || (venta && !ready)) return null;
  return (
    <SaleForm
      key={`${seller.id}:${venta ?? ""}`}
      refused={review.find(({ request_id }) => request_id === venta)}
    />
  );
}

function SaleForm({ refused }: { refused?: QueuedSale }) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const { request, offline } = useBusiness();
  const { owner, pending, sent, submit: record, draft } = useSalesQueue();
  // Kept from the start: it leaves the list as soon as it is sent.
  const [correcting] = useState(refused);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useNotice();
  const [catalog, setCatalog] = useState<StoreOffer[]>([]);
  // What waits to be sent is already gone from the shelf.
  const offers = useMemo(() => withoutSold(catalog, pending), [catalog, pending]);
  const [savedAt, setSavedAt] = useState("");
  const [currency, setCurrency] = useState<TillCopy["currency"]>(null);
  const [agents, setAgents] = useState<Pick<SalesAgent, "id" | "member_email" | "code">[]>([]);
  const [agentId, setAgentId] = useState(correcting?.agent_id ?? "");
  const version = useRef(0);
  const submitting = useRef(false);
  const requestId = useRef("");
  const [locations, setLocations] = useState<{ id: string; name?: string }[]>([]);
  const [locationId, setLocationId] = useState(correcting?.location_id ?? "");
  const [payment, setPayment] = useState<"cash" | "transfer">(correcting?.payment_method ?? "cash");
  const [note, setNote] = useState("");
  const [customers, setCustomers] = useState<SaleCustomer[]>([]);
  const [customer, setCustomer] = useState<ChosenCustomer>(correcting?.customer ?? null);
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<Line[]>(
    () =>
      correcting?.lines.map(({ offer_id, quantity, unit_price }) => ({
        offerId: offer_id,
        quantity,
        price: String(unit_price),
      })) ?? [],
  );
  const [confirming, setConfirming] = useState(false);
  /** The second click of a double one falls outside the question and closed it (AG-304). */
  const askedAt = useRef(0);
  const { isWideWeb } = useResponsive();
  const { height } = useWindowDimensions();
  const [corrected, setCorrected] = useState(false);

  // Half a sale is lost by going back, by the menu and by changing store (AG-252).
  const unsaved = !corrected && lines.length > 0;
  const focused = useIsFocused();
  useLeaveGuard(unsaved);
  useEffect(() => {
    draft.current = unsaved && !focused;
    return () => {
      draft.current = false;
    };
  }, [draft, focused, unsaved]);
  // Once the guard knows there is nothing left to lose.
  useEffect(() => {
    if (corrected) router.back();
  }, [corrected, router]);

  const load = useCallback(async () => {
    if (!owner) return;
    const sequence = ++version.current;
    setLoading(true);
    setError("");
    const copy = await readCopy(owner);
    if (sequence !== version.current) return;
    const show = (data: Omit<TillCopy, "agents">) => {
      setCatalog(data.offers);
      setLocations(data.locations);
      setCurrency(data.currency);
      setCustomers(data.customers ?? []);
      setSavedAt(data.saved_at);
      setLocationId((current) =>
        data.locations.some((loc) => loc.id === current) ? current : (data.locations[0]?.id ?? ""),
      );
    };
    const showCopy = (data: TillCopy) => {
      show(data);
      setAgents(data.agents.map((agent) => ({ ...agent, member_email: null })));
      setLoading(false);
    };
    if (offline && copy) return showCopy(copy);
    try {
      const answer = fetchTill(request);
      // With a very weak signal, better today's copy than an empty till.
      const till = await (copy ? withTimeout(answer, 12_000) : answer);
      if (sequence !== version.current) return;
      setAgents(till.agents);
      show(till);
      void saveCopy(owner, toCopy(till));
      if (!till.locations.length) setError("Configura un almacén para registrar pedidos.");
    } catch (cause) {
      if (sequence !== version.current) return;
      if (copy && outcomeOf(cause) !== "review") return showCopy(copy);
      // Without access any more, neither with the copy.
      if ((cause as { status?: number }).status === 403) void removeCopy(owner);
      setCatalog([]);
      setError(
        isNetworkError(cause)
          ? "La primera vez hace falta internet para guardar aquí tus productos y precios. Después podrás vender sin conexión."
          : commissionError(cause, "No se pudieron cargar los productos de la tienda."),
      );
    } finally {
      if (sequence === version.current) setLoading(false);
    }
  }, [offline, owner, request]);

  // `sent`: a kept sale was recorded, so the stock changed.
  useEffect(() => {
    void load();
  }, [load, sent]);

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
  /** Products of the sale being corrected that the store no longer has. */
  const gone =
    correcting && savedAt
      ? correcting.lines.filter(({ offer_id }) => !offers.some(({ id }) => id === offer_id))
      : [];
  const priced = chosen.every((line) => unitPrice(line.price) !== null);
  const total = chosen.reduce((sum, line) => sum + line.quantity * (unitPrice(line.price) ?? 0), 0);

  const cup =
    priced && total > 0 && currency
      ? priceLines(total, "usd", currency.rate, currency.rounding)?.secondary
      : null;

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
      if (unitPrice(price) === null) {
        setError(`${titleOf(offer)}: escribe el precio por unidad en USD.`);
        return;
      }
    }
    const problem = customer && "name" in customer ? customerProblem(customer) : "";
    if (problem) {
      setError(problem);
      return;
    }
    askedAt.current = Date.now();
    setConfirming(true);
  }

  async function submit() {
    setConfirming(false);
    if (submitting.current || !owner) return;
    submitting.current = true;
    setSaving(true);
    try {
      const now = new Date();
      // The same until it is recorded or kept, whatever is corrected in between.
      requestId.current ||= correcting?.request_id ?? newAttemptId();
      const data = await record(
        {
          ...owner,
          request_id: requestId.current,
          sold_at:
            correcting && !isTooOld(correcting, now) ? correcting.sold_at : now.toISOString(),
          agent_id: agentId || undefined,
          location_id: locationId,
          payment_method: payment,
          lines: chosen.map(({ offer, quantity, price }) => ({
            offer_id: offer.id,
            title: titleOf(offer),
            quantity,
            unit_price: unitPrice(price) ?? 0,
          })),
          customer: customer ?? undefined,
          status: "pending",
        },
        note.trim() || undefined,
      );
      if (data.state === "refused") {
        setError(data.reason);
        return;
      }
      setResult(
        data.state === "saved"
          ? "Guardada en este teléfono. Se enviará sola cuando haya conexión."
          : data.commission > 0
            ? `Venta registrada. Comisión generada: ${money(data.commission)}.`
            : agentId
              ? "Venta registrada. Esta venta no genera comisión."
              : "Venta registrada.",
      );
      if (correcting) {
        setCorrected(true);
        return;
      }
      requestId.current = "";
      setAgentId("");
      setLines([]);
      setQuery("");
      setNote("");
      setCustomer(null);
    } catch {
      // The phone could not even keep it, so it was never sent.
      setError("No se pudo guardar la venta en este teléfono. Libera espacio y vuelve a probar.");
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  const linesTitle = chosen.length ? `En este pedido · ${chosen.length}` : "En este pedido";
  const ownerSection = (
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
  );
  const lineRows = chosen.map(({ offer, offerId, quantity, price }) => (
    <View key={offerId} style={styles.line}>
      <View style={styles.product}>
        <Thumb uri={offer.thumbnail} styles={styles} color={theme.muted} />
        <View style={styles.flex}>
          <Text style={styles.name}>{titleOf(offer)}</Text>
          <Text style={styles.muted}>Quedan {stockOf(offer)}</Text>
        </View>
        <Pressable
          onPress={() => setLines((current) => current.filter((item) => item.offerId !== offerId))}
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
  ));
  const productsSection = (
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
            setResult("");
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
  );
  const customerSection = (
    <Section title="Cliente (opcional)">
      <SaleCustomerField customers={customers} value={customer} onChange={setCustomer} />
    </Section>
  );
  const paymentFields = (
    <>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Forma de pago">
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
        placeholder="Nota (opcional): referencia, encargo…"
        placeholderTextColor={theme.placeholderText}
        style={styles.input}
      />
      {offline && note.trim() ? (
        <Text style={styles.muted}>
          La nota no se guarda en el teléfono: solo llega si no cierras la app.
        </Text>
      ) : null}
    </>
  );
  const summary = (
    <>
      <Text style={styles.text}>
        Al confirmar, el pedido quedará cobrado y se descontará el stock del almacén elegido.
      </Text>
      <Text style={styles.total}>Total: {priced ? money(total) : "falta un precio válido"}</Text>
      {cup ? <Text style={styles.muted}>{cup}</Text> : null}
      {error && !!lines.length ? (
        <Text accessibilityRole="alert" style={{ color: theme.error }}>
          {error}
        </Text>
      ) : null}
      {/* Here, where the person has just pressed; at the top nobody saw it (AG-304). */}
      {result ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {result}
        </Text>
      ) : null}
      <Button
        title={saving ? "Registrando…" : "Confirmar pedido cobrado"}
        disabled={saving || loading || !chosen.length || !locationId}
        onPress={review}
        style={styles.confirm}
      />
    </>
  );

  return (
    <OperationList
      title="Nuevo pedido manual"
      subtitle="Registra una venta ya cobrada en tienda o por WhatsApp."
      loading={loading}
      error={lines.length ? "" : error}
      onRefresh={() => void load()}
    >
      {savedAt ? (
        <Text style={styles.prices}>
          {pricesDate(savedAt)}
          {offline ? ". Sin conexión puedes seguir vendiendo: las ventas se guardan aquí." : ""}
        </Text>
      ) : null}
      {correcting ? (
        <Text style={styles.text}>
          Corriges la venta de las{" "}
          {new Date(correcting.sold_at).toLocaleString("es-ES", {
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          })}
          . {correcting.reason}
          {isTooOld(correcting, new Date()) ? " Se registrará con la fecha de hoy." : ""}
          {gone.length
            ? ` Ya no está en la tienda y no se incluirá: ${gone.map(({ title }) => title).join(", ")}.`
            : ""}
        </Text>
      ) : null}
      <View pointerEvents={saving ? "none" : "auto"} style={isWideWeb ? styles.columns : undefined}>
        {isWideWeb ? (
          <>
            <View style={styles.column}>
              {ownerSection}
              {productsSection}
              {customerSection}
              <Section title="Cobro">
                <View style={styles.block}>{paymentFields}</View>
              </Section>
            </View>
            {/* The order and its total stay in sight while the products go by (AG-304). */}
            <View style={[styles.side, { maxHeight: Math.max(340, height - 190) }]}>
              <Text accessibilityRole="header" style={styles.sideTitle}>
                {linesTitle}
              </Text>
              <ScrollView style={styles.sideLines}>
                {chosen.length ? (
                  lineRows
                ) : (
                  <Text style={[styles.muted, styles.block]}>
                    Añade los productos que has vendido.
                  </Text>
                )}
              </ScrollView>
              <View style={[styles.block, styles.sideTotal]}>{summary}</View>
            </View>
          </>
        ) : (
          <>
            {ownerSection}
            {chosen.length ? <Section title={linesTitle}>{lineRows}</Section> : null}
            {productsSection}
            {customerSection}
            <Section title="Cobro">
              <View style={styles.block}>
                {paymentFields}
                {summary}
              </View>
            </Section>
          </>
        )}
      </View>
      <ConfirmDialog
        visible={confirming}
        tone="warning"
        title={`¿Registrar la venta de ${money(total)}?`}
        message={`${chosen.map(({ offer, quantity }) => `${quantity} × ${titleOf(offer)}`).join(", ")}. Quedará cobrada ${payment === "cash" ? "en efectivo" : "por transferencia"} y se descontarán las existencias.`}
        primary={{ label: "Sí, registrar", onPress: () => void submit() }}
        secondary={{ label: "Revisar", onPress: () => setConfirming(false) }}
        onClose={() => {
          if (Date.now() - askedAt.current > 500) setConfirming(false);
        }}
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
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20 },
    block: { padding: 14, gap: 8 },
    flex: { flex: 1 },
    text: { color: theme.text, fontSize: 14 },
    prices: { color: theme.muted, fontSize: 14, lineHeight: 20 },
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
    confirm: { marginTop: 4 },
    columns: { flexDirection: "row", alignItems: "flex-start", gap: 24 },
    column: { flex: 1, minWidth: 0 },
    // React Native has no «sticky», but a browser does.
    side: {
      position: "sticky",
      top: 20,
      width: 380,
      marginTop: 14,
      borderWidth: 1,
      borderRadius: 14,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      overflow: "hidden",
    } as unknown as ViewStyle,
    sideTitle: { color: theme.text, fontSize: 17, fontWeight: "700", padding: 14 },
    sideLines: { flexGrow: 0, flexShrink: 1 },
    sideTotal: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    disabled: { opacity: 0.45 },
  });
