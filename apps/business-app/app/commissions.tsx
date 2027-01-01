import { useFocusEffect, useRouter } from "expo-router";
import { useNotice } from "../hooks/use-notice";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Platform, Pressable, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import {
  Button,
  ConfirmDialog,
  PillGroup,
  StatusBadge,
  type BadgeTone,
  useDialog,
} from "@agestyles/ui-native";
import { fetchAll } from "../lib/pages";
import { periodDays } from "../lib/periods";
import { AgentPayments } from "../components/agent-payments";
import { deliverCsv } from "../lib/inventory-movements";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import {
  agentLink,
  COMMISSIONS,
  commissionError,
  money,
  PAYMENT_LABEL,
  reverseSalePath,
  ruleLabel,
  SALE_STATUS_LABEL,
  shortDate,
  WITHDRAWAL_LABEL,
  type AgentSale,
  type Balance,
  type CommissionRule,
  type SalesAgent,
  type Withdrawal,
} from "../lib/commissions";

type Member = { id: string; member?: { id?: string; email?: string } };
type Product = { id: string; title?: string };

/** One thing at a time: nine blocks in a column hid the agents and the rules (AG-304). */
type Tab = "mine" | "payments" | "agents" | "rules" | "sales" | "report";
const MANAGER_TABS: { value: Tab; label: string }[] = [
  { value: "payments", label: "Pagos" },
  { value: "agents", label: "Gestores" },
  { value: "rules", label: "Reglas" },
  { value: "sales", label: "Ventas" },
  { value: "report", label: "Informe" },
];

type ReportPeriod = "7" | "30" | "90";
const REPORT_PERIODS: { value: ReportPeriod; label: string }[] = [
  { value: "7", label: "7 días" },
  { value: "30", label: "30 días" },
  { value: "90", label: "90 días" },
];
const COMMISSIONS_REPORT = "/vendor/agestyles/commissions/report";
const COMMISSIONS_EXPORT = "/vendor/agestyles/agent-sales/export";

type SalesReport = {
  totals: { count: number; total: number; commission: number };
  days: { date: string; count: number; total: number }[];
  agents: { agent_id: string; count: number; total: number; commission: number }[];
  products: { product_id: string; title: string | null; units: number; total: number }[];
};

