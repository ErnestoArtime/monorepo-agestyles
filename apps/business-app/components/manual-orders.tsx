import { Button } from "@agestyles/ui-native";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { useBusiness } from "../context/business-context";
import { useSalesQueue } from "../context/sales-queue";
import { useBusinessTheme } from "../hooks/use-business-theme";
import {
  COMMISSIONS,
  money,
  SALE_STATUS_LABEL,
  PAYMENT_LABEL,
  lineTitle,
  MANUAL_SALES,
  type ManualSaleRow,
} from "../lib/commissions";
import { readCopy } from "../lib/offline-store";
import { ManagementPager } from "./management-list";
import { Row, Section } from "./operation-list";

const limit = 5;

export function ManualOrders({
  refreshing,
  onRetry,
}: {
  refreshing: boolean;
  onRetry: () => void;
}) {
  const { request, offline } = useBusiness();
  const { owner, sent } = useSalesQueue();
  const theme = useBusinessTheme();
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<{ manual_sales: ManualSaleRow[]; count: number }>();
  const [canSell, setCanSell] = useState(false);
  const [failed, setFailed] = useState(false);
  /** The till has what it needs to sell without connection (AG-226). */
  const [prepared, setPrepared] = useState(false);
  const [loading, setLoading] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (refreshing) return;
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
          request<{ manual_sales: ManualSaleRow[]; count: number }>(
            `${MANUAL_SALES}?limit=${limit}&offset=${offset}`,
          ).catch(refused),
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
    }, [request, offset, refreshing, owner, offline, sent]),
  );
  return (
    <View style={{ gap: 12, marginBottom: 14 }}>
      {(canSell || (failed && prepared)) && (
        <Button
          title="Nuevo pedido manual"
          icon="plus"
          onPress={() => {
            setOffset(0);
            router.push("/agent-sale");
          }}
        />
      )}
      {failed && (
        <Button title="Reintentar cargar pedidos manuales" variant="secondary" onPress={onRetry} />
      )}
      {page && page.count > 0 && (
        <Section title="Pedidos manuales">
          {page.manual_sales.map((sale) => (
            <Row
              key={sale.id}
              title={sale.lines.map(lineTitle).join(" · ")}
              detail={[
                sale.seller,
                new Date(sale.created_at).toLocaleDateString("es-ES"),
                PAYMENT_LABEL[sale.payment_method],
                SALE_STATUS_LABEL[sale.status],
              ].join(" · ")}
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
      )}
      {loading && <Text style={{ color: theme.muted }}>Cargando pedidos manuales…</Text>}
    </View>
  );
}
