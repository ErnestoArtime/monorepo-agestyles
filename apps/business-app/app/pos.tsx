import AsyncStorage from "@react-native-async-storage/async-storage";
import { Button, KeyValueRow, PillGroup, SearchField } from "@agestyles/ui-native";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { OperationList, Row, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";

const PATH = "/vendor/agestyles/pos";
const PAYMENT = [
  { value: "cash", label: "Efectivo" },
  { value: "transfer", label: "Transferencia confirmada" },
] as const;
type Method = (typeof PAYMENT)[number]["value"];
type Offer = {
  id: string;
  sku?: string;
  product_variant?: { title?: string };
  product?: { title?: string };
  product_id: string;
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

function amount(value: number, currency: string) {
  return new Intl.NumberFormat("es-CU", {
    style: "currency",
    currency,
    currencyDisplay: "code",
  }).format(value);
}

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
          request<{ products: { id: string; title: string }[] }>(
            "/vendor/products?limit=100&fields=id,title",
          ),
        ]);
        if (!active) return;
        const names = new Map(products.products.map((product) => [product.id, product.title]));
        setOffers(
          result.offers.map((offer) => ({
            ...offer,
            product: { title: names.get(offer.product_id) ?? offer.product?.title ?? "" },
          })),
        );
        setReady(true);
      } catch {
        if (active)
          setError("El punto de venta no está disponible para esta tienda o para tu rol.");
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
        <Section title={`Recibo #${receipt.display_id}`}>
          <View style={{ padding: 14, gap: 12 }}>
            {receipt.items.map((item, index) => (
              <KeyValueRow
                key={index}
                label={`${item.quantity} × ${item.title}`}
                value={amount(item.quantity * item.unit_price, receipt.currency_code)}
              />
            ))}
            <KeyValueRow
              label="Forma de pago"
              value={PAYMENT.find(({ value }) => value === receipt.payment_method)?.label}
            />
            <KeyValueRow
              label="Total cobrado"
              value={amount(receipt.total, receipt.currency_code)}
              emphasis
            />
            <Button title="Nueva venta" onPress={() => setReceipt(null)} />
          </View>
        </Section>
      ) : saved ? (
        <Section title="Confirmar venta">
          <View style={{ padding: 14, gap: 12 }}>
            <KeyValueRow
              label="Total a cobrar"
              value={amount(saved.quote.total, saved.quote.currency_code)}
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