function shortDay(date: string) {
  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

export default function CommissionsScreen() {
  const { seller } = useBusiness();
  return <StoreCommissions key={seller?.id} />;
}

function StoreCommissions() {
  const theme = useBusinessTheme();
  const dialog = useDialog();
  const styles = createStyles(theme);
  const router = useRouter();
  const { request, requestText, seller } = useBusiness();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();
  const [busy, setBusy] = useState("");
  const [isManager, setIsManager] = useState(false);
  const [tab, setTab] = useState<Tab>("payments");
  const [ownAgentId, setOwnAgentId] = useState<string | null>(null);
  const [agents, setAgents] = useState<SalesAgent[]>([]);
  const [rules, setRules] = useState<CommissionRule[]>([]);
  const [revision, setRevision] = useState(0);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [productsComplete, setProductsComplete] = useState(true);
  const [products, setProducts] = useState<Product[]>([]);
  // Forms
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [newMemberId, setNewMemberId] = useState("");
  const [newCode, setNewCode] = useState("");
  const [generalPercent, setGeneralPercent] = useState("");
  const [productQuery, setProductQuery] = useState("");
  const [ruleProductId, setRuleProductId] = useState("");
  const [ruleKind, setRuleKind] = useState<"percent" | "fixed">("fixed");
  const [ruleValue, setRuleValue] = useState("");
  const [ruleThreshold, setRuleThreshold] = useState("");
  // Manager report (AG-06 phase 3)
  const [period, setPeriod] = useState<ReportPeriod>("30");
  const [reportData, setReportData] = useState<{
    report: SalesReport;
    truncated: boolean;
    query: string;
  } | null>(null);
  const [reportFailed, setReportFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const salesReport = reportData?.report;
  const [exporting, setExporting] = useState(false);
  // Reversal of a sale by the manager (AG-06 phase 4)
  const [reversal, setReversal] = useState<AgentSale | null>(null);

  const productTitle = useMemo(
    () => new Map(products.map((product) => [product.id, product.title ?? "Producto"])),
    [products],
  );
  const agentEmail = useMemo(
    () => new Map(agents.map((agent) => [agent.id, agent.member_email ?? agent.code])),
    [agents],
  );

  const load = useCallback(async () => {
    if (!seller) return;
    setLoading(true);
    setError("");
    try {
      const who = await request<{
        sales_agents: SalesAgent[];
        is_manager: boolean;
        own_agent_id: string | null;
      }>(COMMISSIONS.agents);
      setIsManager(who.is_manager);
      setOwnAgentId(who.own_agent_id);
      setAgents(who.sales_agents);
      if (!who.is_manager && !who.own_agent_id) {
        setError("Esta sección es para gestores de venta y para el propietario de la tienda.");
        return;
      }
      const [ruleData, productData] = await Promise.all([
        request<{ commission_rules: CommissionRule[] }>(COMMISSIONS.rules),
        fetchAll<Product>(request, "/vendor/products?fields=id,title", "products").catch(
          (error) => {
            if (!who.is_manager && error?.status === 403) return { rows: [], complete: false };
            throw error;
          },
        ),
      ]);
      setRules(ruleData.commission_rules);
      setRevision((value) => value + 1);
      setProducts(productData.rows);
      setProductsComplete(productData.complete);
      setBalance(
        who.own_agent_id
          ? await request<Balance>(
              `${COMMISSIONS.balance}?agent_id=${encodeURIComponent(who.own_agent_id)}`,
            )
          : null,
      );
      if (who.is_manager) {
        const memberData = await request<{ seller_members: Member[] }>(
          `/vendor/sellers/${seller.id}/members?limit=50&fields=id,member.id,member.email`,
        );
        setMembers(memberData.seller_members ?? []);
        const general = ruleData.commission_rules.find((rule) => !rule.product_id);
        setGeneralPercent(general ? String(Number(general.value)) : "");
      }
    } catch (cause) {
      setError(commissionError(cause, "No se pudieron cargar las comisiones."));
    } finally {
      setLoading(false);
    }
  }, [request, seller]);

  // Also on the way back from a sale, which may have been annulled there.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function run(key: string, action: () => Promise<unknown>, done: string, fallback: string) {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(done);
      await load();
      return true;
    } catch (cause) {
      setError(commissionError(cause, fallback));
      return false;
    } finally {
      setBusy("");
    }
  }

  const ownAgent = agents.find((agent) => agent.id === ownAgentId) ?? null;

  async function shareAgentLink(code: string) {
    const link = agentLink(code);
    const message = `Compra en AgeStyles con mi código de gestor ${code}: ${link}`;
    try {
      if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(link);
        setNotice("Enlace copiado. Compártelo con tus clientes.");
        return;
      }
      await Share.share({ title: "Mi enlace de gestor", message });
    } catch {
      setError("No se pudo compartir el enlace. Tu código es " + code + ".");
    }
  }

  async function confirmReversal() {
    const sale = reversal;
    setReversal(null);
    if (!sale) return;
    await run(
      `reverse-${sale.id}`,
      () => request(reverseSalePath(sale.id), "POST", {}),
      "Venta anulada. Su comisión se ha descontado del saldo del gestor.",
      "No se pudo anular la venta.",
    );
  }
  async function resolveWithdrawal(item: Withdrawal, status: "paid" | "rejected") {
    const paid = status === "paid";
    const person = agentEmail.get(item.agent_id) ?? "Gestor";
    const ok = await dialog.confirm({
      title: paid ? "¿Confirmas la entrega en efectivo?" : "¿Rechazar este retiro?",
      message: `${person} · ${money(item.amount)}. ${paid ? "Confirma solo si ya entregaste el dinero. Se descontará del saldo." : "El importe volverá a estar disponible."}`,
      confirmLabel: paid ? "Confirmar entrega" : "Rechazar retiro",
      ...(!paid ? { tone: "danger" as const } : {}),
    });
    if (ok)
      await run(
        item.id,
        () => request(`${COMMISSIONS.withdrawals}/${item.id}`, "POST", { status }),
        paid ? "Entrega en efectivo confirmada." : "Retiro rechazado.",
        paid ? "No se pudo confirmar la entrega." : "No se pudo rechazar el retiro.",
      );
  }
  const productRules = rules.filter((rule) => rule.product_id);
  const memberOptions = members.filter(
    (person) => person.member?.id && !agents.some((agent) => agent.member_id === person.member?.id),
  );
  const matchingProducts = productQuery.trim()
    ? products
        .filter((product) =>
          (product.title ?? "").toLowerCase().includes(productQuery.trim().toLowerCase()),
        )
        .slice(0, 6)
    : [];
  useEffect(() => {
    if (!isManager || !seller || tab !== "report") return;
    let current = true;
    const query = periodDays(period);
    setReportFailed(false);
    setReportData(null);
    request<{ report: SalesReport; truncated: boolean }>(`${COMMISSIONS_REPORT}?${query}`)
      .then((data) => current && setReportData({ ...data, query }))
      .catch(() => current && setReportFailed(true));
    return () => {
      current = false;
    };
  }, [isManager, period, request, seller, revision, retry, tab]);

  async function exportSales() {
    if (!reportData) return;
    setExporting(true);
    setError("");
    try {
      const csv = await requestText(`${COMMISSIONS_EXPORT}?${reportData.query}`);
      await deliverCsv(csv, `ventas-gestores-${new Date().toISOString().slice(0, 10)}.csv`);
    } catch (cause) {
      setError(commissionError(cause, "No se pudo exportar las ventas."));
    } finally {
      setExporting(false);
    }
  }

  const bestDay = Math.max(1, ...(salesReport?.days ?? []).map((day) => day.total));

  return (
    <OperationList
      skeleton="stats"
      backLabel="Más"
      title="Comisiones"
      subtitle={
        isManager
          ? "Gestores de venta, reglas de comisión y retiros en efectivo."
          : "Tus ventas, tu saldo y tus retiros en efectivo."
      }
      loading={loading}
      error={error}
      onRefresh={() => void load()}
    >
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}

      {isManager ? (
        <PillGroup
          accessibilityLabel="Apartado de Comisiones"
          value={tab}
          onChange={setTab}
          options={[
            ...(ownAgentId && balance ? [{ value: "mine" as const, label: "Mi saldo" }] : []),
            ...MANAGER_TABS,
          ]}
        />
      ) : null}

      {ownAgentId && balance && (!isManager || tab === "mine") ? (
        <>
          <Section icon="creditCard" title="Mi saldo">
            <View style={styles.block}>
              <View style={styles.figures}>
                <Figure
                  label="Disponible"
                  value={money(balance.available)}
                  styles={styles}
                  strong
                />
                <Figure label="Saldo" value={money(balance.balance)} styles={styles} />
                <Figure label="Solicitado" value={money(balance.requested)} styles={styles} />
              </View>
              <Button
                icon="shoppingCart"
                title="Registrar venta"
                onPress={() => router.push("/agent-sale")}
              />
              {ownAgent ? (
                <View style={styles.codeBox}>
                  <View style={styles.flex}>
                    <Text style={styles.muted}>Tu código de gestor</Text>
                    <Text style={styles.code} selectable>
                      {ownAgent.code}
                    </Text>
                    <Text style={styles.muted}>
                      Las compras online con tu código suman comisión cuando se confirma el pago.
                    </Text>
                  </View>
                  <Button
                    icon="send"
                    title={Platform.OS === "web" ? "Copiar enlace" : "Compartir enlace"}
                    variant="secondary"
                    onPress={() => void shareAgentLink(ownAgent.code)}
                  />
                </View>
              ) : null}
              <Text style={styles.label}>Retirar en efectivo (USD)</Text>
              <View style={styles.inline}>
                <TextInput
                  value={withdrawAmount}
                  onChangeText={setWithdrawAmount}
                  keyboardType="decimal-pad"
                  inputMode="decimal"
                  accessibilityLabel="Importe a retirar"
                  placeholder="0,00"
                  placeholderTextColor={theme.placeholderText}
                  style={[styles.input, styles.flex]}
                />
                <Button
                  title="Solicitar"
                  variant="secondary"
                  loading={busy === "withdraw"}
                  onPress={async () => {
                    const amount = Number(withdrawAmount.replace(",", "."));
                    if (
                      await run(
                        "withdraw",
                        () => request(COMMISSIONS.withdrawals, "POST", { amount }),
                        "Retiro solicitado. El propietario confirmará la entrega.",
                        "No se pudo solicitar el retiro.",
                      )
                    )
                      setWithdrawAmount("");
                  }}
                />
              </View>
              {balance.progress.map((item) => (
                <Text key={item.product_id} style={styles.muted}>
                  {productTitle.get(item.product_id) ?? "Producto"}: {item.units_sold}{" "}
                  {item.units_sold === 1 ? "vendida" : "vendidas"},{" "}
                  {item.units_to_next === 1 ? "falta" : "faltan"} {item.units_to_next} para la
                  próxima comisión.
                </Text>
              ))}
            </View>
          </Section>
          <Section icon="chart" title="Mis ventas">
            <SalesHistory key={revision} agentId={ownAgentId} styles={styles} />
          </Section>
          <Section title="Mis retiros">
            <History key={revision} styles={styles} kind="withdrawals" agentId={ownAgentId}>
              {(item: Withdrawal) => (
                <View key={item.id} style={styles.row}>
                  <View style={styles.flex}>
                    <Text style={styles.rowTitle}>{money(item.amount)}</Text>
                    <Text style={styles.muted}>{shortDate(item.created_at)}</Text>
                  </View>
                  <StatusBadge
                    label={WITHDRAWAL_LABEL[item.status]}
                    tone={WITHDRAWAL_TONE[item.status]}
                  />
                </View>
              )}
            </History>
          </Section>
        </>
      ) : null}
      {isManager && tab === "payments" ? (
        <>
          <Section title="Retiros pendientes">
            <History key={revision} styles={styles} kind="withdrawals">
              {(item: Withdrawal) => (
                <View key={item.id} style={styles.row}>
                  <View style={styles.flex}>
                    <Text style={styles.rowTitle}>{money(item.amount)}</Text>
                    <Text style={styles.muted}>
                      {agentEmail.get(item.agent_id) ?? "Gestor"} · {shortDate(item.created_at)}
                    </Text>
                  </View>
                  <Pressable
                    disabled={!!busy}
                    onPress={() => void resolveWithdrawal(item, "paid")}
                    accessibilityRole="button"
                    accessibilityLabel={`Confirmar entrega de ${money(item.amount)}`}
                    style={styles.secondary}
                  >
                    <Text style={styles.link}>Entregado</Text>
                  </Pressable>
                  <Pressable
                    disabled={!!busy}
                    onPress={() => void resolveWithdrawal(item, "rejected")}
                    accessibilityRole="button"
                    accessibilityLabel={`Rechazar retiro de ${money(item.amount)}`}
                    style={styles.secondary}
                  >
                    <Text style={styles.danger}>Rechazar</Text>
                  </Pressable>
                </View>
              )}
            </History>
          </Section>
          <AgentPayments agents={agents} revision={revision} onPaid={() => void load()} />
          <Section title="Pagos hechos">
            <History key={revision} styles={styles} kind="withdrawals" status="paid">
              {(item: Withdrawal) => (
                <View key={item.id} style={styles.row}>
                  <View style={styles.flex}>
                    <Text style={styles.rowTitle}>{agentEmail.get(item.agent_id) ?? "Gestor"}</Text>
                    <Text style={styles.muted}>
                      {[shortDate(item.confirmed_at ?? item.created_at), item.note]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                  </View>
                  <Text style={styles.rowTitle}>{money(item.amount)}</Text>
                </View>
              )}
            </History>
          </Section>
        </>
      ) : null}
      {isManager && tab === "sales" ? (
        <Section title="Ventas de la tienda">
          <SalesHistory
            key={revision}
            styles={styles}
            labels={agentEmail}
            onReverse={(sale) =>
              // A manual one is opened, to give its units back too (AG-252).
              sale.source === "manual"
                ? router.push({ pathname: "/manual-sale", params: { id: sale.id } })
                : setReversal(sale)
            }
            busy={busy}
          />
        </Section>
      ) : null}
      {isManager && tab === "report" ? (
        <Section title="Informe de ventas">
          <View style={styles.block}>
            <PillGroup
              accessibilityLabel="Periodo del informe"
              value={period}
              onChange={setPeriod}
              options={REPORT_PERIODS}
            />
            {salesReport ? (
              <View style={styles.figures}>
                <Figure label="Ventas" value={String(salesReport.totals.count)} styles={styles} />
                <Figure
                  label="Ingresos"
                  value={money(salesReport.totals.total)}
                  styles={styles}
                  strong
                />
                <Figure
                  label="Comisiones"
                  value={money(salesReport.totals.commission)}
                  styles={styles}
                />
              </View>
            ) : reportFailed ? (
              <>
                <Text accessibilityRole="alert" style={styles.muted}>
                  No se pudo cargar el informe.
                </Text>
                <Button
                  title="Reintentar"
                  variant="secondary"
                  onPress={() => setRetry((value) => value + 1)}
                />
              </>
            ) : (
              <Text style={styles.muted}>Cargando el informe…</Text>
            )}
            {reportData?.truncated ? (
              <Text style={styles.muted}>
                Informe parcial de las 10.000 ventas cobradas más recientes.
              </Text>
            ) : null}
            <Text style={styles.muted}>
              El informe solo suma ventas cobradas. El CSV también incluye las pendientes y
              anuladas.
            </Text>
            <Button
              icon="arrowDown"
              variant="secondary"
              title={exporting ? "Exportando…" : "Exportar ventas (CSV)"}
              disabled={exporting || !reportData}
              onPress={() => void exportSales()}
            />
          </View>
          {salesReport?.days.length ? (
            <View style={styles.block}>
              <Text style={styles.label}>Ingresos por día</Text>
              {salesReport.days
                .slice(-14)
                .reverse()
                .map((day) => (
                  <View
                    key={day.date}
                    style={styles.dayRow}
                    accessibilityLabel={`${shortDay(day.date)}: ${money(day.total)} en ${day.count} ${day.count === 1 ? "venta" : "ventas"}`}
                  >
                    <Text style={[styles.muted, styles.dayLabel]}>{shortDay(day.date)}</Text>
                    <View style={styles.barTrack}>
                      <View
                        style={[
                          styles.bar,
                          { width: `${Math.max(4, (day.total / bestDay) * 100)}%` },
                        ]}
                      />
                    </View>
                    <Text style={[styles.rowTitle, styles.dayValue]}>{money(day.total)}</Text>
                  </View>
                ))}
            </View>
          ) : null}
          {salesReport ? (
            <View style={styles.block}>
              <Text style={styles.label}>Ranking de gestores</Text>
              {salesReport.agents.length ? (
                salesReport.agents.map((row, index) => (
                  <View key={row.agent_id} style={styles.rankRow}>
                    <Text style={styles.rank}>{index + 1}</Text>
                    <View style={styles.flex}>
                      <Text style={styles.rowTitle}>
                        {agentEmail.get(row.agent_id) ??
                          (row.agent_id.startsWith("member:") ? "Venta directa" : "Gestor")}
                      </Text>
                      <Text style={styles.muted}>
                        {row.count} {row.count === 1 ? "venta" : "ventas"} · {money(row.total)}
                      </Text>
                    </View>
                    <Text style={styles.rowTitle}>{money(row.commission)}</Text>
                  </View>
                ))
              ) : (
                <Text style={styles.muted}>Sin ventas en este periodo.</Text>
              )}
              <Text style={[styles.label, styles.spaced]}>Productos más vendidos</Text>
              {salesReport.products.length ? (
                salesReport.products.map((row, index) => (
                  <View key={row.product_id} style={styles.rankRow}>
                    <Text style={styles.rank}>{index + 1}</Text>
                    <View style={styles.flex}>
                      <Text style={styles.rowTitle}>
                        {row.title ?? productTitle.get(row.product_id) ?? "Producto"}
                      </Text>
                      <Text style={styles.muted}>
                        {row.units} {row.units === 1 ? "unidad" : "unidades"} · {money(row.total)}
                      </Text>
                    </View>
                  </View>
                ))
              ) : (
                <Text style={styles.muted}>Sin ventas en este periodo.</Text>
              )}
            </View>
          ) : null}
        </Section>
      ) : null}
      {isManager && tab === "agents" ? (
        <Section icon="userCircle" title="Gestores de venta">
          {agents.map((agent) => (
            <View key={agent.id} style={styles.row}>
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>{agent.member_email ?? "Miembro"}</Text>
                <StatusBadge
                  label={agent.active ? "Activo" : "Inactivo"}
                  tone={agent.active ? "success" : "neutral"}
                />
                <Text style={styles.muted}>Código {agent.code}</Text>
              </View>
              <Pressable
                disabled={!!busy}
                onPress={() =>
                  void run(
                    agent.id,
                    () =>
                      request(`${COMMISSIONS.agents}/${agent.id}`, "POST", {
                        active: !agent.active,
                      }),
                    agent.active ? "Gestor desactivado." : "Gestor activado.",
                    "No se pudo cambiar el gestor.",
                  )
                }
                accessibilityRole="button"
                style={styles.secondary}
              >
                <Text style={styles.link}>{agent.active ? "Desactivar" : "Activar"}</Text>
              </Pressable>
            </View>
          ))}
          <View style={styles.block}>
            <Text style={styles.label}>Nuevo gestor (miembro de la tienda)</Text>
            {memberOptions.length ? (
              <PillGroup
                accessibilityLabel="Miembro que será gestor"
                value={newMemberId}
                onChange={setNewMemberId}
                options={memberOptions
                  .filter((person) => person.member?.id)
                  .map((person) => ({
                    value: person.member?.id ?? "",
                    label: person.member?.email ?? "Miembro",
                  }))}
              />
            ) : (
              <Text style={styles.muted}>Invita primero a la persona desde Equipo y permisos.</Text>
            )}
            <TextInput
              value={newCode}
              onChangeText={(text) => setNewCode(text.toUpperCase())}
              autoCapitalize="characters"
              maxLength={12}
              accessibilityLabel="Código del gestor"
              placeholder="Código para ventas online (p. ej. ANA2026)"
              placeholderTextColor={theme.placeholderText}
              style={styles.input}
            />
            <Button
              title="Añadir gestor"
              disabled={!newMemberId || busy === "agent"}
              onPress={async () => {
                if (
                  await run(
                    "agent",
                    () =>
                      request(COMMISSIONS.agents, "POST", {
                        member_id: newMemberId,
                        code: newCode,
                      }),
                    "Gestor de venta añadido.",
                    "No se pudo añadir el gestor.",
                  )
                ) {
                  setNewMemberId("");
                  setNewCode("");
                }
              }}
            />
          </View>
        </Section>
      ) : null}
      {isManager && tab === "rules" ? (
        <Section icon="settings" title="Reglas de comisión">
          <View style={styles.block}>
            <Text style={styles.label}>Porcentaje general de la tienda</Text>
            <Text style={styles.muted}>Se aplica a los productos sin comisión propia.</Text>
            <View style={styles.inline}>
              <TextInput
                value={generalPercent}
                onChangeText={setGeneralPercent}
                keyboardType="decimal-pad"
                inputMode="decimal"
                accessibilityLabel="Porcentaje general"
                placeholder="Ej.: 5"
                placeholderTextColor={theme.placeholderText}
                style={[styles.input, styles.flex]}
              />
              <Text style={styles.rowTitle}>%</Text>
              <Button
                title="Guardar"
                loading={busy === "general"}
                onPress={() =>
                  void run(
                    "general",
                    () =>
                      request(COMMISSIONS.rules, "POST", {
                        kind: "percent",
                        value: Number(generalPercent.replace(",", ".")),
                      }),
                    "Porcentaje general guardado.",
                    "No se pudo guardar el porcentaje.",
                  )
                }
              />
            </View>
          </View>
          {productRules.map((rule) => (
            <View key={rule.id} style={styles.row}>
              <View style={styles.flex}>
                <Text style={styles.rowTitle}>
                  {productTitle.get(rule.product_id as string) ?? "Producto"}
                </Text>
                <Text style={styles.muted}>{ruleLabel(rule)}</Text>
              </View>
              <Pressable
                disabled={!!busy}
                onPress={() =>
                  void dialog
                    .confirm({
                      tone: "danger",
                      title: "¿Eliminar la comisión de este producto?",
                      message: "Las ventas ya registradas conservan la suya.",
                      confirmLabel: "Eliminar comisión",
                    })
                    .then(
                      (ok) =>
                        ok &&
                        run(
                          rule.id,
                          () => request(`${COMMISSIONS.rules}/${rule.id}`, "DELETE"),
                          "Comisión del producto eliminada.",
                          "No se pudo eliminar la comisión.",
                        ),
                    )
                }
                accessibilityRole="button"
                accessibilityLabel="Eliminar comisión del producto"
                style={styles.secondary}
              >
                <Text style={styles.danger}>Quitar</Text>
              </Pressable>
            </View>
          ))}
          <View style={styles.block}>
            <Text style={styles.label}>Comisión propia de un producto</Text>
            <TextInput
              value={productQuery}
              onChangeText={(text) => {
                setProductQuery(text);
                setRuleProductId("");
              }}
              accessibilityLabel="Buscar producto"
              placeholder="Busca el producto por nombre"
              placeholderTextColor={theme.placeholderText}
              style={styles.input}
            />
            {!productsComplete ? (
              <Text style={styles.muted}>
                La búsqueda incluye los primeros {products.length} productos.
              </Text>
            ) : null}
            {productQuery.trim() && !matchingProducts.length ? (
              <Text style={styles.muted}>No se encontraron productos con ese nombre.</Text>
            ) : null}
            {matchingProducts.length ? (
              <PillGroup
                accessibilityLabel="Producto"
                value={ruleProductId}
                onChange={setRuleProductId}
                options={matchingProducts.map((product) => ({
                  value: product.id,
                  label: product.title ?? "Producto",
                }))}
              />
            ) : null}
            <PillGroup
              accessibilityLabel="Tipo de comisión"
              value={ruleKind}
              onChange={setRuleKind}
              options={[
                { value: "fixed", label: "Importe por unidad" },
                { value: "percent", label: "Porcentaje" },
              ]}
            />
            <TextInput
              value={ruleValue}
              onChangeText={setRuleValue}
              keyboardType="decimal-pad"
              inputMode="decimal"
              accessibilityLabel={ruleKind === "fixed" ? "Importe en USD" : "Porcentaje"}
              placeholder={ruleKind === "fixed" ? "Importe en USD" : "Porcentaje"}
              placeholderTextColor={theme.placeholderText}
              style={styles.input}
            />
            {ruleKind === "fixed" ? (
              <TextInput
                value={ruleThreshold}
                onChangeText={setRuleThreshold}
                keyboardType="number-pad"
                inputMode="numeric"
                accessibilityLabel="Umbral acumulable en unidades"
                placeholder="Umbral acumulable (opcional): cada cuántas unidades"
                placeholderTextColor={theme.placeholderText}
                style={styles.input}
              />
            ) : null}
            <Button
              title="Guardar comisión del producto"
              disabled={!ruleProductId || busy === "rule"}
              onPress={async () => {
                if (
                  await run(
                    "rule",
                    () =>
                      request(COMMISSIONS.rules, "POST", {
                        product_id: ruleProductId,
                        kind: ruleKind,
                        value: Number(ruleValue.replace(",", ".")),
                        unit_threshold:
                          ruleKind === "fixed" && ruleThreshold ? Number(ruleThreshold) : null,
                      }),
                    "Comisión del producto guardada.",
                    "No se pudo guardar la comisión.",
                  )
                ) {
                  setProductQuery("");
                  setRuleProductId("");
                  setRuleValue("");
                  setRuleThreshold("");
                }
              }}
            />
          </View>
        </Section>
      ) : null}
      <ConfirmDialog
        visible={!!reversal}
        tone="danger"
        icon="refresh"
        title="¿Anular la venta?"
        message={`La comisión de esta venta (${money(
          (reversal?.lines ?? []).reduce((sum, line) => sum + Number(line.commission ?? 0), 0),
        )}) se descontará del saldo del gestor. El pedido en línea no cambia: se cancela desde Pedidos.`}
        primary={{ label: "Anular venta", onPress: () => void confirmReversal() }}
        secondary={{ label: "Cancelar", onPress: () => setReversal(null) }}
        onClose={() => setReversal(null)}
      />
    </OperationList>
  );
}

