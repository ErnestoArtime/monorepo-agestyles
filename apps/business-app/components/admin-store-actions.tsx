import { whatsappHref } from "@agestyles/api-client/store-info";
import { Button } from "@agestyles/ui-native";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { useAdmin } from "../context/admin-context";
import { useBusiness } from "../context/business-context";
import { useSalesQueue } from "../context/sales-queue";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { shortDate, serverMessage } from "../lib/admin";
import type { StoreSummary } from "../lib/admin-store";
import { Row } from "./operation-list";

/**
 * What a store has and where to go from its card (AG-253): its orders, products and plan, its
 * WhatsApp, and managing it as one of its team.
 */
export function AdminStoreActions({
  store,
  summary,
  onLeave,
  onChanged,
  onError,
}: {
  store: { id: string; name: string };
  summary: StoreSummary;
  /** Closes the card before going to another page. */
  onLeave: () => Promise<void>;
  onChanged: () => void;
  onError: (message: string) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const { adminRequest } = useAdmin();
  const { seller, openManaged, leaveManaged } = useBusiness();
  const { confirmLeaving } = useSalesQueue();
  const [busy, setBusy] = useState(false);
  const go = async (href: string) => {
    await onLeave();
    router.push(href as Href);
  };

  async function manage() {
    if (seller && seller.id !== store.id && !(await confirmLeaving("store"))) return;
    setBusy(true);
    onError("");
    try {
      const { token } = await adminRequest<{ token: string }>(
        `/admin/agestyles/stores/${store.id}/manage`,
        "POST",
        {},
      );
      const opened = await openManaged(store.id, token);
      await go(opened ? "/(tabs)" : `/closing-orders?tienda=${store.id}`);
    } catch (cause) {
      onError(serverMessage(cause, "No se pudo abrir la tienda. Inténtalo de nuevo."));
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    if (seller?.id === store.id && !(await confirmLeaving("store"))) return;
    setBusy(true);
    onError("");
    try {
      await adminRequest(`/admin/agestyles/stores/${store.id}/manage`, "DELETE");
      await leaveManaged(store.id);
      onChanged();
    } catch (cause) {
      onError(serverMessage(cause, "No se pudo dejar de gestionar la tienda."));
    } finally {
      setBusy(false);
    }
  }

  const { orders, plan } = summary;
  const blocked = summary.status === "suspended";
  return (
    <View style={styles.block}>
      <View style={styles.rows}>
        <Row
          icon="list"
          title="Pedidos"
          detail={
            orders.open
              ? `${orders.open} sin terminar de ${orders.total}`
              : orders.total
                ? `${orders.total}, todos terminados`
                : "Todavía ninguno"
          }
          action={() => void go(`/admin/pedidos?tienda=${store.id}`)}
        />
        <Row
          icon="package"
          title="Productos"
          detail={summary.products ? `${summary.products} con precio` : "Todavía ninguno"}
          action={() => void go(`/admin/productos?tienda=${store.id}`)}
        />
        <Row
          icon="badge"
          title="Plan"
          detail={
            !plan
              ? "Sin plan: tiene todas las funciones"
              : [
                  plan.name,
                  plan.expired
                    ? "vencido"
                    : plan.ends_at
                      ? `vence el ${shortDate(plan.ends_at)}`
                      : null,
                ]
                  .filter(Boolean)
                  .join(" · ")
          }
          action={() => void go(`/admin/planes?tienda=${store.id}`)}
        />
      </View>
      {summary.whatsapp ? (
        <Button
          title={`WhatsApp ${summary.whatsapp}`}
          icon="phone"
          variant="secondary"
          onPress={() => void Linking.openURL(whatsappHref(summary.whatsapp!))}
        />
      ) : null}
      {summary.status === "terminated" ? null : (
        <>
          <Button
            title={
              blocked
                ? "Terminar sus pedidos"
                : summary.mine?.runs
                  ? "Abrir en Negocio"
                  : "Gestionar esta tienda"
            }
            icon="store"
            loading={busy}
            onPress={() => void manage()}
          />
          <Text style={styles.muted}>
            {blocked
              ? "Suspendida, solo se pueden terminar los pedidos que ya tenía. Para lo demás, reactívala."
              : summary.mine?.is_owner
                ? "Eres propietario de esta tienda."
                : summary.mine?.runs
                  ? "Estás en su equipo como Administración."
                  : "Entras en su equipo como Administración y podrás hacerlo todo en ella. Su equipo te verá en la lista."}
          </Text>
          {summary.mine && !summary.mine.is_owner ? (
            <Button
              title="Dejar de gestionarla"
              variant="secondary"
              disabled={busy}
              onPress={() => void stop()}
            />
          ) : null}
        </>
      )}
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    block: { gap: 10 },
    rows: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      borderRadius: 12,
      overflow: "hidden",
    },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
  });
