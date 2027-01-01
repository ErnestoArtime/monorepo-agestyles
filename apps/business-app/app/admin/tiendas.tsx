import { DirectorySuggestions } from "../../components/admin-choices";
import { AdminNewStore } from "../../components/admin-new-store";
import { AdminStoreActions } from "../../components/admin-store-actions";
import { BackCloses } from "../../components/back-closes";
import { inviteIssue, type DirectoryEntry } from "../../lib/admin-choices";
import { StoreAvatar } from "../../components/store-avatar";
import { ManagementPanel, ResponsiveManagementList } from "../../components/management-list";
import { useNotice } from "../../hooks/use-notice";
import { usePanelParam } from "../../hooks/use-panel-param";
import { useResponsive } from "../../hooks/use-responsive";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { Button, Card, PillGroup, SearchField, StatusBadge, useDialog } from "@agestyles/ui-native";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { Share, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { CardGrid } from "../../components/card-grid";
import { OperationList } from "../../components/operation-list";
import { useAdmin } from "../../context/admin-context";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import {
  adminError,
  personName,
  SELLER_STATUS,
  serverMessage,
  shortDate,
  STORE_ROLES,
} from "../../lib/admin";
import { publicEmail, type StoreSummary } from "../../lib/admin-store";
import { memberRoleLabel } from "../../lib/roles";

type Store = {
  id: string;
  name: string;
  description?: string | null;
  handle: string;
  logo?: string | null;
  email?: string | null;
  phone?: string | null;
  status: string;
  status_reason?: string | null;
  created_at?: string;
};
type StoreMember = {
  id: string;
  is_owner?: boolean;
  role_id?: string | null;
  member?: { email?: string | null; first_name?: string | null; last_name?: string | null };
};
/** How to reach a store that publishes nothing yet: its WhatsApp and who owns it. */
type Contact = { whatsapp: string | null; email: string | null };
type Lifecycle = "reject" | "approve" | "suspend" | "unsuspend" | "terminate" | "unterminate";
type RemovalCheck = { orders: number; offers: number; can_delete: boolean; reason: string | null };

const FILTERS = [
  { value: "all", label: "Todas" },
  { value: "pending_approval", label: "Pendientes" },
  { value: "rejected", label: "Con cambios pedidos" },
  { value: "open", label: "Abiertas" },
  { value: "suspended", label: "Suspendidas" },
  { value: "terminated", label: "Cerradas" },
];

const ACTION_COPY: Record<Lifecycle, { title: string; message: string; done: string }> = {
  approve: {
    title: "Aprobar tienda",
    message: "La tienda podrá publicar productos y vender en el marketplace.",
    done: "Tienda aprobada.",
  },
  reject: {
    title: "Pedir cambios",
    message:
      "No se aprueba todavía. La persona recibe el motivo por aviso y por correo, corrige sus datos y vuelve a enviar la misma solicitud.",
    done: "Solicitud devuelta con el motivo.",
  },
  suspend: {
    title: "Suspender tienda",
    message:
      "Sus productos dejan de venderse hasta que la reactives. Su equipo solo podrá terminar los pedidos que ya tiene, y recibirá un aviso con el motivo.",
    done: "Tienda suspendida.",
  },
  unsuspend: {
    title: "Reactivar tienda",
    message: "La tienda vuelve a vender con normalidad y su equipo recibe un aviso.",
    done: "Tienda reactivada.",
  },
  terminate: {
    title: "Cerrar definitivamente",
    message:
      "La tienda deja de vender y su equipo pierde el acceso. Sus pedidos y su historial se conservan; puedes reabrirla más adelante.",
    done: "Tienda cerrada.",
  },
  unterminate: {
    title: "Reabrir tienda",
    message: "La tienda queda suspendida. Reactívala después para que su equipo entre y venda.",
    done: "Tienda reabierta, todavía suspendida. Reactívala para que vuelva a vender.",
  },
};

/** Every store of the marketplace: status, members and roles, approval and suspension. */
export default function AdminStoresScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const largeText = useWindowDimensions().fontScale >= 1.2;
  const { isWideWeb } = useResponsive();
  const { adminRequest } = useAdmin();
  const router = useRouter();
  const dialog = useDialog();
  const params = useLocalSearchParams<{ estado?: string }>();
  /** The open store goes in the address, as in Pedidos and Productos (AG-304). */
  const panel = usePanelParam("tienda");
  const [stores, setStores] = useState<Store[]>([]);
  const [contacts, setContacts] = useState<Record<string, Contact>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Store | null>(null);
  const [summary, setSummary] = useState<StoreSummary | null>(null);
  const [creating, setCreating] = useState(false);
  const [members, setMembers] = useState<StoreMember[]>([]);
  const [action, setAction] = useState<{ store: Store; kind: Lifecycle } | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<string | null>(null);
  const [directory, setDirectory] = useState<DirectoryEntry[] | null>(null);
  const [teamState, setTeamState] = useState<"loading" | "ready" | "failed">("loading");
  const currentTeam = useRef(0);
  const teamEmails = members.map((m) => m.member?.email ?? "");
  async function suggestPeople() {
    if (directory !== null) return;
    setDirectory([]);
    try {
      const result = await adminRequest<{ people: DirectoryEntry[] }>("/admin/agestyles/people");
      setDirectory(result.people);
    } catch {
      setDirectory(null);
    }
  }
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  useEffect(() => setReason(""), [action]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [data, { rejected, contacts }] = await Promise.all([
        adminRequest<{ sellers: Store[] }>(
          "/admin/sellers?limit=200&order=-created_at&fields=id,name,description,handle,logo,email,phone,status,status_reason,created_at",
        ),
        // Without it they only look like pending ones.
        adminRequest<{ rejected: string[]; contacts?: Record<string, Contact> }>(
          "/admin/agestyles/stores",
        ).catch(() => ({ rejected: [] as string[], contacts: undefined })),
      ]);
      setContacts(contacts ?? {});
      setStores(
        (data.sellers ?? []).map((store) =>
          store.status === "pending_approval" && rejected.includes(store.id)
            ? { ...store, status: "rejected" }
            : store,
        ),
      );
    } catch (cause) {
      setError(adminError(cause, "No se pudieron cargar las tiendas."));
    } finally {
      setLoading(false);
    }
  }, [adminRequest]);

  useEffect(() => {
    void load();
  }, [load]);

  const openStore = async (store: Store) => {
    setError("");
    const version = ++currentTeam.current;
    setTeamState("loading");
    setInviteEmail("");
    setInviteRole(null);
    setNotice("");
    setOpen(store);
    setMembers([]);
    setSummary(null);
    void adminRequest<{ store: StoreSummary }>(`/admin/agestyles/stores/${store.id}`).then(
      (result) => version === currentTeam.current && setSummary(result.store),
      (cause) =>
        version === currentTeam.current &&
        setError(adminError(cause, "No se pudieron cargar los datos de la tienda.")),
    );
    try {
      const data = await adminRequest<{ seller_members: StoreMember[] }>(
        `/admin/sellers/${store.id}/members?fields=id,is_owner,role_id,member.email,member.first_name,member.last_name`,
      );
      if (version !== currentTeam.current) return;
      setTeamState("ready");
      setMembers(data.seller_members ?? []);
    } catch (cause) {
      if (version !== currentTeam.current) return;
      setTeamState("failed");
      setError(adminError(cause, "No se pudieron cargar los miembros de la tienda."));
    }
  };

  const leave = async (href?: string) => {
    await panel.close();
    if (href) router.push(href as Href);
  };
  const contactOf = (store: Store) =>
    [
      publicEmail(store.email) ?? contacts[store.id]?.email,
      store.phone || contacts[store.id]?.whatsapp,
    ]
      .filter(Boolean)
      .join(" · ") || "—";

  // Links from the summary and from a notice (AG-254): a state, or one store.
  useEffect(() => {
    if (FILTERS.some(({ value }) => value === params.estado)) setFilter(params.estado!);
  }, [params.estado]);
  const linked = useRef("");
  useEffect(() => {
    const { id } = panel;
    if (!id) {
      linked.current = "";
      setOpen(null);
      return;
    }
    const store = stores.find((item) => item.id === id);
    if (!store || linked.current === id) return;
    linked.current = store.id;
    void openStore(store);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- opens once per link
  }, [panel.id, stores]);

  const visible = useMemo(
    () =>
      stores.filter(
        (store) =>
          (filter === "all" || store.status === filter) &&
          (!query.trim() ||
            `${store.name} ${store.handle} ${store.email ?? ""}`
              .toLowerCase()
              .includes(query.trim().toLowerCase())),
      ),
    [filter, query, stores],
  );

  async function runAction() {
    const current = action;
    setAction(null);
    if (!current) return;
    setBusy(true);
    setError("");
    try {
      const why = reason.trim();
      const change = (kind: Lifecycle) =>
        adminRequest(
          kind === "reject"
            ? `/admin/agestyles/stores/${current.store.id}/reject`
            : `/admin/sellers/${current.store.id}/${kind}`,
          "POST",
          why && (kind === "suspend" || kind === "terminate" || kind === "reject")
            ? { reason: why }
            : {},
        );
      // Mercur only closes a store that is not open, so an open one is suspended first (AG-203).
      if (current.kind === "terminate" && current.store.status === "open") await change("suspend");
      await change(current.kind);
      setNotice(ACTION_COPY[current.kind].done);
      void leave();
      await load();
    } catch (cause) {
      // Closing takes two steps: the list shows which one was reached.
      await load();
      setError(serverMessage(cause, "No se pudo cambiar el estado de la tienda."));
    } finally {
      setBusy(false);
    }
  }

  // Deleting: only a store without orders; the name must be typed to confirm.
  const [removal, setRemoval] = useState<{ store: Store; check: RemovalCheck | null } | null>(null);
  const [confirmName, setConfirmName] = useState("");

  async function openRemoval(store: Store) {
    setRemoval({ store, check: null });
    setConfirmName("");
    setError("");
    try {
      const check = await adminRequest<RemovalCheck>(`/admin/agestyles/stores/${store.id}/delete`);
      setRemoval({ store, check });
    } catch (cause) {
      setRemoval(null);
      setError(adminError(cause, "No se pudo comprobar si la tienda se puede eliminar."));
    }
  }

  async function removeStore() {
    if (!removal) return;
    setBusy(true);
    setError("");
    try {
      await adminRequest(`/admin/agestyles/stores/${removal.store.id}/delete`, "POST", {
        confirm_name: confirmName,
      });
      setNotice(`Tienda ${removal.store.name} eliminada.`);
      setRemoval(null);
      void leave();
      await load();
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo eliminar la tienda."));
    } finally {
      setBusy(false);
    }
  }

  async function makeOwner(store: Store, item: StoreMember) {
    const email = item.member?.email;
    const name = personName(item.member ?? {});
    if (!email) return;
    const accepted = await dialog.confirm({
      tone: "warning",
      icon: "user",
      title: `¿Hacer propietario a ${name}?`,
      message: `Tendrá todos los permisos de ${store.name}. Quien es propietario ahora seguirá en el equipo como Administración, y los dos recibirán un aviso.`,
      confirmLabel: "Hacer propietario",
    });
    if (!accepted) return;
    setBusy(true);
    setError("");
    try {
      await adminRequest("/admin/agestyles/people", "POST", {
        action: "make_owner",
        email,
        seller_member_id: item.id,
      });
      await openStore(store);
      setNotice(`${name} es ahora propietario de ${store.name}.`);
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo cambiar el propietario."));
    } finally {
      setBusy(false);
    }
  }

  /** The store still has nobody: the invitation goes to who will own it. */
  async function inviteOwner(store: Store, email: string) {
    if (busy || !email) return;
    setBusy(true);
    setError("");
    try {
      const { link } = await adminRequest<{ link: string | null }>(
        `/admin/agestyles/stores/${store.id}/owner-invite`,
        "POST",
        { email },
      );
      await openStore(store);
      setNotice(`Invitación enviada a ${email}.`);
      if (link)
        await Share.share({
          message: `Entra en ${store.name} como propietario: ${link}`,
        }).catch(() => undefined);
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo enviar la invitación."));
    } finally {
      setBusy(false);
    }
  }

  async function inviteMember(store: Store) {
    const email = inviteEmail.trim().toLowerCase();
    if (busy || teamState !== "ready" || !inviteRole || store.status === "terminated") return;
    const issue = inviteIssue(email, teamEmails);
    if (issue) return setError(issue);
    const version = currentTeam.current;
    setBusy(true);
    setError("");
    try {
      await adminRequest(`/admin/sellers/${store.id}/members/invite`, "POST", {
        email,
        role_id: inviteRole,
      });
      if (version !== currentTeam.current) return;
      setInviteRole(null);
      setInviteEmail("");
      setNotice(`Invitación enviada a ${email} para ${store.name}.`);
    } catch (cause) {
      if (version !== currentTeam.current) return;
      setError(adminError(cause, "No se pudo invitar a esa persona."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <OperationList
      title="Tiendas"
      subtitle="Todas las tiendas del marketplace, su estado y su equipo."
      loading={loading}
      error={open && !action ? "" : error}
      onRefresh={() => void load()}
    >
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      <View style={styles.toolbar}>
        <View style={styles.actions}>
          <Button icon="plus" title="Nueva tienda" onPress={() => setCreating(true)} />
        </View>
        <SearchField value={query} onChangeText={setQuery} placeholder="Buscar tienda" />
        <PillGroup
          accessibilityLabel="Estado de la tienda"
          wrap
          value={filter}
          onChange={setFilter}
          options={FILTERS.filter(
            (option) =>
              option.value === "all" ||
              option.value === filter ||
              stores.some((item) => item.status === option.value),
          ).map((option) => ({
            ...option,
            label:
              option.label +
              " · " +
              (option.value === "all"
                ? stores.length
                : stores.filter((item) => item.status === option.value).length),
          }))}
        />
      </View>
      {!loading && !error && !visible.length ? (
        <View style={styles.toolbar}>
          <Text style={styles.muted}>
            {stores.length
              ? "Ninguna tienda coincide con la búsqueda y los filtros."
              : "Aún no hay tiendas en el marketplace."}
          </Text>
          {query || filter !== "all" ? (
            <Button
              title="Limpiar búsqueda y filtros"
              variant="secondary"
              onPress={() => {
                setQuery("");
                setFilter("all");
              }}
            />
          ) : null}
        </View>
      ) : null}
      {visible.length ? (
        <ResponsiveManagementList
          caption="Tiendas del marketplace"
          rows={visible}
          rowKey={(store) => store.id}
          actionLabel={(store) => `Ver tienda ${store.name}`}
          onOpen={(store) => panel.open(store.id)}
          columns={[
            {
              id: "name",
              label: "Tienda",
              width: "31%",
              render: (store) => (
                <View style={styles.storeName}>
                  <StoreAvatar name={store.name} logo={store.logo} size={36} />
                  <span>
                    {store.name}
                    <span className="ag-cell-detail">@{store.handle}</span>
                  </span>
                </View>
              ),
            },
            {
              id: "contact",
              label: "Contacto",
              width: "29%",
              render: contactOf,
            },
            {
              id: "status",
              label: "Estado",
              width: "17%",
              render: (store) => (
                <StatusBadge
                  {...(SELLER_STATUS[store.status] ?? {
                    label: "Estado desconocido",
                    tone: "neutral",
                  })}
                />
              ),
            },
            {
              id: "date",
              label: "Alta",
              width: "12%",
              render: (store) => shortDate(store.created_at) || "—",
            },
          ]}
          renderCompact={() => (
            <CardGrid>
              {visible.map((store) => {
                const status = SELLER_STATUS[store.status] ?? {
                  label: "Estado desconocido",
                  tone: "neutral" as const,
                };
                return (
                  <Card
                    key={store.id}
                    onPress={() => panel.open(store.id)}
                    accessibilityLabel={`${store.name}, ${status.label}`}
                  >
                    <View style={[styles.cardTop, largeText && styles.cardTopStacked]}>
                      <View style={styles.storeName}>
                        <StoreAvatar name={store.name} logo={store.logo} />
                        <View style={styles.storeText}>
                          <Text style={styles.cardTitle}>{store.name}</Text>
                          <Text style={styles.muted} numberOfLines={1}>
                            @{store.handle}
                          </Text>
                          {store.created_at ? (
                            <Text style={styles.muted}>Desde {shortDate(store.created_at)}</Text>
                          ) : null}
                        </View>
                      </View>
                      <StatusBadge label={status.label} tone={status.tone} />
                    </View>
                  </Card>
                );
              })}
            </CardGrid>
          )}
        />
      ) : null}

      {open ? (
        <BackCloses
          onBack={() => (action ? setAction(null) : removal ? setRemoval(null) : void leave())}
        />
      ) : null}
      {open && !action ? (
        <ManagementPanel wide={isWideWeb} onClose={() => void leave()} title={open.name}>
          <View style={styles.sheet}>
            {error ? (
              <Text accessibilityRole="alert" style={[styles.muted, { color: theme.error }]}>
                {error}
              </Text>
            ) : null}
            {notice ? (
              <Text accessibilityLiveRegion="polite" style={styles.notice}>
                {notice}
              </Text>
            ) : null}
            <StatusBadge
              label={SELLER_STATUS[open.status]?.label ?? "Estado desconocido"}
              tone={SELLER_STATUS[open.status]?.tone ?? "neutral"}
            />
            <Text style={styles.muted}>
              @{open.handle}
              {publicEmail(open.email) ? ` · ${open.email}` : ""}
              {open.phone ? ` · ${open.phone}` : ""}
            </Text>
            {open.description ? <Text style={styles.muted}>{open.description}</Text> : null}
            {open.status_reason ? (
              <Text style={styles.muted}>Motivo: {open.status_reason}</Text>
            ) : null}
            {summary?.application?.rejected_at && open.status === "rejected" ? (
              <Text style={styles.muted}>
                Cambios pedidos el {shortDate(summary.application.rejected_at)}:{" "}
                {summary.application.reason}
              </Text>
            ) : null}
            <View style={styles.actions}>
              {open.status === "pending_approval" || open.status === "rejected" ? (
                <Button
                  title="Aprobar"
                  onPress={() => setAction({ store: open, kind: "approve" })}
                />
              ) : null}
              {open.status === "pending_approval" && summary?.application ? (
                <Button
                  title="Pedir cambios"
                  variant="secondary"
                  onPress={() => setAction({ store: open, kind: "reject" })}
                />
              ) : null}
              {open.status === "open" ? (
                <Button
                  title="Suspender"
                  variant="secondary"
                  onPress={() => setAction({ store: open, kind: "suspend" })}
                />
              ) : null}
              {open.status === "suspended" ? (
                <Button
                  title="Reactivar"
                  onPress={() => setAction({ store: open, kind: "unsuspend" })}
                />
              ) : null}
              {open.status === "terminated" ? (
                <Button
                  title="Reabrir"
                  onPress={() => setAction({ store: open, kind: "unterminate" })}
                />
              ) : (
                <Button
                  title="Cerrar definitivamente"
                  variant="secondary"
                  onPress={() => setAction({ store: open, kind: "terminate" })}
                />
              )}
            </View>

            {summary ? (
              <AdminStoreActions
                store={open}
                summary={summary}
                onLeave={leave}
                onChanged={() => void openStore(open)}
                onError={setError}
              />
            ) : null}

            <Button
              title="Nombre, logo y dirección"
              variant="secondary"
              onPress={() => void leave(`/admin/tienda-perfil?id=${encodeURIComponent(open.id)}`)}
            />
            <Button
              title="Editar información pública"
              variant="secondary"
              onPress={() =>
                void leave(
                  `/admin/tienda-info?id=${encodeURIComponent(open.id)}&name=${encodeURIComponent(open.name)}`,
                )
              }
            />

            <Text style={styles.heading}>Equipo</Text>
            {members.length ? (
              members.map((item) => (
                <View key={item.id} style={styles.memberRow}>
                  <View style={styles.flex}>
                    <Text style={styles.cardTitle}>{personName(item.member ?? {})}</Text>
                    <Text style={styles.muted}>{item.member?.email}</Text>
                  </View>
                  <StatusBadge label={memberRoleLabel(item)} tone="neutral" />
                  {item.is_owner ? null : (
                    <Button
                      title="Hacer propietario"
                      variant="secondary"
                      disabled={busy}
                      onPress={() => void makeOwner(open, item)}
                    />
                  )}
                </View>
              ))
            ) : teamState === "failed" ? (
              <Button
                title="Reintentar cargar equipo"
                variant="secondary"
                onPress={() => void openStore(open)}
              />
            ) : (
              <Text style={styles.muted}>
                {teamState === "loading" ? "Cargando el equipo…" : "Sin miembros."}
              </Text>
            )}

            {summary && !summary.has_owner && open.status !== "terminated" ? (
              <>
                <Text style={styles.heading}>Sin propietario</Text>
                <Text style={styles.muted}>
                  {summary.owner_invite
                    ? `Invitación para ${summary.owner_invite.email}, ${
                        Date.parse(summary.owner_invite.expires_at) > Date.now()
                          ? `válida hasta el ${shortDate(summary.owner_invite.expires_at)}`
                          : "ya caducada"
                      }. Para invitar a otra persona, escribe su correo abajo.`
                    : "Escribe abajo el correo de quien será propietario."}
                </Text>
                <Button
                  title={
                    inviteEmail.trim() || !summary.owner_invite
                      ? "Invitar como propietario"
                      : "Volver a enviar la invitación"
                  }
                  variant="secondary"
                  loading={busy}
                  disabled={!inviteEmail.trim() && !summary.owner_invite}
                  onPress={() =>
                    void inviteOwner(
                      open,
                      inviteEmail.trim().toLowerCase() || summary.owner_invite!.email,
                    )
                  }
                />
              </>
            ) : null}
            {teamState === "ready" && open.status !== "terminated" ? (
              <>
                <Text style={styles.heading}>Invitar a la tienda</Text>
                <TextInput
                  value={inviteEmail}
                  onChangeText={setInviteEmail}
                  onFocus={() => void suggestPeople()}
                  editable={!busy}
                  placeholder="Buscar por nombre o escribir un correo"
                  placeholderTextColor={theme.muted}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  accessibilityLabel="Correo de la persona a invitar"
                  style={styles.input}
                />
                {directory && !busy ? (
                  <DirectorySuggestions
                    query={inviteEmail}
                    people={directory}
                    excluded={teamEmails}
                    select={(email) => {
                      setInviteEmail(email);
                      setError("");
                    }}
                  />
                ) : null}
                <Text style={styles.muted}>Elige el rol que tendrá en {open.name}.</Text>
                <PillGroup
                  accessibilityLabel="Rol en la tienda"
                  value={inviteRole}
                  onChange={setInviteRole}
                  options={STORE_ROLES}
                />
                <Button
                  title="Invitar a la tienda"
                  disabled={!inviteRole || !inviteEmail.trim()}
                  variant="secondary"
                  onPress={() => void inviteMember(open)}
                  loading={busy}
                />
              </>
            ) : null}
            <View style={styles.apart}>
              <Button
                title="Eliminar tienda"
                variant="danger"
                onPress={() => void openRemoval(open)}
              />
            </View>
          </View>
        </ManagementPanel>
      ) : null}

      {creating ? (
        <AdminNewStore
          onClose={() => setCreating(false)}
          onCreated={(store) => {
            setCreating(false);
            setNotice(`${store.name} ya está abierta. Hemos invitado a su propietario.`);
            void load();
          }}
        />
      ) : null}

      {removal ? (
        <ManagementPanel
          wide={false}
          title={`Eliminar ${removal.store.name}`}
          onClose={() => setRemoval(null)}
        >
          <View style={styles.sheet}>
            {error ? (
              <Text accessibilityRole="alert" style={[styles.muted, { color: theme.error }]}>
                {error}
              </Text>
            ) : null}
            {!removal.check ? (
              <Text style={styles.muted}>Comprobando si se puede eliminar…</Text>
            ) : !removal.check.can_delete ? (
              <>
                <Text style={styles.muted}>{removal.check.reason}</Text>
                <View style={styles.actions}>
                  <Button title="Cancelar" variant="secondary" onPress={() => setRemoval(null)} />
                  {removal.store.status !== "terminated" ? (
                    <Button
                      title="Cerrar definitivamente"
                      onPress={() => {
                        const store = removal.store;
                        setRemoval(null);
                        setAction({ store, kind: "terminate" });
                      }}
                    />
                  ) : null}
                </View>
              </>
            ) : (
              <>
                <Text style={styles.muted}>
                  Se borra la tienda y su equipo pierde el acceso. Sus {removal.check.offers}{" "}
                  ofertas dejan de venderse y sus productos propios quedan como borrador. No se
                  puede deshacer.
                </Text>
                <Text style={styles.muted}>Escribe «{removal.store.name}» para confirmar.</Text>
                <TextInput
                  value={confirmName}
                  onChangeText={setConfirmName}
                  placeholder={removal.store.name}
                  placeholderTextColor={theme.muted}
                  accessibilityLabel="Nombre de la tienda para confirmar"
                  autoCapitalize="none"
                  style={styles.input}
                />
                <View style={styles.actions}>
                  <Button title="Cancelar" variant="secondary" onPress={() => setRemoval(null)} />
                  <Button
                    title={busy ? "Eliminando…" : "Eliminar definitivamente"}
                    variant="danger"
                    disabled={
                      busy ||
                      confirmName.trim().toLowerCase() !== removal.store.name.trim().toLowerCase()
                    }
                    onPress={() => void removeStore()}
                  />
                </View>
              </>
            )}
          </View>
        </ManagementPanel>
      ) : null}

      {action ? (
        <ManagementPanel
          wide={false}
          title={ACTION_COPY[action.kind].title}
          onClose={() => setAction(null)}
        >
          <View style={styles.sheet}>
            <Text style={styles.muted}>
              {action.store.name}: {ACTION_COPY[action.kind].message}
            </Text>
            {(action.kind === "suspend" || action.kind === "terminate") && summary?.orders.open ? (
              <>
                <Text style={styles.warning}>
                  {summary.orders.open === 1
                    ? "Tiene 1 pedido sin entregar."
                    : `Tiene ${summary.orders.open} pedidos sin entregar.`}{" "}
                  {action.kind === "suspend"
                    ? "Su equipo podrá terminarlos."
                    : "Si la cierras, solo podrás terminarlos tú desde Pedidos."}
                </Text>
                <Button
                  title="Ver sus pedidos"
                  variant="secondary"
                  onPress={() => {
                    setAction(null);
                    void leave(`/admin/pedidos?tienda=${action.store.id}`);
                  }}
                />
              </>
            ) : null}
            {action.kind === "suspend" ||
            action.kind === "terminate" ||
            action.kind === "reject" ? (
              <TextInput
                value={reason}
                onChangeText={setReason}
                maxLength={300}
                multiline
                placeholder={
                  action.kind === "reject"
                    ? "Qué tiene que corregir"
                    : "Motivo (lo verá el equipo de la tienda)"
                }
                placeholderTextColor={theme.muted}
                accessibilityLabel="Motivo, lo verá el equipo de la tienda"
                style={[styles.input, styles.multiline]}
              />
            ) : null}
            <View style={styles.actions}>
              <Button title="Cancelar" variant="secondary" onPress={() => setAction(null)} />
              <Button
                title="Confirmar"
                disabled={action.kind === "reject" && reason.trim().length < 5}
                onPress={() => void runAction()}
              />
            </View>
          </View>
        </ManagementPanel>
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    toolbar: { gap: 12, marginBottom: 14 },
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    storeText: { flex: 1, minWidth: 0, gap: 2 },
    storeName: { flexDirection: "row", alignItems: "center", gap: 9, flexShrink: 1 },
    cardTop: {
      flexDirection: "row",
      alignItems: "center",
      flexWrap: "wrap",
      gap: 6,
      justifyContent: "space-between",
    },
    cardTopStacked: { flexDirection: "column", alignItems: "flex-start" },
    cardTitle: { color: theme.text, fontSize: 16, fontWeight: "700", flexShrink: 1 },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18, marginTop: 4 },
    sheet: { gap: 10, padding: 16 },
    actions: { flexDirection: "row", gap: 10, flexWrap: "wrap", marginTop: 4 },
    heading: { color: theme.text, fontSize: 16, fontWeight: "700", marginTop: 14 },
    memberRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: 10,
      paddingVertical: 6,
    },
    flex: { flex: 1, minWidth: 140 },
    warning: { color: theme.warning, fontSize: 14, lineHeight: 20 },
    apart: { marginTop: 18, alignItems: "flex-start" },
    input: theme.field,
    multiline: { minHeight: 88, paddingVertical: 10, textAlignVertical: "top" },
  });
