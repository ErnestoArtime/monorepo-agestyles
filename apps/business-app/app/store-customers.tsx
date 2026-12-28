import { BottomSheet, Button, PillGroup, SearchField } from "@agestyles/ui-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { ManagementPager } from "../components/management-list";
import { hasPermission, OperationList, Row, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useResponsive } from "../hooks/use-responsive";
import { serverMessage } from "../lib/admin";
import {
  customerActivity,
  customerName,
  customerSpent,
  CUSTOMERS,
  type CustomerDetail,
  type StoreCustomer,
} from "../lib/customers";
import { deliverCsv } from "../lib/inventory-movements";
import { managesStore } from "../lib/sections";

type Sort = "last" | "spent";
type Page = { customers: StoreCustomer[]; count: number; limit: number };
const EMPTY = { name: "", phone: "", note: "" };

export default function StoreCustomersScreen() {
  const { seller } = useBusiness();
  // Another store is another list: nothing of the previous one stays on screen.
  return <StoreCustomers key={seller?.id} />;
}

/** «Clientes» (AG-227): the buyers of the store's own orders and the people it adds by hand. */
function StoreCustomers() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const { isWideWeb } = useResponsive();
  const { request, requestText, member } = useBusiness();
  const [page, setPage] = useState<Page | null>(null);
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("last");
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(EMPTY);
  const [draftError, setDraftError] = useState("");
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const canEdit = hasPermission(member, "orders", "edit");

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(text.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [text]);

  const latest = useRef(0);
  const load = useCallback(async () => {
    const turn = ++latest.current;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ sort, offset: String(offset), q: search });
      const next = await request<Page>(`${CUSTOMERS}?${params}`);
      if (turn === latest.current) setPage(next);
    } catch (cause) {
      if (turn === latest.current)
        setError(serverMessage(cause, "No se pudieron cargar los clientes."));
    } finally {
      if (turn === latest.current) setLoading(false);
    }
  }, [offset, request, search, sort]);
  // Also on the way back from a customer, whose note may have changed.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const open = (key: string) => router.push({ pathname: "/store-customer", params: { key } });

  async function add() {
    if (saving) return;
    setSaving(true);
    setDraftError("");
    try {
      const { customer } = await request<CustomerDetail>(CUSTOMERS, "POST", draft);
      setAdding(false);
      setDraft(EMPTY);
      open(customer.key);
    } catch (cause) {
      setDraftError(serverMessage(cause, "No se pudo guardar el cliente."));
    } finally {
      setSaving(false);
    }
  }

  async function exportCsv() {
    setExporting(true);
    setError("");
    try {
      const csv = await requestText(
        `${CUSTOMERS}/export?${new URLSearchParams({ sort, q: search })}`,
      );
      await deliverCsv(csv, `clientes-${new Date().toISOString().slice(0, 10)}.csv`);
    } catch (cause) {
      setError(serverMessage(cause, "No se pudieron exportar los clientes."));
    } finally {
      setExporting(false);
    }
  }

  const customers = page?.customers ?? [];
  const field = (
    label: string,
    key: keyof typeof EMPTY,
    props: Partial<React.ComponentProps<typeof TextInput>> = {},
  ) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={draft[key]}
        onChangeText={(value) => setDraft((current) => ({ ...current, [key]: value }))}
        accessibilityLabel={label}
        placeholderTextColor={theme.placeholderText}
        style={theme.field}
        {...props}
      />
    </View>
  );
  const addButton = <Button icon="plus" title="Añadir cliente" onPress={() => setAdding(true)} />;

  return (
    <OperationList
      title="Clientes"
      subtitle="Quién ha comprado en tu tienda. Solo tu equipo ve esta lista y sus notas."
      loading={loading}
      error={error}
      isEmpty={!customers.length}
      empty={
        search
          ? "Ningún cliente coincide con la búsqueda."
          : "Tus compradores aparecerán aquí con su primer pedido."
      }
      onRefresh={() => void load()}
      footer={canEdit ? addButton : undefined}
    >
      {canEdit && isWideWeb ? <View style={styles.wideAction}>{addButton}</View> : null}
      {page && (page.count || search) ? (
        <View style={styles.tools}>
          <SearchField
            value={text}
            onChangeText={setText}
            placeholder="Buscar por nombre o teléfono"
          />
          <PillGroup
            accessibilityLabel="Ordenar clientes"
            value={sort}
            onChange={(value) => {
              setSort(value);
              setOffset(0);
            }}
            options={[
              { value: "last", label: "Última compra" },
              { value: "spent", label: "Más gasto" },
            ]}
          />
        </View>
      ) : null}
      {customers.length ? (
        <Section first title={page!.count === 1 ? "1 cliente" : `${page!.count} clientes`}>
          {customers.map((customer) => (
            <Row
              key={customer.key}
              title={customerName(customer)}
              detail={[customer.phone, customerActivity(customer), customer.note]
                .filter(Boolean)
                .join("\n")}
              trailing={customerSpent(customer)}
              action={() => open(customer.key)}
            />
          ))}
          <ManagementPager
            count={page!.count}
            offset={offset}
            limit={page!.limit}
            loading={loading}
            onChange={setOffset}
          />
        </Section>
      ) : null}
      {customers.length && managesStore(member) ? (
        <Button
          icon="arrowDown"
          variant="secondary"
          title={exporting ? "Exportando…" : "Exportar clientes (CSV)"}
          disabled={exporting}
          onPress={() => void exportCsv()}
          style={styles.export}
        />
      ) : null}
      <BottomSheet
        visible={adding}
        editor
        onClose={() => {
          if (!saving) setAdding(false);
        }}
        title="Añadir cliente"
        footer={
          <Button
            title="Guardar cliente"
            loading={saving}
            disabled={!draft.name.trim() || !draft.phone.trim()}
            onPress={() => void add()}
            style={styles.grow}
          />
        }
      >
        <View style={styles.form}>
          {draftError ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {draftError}
            </Text>
          ) : null}
          {field("Nombre", "name", { maxLength: 80, autoCapitalize: "words" })}
          {field("Teléfono", "phone", {
            keyboardType: "phone-pad",
            placeholder: "5123 4567",
            maxLength: 24,
          })}
          {field("Nota privada (opcional)", "note", {
            maxLength: 500,
            multiline: true,
            placeholder: "Prefiere talla M",
          })}
          <Text style={styles.hint}>
            Si después compra con ese teléfono, sus pedidos saldrán en su ficha.
          </Text>
        </View>
      </BottomSheet>
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    tools: { gap: 10, marginBottom: 14 },
    wideAction: { alignItems: "flex-start", marginBottom: 14 },
    export: { marginTop: 14, alignSelf: "flex-start" },
    grow: { flex: 1 },
    form: { gap: 14 },
    field: { gap: 6 },
    label: { color: theme.text, fontSize: 15, fontWeight: "600" },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
  });
