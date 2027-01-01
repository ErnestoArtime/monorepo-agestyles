import { Button } from "@agestyles/ui-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { AdminOrder } from "../../components/admin-order";
import { AdminOrderBar } from "../../components/admin-order-bar";
import { StoreFilter } from "../../components/admin-store-filter";
import { DateRangePicker, NO_RANGE, type DateRange } from "../../components/date-range";
import { ManagementPager } from "../../components/management-list";
import { OperationList, Row, Section } from "../../components/operation-list";
import { OrderDirectory } from "../../components/order-directory";
import {
  filtersQuery,
  NO_FILTERS,
  OrderFilterBar,
  type OrderCounts,
  type OrderFilters,
} from "../../components/order-filters";
import { useAdmin } from "../../context/admin-context";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { usePanelParam } from "../../hooks/use-panel-param";
import { useResponsive } from "../../hooks/use-responsive";
import { money, serverMessage, shortDate } from "../../lib/admin";
import { downloadAdminCsv } from "../../lib/admin-csv";
import type { BusinessOrder as Order } from "../../lib/order-details";

const PAGE_SIZE = 20;

type ManualPayment = {
  id: string;
  order_id: string;
  amount: number;
  currency_code: string;
  method: string;
  reference: string;
  created_at?: string;
  order_number?: number | null;
  store?: string | null;
  buyer?: string | null;
};

const METHOD: Record<string, string> = {
  transfer: "Transferencia",
  deposit: "Depósito",
  cash: "Efectivo",
  other: "Otra forma de pago",
};

/**
 * Every order of the marketplace with the same filters as a store's list, and the payments waiting
 * for verification, which are decided in the order's own sheet, seeing whose they are (AG-254).
 */
