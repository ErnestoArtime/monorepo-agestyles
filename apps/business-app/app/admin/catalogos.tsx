import { Button, PillGroup, StatusBadge } from "@agestyles/ui-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { CatalogPrepare } from "../../components/catalog-prepare";
import { CatalogContents, CatalogMessages } from "../../components/catalog-request-parts";
import { OperationList, Row, Section } from "../../components/operation-list";
import { useAdmin } from "../../context/admin-context";
import { useAttempt } from "../../hooks/use-attempt";
import { useBusinessTheme, type BusinessTheme } from "../../hooks/use-business-theme";
import { useNotice } from "../../hooks/use-notice";
import { useResponsive } from "../../hooks/use-responsive";
import { adminError, serverMessage, shortDate } from "../../lib/admin";
import {
  CATALOG_STATUS,
  isOpen,
  type CatalogRequest,
  type CatalogStatus,
} from "../../lib/catalog-request";

const PATH = "/admin/agestyles/catalog-requests";

/** Administración → «Catálogos por preparar» (AG-223): the list, or one request with `?id=`. */
export default function AdminCatalogsScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return id ? <CatalogDetail key={id} id={id} /> : <CatalogList />;
}

type ListItem = {
  id: string;
  store: string;
  status: CatalogStatus;
  sent_at: string | null;
  files: number;
  links: number;
};
const amount = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function CatalogList() {
  const { adminRequest } = useAdmin();
  const styles = createStyles(useBusinessTheme());
  const [status, setStatus] = useState<"open" | "all">("open");
  const [items, setItems] = useState<ListItem[]>([]);
  const [waiting, setWaiting] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const latest = useRef(0);

  const load = useCallback(async () => {
    const ticket = ++latest.current;
    setLoading(true);
    setError("");
    try {
      const data = await adminRequest<{ waiting: number; catalog_requests: ListItem[] }>(
        `${PATH}?status=${status}`,
      );
      if (ticket !== latest.current) return;
      setItems(data.catalog_requests);
      setWaiting(data.waiting);
    } catch (cause) {
      if (ticket === latest.current)
        setError(adminError(cause, "No se pudieron cargar las solicitudes."));
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [adminRequest, status]);
  // Also when coming back from a request.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  return (
    <OperationList
      title="Catálogos por preparar"
      subtitle="Listas de productos que envían las tiendas para que las prepares."
      loading={loading}
      error={error}
      empty={status === "open" ? "No hay catálogos por preparar." : "No hay solicitudes."}
      isEmpty={!items.length}
      onRefresh={() => void load()}
    >
      <PillGroup
        accessibilityLabel="Estado"
        value={status}
        onChange={setStatus}
        options={[
          { value: "open", label: waiting ? `Abiertas (${waiting} te esperan)` : "Abiertas" },
          { value: "all", label: "Todas" },
        ]}
      />
      {items.length ? (
        <View style={styles.apart}>
          <Section first title="Solicitudes">
            {items.map((item) => (
              <Row
                key={item.id}
                icon="store"
                title={item.store}
                detail={`${CATALOG_STATUS[item.status].label} · ${shortDate(item.sent_at)}\n${amount(item.files, "archivo", "archivos")} y ${amount(item.links, "enlace", "enlaces")}`}
                action={() =>
                  router.push({
                    pathname: "/admin/catalogos",
                    params: { id: item.id, name: item.store },
                  })
                }
              />
            ))}
          </Section>
        </View>
      ) : null}
    </OperationList>
  );
}

type Detail = {
  catalog_request: CatalogRequest & { store: string };
  products_left: number | null;
  cup_per_usd: number | null;
};
const DECISIONS: CatalogStatus[] = ["preparing", "needs_info", "ready", "rejected"];

function CatalogDetail({ id }: { id: string }) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { isWideWeb } = useResponsive();
  const { adminRequest, adminFile } = useAdmin();
  const attempt = useAttempt();
  const [, setNotice] = useNotice();
  const [data, setData] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<CatalogStatus | null>(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await adminRequest<Detail>(`${PATH}/${encodeURIComponent(id)}`));
    } catch (cause) {
      setError(adminError(cause, "No se pudo cargar la solicitud."));
    } finally {
      setLoading(false);
    }
  }, [adminRequest, id]);
  useEffect(() => {
    void load();
  }, [load]);

  const request = data?.catalog_request;
  const next = status ?? request?.status;

  async function save() {
    if (!request || saving) return;
    setSaving(true);
    setError("");
    try {
      await adminRequest(
        `${PATH}/${request.id}`,
        "POST",
        attempt.mark({ status: next, message: message.trim() || null }),
      );
      attempt.done();
      setStatus(null);
      setMessage("");
      setNotice("Guardado. La tienda recibe un aviso.");
      await load();
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar."));
    } finally {
      setSaving(false);
    }
  }

  const source = (fileId: string) => adminFile(`${PATH}/${id}/files/${fileId}`);
  const needsMessage =
    next !== request?.status && (next === "needs_info" || next === "rejected") && !message.trim();
  return (
    <OperationList
      title={request ? `Catálogo de ${request.store}` : "Catálogo"}
      subtitle=""
      loading={loading}
      error={error}
      dirty={!!message.trim() || !!status}
      onRefresh={() => void load()}
    >
      {isWideWeb ? (
        <Pressable
          accessibilityRole="link"
          onPress={() => router.replace("/admin/catalogos")}
          style={styles.back}
        >
          <Text style={styles.link}>‹ Todas las solicitudes</Text>
        </Pressable>
      ) : null}
      {request ? (
        <>
          <Section first title={request.store}>
            <View style={styles.form}>
              <View style={styles.head}>
                <Text style={styles.muted}>Enviada el {shortDate(request.sent_at)}</Text>
                <StatusBadge {...CATALOG_STATUS[request.status]} />
              </View>
              {isOpen(request) ? (
                <>
                  <Text style={styles.label}>Estado</Text>
                  <PillGroup
                    accessibilityLabel="Estado de la solicitud"
                    wrap
                    value={next}
                    onChange={setStatus}
                    options={DECISIONS.map((value) => ({
                      value,
                      label: CATALOG_STATUS[value].label,
                    }))}
                  />
                  <Text style={styles.label}>Mensaje a la tienda</Text>
                  <TextInput
                    value={message}
                    onChangeText={setMessage}
                    editable={!saving}
                    maxLength={1000}
                    multiline
                    placeholder={
                      next === "needs_info"
                        ? "Qué falta para poder seguir"
                        : next === "rejected"
                          ? "Por qué no se puede preparar"
                          : "Opcional si cambias el estado"
                    }
                    placeholderTextColor={theme.muted}
                    accessibilityLabel="Mensaje a la tienda"
                    style={styles.input}
                  />
                  {next === "ready" && next !== request.status ? (
                    <Text style={styles.muted}>
                      Al marcarla como lista, la solicitud se cierra.
                    </Text>
                  ) : null}
                  <Button
                    title="Guardar y avisar a la tienda"
                    loading={saving}
                    disabled={needsMessage || (next === request.status && !message.trim())}
                    onPress={() => void save()}
                  />
                </>
              ) : null}
            </View>
          </Section>
          <CatalogMessages request={request} admin />
          <CatalogContents request={request} source={source} />
          {isOpen(request) ? (
            <CatalogPrepare
              request={request}
              source={source}
              productsLeft={data.products_left}
              rate={data.cup_per_usd}
              onCreated={() => void load()}
            />
          ) : null}
        </>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: BusinessTheme) =>
  StyleSheet.create({
    apart: { marginTop: 14 },
    back: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
    link: { color: theme.action, fontSize: 15, fontWeight: "600" },
    form: { padding: 14, gap: 10, maxWidth: 720 },
    head: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    input: { ...theme.field, paddingVertical: 10, minHeight: 84, textAlignVertical: "top" },
  });
