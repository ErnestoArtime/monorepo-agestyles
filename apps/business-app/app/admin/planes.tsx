import { AdminRegisterPayment } from "../../components/admin-register-payment";
import { AdminCalendar } from "../../components/admin-calendar";
import { validDay } from "../../lib/admin-choices";
import { havanaDay } from "@agestyles/api-client/havana";
import {
  FALLBACK_PLAN_ID,
  LIMIT_KEYS,
  LIMIT_LABEL,
  MODULES,
  PAYMENT_METHOD_LABEL,
  PERIOD_LABEL,
  TRIAL_PLAN_ID,
  limitLabel,
  planPriceLabel,
  type LimitKey,
  type ModuleKey,
  type Plan,
  type PlanAssignment,
  type PlanPayment,
  type StoreAccess,
} from "@agestyles/api-client/plans";
import {
  AppSwitch,
  Button,
  Card,
  PillGroup,
  SearchField,
  StatusBadge,
  type BadgeTone,
  useDialog,
} from "@agestyles/ui-native";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { CardGrid } from "../../components/card-grid";
import {
  ManagementPager,
  ManagementPanel,
  ResponsiveManagementList,
} from "../../components/management-list";
import { OperationList } from "../../components/operation-list";
import { useAdmin } from "../../context/admin-context";
import { useBusinessTheme, type BusinessTheme } from "../../hooks/use-business-theme";
import { useNotice } from "../../hooks/use-notice";
import { useResponsive } from "../../hooks/use-responsive";
import { adminError, serverMessage, shortDate } from "../../lib/admin";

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
  collected: PendingPayment[];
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
  name: string;
  hasPlan: boolean;
  plan_id: string;
  modules: ModuleKey[];
  limits: Record<LimitKey, string>;
  ends_at: string;
  note: string;
};

type Tab = "stores" | "payments" | "collected" | "plans" | "billing";
type StoreFilter = "all" | "none" | "trial" | "paid" | "soon" | "expired";
const STORE_FILTERS: { value: StoreFilter; label: string }[] = [
  { value: "all", label: "Todas" },
  { value: "paid", label: "Al día" },
  { value: "soon", label: "Vencen pronto" },
  { value: "expired", label: "Vencidas" },
  { value: "trial", label: "En prueba" },
  { value: "none", label: "Sin plan" },
];
const PAGE = 25;
/** Given by the system itself: they cannot be deleted. */
const SYSTEM_PLANS: string[] = [FALLBACK_PLAN_ID, TRIAL_PLAN_ID];
/** What needs attention first: ended, ending soon, on trial, paid, without plan. */
const URGENCY: Record<StoreFilter, number> = {
  expired: 0,
  soon: 1,
  trial: 2,
  paid: 3,
  none: 4,
  all: 5,
};
const DAY = 86_400_000;

const asText = (value: number | null | undefined) =>
  value === null || value === undefined ? "" : String(value);
const money = (payment: Pick<PlanPayment, "amount" | "currency">) =>
  `${payment.amount.toLocaleString("es-ES", {
    minimumFractionDigits: Number.isInteger(payment.amount) ? 0 : 2,
    maximumFractionDigits: 2,
    useGrouping: true,
  })} ${payment.currency.toUpperCase()}`;

const emptyPlan = (): PlanDraft => ({
  id: null,
  name: "",
  description: "",
  price: "",
  modules: [],
  limits: { products: "", images_per_product: "", members: "" },
  archived: false,
});

