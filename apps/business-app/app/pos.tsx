import AsyncStorage from "@react-native-async-storage/async-storage";
import { Icon } from "@agestyles/icons";
import { isNetworkError } from "@agestyles/api-client/network";
import { Button, KeyValueRow, PillGroup, SearchField } from "@agestyles/ui-native";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { OperationList, Row, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { money } from "../lib/admin";

const PATH = "/vendor/agestyles/pos";
const PAYMENT = [
  { value: "cash", label: "Efectivo" },
  { value: "transfer", label: "Transferencia confirmada" },
] as const;
type Method = (typeof PAYMENT)[number]["value"];
type Offer = {
  id: string;
  sku?: string;
  product_variant?: { id?: string; title?: string };
  product?: { title?: string };
  product_id: string;
  variant_id?: string;
};
type Stock = { id: string; name: string };
type Line = { offer: Offer; quantity: number };
type Quote = { ticket: string; total: number; currency_code: string };
type Saved = { quote: Quote; attempted: boolean };
type Receipt = {
  display_id: number;
  total: number;
  currency_code: string;
  payment_method: Method;
  items: { title: string; quantity: number; unit_price: number }[];
};

function title(offer: Offer) {
  return [offer.product?.title || offer.sku || "Producto", offer.product_variant?.title]
    .filter((name) => name && name !== "Default")
    .join(" · ");
}

export default function PosScreen() {
  const { seller, member } = useBusiness();
  const id = seller && member ? `agestyles.pos.${seller.id}.${member.id}` : null;
  if (!id || !seller) {
    return (
      <OperationList
        title="Punto de venta"
        subtitle=""
        loading={false}
        error="Selecciona una tienda."
      />
    );
  }
  return <Register key={id} storageKey={id} sellerId={seller.id} storeName={seller.name} />;
}

function Register({
  storageKey,
  sellerId,
  storeName,
}: {
  storageKey: string;
  sellerId: string;
  storeName: string;
}) {
  const theme = useBusinessTheme();
  const { request } = useBusiness();
  const router = useRouter();
  /** This till asks the server for each amount; manual orders can be kept on the phone (AG-226). */
  const [unreachable, setUnreachable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [locations, setLocations] = useState<Stock[]>([]);
  const [location, setLocation] = useState("");
  const [offers, setOffers] = useState<Offer[]>([]);
  const [filter, setFilter] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [method, setMethod] = useState<Method>("cash");
  const [saved, setSaved] = useState<Saved | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [settings, previous] = await Promise.all([
          request<{ region_id: string; locations: Stock[] }>(PATH),
          AsyncStorage.getItem(storageKey),
        ]);
        if (!active) return;
        setLocations(settings.locations);
        setLocation(settings.locations[0]?.id ?? "");
        if (previous) setSaved(JSON.parse(previous) as Saved);
        const [result, products] = await Promise.all([
          request<{ offers: Offer[] }>(
            `/store/offers?limit=100&region_id=${encodeURIComponent(settings.region_id)}&seller_id=${encodeURIComponent(sellerId)}`,
          ),
          request<{
            products: { id: string; title: string; variants?: { id: string; sku?: string }[] }[];
          }>("/vendor/products?limit=100&fields=id,title,variants.id,variants.sku"),
        ]);
        if (!active) return;
        const names = new Map(products.products.map((product) => [product.id, product.title]));
        // The offer may keep an older one (AG-304).
        const skus = new Map(
          products.products.flatMap(({ variants }) =>
            (variants ?? []).map(({ id, sku }) => [id, sku]),
          ),
        );
        setOffers(
          result.offers.map((offer) => ({
            ...offer,
            sku: skus.get(offer.variant_id ?? offer.product_variant?.id ?? "") || offer.sku,
            product: { title: names.get(offer.product_id) ?? offer.product?.title ?? "" },
          })),
        );
        setReady(true);
      } catch (cause) {
        if (!active) return;
        setUnreachable(isNetworkError(cause));
        setError(
          isNetworkError(cause)
            ? "El punto de venta necesita internet. Sin conexión puedes registrar la venta como pedido manual."
            : "El punto de venta no está disponible para esta tienda o para tu rol.",
        );
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [request, sellerId, storageKey]);

  const search = filter.trim().toLocaleLowerCase("es");
  const matches = offers
    .filter((offer) =>
      `${title(offer)} ${offer.sku ?? ""}`.toLocaleLowerCase("es").includes(search),
    )
    .slice(0, 12);

  function changeQuantity(offer: Offer, delta: number) {
    setLines((current) => {
      const row = current.find((line) => line.offer.id === offer.id);
      if (!row)
        return delta > 0 && current.length < 30 ? [...current, { offer, quantity: 1 }] : current;
      if (row.quantity + delta === 0) return current.filter((line) => line !== row);
      return current.map((line) =>
        line === row ? { ...line, quantity: Math.min(99, line.quantity + delta) } : line,
      );
    });
  }

  async function save(next: Saved | null) {
    if (next) await AsyncStorage.setItem(storageKey, JSON.stringify(next));
    else await AsyncStorage.removeItem(storageKey);
    setSaved(next);
  }

  async function transact(action: () => Promise<void>, fallback: string) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch {
      setError(fallback);
    } finally {
      setBusy(false);
      working.current = false;
    }
  }

  function prepare() {
    void transact(async () => {
      const { quote } = await request<{ quote: Quote }>(PATH, "POST", {
        location_id: location,
        payment_method: method,
        lines: lines.map((line) => ({ offer_id: line.offer.id, quantity: line.quantity })),
      });
      await save({ quote, attempted: false });
    }, "No se pudo calcular la venta. Revisa las existencias y el almacén seleccionado.");
  }

  function confirm() {
    if (!saved) return;
    void transact(async () => {
      await save({ ...saved, attempted: true });
      const result = await request<
        { receipt: Receipt } | { reprepare: "quote_changed" | "stock_changed" }
      >(PATH, "POST", {
        ticket: saved.quote.ticket,
      });
      await save(null);
      if ("reprepare" in result) {
        setError(
          result.reprepare === "stock_changed"
            ? "Ya no queda stock suficiente. Revisa las cantidades y prepara la venta de nuevo."
            : "El presupuesto caducó o cambió el importe. Prepara la venta de nuevo.",
        );
      } else {
        setReceipt(result.receipt);
        setLines([]);
      }
    }, "No se pudo confirmar la venta. Reintenta con esta misma referencia para consultar o completar su registro.");
  }

  return (
    <OperationList title="Punto de venta" subtitle={storeName} loading={loading} error={error}>
      {receipt ? (
        <SaleReceipt receipt={receipt} storeName={storeName} onNewSale={() => setReceipt(null)} />
      ) : saved ? (
        <Section title="Confirmar venta">
          <View style={{ padding: 14, gap: 12 }}>
            <KeyValueRow
              label="Total a cobrar"
              value={money(saved.quote.total, saved.quote.currency_code)}
              emphasis
            />
            <Text style={{ color: theme.muted }}>
              {saved.attempted
                ? "Consulta el resultado con la misma referencia."
                : "Confirma cuando hayas recibido el pago."}
            </Text>
            <Button
              title={saved.attempted ? "Reintentar confirmación" : "Registrar venta cobrada"}
              loading={busy}
              onPress={confirm}
            />
            {!saved.attempted ? (
              <Button
                title="Volver a la venta"
                variant="secondary"
                disabled={busy}
                onPress={() =>
                  void transact(() => save(null), "No se pudo liberar el presupuesto.")
                }
              />
            ) : null}
          </View>
        </Section>
      ) : unreachable ? (
        <Button title="Nuevo pedido manual" onPress={() => router.push("/agent-sale")} />
      ) : ready ? (
        <>
          <Section title="Almacén y pago">
            <View style={{ padding: 14, gap: 12 }}>
              {locations.length ? (
                <PillGroup
                  accessibilityLabel="Almacén"
                  options={locations.map(({ id, name }) => ({
                    value: id,
                    label: name,
                    disabled: busy,
                  }))}
                  value={location}
                  onChange={setLocation}
                />
              ) : (
                <Text style={{ color: theme.muted }}>
                  El punto de venta necesita un almacén con recogida habilitada.
                </Text>
              )}
              <PillGroup<Method>
                accessibilityLabel="Forma de pago"
                options={PAYMENT.map((option) => ({ ...option, disabled: busy }))}
                value={method}
                onChange={setMethod}
              />
            </View>
          </Section>
          <Section title="Productos">
            <SearchField
              value={filter}
              onChangeText={setFilter}
              placeholder="Buscar por nombre o SKU"
            />
            {matches.map((offer) => (
              <Row
                key={offer.id}
                title={title(offer)}
                detail={offer.sku}
                action={busy ? undefined : () => changeQuantity(offer, 1)}
              />
            ))}
            {!matches.length ? (
              <Text style={{ color: theme.muted }}>No se encontraron productos.</Text>
            ) : null}
          </Section>
          <Section title="Venta actual">
            <View style={{ padding: 14, gap: 12 }}>
              {!lines.length ? (
                <Text style={{ color: theme.muted }}>Añade productos para empezar.</Text>
              ) : null}
              {lines.map(({ offer, quantity }) => (
                <View key={offer.id} style={{ gap: 8 }}>
                  <KeyValueRow label={title(offer)} value={String(quantity)} />
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    <Button
                      title="Quitar una unidad"
                      variant="secondary"
                      disabled={busy}
                      onPress={() => changeQuantity(offer, -1)}
                    />
                    <Button
                      title="Añadir una unidad"
                      variant="secondary"
                      disabled={busy || quantity >= 99}
                      onPress={() => changeQuantity(offer, 1)}
                    />
                  </View>
                </View>
              ))}
              <Button
                title="Calcular importe"
                disabled={!lines.length || !location}
                loading={busy}
                onPress={prepare}
              />
            </View>
          </Section>
        </>
      ) : null}
    </OperationList>
  );
}

