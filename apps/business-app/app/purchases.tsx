import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { Button, ConfirmDialog, StatusBadge, PillGroup, useToast } from "@agestyles/ui-native";
import { OperationList, Section, Row } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";

const path = "/vendor/agestyles/procurement";
type Level = { inventory_item_id: string; location_id: string; label: string; location: string };
type Line = Pick<Level, "inventory_item_id" | "location_id"> & {
  ordered: number;
  unitMinor: string;
};
type Currency = "USD" | "CUP";
const states = { draft: "Borrador", confirmed: "Confirmada", cancelled: "Cancelada" };
type Order = {
  id: string;
  supplier_name: string;
  status: keyof typeof states;
  currency: Currency;
  lines: Line[];
  created_at: string;
  total_minor: string | null;
};
type Data = {
  levels: Level[];
  suppliers: {
    id: string;
    name: string;
    reference: string;
    contact: string | null;
    archived: boolean;
  }[];
  orders: Order[];
};
type Page = "orders" | "draft" | "suppliers";
function amount(lines: Line[], currency: Currency) {
  const cents = lines
    .reduce((sum, line) => sum + BigInt(line.ordered) * BigInt(line.unitMinor), BigInt(0))
    .toString()
    .padStart(3, "0");
  return (
    cents.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ".") +
    "," +
    cents.slice(-2) +
    " " +
    currency
  );
}
const matches = (a: Line | Level, b: Line | Level) =>
  a.inventory_item_id === b.inventory_item_id && a.location_id === b.location_id;
const draftId = () => "po_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2);

export default function Purchases() {
  const { seller, member } = useBusiness();
  if (!seller || !member?.is_owner || process.env.EXPO_PUBLIC_PURCHASES !== "1")
    return (
      <OperationList
        title="Compras"
        subtitle=""
        loading={false}
        error="Compras no está disponible para esta cuenta."
      >
        {null}
      </OperationList>
    );
  return <Workspace key={seller.id + ":" + member.id} />;
}