/** Where a store stands with its plan, as a filter value and a badge. */
function storeState(row: StoreRow): { filter: StoreFilter; label: string; tone: BadgeTone } {
  const { access } = row;
  if (access.unrestricted) return { filter: "none", label: "Sin plan", tone: "neutral" };
  if (access.expired) {
    return { filter: "expired", label: `Vencido · mes ${access.unpaid_month}`, tone: "error" };
  }
  const left = access.ends_at
    ? Math.ceil((new Date(access.ends_at).getTime() - Date.now()) / DAY)
    : null;
  if (access.plan.id === "prueba") {
    return {
      filter: "trial",
      label: left === null ? "En prueba" : `Prueba · ${left} días`,
      tone: "warning",
    };
  }
  if (left !== null && left <= 7) {
    return { filter: "soon", label: `Vence en ${left} días`, tone: "warning" };
  }
  return { filter: "paid", label: left === null ? "Sin fecha de fin" : "Al día", tone: "success" };
}

/** «Básico · +1 función · −2» for a store whose plan was changed by hand. */
function planSummary(row: StoreRow): string {
  if (row.access.unrestricted) return "Todo incluido";
  const parts = [row.access.plan.name];
  if (row.access.expired && row.access.expired_plan)
    parts[0] = `${row.access.expired_plan.name} → Gratis`;
  if (row.access.added.length) parts.push(`+${row.access.added.length} función(es)`);
  if (row.access.removed.length) parts.push(`−${row.access.removed.length} función(es)`);
  return parts.join(" · ");
}

/**
 * Administración → «Planes» (AG-82). Four views: the stores and their plan (a table in a wide
 * browser, cards on a phone, with filters by state, search and pages), the payments waiting for a
 * decision, the plans themselves and how stores pay. A row opens its panel (side panel on the
 * web, bottom sheet in the app) to change a store's plan, decide a payment or edit a plan. Stores
 * without a plan keep every module; the API enforces whatever is saved here.
 */
