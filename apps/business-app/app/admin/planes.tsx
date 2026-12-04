import {
  LIMIT_KEYS,
  LIMIT_LABEL,
  MODULES,
  limitLabel,
  planPriceLabel,
  type LimitKey,
  type ModuleKey,
  type Plan,
  type PlanAssignment,
  type StoreAccess,
  PERIOD_LABEL,
  type PlanPayment,
} from "@agestyles/api-client/plans";
import { AppSwitch, Button, PillGroup } from "@agestyles/ui-native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section } from "../../components/operation-list";
import { useAdmin } from "../../context/admin-context";
import { useBusinessTheme, type BusinessTheme } from "../../hooks/use-business-theme";
import { useNotice } from "../../hooks/use-notice";
import { adminError, serverMessage } from "../../lib/admin";
import { confirmAction } from "../../lib/confirm";

type StoreRow = {
  seller_id: string;
  name: string;
  handle: string | null;
  status: string;
  assignment: PlanAssignment | null;
  access: StoreAccess;
};
type PendingPayment = PlanPayment & { seller_id: string; store: string };
type Billing = { usd_instructions: string; cup_instructions: string };
type Response = {
  plans: Plan[];
  stores: StoreRow[];
  payments: PendingPayment[];
  billing: Billing;
};

/** What the plan form edits: numbers as typed, so an empty field means «sin límite». */
type PlanDraft = {
  id: string | null;
  name: string;
  description: string;
  price: string;
  modules: ModuleKey[];
  limits: Record<LimitKey, string>;
  archived: boolean;
};
type AssignDraft = {
  seller_id: string;
  plan_id: string;
  modules: ModuleKey[];
  limits: Record<LimitKey, string>;
  ends_at: string;
  note: string;
};

const asText = (value: number | null | undefined) =>
  value === null || value === undefined ? "" : String(value);

const emptyPlan = (): PlanDraft => ({
  id: null,
  name: "",
  description: "",
  price: "",
  modules: [],
  limits: { products: "", images_per_product: "", members: "" },
  archived: false,
});

/**
 * Administración → «Planes» (AG-82): the plans (modules and limits) and which plan each store
 * has. A store can get extra modules, lose some of its plan's or have its own limits. Stores
 * without a plan keep every module. The API enforces whatever is saved here.
 */
