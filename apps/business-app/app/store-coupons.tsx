import { DEFAULT_PERCENT, couponLabel, type CouponKind } from "@agestyles/api-client/coupons";
import { havanaDay } from "@agestyles/api-client/havana";
import { Button, PillGroup, useDialog } from "@agestyles/ui-native";
import { Stack } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { AdminCalendar } from "../components/admin-calendar";
import { CouponScope, type CouponLimits } from "../components/coupon-scope";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { serverMessage, shortDate } from "../lib/admin";

type Coupon = {
  code: string;
  kind: CouponKind;
  value: number;
  min_subtotal: number | null;
  starts_at: string | null;
  ends_at: string | null;
  max_uses: number | null;
  per_buyer: number;
  active: boolean;
  archived?: boolean;
  product_ids?: string[];
  category_ids?: string[];
  used: number;
};
type Response = { coupons: Coupon[]; can_edit: boolean };

const EMPTY = {
  code: "",
  kind: "percent" as CouponKind,
  value: String(DEFAULT_PERCENT),
  min_subtotal: "",
  ends_at: "",
  max_uses: "",
  per_buyer: "1",
};

const NO_LIMITS: CouponLimits = { kind: "all", product_ids: [], category_ids: [] };
/** The day a coupon ends, as the store chose it: in La Habana. */
const day = (iso: string | null) => (iso ? havanaDay(new Date(iso)) : null);
const finished = (coupon: Coupon) =>
  coupon.ends_at && new Date(coupon.ends_at) < new Date()
    ? " · vencido"
    : coupon.max_uses !== null && coupon.used >= coupon.max_uses
      ? " · agotado"
      : "";

const amount = (value: number | null) => (value === null ? "" : String(value).replace(".", ","));
const DURATIONS = [7, 15, 30];
const inDays = (days: number) => havanaDay(new Date(Date.now() + days * 86_400_000));
/** «· 2 categorías», or nothing when it is for everything. */
function scopeText({ product_ids, category_ids }: Coupon) {
  const count = product_ids?.length ?? category_ids?.length;
  if (!count) return "";
  const [one, many] = product_ids ? ["producto", "productos"] : ["categoría", "categorías"];
  return ` · solo ${count} ${count === 1 ? one : many}`;
}

/**
 * «Cupones» (AG-80): discount codes of this store. A coupon only discounts this store's own
 * products; the buyer types the code in the cart. The rules are checked on the server.
 */