export default function PlansScreen() {
  const theme = useBusinessTheme();
  const dialog = useDialog();
  const styles = createStyles(theme);
  const { isWideWeb } = useResponsive();
  const { adminRequest } = useAdmin();
  const [data, setData] = useState<Response | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();
  const [view, setView] = useState<Tab | null>(null);
  /** The store it is registered for; "" to choose it there. */
  const [registering, setRegistering] = useState<string | null>(null);
  const { tienda } = useLocalSearchParams<{ tienda?: string }>();
  const [planDraft, setPlanDraft] = useState<PlanDraft | null>(null);
  const [assignDraft, setAssignDraft] = useState<AssignDraft | null>(null);
  const [openPayment, setOpenPayment] = useState<PendingPayment | null>(null);
  const [reason, setReason] = useState("");
  const [query, setQuery] = useState("");
  const [storeFilter, setStoreFilter] = useState<StoreFilter>("all");
  const [offset, setOffset] = useState(0);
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

  // «Plan» in the card of a store (AG-253) opens that store here.
  const linked = useRef("");
  useEffect(() => {
    if (!tienda) linked.current = "";
    const row = data?.stores.find(({ seller_id }) => seller_id === tienda);
    if (!row || linked.current === row.seller_id) return;
    linked.current = row.seller_id;
    setView("stores");
    openStore(row);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opens once per link
  }, [data, tienda]);

  // Opens on the payments when some are waiting; otherwise on the stores.
  const current: Tab = view ?? (data?.payments.length ? "payments" : "stores");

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

  function openPlan(plan: Plan) {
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
    });
  }

  function openStore(row: StoreRow) {
    // Without a plan nothing is chosen: saving a note must not put the store on Gratis (AG-301).
    const planId = row.assignment?.plan_id ?? "";
    setAssignDraft({
      seller_id: row.seller_id,
      name: row.name,
      hasPlan: !!row.assignment,
      plan_id: planId,
      modules: row.assignment
        ? (data?.plans.find((plan) => plan.id === row.assignment!.plan_id)?.modules ?? [])
            .filter((key) => !row.assignment!.remove.includes(key))
            .concat(row.assignment.add)
        : [],
      limits: {
        products: asText(row.assignment?.limits.products),
        images_per_product: asText(row.assignment?.limits.images_per_product),
        members: asText(row.assignment?.limits.members),
      },
      ends_at: row.assignment?.ends_at ? havanaDay(row.assignment.ends_at) : "",
      note: row.assignment?.note ?? "",
    });
  }

  async function saveAssignment() {
    if (!assignDraft || !data) return;
    const plan = data.plans.find((candidate) => candidate.id === assignDraft.plan_id);
    if (!plan || plan.archived) {
      setError("Elige un plan activo.");
      return;
    }
    // The switches show what the store will have; the server stores it as changes to the plan.
    const limits: Partial<Record<LimitKey, string>> = {};
    for (const key of LIMIT_KEYS)
      if (assignDraft.limits[key] !== "") limits[key] = assignDraft.limits[key];
    if (assignDraft.ends_at && !validDay(assignDraft.ends_at))
      return setError("Elige una fecha válida.");
    if (assignDraft.ends_at && assignDraft.ends_at < havanaDay()) {
      const accepted = await dialog.confirm({
        tone: "warning",
        icon: "creditCard",
        title: "Esa fecha ya pasó",
        message: `Con fin el ${shortDate(`${assignDraft.ends_at}T12:00:00`)}, el plan de ${assignDraft.name} vencerá al guardarlo y sus productos de más se ocultarán.`,
        confirmLabel: "Guardar vencido",
        cancelLabel: "Corregir la fecha",
      });
      if (!accepted) return;
    }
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
      `Plan de ${assignDraft.name} guardado.`,
    );
    if (ok) setAssignDraft(null);
  }

  async function removeAssignment() {
    if (!assignDraft) return;
    const ok = await dialog.confirm({
      tone: "danger",
      icon: "creditCard",
      title: `¿Quitar el plan de ${assignDraft.name}?`,
      message: "La tienda volverá a tener todas las funciones.",
      confirmLabel: "Quitar plan",
    });
    if (!ok) return;
    if (
      await send(
        { action: "assign", seller_id: assignDraft.seller_id, plan_id: null },
        "Plan quitado.",
      )
    ) {
      setAssignDraft(null);
    }
  }

  async function decide(decision: "approve" | "reject") {
    if (!openPayment) return;
    const why = reason.trim();
    if (decision === "reject" && why.length < 3) {
      setError("Escribe el motivo del rechazo para que la tienda lo lea.");
      return;
    }
    const ok = await dialog.confirm(
      decision === "approve"
        ? {
            tone: "success",
            icon: "creditCard",
            title: `¿Llegó el pago de ${money(openPayment)}?`,
            message: `Se aprobará el pago de ${openPayment.store}.`,
            confirmLabel: "Sí, aprobar pago",
          }
        : {
            tone: "danger",
            icon: "creditCard",
            title: `¿Rechazar el pago de ${money(openPayment)}?`,
            message: `Se rechazará el pago de ${openPayment.store}.`,
            confirmLabel: "Rechazar pago",
          },
    );
    if (!ok) return;
    const done = await send(
      {
        action: "decide_payment",
        seller_id: openPayment.seller_id,
        payment_id: openPayment.id,
        decision,
        reason: why,
      },
      decision === "approve" ? "Pago aprobado: el plan quedó extendido." : "Pago rechazado.",
    );
    if (done) {
      setOpenPayment(null);
      setReason("");
    }
  }

  async function deletePlan() {
    if (!planDraft?.id) return;
    const accepted = await dialog.confirm({
      tone: "danger",
      icon: "trash",
      title: `¿Eliminar el plan ${planDraft.name}?`,
      message:
        "Se pierden su precio, sus funciones y sus límites. Los pagos que ya se hicieron con él se conservan.",
      confirmLabel: "Eliminar plan",
    });
    if (
      accepted &&
      (await send({ action: "delete_plan", plan_id: planDraft.id }, "Plan eliminado."))
    )
      setPlanDraft(null);
  }

  async function saveBilling() {
    if (!billing) return;
    await send({ action: "save_billing", ...billing }, "Instrucciones de pago guardadas.");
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

  const filteredStores = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("es");
    return (data?.stores ?? [])
      .filter(
        (row) =>
          (storeFilter === "all" || storeState(row).filter === storeFilter) &&
          (!needle ||
            row.name.toLocaleLowerCase("es").includes(needle) ||
            (row.handle ?? "").includes(needle)),
      )
      .sort(
        (a, b) =>
          URGENCY[storeState(a).filter] - URGENCY[storeState(b).filter] ||
          (a.access.ends_at ?? "").localeCompare(b.access.ends_at ?? "") ||
          a.name.localeCompare(b.name, "es"),
      );
  }, [data, query, storeFilter]);
  const pageStores = filteredStores.slice(offset, offset + PAGE);
  const assignable = data?.plans.filter((plan) => !plan.archived) ?? [];
  const usage = (planId: string) =>
    (data?.stores ?? []).filter((row) => row.assignment?.plan_id === planId).length;

  return (
    <OperationList
      title="Planes"
      subtitle="Qué plan tiene cada tienda, sus pagos y qué incluye cada plan."
      loading={loading && !data}
      error={assignDraft || planDraft || openPayment || registering !== null ? "" : error}
      onRefresh={() => void load()}
    >
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {data ? (
        <>
          <View style={styles.toolbar}>
            <PillGroup
              accessibilityLabel="Qué ver"
              value={current}
              onChange={(next) => setView(next)}
              options={[
                { value: "stores", label: `Tiendas (${data.stores.length})` },
                { value: "payments", label: `Pagos por revisar (${data.payments.length})` },
                { value: "collected", label: `Cobrados (${data.collected?.length ?? 0})` },
                { value: "plans", label: `Planes (${data.plans.length})` },
                { value: "billing", label: "Cómo pagan" },
              ]}
            />
            {current === "payments" || current === "collected" ? (
              <View style={styles.actions}>
                <Button
                  icon="plus"
                  title="Registrar pago"
                  disabled={busy}
                  onPress={() => {
                    setError("");
                    setRegistering("");
                  }}
                />
              </View>
            ) : null}
          </View>

          {current === "collected" ? (
            <Collected payments={data.collected ?? []} plans={data.plans} />
          ) : null}

          {current === "stores" ? (
            <>
              <View style={styles.toolbar}>
                <SearchField
                  value={query}
                  onChangeText={(text) => {
                    setQuery(text);
                    setOffset(0);
                  }}
                  placeholder="Buscar tienda"
                />
                <PillGroup
                  accessibilityLabel="Estado del plan"
                  value={storeFilter}
                  onChange={(next) => {
                    setStoreFilter(next);
                    setOffset(0);
                  }}
                  options={STORE_FILTERS.map((option) => ({
                    ...option,
                    label: `${option.label} (${
                      option.value === "all"
                        ? data.stores.length
                        : data.stores.filter((row) => storeState(row).filter === option.value)
                            .length
                    })`,
                  }))}
                />
              </View>
              {filteredStores.length === 0 ? (
                <Text style={styles.hint}>Ninguna tienda coincide.</Text>
              ) : (
                <ResponsiveManagementList
                  caption="Tiendas y su plan"
                  rows={pageStores}
                  rowKey={(row) => row.seller_id}
                  actionLabel={(row) => `Cambiar el plan de ${row.name}`}
                  onOpen={openStore}
                  columns={[
                    {
                      id: "name",
                      label: "Tienda",
                      width: "28%",
                      render: (row) => (
                        <>
                          {row.name}
                          {row.handle ? (
                            <span className="ag-cell-detail">@{row.handle}</span>
                          ) : null}
                        </>
                      ),
                    },
                    {
                      id: "plan",
                      label: "Plan",
                      width: "27%",
                      render: (row) => (
                        <>
                          {planSummary(row)}
                          {row.access.plan.price_usd ? (
                            <span className="ag-cell-detail">
                              {planPriceLabel(row.access.plan)}
                            </span>
                          ) : null}
                        </>
                      ),
                    },
                    {
                      id: "state",
                      label: "Estado",
                      width: "18%",
                      render: (row) => {
                        const state = storeState(row);
                        return <StatusBadge label={state.label} tone={state.tone} />;
                      },
                    },
                    {
                      id: "ends",
                      label: "Vence",
                      width: "16%",
                      render: (row) => (row.access.ends_at ? shortDate(row.access.ends_at) : "—"),
                    },
                  ]}
                  renderCompact={() => (
                    <CardGrid>
                      {pageStores.map((row) => {
                        const state = storeState(row);
                        return (
                          <Card
                            key={row.seller_id}
                            onPress={() => openStore(row)}
                            accessibilityLabel={`${row.name}, ${planSummary(row)}, ${state.label}`}
                          >
                            <View style={styles.cardTop}>
                              <Text style={styles.cardTitle}>{row.name}</Text>
                              <StatusBadge label={state.label} tone={state.tone} />
                            </View>
                            <Text style={styles.hint}>
                              {planSummary(row)}
                              {row.access.ends_at
                                ? ` · vence ${shortDate(row.access.ends_at)}`
                                : ""}
                            </Text>
                          </Card>
                        );
                      })}
                    </CardGrid>
                  )}
                />
              )}
              <ManagementPager
                count={filteredStores.length}
                offset={offset}
                limit={PAGE}
                loading={loading}
                onChange={setOffset}
              />
            </>
          ) : null}

          {current === "payments" ? (
            data.payments.length === 0 ? (
              <Text style={styles.hint}>No hay pagos esperando.</Text>
            ) : (
              <ResponsiveManagementList
                caption="Pagos de planes por revisar"
                rows={data.payments}
                rowKey={(payment) => payment.id}
                actionLabel={(payment) => `Revisar el pago de ${payment.store}`}
                onOpen={(payment) => {
                  setReason("");
                  setOpenPayment(payment);
                }}
                columns={[
                  {
                    id: "store",
                    label: "Tienda",
                    width: "26%",
                    render: (payment) => payment.store,
                  },
                  {
                    id: "amount",
                    label: "Importe",
                    width: "16%",
                    render: (payment) => (
                      <>
                        {money(payment)}
                        {payment.rate ? (
                          <span className="ag-cell-detail">
                            tasa {payment.rate.toLocaleString("es-ES")}
                          </span>
                        ) : null}
                      </>
                    ),
                  },
                  {
                    id: "plan",
                    label: "Plan",
                    width: "20%",
                    render: (payment) =>
                      `${data.plans.find((plan) => plan.id === payment.plan_id)?.name ?? payment.plan_id} · ${PERIOD_LABEL[payment.period]}`,
                  },
                  {
                    id: "reference",
                    label: "Referencia",
                    width: "15%",
                    render: (payment) => payment.reference,
                  },
                  {
                    id: "date",
                    label: "Enviado",
                    width: "12%",
                    render: (payment) => shortDate(payment.created_at),
                  },
                ]}
                renderCompact={() => (
                  <CardGrid>
                    {data.payments.map((payment) => (
                      <Card
                        key={payment.id}
                        onPress={() => {
                          setReason("");
                          setOpenPayment(payment);
                        }}
                        accessibilityLabel={`Pago de ${payment.store}, ${money(payment)}`}
                      >
                        <View style={styles.cardTop}>
                          <Text style={styles.cardTitle}>{payment.store}</Text>
                          <Text style={styles.label}>{money(payment)}</Text>
                        </View>
                        <Text style={styles.hint}>
                          {data.plans.find((plan) => plan.id === payment.plan_id)?.name ??
                            payment.plan_id}{" "}
                          · {PERIOD_LABEL[payment.period]} · ref. {payment.reference} ·{" "}
                          {shortDate(payment.created_at)}
                        </Text>
                      </Card>
                    ))}
                  </CardGrid>
                )}
              />
            )
          ) : null}

          {current === "plans" ? (
            <>
              <View style={styles.toolbar}>
                <View style={styles.actions}>
                  <Button
                    icon="plus"
                    title="Nuevo plan"
                    disabled={busy}
                    onPress={() => setPlanDraft(emptyPlan())}
                  />
                </View>
              </View>
              {data.plans.length === 0 ? (
                <Text style={styles.hint}>
                  Todavía no hay planes. Mientras una tienda no tenga plan, conserva todas las
                  funciones.
                </Text>
              ) : (
                <ResponsiveManagementList
                  caption="Planes"
                  rows={data.plans}
                  rowKey={(plan) => plan.id}
                  actionLabel={(plan) => `Editar el plan ${plan.name}`}
                  onOpen={openPlan}
                  columns={[
                    {
                      id: "name",
                      label: "Plan",
                      width: "30%",
                      render: (plan) => (
                        <>
                          {plan.name}
                          {plan.archived ? " · archivado" : ""}
                          {plan.description ? (
                            <span className="ag-cell-detail">{plan.description}</span>
                          ) : null}
                        </>
                      ),
                    },
                    {
                      id: "price",
                      label: "Precio",
                      width: "14%",
                      render: (plan) => planPriceLabel(plan),
                    },
                    {
                      id: "modules",
                      label: "Funciones",
                      width: "12%",
                      render: (plan) => `${plan.modules.length} de ${MODULES.length}`,
                    },
                    {
                      id: "limits",
                      label: "Productos · fotos · usuarios",
                      width: "22%",
                      render: (plan) =>
                        LIMIT_KEYS.map((key) => limitLabel(plan.limits[key])).join(" · "),
                    },
                    {
                      id: "stores",
                      label: "Tiendas",
                      width: "11%",
                      render: (plan) => String(usage(plan.id)),
                    },
                  ]}
                  renderCompact={() => (
                    <CardGrid>
                      {data.plans.map((plan) => (
                        <Card
                          key={plan.id}
                          onPress={() => openPlan(plan)}
                          accessibilityLabel={`Plan ${plan.name}, ${planPriceLabel(plan)}`}
                        >
                          <View style={styles.cardTop}>
                            <Text style={styles.cardTitle}>
                              {plan.name}
                              {plan.archived ? " · archivado" : ""}
                            </Text>
                            <Text style={styles.label}>{planPriceLabel(plan)}</Text>
                          </View>
                          <Text style={styles.hint}>
                            {plan.modules.length} de {MODULES.length} funciones ·{" "}
                            {LIMIT_KEYS.map(
                              (key) => `${LIMIT_LABEL[key]}: ${limitLabel(plan.limits[key])}`,
                            ).join(" · ")}{" "}
                            · {usage(plan.id)} tiendas
                          </Text>
                        </Card>
                      ))}
                    </CardGrid>
                  )}
                />
              )}
            </>
          ) : null}

          {current === "billing" ? (
            <View style={styles.form}>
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
                  title="Guardar instrucciones"
                  disabled={busy || !billing}
                  onPress={() => void saveBilling()}
                />
              </View>
            </View>
          ) : null}

          {assignDraft ? (
            <ManagementPanel
              wide={isWideWeb}
              fullScreen
              onClose={() => setAssignDraft(null)}
              title={assignDraft.name}
            >
              <View style={styles.sheet}>
                {error ? (
                  <Text accessibilityRole="alert" style={styles.error}>
                    {error}
                  </Text>
                ) : null}
                {assignable.length === 0 ? (
                  <Text style={styles.hint}>Crea un plan antes de asignarlo.</Text>
                ) : (
                  <>
                    <Text style={styles.label}>Plan</Text>
                    <PillGroup
                      accessibilityLabel="Plan de la tienda"
                      options={assignable.map((plan) => ({ value: plan.id, label: plan.name }))}
                      value={assignDraft.plan_id}
                      onChange={(planId) =>
                        setAssignDraft({
                          ...assignDraft,
                          plan_id: planId,
                          modules: assignable.find((plan) => plan.id === planId)?.modules ?? [],
                        })
                      }
                    />
                    {!assignDraft.plan_id ? (
                      <Text style={styles.hint}>
                        Esta tienda no tiene plan. Elige uno para poder guardar los cambios.
                      </Text>
                    ) : !assignable.some((p) => p.id === assignDraft.plan_id) ? (
                      <Text style={styles.error}>
                        El plan actual está archivado. Elige un plan activo o quita la asignación.
                      </Text>
                    ) : null}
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
                      <Text style={styles.label}>Vigente hasta</Text>
                      <AdminCalendar
                        value={assignDraft.ends_at}
                        today={havanaDay()}
                        onChange={(ends_at) => setAssignDraft({ ...assignDraft, ends_at })}
                      />
                      <Text style={styles.hint}>
                        Al vencer sin pago, la tienda pasa a Gratis y sus productos de más se
                        ocultan mes a mes.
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
                    disabled={busy || !assignable.some((p) => p.id === assignDraft.plan_id)}
                    onPress={() => void saveAssignment()}
                  />
                  <Button
                    title="Registrar pago"
                    variant="secondary"
                    disabled={busy}
                    onPress={() => {
                      setError("");
                      setRegistering(assignDraft.seller_id);
                      setAssignDraft(null);
                    }}
                  />
                  {assignDraft.hasPlan ? (
                    <Button
                      variant="danger"
                      title="Quitar plan"
                      disabled={busy}
                      onPress={() => void removeAssignment()}
                    />
                  ) : null}
                </View>
              </View>
            </ManagementPanel>
          ) : null}

          {registering !== null ? (
            <AdminRegisterPayment
              plans={data.plans}
              storeId={registering}
              planId={
                data.stores.find(({ seller_id }) => seller_id === registering)?.assignment?.plan_id
              }
              busy={busy}
              error={error}
              onClose={() => setRegistering(null)}
              onSend={async (body) => {
                const done = await send(
                  { action: "register_payment", ...body },
                  "Pago registrado: el plan quedó extendido.",
                );
                if (done) {
                  setRegistering(null);
                  setView("collected");
                }
                return done;
              }}
            />
          ) : null}

          {openPayment ? (
            <ManagementPanel
              wide={isWideWeb}
              onClose={() => setOpenPayment(null)}
              title={`Pago de ${openPayment.store}`}
            >
              <View style={styles.sheet}>
                {error ? (
                  <Text accessibilityRole="alert" style={styles.error}>
                    {error}
                  </Text>
                ) : null}
                <Text style={styles.amount}>{money(openPayment)}</Text>
                <Text style={styles.text}>
                  {data.plans.find((plan) => plan.id === openPayment.plan_id)?.name ??
                    openPayment.plan_id}{" "}
                  · {PERIOD_LABEL[openPayment.period]}
                  {openPayment.rate ? ` · tasa ${openPayment.rate} CUP por USD` : ""}
                </Text>
                <Text style={styles.text}>Referencia: {openPayment.reference}</Text>
                {openPayment.note ? <Text style={styles.hint}>{openPayment.note}</Text> : null}
                <Text style={styles.hint}>Enviado el {shortDate(openPayment.created_at)}.</Text>
                <View style={styles.field}>
                  <Text style={styles.label}>Motivo si lo rechazas</Text>
                  <TextInput
                    value={reason}
                    onChangeText={setReason}
                    placeholder="p. ej. no llegó la transferencia"
                    placeholderTextColor={theme.muted}
                    accessibilityLabel="Motivo del rechazo"
                    style={styles.input}
                  />
                </View>
                <View style={styles.actions}>
                  <Button title="Aprobar" disabled={busy} onPress={() => void decide("approve")} />
                  <Button
                    variant="danger"
                    title="Rechazar"
                    disabled={busy}
                    onPress={() => void decide("reject")}
                  />
                </View>
              </View>
            </ManagementPanel>
          ) : null}

          {planDraft ? (
            <ManagementPanel
              wide={isWideWeb}
              fullScreen
              onClose={() => setPlanDraft(null)}
              title={planDraft.id ? `Plan ${planDraft.name}` : "Nuevo plan"}
            >
              <View style={styles.sheet}>
                {error ? (
                  <Text accessibilityRole="alert" style={styles.error}>
                    {error}
                  </Text>
                ) : null}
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
                  {planDraft.id && !usage(planDraft.id) && !SYSTEM_PLANS.includes(planDraft.id) ? (
                    <Button
                      title="Eliminar plan"
                      variant="danger"
                      disabled={busy}
                      onPress={() => void deletePlan()}
                    />
                  ) : null}
                </View>
              </View>
            </ManagementPanel>
          ) : null}
        </>
      ) : null}
    </OperationList>
  );
}

/** The history of what the stores paid, with what came in this month and in all (AG-253). */
function Collected({ payments, plans }: { payments: PendingPayment[]; plans: Plan[] }) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const [offset, setOffset] = useState(0);
  const month = havanaDay().slice(0, 7);
  const total = (rows: PendingPayment[]) =>
    (["usd", "cup"] as const)
      .map((currency) => ({
        currency,
        amount: rows.reduce((sum, row) => sum + (row.currency === currency ? row.amount : 0), 0),
      }))
      .filter(({ amount }) => amount > 0)
      .map(money)
      .join(" y ") || "nada";
  const inMonth = payments.filter(
    ({ decided_at }) => decided_at && havanaDay(decided_at).startsWith(month),
  );
  if (!payments.length)
    return <Text style={styles.hint}>Todavía no se ha cobrado ningún plan.</Text>;
  return (
    <>
      <Text style={styles.text}>
        Este mes: {total(inMonth)}. En total: {total(payments)}.
      </Text>
      <CardGrid>
        {payments.slice(offset, offset + PAGE).map((payment) => (
          <Card key={payment.id}>
            <View style={styles.cardTop}>
              <Text style={styles.cardTitle}>{payment.store}</Text>
              <Text style={styles.label}>{money(payment)}</Text>
            </View>
            <Text style={styles.hint}>
              {[
                plans.find(({ id }) => id === payment.plan_id)?.name ??
                  payment.plan_name ??
                  payment.plan_id,
                PERIOD_LABEL[payment.period],
                payment.method ? PAYMENT_METHOD_LABEL[payment.method] : null,
                payment.reference ? `ref. ${payment.reference}` : null,
                shortDate(payment.decided_at),
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
            {payment.note ? <Text style={styles.hint}>{payment.note}</Text> : null}
          </Card>
        ))}
      </CardGrid>
      <ManagementPager
        count={payments.length}
        offset={offset}
        limit={PAGE}
        loading={false}
        onChange={setOffset}
      />
    </>
  );
}

const createStyles = (theme: BusinessTheme) =>
  StyleSheet.create({
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
    toolbar: { gap: 12, marginBottom: 14 },
    sheet: { padding: 18, gap: 12 },
    form: { gap: 12, maxWidth: 720 },
    cardTop: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: 10,
      marginBottom: 6,
    },
    cardTitle: { color: theme.text, fontSize: 15, fontWeight: "600", flexShrink: 1, flexGrow: 1 },
    label: { color: theme.text, fontSize: 15, fontWeight: "600" },
    amount: { color: theme.text, fontSize: 22, fontWeight: "700" },
    text: { color: theme.text, fontSize: 15, lineHeight: 21 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    field: { gap: 6 },
    input: theme.field,
    switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    switchText: { flex: 1, gap: 2 },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    multiline: { minHeight: 72, paddingVertical: 10, textAlignVertical: "top" },
  });