function Workspace() {
  const { request, seller } = useBusiness();
  const theme = useBusinessTheme(),
    toast = useToast();
  const [data, setData] = useState<Data>();
  const [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [page, setPage] = useState<Page>("orders");
  const [busy, setBusy] = useState(false),
    lock = useRef(false);
  const [name, setName] = useState(""),
    [reference, setReference] = useState(""),
    [contact, setContact] = useState("");
  const [supplier, setSupplier] = useState(""),
    [currency, setCurrency] = useState<Currency>("USD");
  const [search, setSearch] = useState(""),
    [level, setLevel] = useState<Level>();
  const [units, setUnits] = useState("1"),
    [cost, setCost] = useState("");
  const [lines, setLines] = useState<Line[]>([]),
    [id, setId] = useState(draftId);
  const [selected, setSelected] = useState("");
  const [decision, setDecision] = useState<{ action: "confirm" | "cancel"; order: Order }>();
  const generation = useRef(0);
  const load = useCallback(async () => {
    const n = ++generation.current;
    setLoading(true);
    setError("");
    try {
      const response = await request<Data>(path);
      if (n === generation.current) setData(response);
    } catch {
      if (n === generation.current) {
        setData(undefined);
        setError(
          "No pudimos consultar las compras. Comprueba tu conexión y el acceso a la tienda.",
        );
      }
    } finally {
      if (n === generation.current) setLoading(false);
    }
  }, [request]);
  useEffect(() => {
    void load();
  }, [load]);
  async function submit(body: Record<string, unknown>, message: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setDecision(undefined);
    try {
      const result = await request<{ id: string }>(path, "POST", body);
      if (body.action === "supplier") {
        setSupplier(result.id);
        setName("");
        setReference("");
        setContact("");
        setPage("draft");
      } else {
        if (body.action === "draft") {
          setLines([]);
          setId(draftId());
          setLevel(undefined);
          setSearch("");
        }
        setSelected(result.id);
        setPage("orders");
      }
      toast.show(message, "success");
      await load();
    } catch (e) {
      const status = (e as { status?: number })?.status;
      toast.show(
        status === 409
          ? "La referencia ya existe o la orden ha cambiado. Actualiza la lista."
          : status === 422
            ? "Revisa los datos de la operación."
            : "No pudimos guardar. Actualiza la lista antes de reintentar.",
        "error",
      );
      if (status === 403 || status === 404) await load();
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  function field(label: string, value: string, set: (v: string) => void, numeric = false) {
    return (
      <View style={{ gap: 5 }}>
        <Text style={{ color: theme.ink, fontWeight: "600" }}>{label}</Text>
        <TextInput
          accessibilityLabel={label}
          editable={!busy}
          value={value}
          onChangeText={set}
          keyboardType={numeric ? "decimal-pad" : "default"}
          style={theme.field}
        />
      </View>
    );
  }
  function add() {
    if (lines.length >= 100) {
      toast.show("Guarda estas 100 líneas y prepara otra orden para el resto.", "info");
      return;
    }
    const price = cost.trim().replace(",", ".");
    if (
      !level ||
      !/^\d{1,16}([.]\d{1,2})?$/.test(price) ||
      !/^\d+$/.test(units) ||
      Number(units) < 1 ||
      Number(units) > 1000000
    )
      return toast.show(
        "Selecciona un artículo e indica unidades enteras y costo con hasta dos decimales.",
        "error",
      );
    const [whole, fraction = ""] = price.split(".");
    const unitMinor = BigInt(whole + fraction.padEnd(2, "0")).toString();
    if (unitMinor === "0") return toast.show("El costo debe ser mayor que cero.", "error");
    if (lines.some((l) => matches(l, level)))
      return toast.show(
        "Ya añadiste ese artículo y almacén. Quita la línea para cambiarla.",
        "info",
      );
    setLines([
      ...lines,
      {
        inventory_item_id: level.inventory_item_id,
        location_id: level.location_id,
        ordered: Number(units),
        unitMinor,
      },
    ]);
    setLevel(undefined);
    setSearch("");
    setCost("");
    setUnits("1");
  }
  function details(rows: Line[], code: Currency, editable = false) {
    return rows.map((row, i) => {
      const item = data?.levels.find((l) => matches(l, row));
      return (
        <Row
          key={i}
          title={item?.label ?? "Artículo sin acceso"}
          detail={[
            item?.location ?? "",
            row.ordered + " × " + amount([{ ...row, ordered: 1 }], code),
          ].join(" · ")}
          trailing={editable ? "Quitar" : amount([row], code)}
          action={editable ? () => setLines(rows.filter((_, index) => index !== i)) : undefined}
        />
      );
    });
  }
  const choices = data?.suppliers.filter((s) => !s.archived) ?? [];
  const available =
    data?.levels.filter((l) =>
      (l.label + " " + l.location).toLowerCase().includes(search.trim().toLowerCase()),
    ) ?? [];
  const cancelling = decision?.action === "cancel";
  return (
    <OperationList
      title="Compras y proveedores"
      subtitle="Planifica el abastecimiento de tu tienda. Confirmar una compra no modifica las existencias."
      scope={seller?.name}
      loading={loading}
      error={error}
      onRefresh={busy ? undefined : () => void load()}
    >
      {data ? (
        <View style={{ gap: 16 }} pointerEvents={busy ? "none" : "auto"}>
          <PillGroup<Page>
            accessibilityLabel="Sección de compras"
            options={[
              { value: "orders", label: "Órdenes" },
              { value: "draft", label: "Nueva" },
              { value: "suppliers", label: "Proveedores" },
            ]}
            value={page}
            onChange={setPage}
          />
          {page === "suppliers" ? (
            <>
              <Section title="Nuevo proveedor">
                <View style={{ gap: 12, padding: 14 }}>
                  {field("Nombre comercial", name, setName)}
                  {field("Referencia única", reference, setReference)}
                  {field("Contacto (opcional)", contact, setContact)}
                  <Button
                    title="Guardar y preparar compra"
                    disabled={!name.trim() || !reference.trim()}
                    loading={busy}
                    onPress={() =>
                      void submit(
                        {
                          action: "supplier",
                          name,
                          reference,
                          contact: contact.trim() || undefined,
                        },
                        "Proveedor guardado.",
                      )
                    }
                  />
                </View>
              </Section>
              <Section title="Directorio">
                {data.suppliers.map((s) => (
                  <Row
                    key={s.id}
                    title={s.name}
                    detail={[s.reference, s.contact].filter(Boolean).join(" · ")}
                    trailing={s.archived ? "Archivado" : "Comprar"}
                    action={
                      s.archived
                        ? undefined
                        : () => {
                            setSupplier(s.id);
                            setPage("draft");
                          }
                    }
                  />
                ))}
              </Section>
            </>
          ) : null}
          {page === "draft" ? (
            choices.length ? (
              <>
                <Section title="Proveedor y moneda">
                  <View style={{ gap: 12, padding: 14 }}>
                    <PillGroup
                      accessibilityLabel="Proveedor"
                      options={choices.map((s) => ({
                        value: s.id,
                        label: s.name + " · " + s.reference,
                      }))}
                      value={supplier}
                      onChange={setSupplier}
                    />
                    <PillGroup<Currency>
                      accessibilityLabel="Moneda"
                      options={(["USD", "CUP"] as const).map((value) => ({
                        value,
                        label: value,
                        disabled: !!lines.length,
                      }))}
                      value={currency}
                      onChange={setCurrency}
                    />
                  </View>
                </Section>
                <Section title="Artículos">
                  <View style={{ gap: 12, padding: 14 }}>
                    {level ? (
                      <Row
                        title={level.label}
                        detail={level.location}
                        trailing="Cambiar"
                        action={() => setLevel(undefined)}
                      />
                    ) : (
                      <>
                        {field("Buscar por artículo, SKU o almacén", search, setSearch)}
                        {available.slice(0, 6).map((l) => (
                          <Row
                            key={l.inventory_item_id + ":" + l.location_id}
                            title={l.label}
                            detail={l.location}
                            action={() => setLevel(l)}
                          />
                        ))}
                        {available.length > 6 || !available.length ? (
                          <Text style={{ color: theme.muted }}>
                            {available.length
                              ? "Refina la búsqueda para ver más resultados."
                              : "No hay artículos disponibles con esos datos."}
                          </Text>
                        ) : null}
                      </>
                    )}
                    {level ? (
                      <>
                        {field("Unidades", units, setUnits, true)}
                        {field("Costo por unidad en " + currency, cost, setCost, true)}
                        <Button title="Añadir línea" variant="secondary" onPress={add} />
                      </>
                    ) : null}
                  </View>
                </Section>
                {lines.length ? (
                  <Section title={"Total · " + amount(lines, currency)}>
                    {details(lines, currency, true)}
                    <View style={{ padding: 14 }}>
                      <Button
                        title="Guardar borrador"
                        loading={busy}
                        disabled={!!level || !choices.some((s) => s.id === supplier)}
                        onPress={() =>
                          void submit(
                            { action: "draft", supplier_id: supplier, currency, lines, id },
                            "Borrador guardado.",
                          )
                        }
                      />
                    </View>
                  </Section>
                ) : null}
              </>
            ) : (
              <Button title="Crear el primer proveedor" onPress={() => setPage("suppliers")} />
            )
          ) : null}
          {page === "orders" ? (
            data.orders.length ? (
              <Section title="Últimas órdenes">
                {data.orders.map((order) => (
                  <View key={order.id}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: selected === order.id }}
                      onPress={() => setSelected(selected === order.id ? "" : order.id)}
                      style={({ pressed }) => ({
                        padding: 14,
                        gap: 8,
                        backgroundColor: pressed ? theme.quietSurface : theme.white,
                        borderBottomWidth: 1,
                        borderColor: theme.line,
                      })}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: 6,
                          justifyContent: "space-between",
                        }}
                      >
                        <Text
                          style={{
                            color: theme.ink,
                            fontSize: 16,
                            fontWeight: "600",
                            flexShrink: 1,
                          }}
                        >
                          {order.supplier_name}
                        </Text>
                        <StatusBadge
                          label={states[order.status]}
                          tone={
                            order.status === "draft"
                              ? "warning"
                              : order.status === "confirmed"
                                ? "success"
                                : "neutral"
                          }
                        />
                      </View>
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          flexWrap: "wrap",
                          gap: 4,
                        }}
                      >
                        <Text style={{ color: theme.muted, fontSize: 13 }}>
                          {new Date(order.created_at).toLocaleDateString("es-ES")} · #
                          {order.id.slice(-6)}
                        </Text>
                        <Text style={{ color: theme.ink, fontWeight: "700" }}>
                          {amount(order.lines, order.currency)}
                        </Text>
                      </View>
                    </Pressable>
                    {selected === order.id ? (
                      <View style={{ backgroundColor: theme.quietSurface, padding: 12, gap: 10 }}>
                        {details(order.lines, order.currency)}
                        {order.status === "draft" ? (
                          <Button
                            title="Confirmar orden"
                            onPress={() => setDecision({ action: "confirm", order })}
                          />
                        ) : null}
                        {order.status !== "cancelled" ? (
                          <Button
                            title="Cancelar orden"
                            variant="secondary"
                            onPress={() => setDecision({ action: "cancel", order })}
                          />
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                ))}
              </Section>
            ) : (
              <Section title="Tu primera compra">
                <Row
                  title={choices.length ? "Preparar orden" : "Añadir proveedor"}
                  detail="Guarda el costo y la cantidad por almacén."
                  action={() => setPage(choices.length ? "draft" : "suppliers")}
                />
              </Section>
            )
          ) : null}
        </View>
      ) : null}
      <ConfirmDialog
        visible={!!decision}
        tone={cancelling ? "danger" : "warning"}
        icon={cancelling ? "close" : undefined}
        title={cancelling ? "¿Cancelar la orden?" : "¿Confirmar la compra?"}
        message={
          decision
            ? decision.order.supplier_name +
              " · " +
              amount(decision.order.lines, decision.order.currency) +
              (cancelling
                ? ". Se conservará en el historial."
                : ". Se fijarán los costos sin sumar existencias.")
            : ""
        }
        primary={{
          label: cancelling ? "Cancelar orden" : "Confirmar",
          onPress: () => {
            if (decision)
              void submit(
                { action: decision.action, id: decision.order.id },
                cancelling ? "Orden cancelada." : "Compra confirmada.",
              );
          },
        }}
        secondary={{ label: "Volver", onPress: () => setDecision(undefined) }}
        onClose={() => setDecision(undefined)}
      />
    </OperationList>
  );
}