export default function PlansScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { adminRequest } = useAdmin();
  const [data, setData] = useState<Response | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();
  const [planDraft, setPlanDraft] = useState<PlanDraft | null>(null);
  const [assignDraft, setAssignDraft] = useState<AssignDraft | null>(null);
  const [filter, setFilter] = useState("");
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [billing, setBilling] = useState<Billing | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await adminRequest<Response>("/admin/agestyles/plans"));
    } catch (cause) {
      setError(adminError(cause, "No se pudieron cargar los planes."));
    } finally {
      setLoading(false);
    }
  }, [adminRequest]);

  useEffect(() => {
    void load();
  }, [load]);

  async function send(body: unknown, done: string) {
    setBusy(true);
    setError("");
    try {
      setData(await adminRequest<Response>("/admin/agestyles/plans", "POST", body));
      setNotice(done);
      return true;
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function savePlan() {
    if (!planDraft) return;
    const ok = await send(
      {
        action: "save_plan",
        plan: {
          id: planDraft.id ?? undefined,
          name: planDraft.name,
          description: planDraft.description,
          price_usd: planDraft.price,
          modules: planDraft.modules,
          limits: planDraft.limits,
          archived: planDraft.archived,
        },
      },
      "Plan guardado.",
    );
    if (ok) setPlanDraft(null);
  }

  function editAssignment(row: StoreRow) {
    const plans = data?.plans.filter((plan) => !plan.archived) ?? [];
    const planId = row.assignment?.plan_id ?? plans[0]?.id ?? "";
    setAssignDraft({
      seller_id: row.seller_id,
      plan_id: planId,
      modules: row.assignment ? row.access.modules : (plans[0]?.modules ?? []),
      limits: {
        products: asText(row.assignment?.limits.products),
        images_per_product: asText(row.assignment?.limits.images_per_product),
        members: asText(row.assignment?.limits.members),
      },
      ends_at: row.assignment?.ends_at?.slice(0, 10) ?? "",
      note: row.assignment?.note ?? "",
    });
  }

  async function saveAssignment() {
    if (!assignDraft || !data) return;
    const plan = data.plans.find((candidate) => candidate.id === assignDraft.plan_id);
    if (!plan) {
      setError("Elige un plan.");
      return;
    }
    // The switches show what the store will have; the server stores it as changes to the plan.
    const limits: Partial<Record<LimitKey, string>> = {};
    for (const key of LIMIT_KEYS)
      if (assignDraft.limits[key] !== "") limits[key] = assignDraft.limits[key];
    const ok = await send(
      {
        action: "assign",
        seller_id: assignDraft.seller_id,
        plan_id: plan.id,
        add: assignDraft.modules.filter((key) => !plan.modules.includes(key)),
        remove: plan.modules.filter((key) => !assignDraft.modules.includes(key)),
        limits,
        ends_at: assignDraft.ends_at,
        note: assignDraft.note,
      },
      "Plan de la tienda guardado.",
    );
    if (ok) setAssignDraft(null);
  }

  async function decide(payment: PendingPayment, decision: "approve" | "reject") {
    const reason = reasons[payment.id]?.trim() ?? "";
    if (decision === "reject" && reason.length < 3) {
      setError("Escribe el motivo del rechazo para que la tienda lo lea.");
      return;
    }
    const amount = `${payment.amount.toLocaleString("es-ES")} ${payment.currency.toUpperCase()}`;
    const ok = await confirmAction(
      decision === "approve"
        ? `¿Confirmas que llegó el pago de ${amount} de ${payment.store}?`
        : `¿Rechazar el pago de ${amount} de ${payment.store}?`,
      decision === "approve" ? "Sí, aprobar" : "Sí, rechazar",
    );
    if (!ok) return;
    await send(
      {
        action: "decide_payment",
        seller_id: payment.seller_id,
        payment_id: payment.id,
        decision,
        reason,
      },
      decision === "approve" ? "Pago aprobado: el plan quedó extendido." : "Pago rechazado.",
    );
  }

  async function saveBilling() {
    if (!billing) return;
    await send({ action: "save_billing", ...billing }, "Instrucciones de pago guardadas.");
  }

  async function removeAssignment(row: StoreRow) {
    const ok = await confirmAction(
      `¿Quitar el plan de ${row.name}? La tienda volverá a tener todas las funciones.`,
      "Sí, quitar",
    );
    if (!ok) return;
    if (
      await send({ action: "assign", seller_id: row.seller_id, plan_id: null }, "Plan quitado.")
    ) {
      setAssignDraft(null);
    }
  }

  const toggle = (list: ModuleKey[], key: ModuleKey, on: boolean) =>
    on ? [...new Set([...list, key])] : list.filter((item) => item !== key);

  const limitInputs = (
    values: Record<LimitKey, string>,
    onChange: (key: LimitKey, value: string) => void,
    placeholder: string,
  ) =>
    LIMIT_KEYS.map((key) => (
      <View key={key} style={styles.field}>
        <Text style={styles.label}>{LIMIT_LABEL[key]}</Text>
        <TextInput
          value={values[key]}
          onChangeText={(value) => onChange(key, value.replace(/[^0-9]/g, ""))}
          keyboardType="number-pad"
          placeholder={placeholder}
          placeholderTextColor={theme.muted}
          accessibilityLabel={LIMIT_LABEL[key]}
          style={styles.input}
        />
      </View>
    ));

  const moduleSwitches = (selected: ModuleKey[], onChange: (next: ModuleKey[]) => void) =>
    MODULES.map((module) => (
      <View key={module.key} style={styles.switchRow}>
        <View style={styles.switchText}>
          <Text style={styles.text}>{module.label}</Text>
          <Text style={styles.hint}>{module.description}</Text>
        </View>
        <AppSwitch
          value={selected.includes(module.key)}
          onValueChange={(on) => onChange(toggle(selected, module.key, on))}
          accessibilityLabel={module.label}
        />
      </View>
    ));

  const stores = (data?.stores ?? []).filter((row) =>
    row.name.toLocaleLowerCase("es").includes(filter.trim().toLocaleLowerCase("es")),
  );
  const assignable = data?.plans.filter((plan) => !plan.archived) ?? [];

  return (
    <OperationList
      title="Planes"
      subtitle="Qué incluye cada plan y qué plan tiene cada tienda."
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
          <Section title={`Pagos por revisar (${data.payments.length})`}>
            <View style={styles.list}>
              {data.payments.length === 0 ? (
                <Text style={styles.hint}>No hay pagos esperando.</Text>
              ) : (
                data.payments.map((payment) => (
                  <View key={payment.id} style={styles.card}>
                    <Text style={styles.name}>
                      {payment.store} ·{" "}
                      {`${payment.amount.toLocaleString("es-ES")} ${payment.currency.toUpperCase()}`}
                    </Text>
                    <Text style={styles.hint}>
                      {data.plans.find((plan) => plan.id === payment.plan_id)?.name ??
                        payment.plan_id}{" "}
                      · {PERIOD_LABEL[payment.period]} · ref. {payment.reference}
                      {payment.rate ? ` · tasa ${payment.rate}` : ""}
                      {payment.note ? ` · ${payment.note}` : ""}
                    </Text>
                    <TextInput
                      value={reasons[payment.id] ?? ""}
                      onChangeText={(text) => setReasons({ ...reasons, [payment.id]: text })}
                      placeholder="Motivo si lo rechazas"
                      placeholderTextColor={theme.muted}
                      accessibilityLabel={`Motivo del rechazo del pago de ${payment.store}`}
                      style={styles.input}
                    />
                    <View style={styles.actions}>
                      <Button
                        title="Aprobar"
                        disabled={busy}
                        onPress={() => void decide(payment, "approve")}
                      />
                      <Button
                        variant="danger"
                        title="Rechazar"
                        disabled={busy}
                        onPress={() => void decide(payment, "reject")}
                      />
                    </View>
                  </View>
                ))
              )}
            </View>
          </Section>

          <Section title="Cómo pagan las tiendas">
            <View style={styles.list}>
              <Text style={styles.hint}>
                Lo ven las tiendas al pagar su plan. Escribe a qué cuenta o teléfono transferir.
              </Text>
              {(["cup", "usd"] as const).map((currency) => {
                const key = currency === "cup" ? "cup_instructions" : "usd_instructions";
                const value = (billing ?? data.billing)[key];
                return (
                  <View key={currency} style={styles.field}>
                    <Text style={styles.label}>
                      {currency === "cup" ? "Pago en CUP" : "Pago en USD"}
                    </Text>
                    <TextInput
                      value={value}
                      onChangeText={(text) =>
                        setBilling({ ...(billing ?? data.billing), [key]: text })
                      }
                      multiline
                      placeholder={
                        currency === "cup"
                          ? "Transfermóvil o EnZona: tarjeta, teléfono de confirmación…"
                          : "Cómo pagar en USD"
                      }
                      placeholderTextColor={theme.muted}
                      accessibilityLabel={currency === "cup" ? "Pago en CUP" : "Pago en USD"}
                      style={[styles.input, styles.multiline]}
                    />
                  </View>
                );
              })}
              <View style={styles.actions}>
                <Button
                  variant="secondary"
                  title="Guardar instrucciones"
                  disabled={busy || !billing}
                  onPress={() => void saveBilling()}
                />
              </View>
            </View>
          </Section>

          <Section title={`Planes (${data.plans.length})`}>
            <View style={styles.list}>
              {data.plans.length === 0 ? (
                <Text style={styles.hint}>
                  Todavía no hay planes. Mientras una tienda no tenga plan, conserva todas las
                  funciones.
                </Text>
              ) : null}
              {data.plans.map((plan) =>
                planDraft?.id === plan.id ? null : (
                  <View key={plan.id} style={styles.card}>
                    <Text style={styles.name}>
                      {plan.name}
                      {plan.archived ? " · archivado" : ""}
                    </Text>
                    <Text style={styles.label}>{planPriceLabel(plan)}</Text>
                    {plan.description ? <Text style={styles.hint}>{plan.description}</Text> : null}
                    <Text style={styles.hint}>
                      {plan.modules.length} de {MODULES.length} funciones ·{" "}
                      {LIMIT_KEYS.map(
                        (key) => `${LIMIT_LABEL[key]}: ${limitLabel(plan.limits[key])}`,
                      ).join(" · ")}
                    </Text>
                    <View style={styles.actions}>
                      <Button
                        variant="secondary"
                        title="Editar"
                        disabled={busy}
                        onPress={() =>
                          setPlanDraft({
                            id: plan.id,
                            name: plan.name,
                            description: plan.description,
                            price: asText(plan.price_usd),
                            modules: plan.modules,
                            limits: {
                              products: asText(plan.limits.products),
                              images_per_product: asText(plan.limits.images_per_product),
                              members: asText(plan.limits.members),
                            },
                            archived: plan.archived,
                          })
                        }
                      />
                    </View>
                  </View>
                ),
              )}
              {planDraft ? (
                <View style={styles.card}>
                  <Text style={styles.name}>{planDraft.id ? "Editar plan" : "Nuevo plan"}</Text>
                  <View style={styles.field}>
                    <Text style={styles.label}>Nombre</Text>
                    <TextInput
                      value={planDraft.name}
                      onChangeText={(name) => setPlanDraft({ ...planDraft, name })}
                      placeholder="p. ej. Básico"
                      placeholderTextColor={theme.muted}
                      accessibilityLabel="Nombre del plan"
                      style={styles.input}
                    />
                  </View>
                  <View style={styles.field}>
                    <Text style={styles.label}>Descripción</Text>
                    <TextInput
                      value={planDraft.description}
                      onChangeText={(description) => setPlanDraft({ ...planDraft, description })}
                      placeholder="Para quién es este plan"
                      placeholderTextColor={theme.muted}
                      accessibilityLabel="Descripción del plan"
                      style={styles.input}
                    />
                  </View>
                  <View style={styles.field}>
                    <Text style={styles.label}>Precio de referencia (USD al mes)</Text>
                    <TextInput
                      value={planDraft.price}
                      onChangeText={(price) =>
                        setPlanDraft({ ...planDraft, price: price.replace(/[^0-9.,]/g, "") })
                      }
                      keyboardType="decimal-pad"
                      placeholder="Vacío = sin precio"
                      placeholderTextColor={theme.muted}
                      accessibilityLabel="Precio de referencia en USD al mes"
                      style={styles.input}
                    />
                    <Text style={styles.hint}>
                      Solo se muestra a la tienda; el cobro se decide aparte.
                    </Text>
                  </View>
                  <Text style={styles.label}>Límites (vacío = sin límite)</Text>
                  {limitInputs(
                    planDraft.limits,
                    (key, value) =>
                      setPlanDraft({ ...planDraft, limits: { ...planDraft.limits, [key]: value } }),
                    "Sin límite",
                  )}
                  <Text style={styles.label}>Funciones incluidas</Text>
                  {moduleSwitches(planDraft.modules, (modules) =>
                    setPlanDraft({ ...planDraft, modules }),
                  )}
                  {planDraft.id ? (
                    <View style={styles.switchRow}>
                      <View style={styles.switchText}>
                        <Text style={styles.text}>Archivado</Text>
                        <Text style={styles.hint}>
                          No se puede asignar a tiendas nuevas; las que lo tienen lo conservan.
                        </Text>
                      </View>
                      <AppSwitch
                        value={planDraft.archived}
                        onValueChange={(archived) => setPlanDraft({ ...planDraft, archived })}
                        accessibilityLabel="Plan archivado"
                      />
                    </View>
                  ) : null}
                  <View style={styles.actions}>
                    <Button
                      title={busy ? "Guardando…" : "Guardar plan"}
                      disabled={busy || !planDraft.name.trim()}
                      onPress={() => void savePlan()}
                    />
                    <Button
                      variant="secondary"
                      title="Cancelar"
                      disabled={busy}
                      onPress={() => setPlanDraft(null)}
                    />
                  </View>
                </View>
              ) : (
                <View style={styles.actions}>
                  <Button
                    icon="plus"
                    title="Nuevo plan"
                    disabled={busy}
                    onPress={() => setPlanDraft(emptyPlan())}
                  />
                </View>
              )}
            </View>
          </Section>

          <Section title={`Tiendas (${data.stores.length})`}>
            <View style={styles.list}>
              <TextInput
                value={filter}
                onChangeText={setFilter}
                placeholder="Buscar tienda"
                placeholderTextColor={theme.muted}
                accessibilityLabel="Buscar tienda"
                style={styles.input}
              />
              {stores.map((row) => (
                <View key={row.seller_id} style={styles.card}>
                  <Text style={styles.name}>{row.name}</Text>
                  <Text style={styles.hint}>
                    {row.assignment ? row.access.plan.name : "Sin plan · todas las funciones"}
                    {row.access.added.length ? ` · más ${row.access.added.length} función(es)` : ""}
                    {row.access.removed.length
                      ? ` · sin ${row.access.removed.length} función(es)`
                      : ""}
                    {row.access.ends_at ? ` · hasta ${row.access.ends_at.slice(0, 10)}` : ""}
                  </Text>
                  {assignDraft?.seller_id === row.seller_id ? (
                    <View style={styles.form}>
                      {assignable.length === 0 ? (
                        <Text style={styles.hint}>Crea un plan antes de asignarlo.</Text>
                      ) : (
                        <>
                          <PillGroup
                            accessibilityLabel="Plan de la tienda"
                            options={assignable.map((plan) => ({
                              value: plan.id,
                              label: plan.name,
                            }))}
                            value={assignDraft.plan_id}
                            onChange={(planId) =>
                              setAssignDraft({
                                ...assignDraft,
                                plan_id: planId,
                                modules:
                                  assignable.find((plan) => plan.id === planId)?.modules ?? [],
                              })
                            }
                          />
                          <Text style={styles.label}>Funciones de esta tienda</Text>
                          <Text style={styles.hint}>
                            Parten del plan; lo que cambies aquí vale solo para esta tienda.
                          </Text>
                          {moduleSwitches(assignDraft.modules, (modules) =>
                            setAssignDraft({ ...assignDraft, modules }),
                          )}
                          <Text style={styles.label}>Límites propios (vacío = los del plan)</Text>
                          {limitInputs(
                            assignDraft.limits,
                            (key, value) =>
                              setAssignDraft({
                                ...assignDraft,
                                limits: { ...assignDraft.limits, [key]: value },
                              }),
                            "Los del plan",
                          )}
                          <View style={styles.field}>
                            <Text style={styles.label}>Vigente hasta (AAAA-MM-DD, opcional)</Text>
                            <TextInput
                              value={assignDraft.ends_at}
                              onChangeText={(ends_at) =>
                                setAssignDraft({ ...assignDraft, ends_at })
                              }
                              placeholder="2027-01-31"
                              placeholderTextColor={theme.muted}
                              accessibilityLabel="Vigente hasta"
                              style={styles.input}
                            />
                            <Text style={styles.hint}>
                              Por ahora solo se muestra a la tienda; al vencer no se quita nada.
                            </Text>
                          </View>
                          <View style={styles.field}>
                            <Text style={styles.label}>Nota interna</Text>
                            <TextInput
                              value={assignDraft.note}
                              onChangeText={(note) => setAssignDraft({ ...assignDraft, note })}
                              placeholder="p. ej. pagó 3 meses por transferencia"
                              placeholderTextColor={theme.muted}
                              accessibilityLabel="Nota interna"
                              style={styles.input}
                            />
                          </View>
                        </>
                      )}
                      <View style={styles.actions}>
                        <Button
                          title={busy ? "Guardando…" : "Guardar"}
                          disabled={busy || assignable.length === 0}
                          onPress={() => void saveAssignment()}
                        />
                        <Button
                          variant="secondary"
                          title="Cancelar"
                          disabled={busy}
                          onPress={() => setAssignDraft(null)}
                        />
                        {row.assignment ? (
                          <Button
                            variant="danger"
                            title="Quitar plan"
                            disabled={busy}
                            onPress={() => void removeAssignment(row)}
                          />
                        ) : null}
                      </View>
                    </View>
                  ) : (
                    <View style={styles.actions}>
                      <Button
                        variant="secondary"
                        title={row.assignment ? "Cambiar plan" : "Asignar plan"}
                        disabled={busy}
                        onPress={() => editAssignment(row)}
                      />
                    </View>
                  )}
                </View>
              ))}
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
    list: { padding: 14, gap: 12 },
    card: {
      gap: 8,
      padding: 14,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      backgroundColor: theme.surface,
    },
    form: { gap: 10, marginTop: 6 },
    name: { color: theme.text, fontSize: 17, fontWeight: "700" },
    label: { color: theme.text, fontSize: 15, fontWeight: "600" },
    text: { color: theme.text, fontSize: 15 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    field: { gap: 6 },
    input: {
      minHeight: 44,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      color: theme.text,
      backgroundColor: theme.surface,
      fontSize: 15,
    },
    switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    switchText: { flex: 1, gap: 2 },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    multiline: { minHeight: 72, paddingTop: 10, textAlignVertical: "top" },
  });
