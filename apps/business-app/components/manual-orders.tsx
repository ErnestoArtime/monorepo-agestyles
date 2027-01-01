import { Button } from "@agestyles/ui-native";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Text, View } from "react-native";
import { useBusiness } from "../context/business-context";
import { useSalesQueue } from "../context/sales-queue";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useResponsive } from "../hooks/use-responsive";
import {
  COMMISSIONS,
  money,
  SALE_STATUS_LABEL,
  PAYMENT_LABEL,
  lineTitle,
  MANUAL_SALES,
  shortDate,
  type ManualSaleRow,
} from "../lib/commissions";
import { readCopy } from "../lib/offline-store";
import { ManagementPager } from "./management-list";
import { Row, Section } from "./operation-list";

const limit = 5;

type Page = { manual_sales: ManualSaleRow[]; count: number };

/** The manual sales that match the filters of Pedidos, and whether this person can add one. */
export function useManualOrders({ query, refreshing }: { query: string; refreshing: boolean }) {
  const { request, offline, seller } = useBusiness();
  const { owner, sent } = useSalesQueue();
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<Page>();
  const [canSell, setCanSell] = useState(false);
  const [failed, setFailed] = useState(false);
  /** The till has what it needs to sell without connection (AG-226). */
  const [prepared, setPrepared] = useState(false);
  const [loading, setLoading] = useState(false);
  const store = seller?.id;
  useEffect(() => {
    setPage(undefined);
    setCanSell(false);
    setPrepared(false);
  }, [store]);
  useEffect(() => setOffset(0), [query, store]);
  useFocusEffect(
    useCallback(() => {
      if (refreshing || !store) return;
      let active = true;
      setLoading(true);
      setFailed(false);
      void (async () => {
        // Refused to who neither manages nor sells. Without sales agents in the plan there is no
        // new sale, and the ones already recorded can still be opened (AG-252).
        const refused = (cause: { status?: number }) => {
          if (cause.status !== 403) throw cause;
          return null;
        };
        const [who, data] = await Promise.all([
          request<{ is_manager: boolean; own_agent_id: string | null }>(COMMISSIONS.agents).catch(
            refused,
          ),
          request<Page>(`${MANUAL_SALES}?limit=${limit}&offset=${offset}&${query}`).catch(refused),
        ]);
        if (!active) return;
        setCanSell(!!who && (who.is_manager || !!who.own_agent_id));
        setPage(data ?? undefined);
      })()
        .catch(async () => {
          const copy = owner && (await readCopy(owner));
          if (!active) return;
          setPrepared(!!copy);
          setFailed(true);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
      // `offline` and `sent`: read again when the connection is back or a kept sale goes out.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [request, store, query, offset, refreshing, owner, offline, sent]),
  );
  return { page, offset, setOffset, failed, loading, canAdd: canSell || (failed && prepared) };
}

export const NewManualOrderButton = () => (
  <Button title="Nuevo pedido manual" icon="plus" onPress={() => router.push("/agent-sale")} />
);

export function ManualOrders({
  orders: { page, offset, setOffset, failed, loading },
  opened,
  onRetry,
}: {
  orders: ReturnType<typeof useManualOrders>;
  /** What is looked for may be here: shown without having to open it. */
  opened: boolean;
  onRetry: () => void;
}) {
  const theme = useBusinessTheme();
  const { isWideWeb } = useResponsive();
  const [chosen, setChosen] = useState<boolean | null>(null);
  // Another search starts again from what it needs.
  useEffect(() => setChosen(null), [opened]);
  if (failed)
    return (
      <View style={{ marginBottom: 14 }}>
        <Button title="Reintentar cargar pedidos manuales" variant="secondary" onPress={onRetry} />
      </View>
    );
  if (!page)
    return loading ? (
      <Text style={{ color: theme.muted, marginBottom: 14 }}>Cargando pedidos manuales…</Text>
    ) : null;
  if (!page.count) return null;
  const expanded = chosen ?? opened;
  const [last] = page.manual_sales;
  return (
    <View style={{ marginBottom: 14 }}>
      <Section
        title={`Pedidos manuales · ${page.count}`}
        // In a wide browser they take one line, or the online ones would be out of sight (AG-304).
        disclosure={
          isWideWeb
            ? {
                detail: expanded || !last ? "Ventas en tienda o por WhatsApp" : saleLine(last),
                expanded,
                onToggle: () => setChosen(!expanded),
              }
            : undefined
        }
      >
        {page.manual_sales.map((sale) => (
          <Row
            key={sale.id}
            title={sale.lines.map(lineTitle).join(" · ")}
            detail={saleLine(sale)}
            trailing={money(sale.total)}
            action={() => router.push({ pathname: "/manual-sale", params: { id: sale.id } })}
          />
        ))}
        <ManagementPager
          count={page.count}
          limit={limit}
          offset={offset}
          loading={loading}
          onChange={setOffset}
        />
      </Section>
    </View>
  );
}

const saleLine = (sale: ManualSaleRow) =>
  [
    sale.customer,
    sale.seller,
    shortDate(sale.created_at),
    PAYMENT_LABEL[sale.payment_method],
    SALE_STATUS_LABEL[sale.status],
  ]
    .filter(Boolean)
    .join(" · ");
