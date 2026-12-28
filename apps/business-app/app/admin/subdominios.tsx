import { Button, useDialog } from "@agestyles/ui-native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section } from "../../components/operation-list";
import { useAdmin } from "../../context/admin-context";
import { useBusinessTheme, type BusinessTheme } from "../../hooks/use-business-theme";
import { useNotice } from "../../hooks/use-notice";
import { adminError, serverMessage } from "../../lib/admin";

type Request = {
  seller_id: string;
  store: string;
  requested: string;
  status: "pending" | "approved" | "rejected";
  label: string;
  reason: string | null;
  host: string | null;
  free: boolean;
  clashes_with: string[];
};
type Response = { requests: Request[]; domain: string | null };

/**
 * Administración → «Direcciones» (AG-80): the web addresses stores ask for. Each request shows
 * whether the name is still free; approving a taken name is refused by the server, rejecting
 * needs a reason the store will read.
 */
export default function SubdomainsScreen() {
  const theme = useBusinessTheme();
  const dialog = useDialog();
  const styles = createStyles(theme);
  const { adminRequest } = useAdmin();
  const [data, setData] = useState<Response | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await adminRequest<Response>("/admin/agestyles/subdomains"));
    } catch (cause) {
      setError(adminError(cause, "No se pudieron cargar las direcciones."));
    } finally {
      setLoading(false);
    }
  }, [adminRequest]);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(row: Request, decision: "approve" | "reject") {
    const reason = reasons[row.seller_id]?.trim() ?? "";
    if (decision === "reject" && reason.length < 3) {
      setError("Escribe el motivo del rechazo para que la tienda lo lea.");
      return;
    }
    const ok = await dialog.confirm(
      decision === "approve"
        ? {
            tone: "success",
            title: `¿Aprobar «${row.requested}»?`,
            message: `Será la dirección web de ${row.store}.`,
            confirmLabel: "Aprobar",
          }
        : {
            tone: "danger",
            icon: "close",
            title: `¿Rechazar «${row.requested}»?`,
            message: `${row.store} tendrá que pedir otra dirección.`,
            confirmLabel: "Rechazar",
          },
    );
    if (!ok) return;
    setBusy(row.seller_id);
    setError("");
    try {
      setData(
        await adminRequest<Response>("/admin/agestyles/subdomains", "POST", {
          seller_id: row.seller_id,
          decision,
          reason,
        }),
      );
      setNotice(decision === "approve" ? "Dirección aprobada." : "Dirección rechazada.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar la decisión."));
    } finally {
      setBusy("");
    }
  }

  return (
    <OperationList
      title="Direcciones web"
      subtitle="Nombres web que piden las tiendas."
      loading={loading && !data}
      error={error}
      onRefresh={() => void load()}
    >
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {data ? (
        <>
          {!data.domain ? (
            <Text style={styles.hint}>
              Todavía no hay un dominio configurado. Al aprobar una solicitud se reserva el nombre.
              La dirección estará disponible cuando se conecte el dominio.
            </Text>
          ) : null}
          <Section title={`Peticiones (${data.requests.length})`}>
            <View style={styles.list}>
              {data.requests.length === 0 ? (
                <Text style={styles.hint}>Ninguna tienda ha pedido una dirección todavía.</Text>
              ) : (
                data.requests.map((row) => (
                  <View key={row.seller_id} style={styles.card}>
                    <Text style={styles.name}>{row.host ?? row.requested}</Text>
                    <Text style={styles.hint}>
                      {row.store} · {row.label}
                    </Text>
                    {row.status === "pending" ? (
                      row.free ? (
                        <Text style={styles.ok}>Nombre libre.</Text>
                      ) : (
                        <Text accessibilityRole="alert" style={styles.problem}>
                          Conflicto: también lo tiene pedido o aprobado{" "}
                          {row.clashes_with.join(", ")}.
                        </Text>
                      )
                    ) : null}
                    {row.status === "rejected" && row.reason ? (
                      <Text style={styles.hint}>Motivo: {row.reason}</Text>
                    ) : null}
                    {row.status === "pending" ? (
                      <>
                        <TextInput
                          value={reasons[row.seller_id] ?? ""}
                          onChangeText={(text) => setReasons({ ...reasons, [row.seller_id]: text })}
                          placeholder="Motivo (solo si rechazas)"
                          placeholderTextColor={theme.muted}
                          accessibilityLabel={`Motivo de rechazo para ${row.store}`}
                          style={styles.input}
                        />
                        <View style={styles.actions}>
                          <Button
                            title="Aprobar"
                            disabled={busy === row.seller_id || !row.free}
                            onPress={() => void decide(row, "approve")}
                          />
                          <Button
                            title="Rechazar"
                            variant="secondary"
                            disabled={busy === row.seller_id}
                            onPress={() => void decide(row, "reject")}
                          />
                        </View>
                      </>
                    ) : null}
                  </View>
                ))
              )}
            </View>
          </Section>
        </>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: BusinessTheme) =>
  StyleSheet.create({
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    ok: { color: theme.successText, fontSize: 13, fontWeight: "600" },
    problem: { color: theme.error, fontSize: 13, lineHeight: 18 },
    list: { padding: 14, gap: 12 },
    card: {
      gap: 8,
      padding: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    name: { color: theme.text, fontSize: 17, fontWeight: "700" },
    input: theme.field,
    actions: { flexDirection: "row", gap: 10, flexWrap: "wrap" },
  });