export default function StoreCouponsScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const [data, setData] = useState<Response | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState(EMPTY);
  const [limits, setLimits] = useState(NO_LIMITS);
  /** The coupon being corrected; null while a new one is written. */
  const [editing, setEditing] = useState<Coupon | null>(null);
  const [start, setStart] = useState(JSON.stringify([EMPTY, NO_LIMITS]));
  const [showArchived, setShowArchived] = useState(false);
  const dialog = useDialog();
  const [notice, setNotice] = useNotice();

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await request<Response>("/vendor/agestyles/coupons"));
    } catch (cause) {
      setError(serverMessage(cause, "No se pudieron cargar los cupones."));
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Fills the form with a coupon to correct, or empties it for a new one. */
  function open(coupon: Coupon | null) {
    const next = coupon
      ? {
          code: coupon.code,
          kind: coupon.kind,
          value: amount(coupon.value),
          min_subtotal: amount(coupon.min_subtotal),
          ends_at: day(coupon.ends_at) ?? "",
          max_uses: amount(coupon.max_uses),
          per_buyer: String(coupon.per_buyer),
        }
      : EMPTY;
    const scope: CouponLimits = {
      kind: coupon?.product_ids ? "products" : coupon?.category_ids ? "categories" : "all",
      product_ids: coupon?.product_ids ?? [],
      category_ids: coupon?.category_ids ?? [],
    };
    setEditing(coupon);
    setDraft(next);
    setLimits(scope);
    setStart(JSON.stringify([next, scope]));
    setError("");
  }

  async function send(body: object, done: string, failed: string) {
    setSaving(true);
    setError("");
    try {
      setData(await request<Response>("/vendor/agestyles/coupons", "POST", body));
      setNotice(done);
      return true;
    } catch (cause) {
      setError(serverMessage(cause, failed));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function save() {
    if (draft.ends_at && draft.ends_at < havanaDay(new Date())) {
      setError("La fecha de fin ya pasó. Elige otra o quítala.");
      return;
    }
    const { product_ids, category_ids } = limits;
    if (limits.kind !== "all" && !product_ids.length && !category_ids.length) {
      setError(
        limits.kind === "products"
          ? "Elige al menos un producto para el cupón."
          : "Elige al menos una categoría para el cupón.",
      );
      return;
    }
    const saved = editing
      ? await send(
          { action: "edit", ...draft, code: editing.code, product_ids, category_ids },
          "Cupón guardado.",
          "No se pudo guardar el cupón.",
        )
      : await send(
          { ...draft, product_ids, category_ids },
          "Cupón creado.",
          "No se pudo crear el cupón.",
        );
    if (saved) open(null);
  }

  const toggle = (coupon: Coupon) =>
    send(
      { code: coupon.code, active: !coupon.active },
      coupon.active ? "Cupón en pausa." : "Cupón activo.",
      "No se pudo cambiar el cupón.",
    );

  async function remove(coupon: Coupon) {
    const accepted = await dialog.confirm(
      coupon.used
        ? {
            tone: "warning",
            title: `¿Archivar ${coupon.code}?`,
            message:
              "Dejará de descontar y saldrá de tu lista. Los pedidos que lo usaron no cambian.",
            confirmLabel: "Archivar",
          }
        : {
            tone: "danger",
            title: `¿Eliminar ${coupon.code}?`,
            message: "Nadie lo ha usado. Quien tenga el código ya no podrá usarlo.",
            confirmLabel: "Eliminar",
          },
    );
    if (!accepted) return;
    const done = await send(
      { action: coupon.used ? "archive" : "delete", code: coupon.code },
      coupon.used ? "Cupón archivado." : "Cupón eliminado.",
      "No se pudo quitar el cupón.",
    );
    if (done && editing?.code === coupon.code) open(null);
  }

  const field = (
    label: string,
    key: keyof typeof EMPTY,
    options: { placeholder?: string; keyboard?: "default" | "decimal-pad" | "number-pad" } = {},
  ) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={draft[key]}
        onChangeText={(text) => setDraft({ ...draft, [key]: text })}
        keyboardType={options.keyboard ?? "default"}
        autoCapitalize={key === "code" ? "characters" : "none"}
        placeholder={options.placeholder}
        placeholderTextColor={theme.muted}
        accessibilityLabel={label}
        style={styles.input}
      />
    </View>
  );

  const archived = data?.coupons.filter((coupon) => coupon.archived) ?? [];
  const current = data?.coupons.filter((coupon) => !coupon.archived) ?? [];
  const action = (label: string, coupon: Coupon, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} ${coupon.code}`}
      disabled={saving}
      onPress={onPress}
      style={styles.toggle}
    >
      <Text style={styles.toggleText}>{label}</Text>
    </Pressable>
  );

  return (
    <OperationList
      title="Cupones"
      subtitle="Códigos de descuento para los productos de tu tienda."
      loading={loading && !data}
      error={error}
      onRefresh={() => void load()}
      dirty={JSON.stringify([draft, limits]) !== start}
    >
      <Stack.Screen options={{ title: "Cupones" }} />
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {data ? (
        <>
          {editing ? null : (
            <Section icon="tag" title="Tus cupones">
              <View style={styles.form}>
                {current.length === 0 ? (
                  <Text style={styles.hint}>
                    Aún no tienes cupones. Crea uno abajo y compártelo con tus clientes.
                  </Text>
                ) : (
                  [...current, ...(showArchived ? archived : [])].map((coupon) => (
                    <View key={coupon.code} style={styles.coupon}>
                      <View style={styles.couponText}>
                        <Text style={styles.label}>
                          {coupon.code}
                          {coupon.archived
                            ? " · archivado"
                            : coupon.active
                              ? finished(coupon)
                              : " · en pausa"}
                        </Text>
                        <Text style={styles.hint}>
                          {couponLabel(coupon)}
                          {coupon.min_subtotal !== null
                            ? ` · desde ${amount(coupon.min_subtotal)} USD`
                            : ""}
                          {day(coupon.ends_at)
                            ? ` · hasta el ${shortDate(`${day(coupon.ends_at)}T12:00:00`)}`
                            : ""}
                          {scopeText(coupon)}
                        </Text>
                        <Text style={styles.hint}>
                          {coupon.used} {coupon.used === 1 ? "uso" : "usos"}
                          {coupon.max_uses !== null ? ` de ${coupon.max_uses}` : ""} ·{" "}
                          {coupon.per_buyer === 1
                            ? "1 uso por comprador"
                            : `${coupon.per_buyer} usos por comprador`}
                        </Text>
                      </View>
                      {data.can_edit ? (
                        <View style={styles.actionRow}>
                          {coupon.archived ? (
                            action(
                              "Recuperar",
                              coupon,
                              () =>
                                void send(
                                  { action: "unarchive", code: coupon.code },
                                  "Cupón recuperado, en pausa.",
                                  "No se pudo recuperar el cupón.",
                                ),
                            )
                          ) : (
                            <>
                              {action("Editar", coupon, () => open(coupon))}
                              {action(
                                coupon.active ? "Pausar" : "Reanudar",
                                coupon,
                                () => void toggle(coupon),
                              )}
                              {action(
                                coupon.used ? "Archivar" : "Eliminar",
                                coupon,
                                () => void remove(coupon),
                              )}
                            </>
                          )}
                        </View>
                      ) : null}
                    </View>
                  ))
                )}
                {archived.length ? (
                  <Pressable
                    accessibilityRole="button"
                    aria-expanded={showArchived}
                    onPress={() => setShowArchived(!showArchived)}
                    style={styles.toggle}
                  >
                    <Text style={styles.toggleText}>
                      {showArchived
                        ? "Ocultar los archivados"
                        : `Ver archivados · ${archived.length}`}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </Section>
          )}

          {data.can_edit ? (
            <Section
              icon={editing ? "edit" : "plus"}
              title={editing ? `Editar ${editing.code}` : "Crear un cupón"}
            >
              <View style={styles.form}>
                {editing ? (
                  <Text style={styles.hint}>
                    Los pedidos ya hechos conservan el descuento que tuvieron.
                  </Text>
                ) : (
                  field("Código", "code", { placeholder: "p. ej. BIENVENIDA5" })
                )}
                {editing ? null : (
                  <View style={styles.kinds}>
                    {(["percent", "fixed"] as const).map((kind) => (
                      <Pressable
                        key={kind}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: draft.kind === kind }}
                        onPress={() =>
                          setDraft({
                            ...draft,
                            kind,
                            value: kind === "percent" ? String(DEFAULT_PERCENT) : "",
                          })
                        }
                        style={[styles.kind, draft.kind === kind && styles.kindSelected]}
                      >
                        <Text style={styles.label}>
                          {kind === "percent" ? "Porcentaje (%)" : "Monto (USD)"}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                )}
                {field(draft.kind === "percent" ? "Descuento (%)" : "Descuento (USD)", "value", {
                  keyboard: "decimal-pad",
                })}
                {field("Compra mínima en tu tienda (USD, opcional)", "min_subtotal", {
                  keyboard: "decimal-pad",
                })}
                <CouponScope
                  key={editing?.code ?? "new"}
                  value={limits}
                  onChange={setLimits}
                  disabled={saving}
                />
                <View style={styles.field}>
                  <Text style={styles.label}>Válido hasta</Text>
                  <PillGroup
                    accessibilityLabel="Cuánto dura el cupón"
                    wrap
                    value={draft.ends_at}
                    onChange={(ends_at) => setDraft({ ...draft, ends_at })}
                    options={[
                      { value: "", label: "Sin fecha" },
                      ...DURATIONS.map((days) => ({ value: inDays(days), label: `${days} días` })),
                    ]}
                  />
                  <AdminCalendar
                    key={editing?.code ?? "new"}
                    value={draft.ends_at}
                    today={havanaDay(new Date())}
                    onChange={(ends_at) => setDraft({ ...draft, ends_at })}
                  />
                </View>
                {field("Máximo de usos en total (opcional)", "max_uses", {
                  keyboard: "number-pad",
                })}
                {field("Usos por comprador", "per_buyer", { keyboard: "number-pad" })}
                <Text style={styles.hint}>
                  El cupón solo descuenta tus productos, nunca los de otras tiendas ni el envío. Por
                  defecto cada comprador lo usa una vez.
                </Text>
                <View style={styles.actions}>
                  <Button
                    title={editing ? "Guardar cupón" : "Crear cupón"}
                    loading={saving}
                    disabled={saving || !draft.code.trim()}
                    onPress={() => void save()}
                  />
                  {editing ? (
                    <Button
                      title="Cancelar"
                      variant="secondary"
                      disabled={saving}
                      onPress={() => open(null)}
                    />
                  ) : null}
                </View>
              </View>
            </Section>
          ) : (
            <Text style={styles.hint}>
              Solo el propietario o quien gestiona la tienda puede crear cupones.
            </Text>
          )}
        </>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    form: { padding: 14, gap: 12 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    label: { color: theme.text, fontSize: 15, fontWeight: "600" },
    field: { gap: 6 },
    input: theme.field,
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    actionRow: { flexDirection: "row", flexWrap: "wrap" },
    coupon: {
      gap: 6,
      padding: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    couponText: { gap: 2 },
    toggle: { minHeight: 44, justifyContent: "center", paddingRight: 18 },
    toggleText: { color: theme.action, fontWeight: "600", fontSize: 14 },
    kinds: { flexDirection: "row", gap: 8 },
    kind: {
      flex: 1,
      padding: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: "center",
    },
    kindSelected: { borderColor: theme.action, borderWidth: 2 },
  });
