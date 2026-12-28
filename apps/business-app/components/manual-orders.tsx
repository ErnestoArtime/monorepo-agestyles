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
  type SalesAgent,
  type AgentSale,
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
  const [page, setPage] = useState<{ agent_sales: AgentSale[]; count: number }>();
  const [labels, setLabels] = useState<Map<string, string>>();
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
        const who = await request<{
          sales_agents: SalesAgent[];
          is_manager: boolean;
          own_agent_id: string | null;
        }>(COMMISSIONS.agents);
        if (!active) return;
        if (!who.is_manager && !who.own_agent_id) {
          setLabels(undefined);
          return;
        }
        setLabels(
          new Map(
            who.sales_agents.map((agent) => [
              agent.id,
              agent.id === who.own_agent_id ? "Yo" : agent.member_email || agent.code,
            ]),
          ),
        );
        const data = await request<{ agent_sales: AgentSale[]; count: number }>(
          COMMISSIONS.sales + "?source=manual&limit=" + limit + "&offset=" + offset,
        );
        if (active) setPage(data);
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
      {(labels || (failed && prepared)) && (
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
      {labels && page && page.count > 0 && (
        <Section title="Pedidos manuales">
          {page.agent_sales
            .filter((sale) => sale.source === "manual")
            .map((sale) => (
              <Row
                key={sale.id}
                title={sale.lines
                  .map((line) => line.quantity + " × " + (line.title || line.sku || "Artículo"))
                  .join(" · ")}
                detail={[
                  labels.get(sale.agent_id) ??
                    (sale.agent_id.startsWith("member:") ? "Venta directa" : "Gestor"),
                  new Date(sale.created_at).toLocaleDateString("es-ES"),
                  PAYMENT_LABEL[sale.payment_method],
                  SALE_STATUS_LABEL[sale.status],
                  sale.note,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                trailing={money(sale.total)}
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