function SaleReceipt({
  receipt,
  storeName,
  onNewSale,
}: {
  receipt: Receipt;
  storeName: string;
  onNewSale: () => void;
}) {
  const theme = useBusinessTheme();
  const payment = PAYMENT.find(({ value }) => value === receipt.payment_method)?.label;
  const units = receipt.items.reduce((total, item) => total + item.quantity, 0);

  return (
    <View style={receiptStyles.page}>
      <View
        style={[receiptStyles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}
      >
        <View style={receiptStyles.header}>
          <View style={receiptStyles.heading}>
            <Icon name="check" size={18} color={theme.success} />
            <Text accessibilityRole="header" style={[receiptStyles.title, { color: theme.text }]}>
              Venta registrada
            </Text>
          </View>
          <Text style={[receiptStyles.label, { color: theme.muted }]}>
            {storeName} · Recibo #{receipt.display_id}
          </Text>
        </View>

        <View
          style={[
            receiptStyles.summary,
            { backgroundColor: theme.quietSurface, borderColor: theme.border },
          ]}
        >
          <Text style={[receiptStyles.label, { color: theme.muted }]}>Total cobrado</Text>
          <Text selectable style={[receiptStyles.total, { color: theme.text }]}>
            {money(receipt.total, receipt.currency_code)}
          </Text>
          <View style={receiptStyles.line}>
            <Text style={[receiptStyles.label, { color: theme.muted }]}>Forma de pago</Text>
            <Text style={[receiptStyles.payment, { color: theme.text }]}>{payment}</Text>
          </View>
        </View>

        <View style={receiptStyles.items}>
          <View style={receiptStyles.line}>
            <Text
              accessibilityRole="header"
              style={[receiptStyles.itemsTitle, { color: theme.text }]}
            >
              Artículos
            </Text>
            <Text style={[receiptStyles.label, { color: theme.muted }]}>
              {units} {units === 1 ? "unidad" : "unidades"}
            </Text>
          </View>
          {receipt.items.map((item, index) => (
            <View key={index} style={[receiptStyles.item, { borderColor: theme.border }]}>
              <Text style={[receiptStyles.quantity, { color: theme.muted }]}>
                {item.quantity} ×
              </Text>
              <Text style={[receiptStyles.itemName, { color: theme.text }]}>{item.title}</Text>
              <Text style={[receiptStyles.itemAmount, { color: theme.text }]}>
                {money(item.quantity * item.unit_price, receipt.currency_code)}
              </Text>
            </View>
          ))}
        </View>
      </View>
      <Button title="Nueva venta" onPress={onNewSale} />
    </View>
  );
}

const receiptStyles = StyleSheet.create({
  page: { width: "100%", maxWidth: 520, alignSelf: "center", gap: 16 },
  card: { borderWidth: 1, borderRadius: 16, overflow: "hidden" },
  header: { gap: 6, paddingVertical: 20, paddingHorizontal: 20 },
  heading: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flex: 1, fontSize: 22, lineHeight: 28, fontWeight: "700" },
  label: { fontSize: 14, lineHeight: 20 },
  summary: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    paddingVertical: 18,
    paddingHorizontal: 20,
    gap: 6,
  },
  total: {
    fontSize: 36,
    lineHeight: 43,
    fontWeight: "700",
    letterSpacing: -0.75,
    fontVariant: ["tabular-nums"],
  },
  line: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    flexWrap: "wrap",
    columnGap: 12,
    rowGap: 2,
  },
  payment: { fontSize: 14, lineHeight: 20, fontWeight: "600", flexShrink: 1 },
  items: { paddingTop: 16, paddingBottom: 8, paddingHorizontal: 20, gap: 8 },
  itemsTitle: { fontSize: 16, lineHeight: 22, fontWeight: "700" },
  item: {
    flexDirection: "row",
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 11,
    alignItems: "baseline",
    gap: 8,
  },
  quantity: { fontSize: 14, lineHeight: 20, fontVariant: ["tabular-nums"] },
  itemName: { flex: 1, minWidth: 0, fontSize: 14, lineHeight: 20 },
  itemAmount: {
    flexShrink: 0,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    textAlign: "right",
  },
});
