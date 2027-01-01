import { AppSwitch, PillGroup, StatusBadge } from "@agestyles/ui-native";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { serverMessage, shortDate } from "../lib/admin";
import { hasPermission } from "../lib/permissions";

type Row = {
  id: string;
  title: string;
  sold_out: boolean;
  sold_out_options?: string[];
  /** Its page offers «Avísame cuando vuelva» while it is sold out. */
  enabled: boolean;
  /** Also kept in Tienda's lists while it is sold out. */
  shown: boolean;
  waiting: number;
  total: number;
  recent: number;
  last_request_at: string | null;
  variants: { title: string; waiting: number }[];
};
type Filter = "sold_out" | "enabled" | "wanted";

const hasShortage = (row: Row) => row.sold_out || Boolean(row.sold_out_options?.length);
const people = (count: number) => `${count} ${count === 1 ? "persona" : "personas"}`;

/**
 * «Agotados y reposición» (AG-164, of each store since AG-184): which of the store's sold-out products
 * offer «Avísame cuando vuelva» and which also stay in the lists, and how many people want each, to decide what to
 * restock.
 */
export default function StoreRestockScreen() {
  const { seller } = useBusiness();
  return <StoreRestock key={seller?.id} />;
}

function StoreRestock() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request, member } = useBusiness();
  const mayEdit = hasPermission(member, "products", "edit");
  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState<Filter>("sold_out");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows((await request<{ products: Row[] }>("/vendor/agestyles/restock-alerts")).products);
    } catch (cause) {
      setError(serverMessage(cause, "No se pudieron cargar los productos agotados."));
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    setRows([]);
    void load();
  }, [load]);

  async function change(row: Row, enabled: boolean, shown: boolean) {
    if (saving || loading) return;
    setSaving(row.id);
    setError("");
    try {
      await request("/vendor/agestyles/restock-alerts", "POST", {
        product_id: row.id,
        enabled,
        shown,
      });
      setRows((current) =>
        current.map((item) => (item.id === row.id ? { ...item, enabled, shown } : item)),
      );
      setNotice(
        enabled
          ? shown
            ? `«${row.title}» se sigue viendo en la Tienda aunque se agote.`
            : `«${row.title}» ofrece «Avísame» en su ficha cuando se agota.`
          : `«${row.title}» ya no tiene avisos activos en tu tienda. Se mantienen las solicitudes pendientes.`,
      );
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar el cambio."));
    } finally {
      setSaving(null);
    }
  }

  const visible = useMemo(
    () =>
      rows.filter((row) =>
        filter === "sold_out"
          ? hasShortage(row)
          : filter === "enabled"
            ? row.enabled
            : row.total > 0,
      ),
    [filter, rows],
  );

  return (
    <OperationList
      title="Agotados y reposición"
      subtitle={
        mayEdit
          ? "Elige qué productos agotados ofrecen «Avísame» y mira cuánta gente los espera."
          : "Mira qué productos se han agotado y cuánta gente los espera."
      }
      loading={loading}
      error={error}
      onRefresh={() => {
        if (!saving && !loading) void load();
      }}
    >
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      <Text style={[styles.muted, styles.intro]}>
        Los productos con varias tallas o unidades ya ofrecen «Avísame cuando vuelva» en su ficha, y
        AgeStyles avisa a quien lo pida.
        {mayEdit
          ? " En las piezas únicas lo activas tú."
          : " Tu rol permite consultarlo, pero no cambiarlo."}
      </Text>
      <PillGroup<Filter>
        accessibilityLabel="Mostrar"
        value={filter}
        onChange={setFilter}
        options={[
          { value: "sold_out", label: `Agotados (${rows.filter(hasShortage).length})` },
          { value: "enabled", label: `Con aviso (${rows.filter((row) => row.enabled).length})` },
          {
            value: "wanted",
            label: `Con interesados (${rows.filter((row) => row.total > 0).length})`,
          },
        ]}
      />
      <Section icon="bell" title="Los más esperados, primero">
        {visible.length ? (
          visible.map((row) => (
            <View key={row.id} style={styles.row}>
              <View style={styles.copy}>
                <Text style={styles.title}>{row.title}</Text>
                <View style={styles.badges}>
                  <StatusBadge
                    label={
                      row.sold_out
                        ? "Agotado"
                        : hasShortage(row)
                          ? "Algunas opciones agotadas"
                          : "Disponible"
                    }
                    tone={row.sold_out ? "error" : hasShortage(row) ? "warning" : "success"}
                  />
                  {row.waiting ? (
                    <StatusBadge
                      label={`${people(row.waiting)} esperando`}
                      tone="warning"
                      icon="bell"
                    />
                  ) : null}
                </View>
                {!row.sold_out && row.sold_out_options?.length ? (
                  <Text style={styles.muted}>
                    Sin stock en tu tienda · {row.sold_out_options.join(" · ")}
                  </Text>
                ) : null}
                {row.variants.length > 1 ||
                (row.variants[0] && row.variants[0].title !== "Default") ? (
                  <Text style={styles.muted}>
                    {row.variants.map((item) => `${item.title}: ${item.waiting}`).join(" · ")}
                  </Text>
                ) : null}
                {row.total ? (
                  <Text style={styles.muted}>
                    {people(row.total)} en total · {row.recent} en los últimos 30 días · último:{" "}
                    {shortDate(row.last_request_at)}
                  </Text>
                ) : null}
                {mayEdit ? null : (
                  <Text style={styles.muted}>
                    {!row.enabled
                      ? "No ofrece «Avísame» en su ficha."
                      : row.shown
                        ? "Ofrece «Avísame» y sigue en las listas aunque se agote."
                        : "Ofrece «Avísame» en su ficha."}
                  </Text>
                )}
                {mayEdit ? (
                  <View style={styles.option}>
                    <Text style={styles.optionText}>Ofrecer «Avísame» en su ficha</Text>
                    <AppSwitch
                      value={row.enabled}
                      onValueChange={(enabled: boolean) => void change(row, enabled, false)}
                      disabled={loading || !!saving}
                      accessibilityLabel={`Ofrecer «Avísame cuando vuelva» en ${row.title}`}
                    />
                  </View>
                ) : null}
                {mayEdit && row.enabled ? (
                  <View style={styles.option}>
                    <Text style={styles.optionText}>Dejarlo en las listas aunque se agote</Text>
                    <AppSwitch
                      value={row.shown}
                      onValueChange={(shown: boolean) => void change(row, true, shown)}
                      disabled={loading || !!saving}
                      accessibilityLabel={`Dejar ${row.title} en las listas aunque se agote`}
                    />
                  </View>
                ) : null}
              </View>
            </View>
          ))
        ) : (
          <Text style={[styles.muted, styles.empty]}>
            {filter === "sold_out"
              ? "Ahora mismo no tienes productos agotados."
              : filter === "enabled"
                ? "Todavía no has activado el aviso en ningún producto."
                : "Todavía nadie ha pedido un aviso de tus productos."}
          </Text>
        )}
      </Section>
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20 },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 14,
      padding: 14,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    copy: { flex: 1, minWidth: 0, gap: 6 },
    title: { color: theme.text, fontSize: 15, fontWeight: "600" },
    badges: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 19 },
    option: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 12 },
    optionText: { flex: 1, color: theme.text, fontSize: 14, lineHeight: 20 },
    empty: { padding: 14 },
    intro: { marginBottom: 12 },
  });