type Styles = ReturnType<typeof createStyles>;

function Figure({
  label,
  value,
  styles,
  strong,
}: {
  label: string;
  value: string;
  styles: Styles;
  strong?: boolean;
}) {
  return (
    <View style={styles.figure}>
      <Text style={styles.muted}>{label}</Text>
      <Text
        style={strong ? styles.figureStrong : styles.rowTitle}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
    </View>
  );
}

function SalesHistory({
  styles,
  agentId,
  labels,
  onReverse,
  busy,
}: {
  styles: Styles;
  agentId?: string;
  labels?: Map<string, string>;
  onReverse?: (sale: AgentSale) => void;
  busy?: string;
}) {
  return (
    <History kind="sales" agentId={agentId} styles={styles}>
      {(sale: AgentSale) => (
        <SaleRow
          key={sale.id}
          sale={sale}
          styles={styles}
          agentLabel={
            labels &&
            (labels.get(sale.agent_id) ??
              (sale.agent_id.startsWith("member:") ? "Venta directa" : "Gestor"))
          }
          onReverse={onReverse && sale.status !== "reversed" ? () => onReverse(sale) : undefined}
          busy={busy === `reverse-${sale.id}`}
        />
      )}
    </History>
  );
}

function History<T extends AgentSale | Withdrawal>({
  kind,
  status = "requested",
  agentId,
  styles,
  children,
}: {
  kind: "sales" | "withdrawals";
  /** Of the store's withdrawals; an agent sees all of theirs. */
  status?: Withdrawal["status"];
  agentId?: string;
  styles: Styles;
  children: (row: T) => ReactNode;
}) {
  const { request } = useBusiness();
  const noun = kind === "sales" ? "ventas" : "retiros";
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState<{ rows: T[]; count: number } | null>(null);
  const limit = 20;
  useEffect(() => {
    let active = true;
    setPage(null);
    setFailed(false);
    const filter = agentId
      ? "&agent_id=" + encodeURIComponent(agentId)
      : kind === "withdrawals"
        ? `&status=${status}`
        : "";
    request<{ agent_sales?: T[]; commission_withdrawals?: T[]; count: number }>(
      `${COMMISSIONS[kind]}?limit=${limit}&offset=${offset}${filter}`,
    )
      .then((data) => {
        if (!active) return;
        if (offset > 0 && offset >= data.count) {
          setOffset(Math.max(0, Math.ceil(data.count / limit) - 1) * limit);
          return;
        }
        setPage({
          rows: (kind === "sales" ? data.agent_sales : data.commission_withdrawals) ?? [],
          count: data.count,
        });
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [request, kind, agentId, offset, retry, status]);
  if (failed)
    return (
      <View style={styles.block}>
        <Text accessibilityRole="alert" style={styles.muted}>
          No se pudieron cargar {kind === "sales" ? "las ventas" : "los retiros"}.
        </Text>
        <Button
          variant="secondary"
          title="Reintentar"
          onPress={() => setRetry((value) => value + 1)}
        />
      </View>
    );
  if (!page) return <Text style={[styles.muted, styles.pad]}>Cargando {noun}…</Text>;
  return (
    <>
      {page.rows.map(children)}

      {!page.rows.length ? (
        <Text style={[styles.muted, styles.pad]}>
          {kind === "sales"
            ? "Todavía no hay ventas."
            : agentId
              ? "Todavía no has pedido ningún retiro."
              : status === "paid"
                ? "Todavía no has registrado ningún pago."
                : "No hay retiros pendientes."}
        </Text>
      ) : null}
      {offset > 0 || page.count > limit ? (
        <View style={styles.block}>
          <Text style={styles.muted}>
            {offset + 1}–{offset + page.rows.length} de {page.count} {noun}
          </Text>
          {offset > 0 ? (
            <Button
              title="Más recientes"
              variant="secondary"
              onPress={() => setOffset(offset - limit)}
            />
          ) : null}
          {offset + limit < page.count ? (
            <Button
              title="Anteriores"
              variant="secondary"
              onPress={() => setOffset(offset + limit)}
            />
          ) : null}
        </View>
      ) : null}
    </>
  );
}

function SaleRow({
  sale,
  styles,
  agentLabel,
  onReverse,
  busy,
}: {
  sale: AgentSale;
  styles: Styles;
  agentLabel?: string;
  onReverse?: () => void;
  busy?: boolean;
}) {
  const commission = sale.lines.reduce((sum, line) => sum + Number(line.commission ?? 0), 0);
  const amount =
    sale.status === "pending"
      ? "Al pagarse"
      : sale.status === "reversed"
        ? money(0)
        : `+${money(commission)}`;
  return (
    <View style={styles.row}>
      <View style={styles.flex}>
        <Text style={styles.rowTitle}>
          {sale.lines
            .map((line) => `${line.quantity} × ${line.title ?? line.sku ?? "Producto"}`)
            .join(", ")}
        </Text>
        <Text style={styles.muted}>
          {shortDate(sale.created_at)} · {PAYMENT_LABEL[sale.payment_method]} · {money(sale.total)}
          {agentLabel ? ` · ${agentLabel}` : ""}
        </Text>
        {sale.status !== "paid" ? (
          <StatusBadge label={SALE_STATUS_LABEL[sale.status]} tone={SALE_TONE[sale.status]} />
        ) : null}
      </View>
      <View style={styles.saleSide}>
        <Text style={styles.rowTitle}>{amount}</Text>
        {onReverse ? (
          <Pressable
            disabled={busy}
            onPress={onReverse}
            accessibilityRole="button"
            accessibilityLabel="Anular venta"
            style={[styles.secondary, busy && styles.disabled]}
          >
            <Text style={styles.danger}>Anular</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const SALE_TONE: Record<AgentSale["status"], BadgeTone> = {
  pending: "warning",
  paid: "success",
  reversed: "neutral",
};

const WITHDRAWAL_TONE: Record<Withdrawal["status"], BadgeTone> = {
  requested: "warning",
  paid: "success",
  rejected: "error",
};

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    back: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
    link: { color: theme.action, fontSize: 14, fontWeight: "500" },
    danger: { color: theme.error, fontSize: 14, fontWeight: "500" },
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    block: { padding: 14, gap: 8 },
    pad: { padding: 14 },
    flex: { flex: 1 },
    figures: { flexDirection: "row", gap: 12 },
    figure: { flex: 1, gap: 2 },
    figureStrong: { color: theme.text, fontSize: 15, fontWeight: "700" },
    label: { color: theme.text, fontSize: 13, fontWeight: "500", marginTop: 4 },
    muted: { color: theme.muted, fontSize: 12 },
    inline: { flexDirection: "row", alignItems: "center", gap: 8 },
    input: theme.field,
    secondary: { minHeight: 44, paddingHorizontal: 10, justifyContent: "center" },
    disabled: { opacity: 0.45 },
    row: {
      minHeight: 60,
      paddingHorizontal: 14,
      paddingVertical: 10,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    rowTitle: { color: theme.text, fontSize: 14, fontWeight: "500" },
    spaced: { marginTop: 12 },
    dayRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 28 },
    dayLabel: { width: 56 },
    dayValue: { width: 76, textAlign: "right" },
    barTrack: {
      flex: 1,
      height: 10,
      borderRadius: 5,
      backgroundColor: theme.background,
      overflow: "hidden",
    },
    bar: { height: 10, borderRadius: 5, backgroundColor: theme.action },
    rankRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 },
    codeBox: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      padding: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.background,
    },
    code: { color: theme.text, fontSize: 22, fontWeight: "700", letterSpacing: 1.5 },
    saleSide: { alignItems: "flex-end", gap: 2 },
    rank: { width: 22, color: theme.muted, fontSize: 14, fontWeight: "700", textAlign: "center" },
  });