export default function AdminOrdersScreen() {
  const theme = useBusinessTheme();
  const { adminRequest, adminFile } = useAdmin();
  const router = useRouter();
  const panel = usePanelParam("pedido");
  const { isWideWeb } = useResponsive();
  const { tienda, buscar } = useLocalSearchParams<{
    tienda?: string;
    /** «Ver sus pedidos» of a person (AG-253). */
    buscar?: string;
  }>();
  const store = typeof tienda === "string" && /^sel_\w+$/.test(tienda) ? tienda : "";
  const detailId = /^order_[a-z0-9_-]+$/i.test(panel.id) ? panel.id : null;
  const [orders, setOrders] = useState<Order[]>([]);
  const [payments, setPayments] = useState<ManualPayment[]>([]);
  const [counts, setCounts] = useState<OrderCounts>({ stages: {}, payments: {} });
  const [count, setCount] = useState(0);
  const [offset, setOffset] = useState(0);
  const [filters, setFilters] = useState<OrderFilters>(NO_FILTERS);
  const [range, setRange] = useState<DateRange>(NO_RANGE);
  const [choosingDates, setChoosingDates] = useState(false);
  const [showPayments, setShowPayments] = useState(false);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const version = useRef(0);

  const change = useCallback((next: Partial<OrderFilters>) => {
    setFilters((current) => ({ ...current, ...next }));
    setOffset(0);
  }, []);
  useEffect(() => {
    if (text.trim() === filters.q) return;
    const timer = setTimeout(() => change({ q: text.trim() }), 350);
    return () => clearTimeout(timer);
  }, [change, filters.q, text]);
  useEffect(() => setOffset(0), [store]);
  useEffect(() => {
    if (typeof buscar === "string" && buscar) setText(buscar.slice(0, 60));
  }, [buscar]);

  const params = new URLSearchParams(filtersQuery(filters));
  if (choosingDates) {
    params.delete("from");
    if (range.from) params.set("from", range.from);
    if (range.to) params.set("to", range.to);
  }
  if (store) params.set("tienda", store);
  const query = params.toString();

  const load = useCallback(async () => {
    const ticket = ++version.current;
    setLoading(true);
    setError("");
    try {
      const [data, waiting] = await Promise.all([
        adminRequest<{ orders: Order[]; count: number } & OrderCounts>(
          `/admin/agestyles/orders?offset=${offset}&${query}`,
        ),
        adminRequest<{ manual_payments: ManualPayment[] }>("/admin/manual-payments?status=pending"),
      ]);
      if (ticket !== version.current) return;
      setOrders(data.orders);
      setCount(data.count);
      setCounts({ stages: data.stages, payments: data.payments });
      setPayments(waiting.manual_payments ?? []);
    } catch (cause) {
      if (ticket === version.current)
        setError(serverMessage(cause, "No se pudieron cargar los pedidos."));
    } finally {
      if (ticket === version.current) setLoading(false);
    }
  }, [adminRequest, offset, query]);
  useEffect(() => {
    const current = version;
    void load();
    return () => {
      current.current++;
    };
  }, [load]);

  async function exportCsv() {
    setExporting(true);
    setError("");
    try {
      await downloadAdminCsv(
        await adminFile(`/admin/agestyles/orders/export?${query}`),
        `pedidos-agestyles-${new Date().toISOString().slice(0, 10)}.csv`,
      );
    } catch (cause) {
      setError(serverMessage(cause, "No se pudieron exportar los pedidos."));
    } finally {
      setExporting(false);
    }
  }

  const open = panel.open;
  const chooseDates = (on: boolean) => {
    setChoosingDates(on);
    setRange(NO_RANGE);
    setOffset(0);
  };
  return (
    <OperationList
      title="Pedidos"
      scope={store ? undefined : "Marketplace · Todas las tiendas"}
      subtitle="Todos los pedidos del marketplace y los pagos por verificar."
      loading={loading}
      error={error}
      onRefresh={() => void load()}
    >
      {payments.length ? (
        <Section
          title={`Pagos por verificar (${payments.length})`}
          icon="creditCard"
          // In a wide browser they are one line until asked for: the orders go first (AG-304).
          disclosure={
            isWideWeb
              ? {
                  detail: "Comprobantes que esperan tu decisión",
                  expanded: showPayments,
                  onToggle: () => setShowPayments(!showPayments),
                }
              : undefined
          }
        >
          {payments.map((payment) => (
            <Row
              key={payment.id}
              title={[
                `Pedido #${payment.order_number ?? payment.order_id.slice(-6)}`,
                payment.store ?? "Tienda sin nombre",
              ].join(" · ")}
              detail={[
                payment.buyer ? `De ${payment.buyer}` : "",
                `${METHOD[payment.method] ?? "Pago"} · Referencia ${payment.reference}`,
                payment.created_at ? shortDate(payment.created_at) : "",
                "Ver pedido y comprobante",
              ]
                .filter(Boolean)
                .join("\n")}
              trailing={money(payment.amount, payment.currency_code)}
              action={() => open(payment.order_id)}
            />
          ))}
        </Section>
      ) : null}
      <View style={styles.tools}>
        {isWideWeb ? (
          <AdminOrderBar
            text={text}
            onText={setText}
            filters={filters}
            counts={counts}
            onChange={change}
            exactDates={choosingDates}
            onExactDates={(on) => on !== choosingDates && chooseDates(on)}
            onExport={() => void exportCsv()}
            exporting={exporting}
          >
            <StoreFilter value={store} onChange={(id) => router.setParams({ tienda: id })} />
          </AdminOrderBar>
        ) : (
          <>
            <StoreFilter value={store} onChange={(id) => router.setParams({ tienda: id })} />
            <OrderFilterBar
              text={text}
              onText={setText}
              filters={filters}
              counts={counts}
              onChange={(next) => {
                if (next.days) setChoosingDates(false);
                change(next);
              }}
              onExport={() => void exportCsv()}
              exporting={exporting}
              placeholder="Número, comprador, tienda, artículo o referencia"
            />
            <Button
              title={choosingDates ? "Quitar las fechas exactas" : "Elegir fechas exactas"}
              variant="secondary"
              onPress={() => chooseDates(!choosingDates)}
              style={styles.start}
            />
          </>
        )}
        {choosingDates ? (
          <DateRangePicker
            value={range}
            onChange={(next) => {
              setRange(next);
              setOffset(0);
            }}
          />
        ) : null}
      </View>
      {orders.length ? (
        <OrderDirectory
          caption="Pedidos del marketplace"
          orders={orders}
          onOpen={(order) => open(order.id)}
        />
      ) : !loading ? (
        <Text style={[styles.text, { color: theme.muted }]}>No hay pedidos que coincidan.</Text>
      ) : null}
      <ManagementPager
        count={count}
        offset={offset}
        limit={PAGE_SIZE}
        loading={loading}
        onChange={setOffset}
      />
      {detailId ? (
        <AdminOrder
          key={detailId}
          id={detailId}
          onClose={() => void panel.close()}
          onChanged={() => void load()}
        />
      ) : null}
    </OperationList>
  );
}

const styles = StyleSheet.create({
  start: { alignSelf: "flex-start" },
  tools: { marginVertical: 14, gap: 10 },
  text: { fontSize: 14, lineHeight: 20, paddingVertical: 10 },
});
