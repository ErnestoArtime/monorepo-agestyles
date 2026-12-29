import { useDialog } from "@agestyles/ui-native";
import { apiMessage, explainError } from "@agestyles/api-client/error-cause";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNotice } from "../../hooks/use-notice";
import { Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { Icon } from "@agestyles/icons";
import { OperationList, Section } from "../../components/operation-list";
import { useBusiness } from "../../context/business-context";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { ADMINISTRATION_ROLE } from "../../lib/roles";
import { managesStore } from "../../lib/sections";

type SellerMember = {
  id: string;
  is_owner?: boolean;
  role_id: string;
  member?: {
    id?: string;
    email?: string;
    first_name?: string | null;
    last_name?: string | null;
  };
};

type Invite = { id: string; email: string; role_id: string; expires_at?: string | null };
type SellerMembersResponse = { seller_members: SellerMember[] };

/** What each role may do, as `seller-permissions` grants it on the server. */
const roles = [
  {
    id: "role_seller_inventory_management",
    icon: "warehouse",
    label: "Gestor de inventario",
    detail: "Ajusta las existencias. No ve pedidos ni precios.",
  },
  {
    id: "role_seller_order_management",
    icon: "list",
    label: "Gestor de pedidos",
    detail:
      "Prepara pedidos, registra cobros y responde opiniones. No cambia precios ni existencias.",
  },
  {
    id: "role_seller_accounting",
    icon: "chart",
    label: "Contabilidad",
    detail: "Consulta ventas y productos. No cambia nada.",
  },
  {
    id: "role_seller_support",
    icon: "eye",
    label: "Solo lectura",
    detail: "Ve pedidos, productos e inventario. No cambia nada.",
  },
  {
    id: ADMINISTRATION_ROLE,
    icon: "shieldCheck",
    label: "Administración",
    detail: "Lleva la tienda contigo: productos, pedidos, equipo y cómo te pagan.",
  },
] as const;

function roleName(roleId: string) {
  return roles.find(({ id }) => id === roleId)?.label ?? "Miembro";
}

function normalizeSearch(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function memberName(member: SellerMember) {
  const fullName = [member.member?.first_name, member.member?.last_name].filter(Boolean).join(" ");
  return fullName || member.member?.email || "Miembro de tienda";
}

export default function TeamScreen() {
  const theme = useBusinessTheme();
  const dialog = useDialog();
  const { fontScale } = useWindowDimensions();
  const [available, setAvailable] = useState(0);
  const split = available >= 760 * fontScale;
  const [inviting, setInviting] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [search, setSearch] = useState("");
  const query = normalizeSearch(search.trim());

  const styles = createStyles(theme);
  const { seller, member, request } = useBusiness();
  const [members, setMembers] = useState<SellerMember[]>([]);
  const visible = members.filter((person) =>
    normalizeSearch(
      [
        memberName(person),
        person.member?.email,
        person.is_owner ? "Propietario" : roleName(person.role_id),
      ].join(" "),
    ).includes(query),
  );
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<string>(roles[0].id);
  const [rolePicker, setRolePicker] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();

  const canManageMembers = Boolean(member?.is_owner || member?.permissions?.members === "manage");
  const membersPath = useMemo(
    () => (seller ? `/vendor/sellers/${seller.id}/members` : null),
    [seller],
  );

  const loadMembers = useCallback(async () => {
    if (!membersPath || !canManageMembers) {
      setMembers([]);
      setInvites([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const result = await request<SellerMembersResponse>(
        `${membersPath}?limit=50&fields=id,is_owner,role_id,member.id,member.email,member.first_name,member.last_name`,
      );
      setMembers(result.seller_members ?? []);
      // Without them, someone invited who has not accepted looked like never invited (AG-202).
      const pending = await request<{ member_invites?: Invite[] }>(
        `${membersPath}/invites?limit=50&fields=id,email,role_id,expires_at`,
      ).catch(() => ({ member_invites: [] }));
      setInvites(pending.member_invites ?? []);
    } catch (cause) {
      setError(explainError(cause, "No se pudo cargar el equipo de la tienda."));
    } finally {
      setLoading(false);
    }
  }, [canManageMembers, membersPath, request]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  // Only who already runs the store may share it; the server refuses anyone else.
  const offered = roles.filter(({ id }) => id !== ADMINISTRATION_ROLE || managesStore(member));

  /** «Administración» is almost everything the owner can do: it is not given by a slip. */
  async function agreed(roleId: string, who: string) {
    return (
      roleId !== ADMINISTRATION_ROLE ||
      (await dialog.confirm({
        tone: "warning",
        icon: "shieldCheck",
        title: `¿Dar la administración a ${who}?`,
        message:
          "Podrá cambiar productos, precios, equipo, los datos de la tienda y las cuentas donde te pagan. Dásela solo a alguien de confianza.",
        confirmLabel: "Dar administración",
      }))
    );
  }

  async function inviteMember() {
    const normalizedEmail = email.trim().toLowerCase();
    if (!membersPath || !normalizedEmail || !normalizedEmail.includes("@")) {
      setError("Escribe un correo electrónico válido.");
      return;
    }
    if (!(await agreed(inviteRole, normalizedEmail))) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await request(membersPath, "POST", { email: normalizedEmail, role_id: inviteRole });
      setEmail("");
      setInviting(false);
      setSearch("");
      setNotice("Invitación enviada por correo. Aparecerá en el equipo cuando la acepte.");
      await loadMembers();
    } catch (cause) {
      setError(apiMessage(cause) ?? explainError(cause, "No se pudo invitar a la persona."));
    } finally {
      setSaving(false);
    }
  }

  /** Sends an open invitation again, or withdraws it. */
  async function answerInvite(invite: Invite, method: "POST" | "DELETE") {
    if (method === "DELETE") {
      const accepted = await dialog.confirm({
        tone: "danger",
        icon: "user",
        title: `¿Retirar la invitación a ${invite.email}?`,
        message: "El enlace que recibió dejará de funcionar.",
        confirmLabel: "Retirar invitación",
      });
      if (!accepted) return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await request(`/vendor/agestyles/member-invites/${invite.id}`, method);
      setNotice(
        method === "POST"
          ? `Invitación reenviada a ${invite.email}. El enlace anterior ya no sirve.`
          : `Invitación a ${invite.email} retirada.`,
      );
      await loadMembers();
    } catch (cause) {
      setError(explainError(cause, "No se pudo cambiar la invitación."));
    } finally {
      setSaving(false);
    }
  }

  async function changeRole(target: SellerMember, roleId: string) {
    if (!membersPath || target.is_owner || target.role_id === roleId) return;
    if (!(await agreed(roleId, memberName(target)))) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await request(`${membersPath}/${target.id}`, "POST", { role_id: roleId });
      setRolePicker(null);
      setSelected(null);
      setNotice(`Permisos actualizados para ${memberName(target)}.`);
      await loadMembers();
    } catch (cause) {
      setError(apiMessage(cause) ?? explainError(cause, "No se pudo cambiar el rol."));
    } finally {
      setSaving(false);
    }
  }

  function revokeMember(target: SellerMember) {
    if (!membersPath || target.is_owner) return;
    void dialog
      .confirm({
        tone: "danger",
        icon: "user",
        title: `¿Quitar a ${memberName(target)} del equipo?`,
        message: `Perderá el acceso a ${seller?.name ?? "esta tienda"} desde ahora.`,
        confirmLabel: "Quitar del equipo",
      })
      .then((accepted) => {
        if (!accepted) return;
        setSaving(true);
        setError("");
        setNotice("");
        void request(`${membersPath}/${target.id}`, "DELETE")
          .then(async () => {
            setNotice(`Se revocó el acceso de ${memberName(target)}.`);
            await loadMembers();
          })
          .catch(() => setError("No se pudo revocar el acceso."))
          .finally(() => setSaving(false));
      });
  }

  if (!canManageMembers) {
    return (
      <OperationList
        title="Equipo y permisos"
        subtitle="Personas y permisos de esta tienda."
        loading={false}
        error=""
      >
        <View style={styles.accessNotice}>
          <Icon name="shieldCheck" color={theme.action} size={20} />
          <Text style={styles.accessText}>
            Solo el propietario y la administración de la tienda pueden cambiar el equipo.
          </Text>
        </View>
      </OperationList>
    );
  }

  const invitation = (
    <Section first title="Invitar a la tienda">
      <View style={styles.form}>
        <Text style={styles.label}>Correo electrónico</Text>
        <TextInput
          value={email}
          onChangeText={setEmail}
          placeholder="persona@ejemplo.com"
          placeholderTextColor={theme.placeholderText}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          accessibilityLabel="Correo electrónico de la persona invitada"
          style={styles.input}
        />
        <Text style={styles.label}>Permisos iniciales</Text>
        <View style={styles.roleChoices}>
          {offered.map((role) => (
            <RoleChoice
              key={role.id}
              role={role}
              selected={inviteRole === role.id}
              onPress={() => setInviteRole(role.id)}
            />
          ))}
        </View>
        <Pressable
          onPress={() => void inviteMember()}
          disabled={saving || loading}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.primaryButton,
            pressed && styles.pressed,
            (saving || loading) && styles.disabled,
          ]}
        >
          <Text style={styles.primaryText}>{saving ? "Guardando…" : "Crear invitación"}</Text>
        </Pressable>
      </View>
    </Section>
  );
  return (
    <OperationList
      title="Equipo y permisos"
      subtitle={`${seller?.name ?? "Tienda"} · administra quién puede acceder y qué tareas puede realizar.`}
      loading={loading}
      error={error}
      onRefresh={() => void loadMembers()}
    >
      {notice ? (
        <View style={styles.notice}>
          <Icon name="check" color={theme.success} size={20} />
          <Text style={styles.noticeText}>{notice}</Text>
        </View>
      ) : null}
      <View
        onLayout={(e) => setAvailable(e.nativeEvent.layout.width)}
        style={split ? styles.columns : undefined}
      >
        <View style={split ? styles.columnMembers : undefined}>
          <View style={styles.directoryHeader}>
            <Text style={styles.title} accessibilityRole="header">
              Miembros · {query ? `${visible.length} de ` : ""}
              {members.length}
            </Text>
            {!split && (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: inviting }}
                style={styles.inviteToggle}
                onPress={() => setInviting((v) => !v)}
              >
                <Icon name={inviting ? "close" : "plus"} color={theme.onAction} size={16} />
                <Text style={styles.primaryText}>{inviting ? "Cerrar" : "Invitar"}</Text>
              </Pressable>
            )}
          </View>
          {!split && inviting && <View style={{ marginBottom: 20 }}>{invitation}</View>}
          {invites.length ? (
            <View style={styles.pendingInvites}>
              <Text style={styles.title}>Invitaciones sin aceptar · {invites.length}</Text>
              {invites.map((invite) => (
                <View key={invite.id}>
                  <Text style={styles.empty}>
                    {invite.email} · {roleName(invite.role_id)}
                    {invite.expires_at && new Date(invite.expires_at) < new Date()
                      ? " · caducada"
                      : ""}
                  </Text>
                  <View style={styles.inviteActions}>
                    <Pressable
                      onPress={() => void answerInvite(invite, "POST")}
                      disabled={saving}
                      accessibilityRole="button"
                      accessibilityLabel={`Reenviar la invitación a ${invite.email}`}
                      style={styles.secondaryButton}
                    >
                      <Text style={styles.secondaryText}>Reenviar</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void answerInvite(invite, "DELETE")}
                      disabled={saving}
                      accessibilityRole="button"
                      accessibilityLabel={`Retirar la invitación a ${invite.email}`}
                      style={styles.revokeButton}
                    >
                      <Text style={styles.revokeText}>Retirar</Text>
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
          ) : null}
          <View style={styles.search}>
            <Icon name="search" size={18} color={theme.muted} />
            <TextInput
              style={styles.searchField}
              accessibilityLabel="Buscar miembros"
              placeholder="Nombre, correo o rol"
              placeholderTextColor={theme.muted}
              value={search}
              onChangeText={setSearch}
              autoCapitalize="none"
            />
            {search.length > 0 && (
              <Pressable
                accessibilityLabel="Limpiar búsqueda"
                accessibilityRole="button"
                hitSlop={10}
                onPress={() => setSearch("")}
              >
                <Icon name="close" color={theme.action} size={18} />
              </Pressable>
            )}
          </View>
          {members.length === 50 && (
            <Text style={styles.limit}>La búsqueda incluye los 50 miembros cargados.</Text>
          )}
          <View style={styles.directory}>
            {!visible.length && members.length > 0 && (
              <Text style={styles.empty}>Nadie coincide con la búsqueda.</Text>
            )}
            {members.length === 0 && !loading ? (
              <Text style={styles.empty}>Todavía no hay miembros en esta tienda.</Text>
            ) : null}
            {visible.map((person, i) => (
              <View key={person.id} style={[styles.memberCard, i > 0 && styles.divider]}>
                <Pressable
                  disabled={person.is_owner}
                  accessibilityRole={person.is_owner ? "text" : "button"}
                  accessibilityState={person.is_owner ? {} : { expanded: selected === person.id }}
                  onPress={() => {
                    setSelected(selected === person.id ? null : person.id);
                    setRolePicker(null);
                  }}
                  style={({ pressed }) => [styles.memberHeading, pressed && styles.pressed]}
                >
                  <View
                    style={[styles.avatar, person.is_owner && { backgroundColor: theme.action }]}
                  >
                    <Text style={[styles.avatarText, person.is_owner && { color: theme.onAction }]}>
                      {memberName(person)
                        .trim()
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((n) => n[0])
                        .join("")
                        .toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.memberInfo}>
                    <Text style={styles.memberName}>{memberName(person)}</Text>
                    {person.member?.email && person.member.email !== memberName(person) ? (
                      <Text style={styles.memberEmail}>{person.member.email}</Text>
                    ) : null}
                    <Text
                      style={[
                        styles.roleBadge,
                        person.is_owner && {
                          color: theme.success,
                          backgroundColor: theme.successSoft,
                        },
                      ]}
                    >
                      {person.is_owner ? "Propietario" : roleName(person.role_id)}
                    </Text>
                  </View>
                  <Icon
                    name={
                      person.is_owner
                        ? "shieldCheck"
                        : selected === person.id
                          ? "chevronUp"
                          : "chevronDown"
                    }
                    size={18}
                    color={person.is_owner ? theme.success : theme.muted}
                  />
                </Pressable>
                {selected === person.id && !person.is_owner ? (
                  <View style={styles.memberActions}>
                    <Pressable
                      onPress={() => setRolePicker(rolePicker === person.id ? null : person.id)}
                      disabled={saving}
                      accessibilityRole="button"
                      style={styles.secondaryButton}
                    >
                      <Text style={styles.secondaryText}>
                        {rolePicker === person.id ? "Cerrar" : "Cambiar permisos"}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => revokeMember(person)}
                      disabled={saving}
                      accessibilityRole="button"
                      style={styles.revokeButton}
                    >
                      <Text style={styles.revokeText}>Revocar acceso</Text>
                    </Pressable>
                  </View>
                ) : null}
                {rolePicker === person.id ? (
                  <View style={styles.roleChoices}>
                    {offered.map((role) => (
                      <RoleChoice
                        key={role.id}
                        role={role}
                        selected={person.role_id === role.id}
                        onPress={() => void changeRole(person, role.id)}
                      />
                    ))}
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        </View>
        {split && <View style={styles.columnInvite}>{invitation}</View>}
      </View>
      <View style={styles.accessNotice}>
        <Icon name="shieldCheck" color={theme.action} size={20} />
        <Text style={styles.accessText}>
          Selecciona a una persona para revisar sus permisos. El propietario conserva el control de
          la tienda.
        </Text>
      </View>
    </OperationList>
  );
}

function RoleChoice({
  role,
  selected,
  onPress,
}: {
  role: (typeof roles)[number];
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      style={({ pressed }) => [
        styles.roleChoice,
        selected && styles.roleChoiceSelected,
        pressed && styles.pressed,
      ]}
    >
      <Icon name={role.icon} size={19} color={selected ? theme.action : theme.muted} />
      <View style={styles.roleChoiceText}>
        <Text style={[styles.roleChoiceName, selected && styles.roleChoiceTextSelected]}>
          {role.label}
        </Text>
        <Text style={styles.roleChoiceDetail}>{role.detail}</Text>
      </View>
      {selected ? <Icon name="check" size={20} color={theme.action} /> : null}
    </Pressable>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    directoryHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 10,
      flexWrap: "wrap",
      marginBottom: 12,
    },
    title: { color: theme.text, fontWeight: "700", fontSize: 20, letterSpacing: -0.3 },
    inviteActions: { flexDirection: "row", gap: 9, paddingHorizontal: 15 },
    pendingInvites: { gap: 4, marginBottom: 16 },
    inviteToggle: {
      backgroundColor: theme.action,
      paddingHorizontal: 14,
      minHeight: 44,
      borderRadius: 12,
      alignItems: "center",
      flexDirection: "row",
      gap: 6,
    },
    search: {
      flexDirection: "row",
      alignItems: "center",
      gap: 9,
      paddingHorizontal: 14,
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      marginBottom: 14,
    },
    searchField: { flex: 1, minHeight: 46, color: theme.text, fontSize: 15 },
    limit: { fontSize: 13, color: theme.muted, marginBottom: 10 },
    directory: {
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 16,
      overflow: "hidden",
    },
    divider: { borderTopColor: theme.border, borderTopWidth: 1 },
    columns: { flexDirection: "row", alignItems: "flex-start", gap: 24 },
    columnInvite: { width: "42%", flexShrink: 0 },
    columnMembers: { flex: 1, minWidth: 0 },
    form: { padding: 16 },
    label: { color: theme.text, fontSize: 13, fontWeight: "600", marginBottom: 8, marginTop: 6 },
    input: {
      backgroundColor: theme.surface,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 11,
      minHeight: 48,
      paddingHorizontal: 13,
      color: theme.text,
      fontSize: 15,
      marginBottom: 13,
    },
    roleChoices: { gap: 8, marginVertical: 5 },
    roleChoice: {
      minHeight: 48,
      gap: 10,
      paddingVertical: 8,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 10,
      paddingHorizontal: 12,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: theme.surface,
    },
    roleChoiceSelected: { backgroundColor: theme.selectedSurface, borderColor: theme.action },
    roleChoiceText: { flex: 1, gap: 2 },
    roleChoiceName: { color: theme.text, fontSize: 14, fontWeight: "500" },
    roleChoiceDetail: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    roleChoiceTextSelected: { color: theme.action, fontWeight: "600" },
    primaryButton: {
      backgroundColor: theme.action,
      minHeight: 48,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 12,
    },
    primaryText: { color: theme.onAction, fontWeight: "600", fontSize: 14 },
    disabled: { opacity: 0.5 },
    pressed: { opacity: 0.72 },
    memberCard: {
      padding: 15,
    },
    memberHeading: { flexDirection: "row", alignItems: "center", gap: 11 },
    avatar: {
      width: 39,
      height: 39,
      borderRadius: 20,
      backgroundColor: theme.selectedSurface,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarText: { color: theme.action, fontSize: 15, fontWeight: "700" },
    memberInfo: { flex: 1 },
    memberName: { color: theme.text, fontSize: 16, fontWeight: "600" },
    memberEmail: { color: theme.muted, fontSize: 13, marginTop: 3 },
    roleBadge: {
      maxWidth: "100%",
      alignSelf: "flex-start",
      marginTop: 6,
      color: theme.action,
      backgroundColor: theme.selectedSurface,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 20,
      fontSize: 12,
      fontWeight: "600",
      overflow: "hidden",
    },
    memberActions: { flexWrap: "wrap", flexDirection: "row", gap: 9, marginTop: 13 },
    secondaryButton: {
      minHeight: 44,
      paddingHorizontal: 12,
      justifyContent: "center",
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 10,
    },
    secondaryText: { color: theme.action, fontSize: 12, fontWeight: "600" },
    revokeButton: { minHeight: 44, paddingHorizontal: 12, justifyContent: "center" },
    revokeText: { color: theme.error, fontSize: 12, fontWeight: "600" },

    empty: { padding: 15, color: theme.muted, fontSize: 14 },
    notice: {
      backgroundColor: theme.quietSurface,
      borderRadius: 12,
      flexDirection: "row",
      gap: 9,
      alignItems: "center",
      padding: 13,
      marginBottom: 2,
    },
    noticeText: { color: theme.text, flex: 1, fontSize: 13, lineHeight: 18 },
    accessNotice: {
      flexDirection: "row",
      gap: 10,
      alignItems: "center",
      backgroundColor: theme.quietSurface,
      borderRadius: 13,
      padding: 14,
      marginTop: 18,
    },
    accessText: { color: theme.text, flex: 1, fontSize: 13, lineHeight: 19 },
  });
