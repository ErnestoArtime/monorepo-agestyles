import { useCallback, useEffect, useMemo, useState } from "react";
import { useNotice } from "../../hooks/use-notice";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Icon } from "@agestyles/icons";
import { OperationList, Section } from "../../components/operation-list";
import { useBusiness } from "../../context/business-context";
import { confirmAction } from "../../lib/confirm";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { useResponsive } from "../../hooks/use-responsive";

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

type SellerMembersResponse = { seller_members: SellerMember[] };

const roles = [
  { id: "role_seller_inventory_management", icon: "warehouse", label: "Gestor de inventario" },
  { id: "role_seller_order_management", icon: "list", label: "Gestor de pedidos" },
  { id: "role_seller_accounting", icon: "chart", label: "Contabilidad" },
  { id: "role_seller_support", icon: "eye", label: "Solo lectura" },
] as const;

function roleName(roleId: string) {
  if (roleId === "role_seller_administration") return "Administración";
  return roles.find(({ id }) => id === roleId)?.label ?? "Miembro";
}

function memberName(member: SellerMember) {
  const fullName = [member.member?.first_name, member.member?.last_name].filter(Boolean).join(" ");
  return fullName || member.member?.email || "Miembro de tienda";
}

export default function TeamScreen() {
  const theme = useBusinessTheme();
  const { isWideWeb } = useResponsive();
  const styles = createStyles(theme);
  const { seller, member, request } = useBusiness();
  const [members, setMembers] = useState<SellerMember[]>([]);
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
    } catch {
      setError("No se pudo cargar el equipo de la tienda.");
    } finally {
      setLoading(false);
    }
  }, [canManageMembers, membersPath, request]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  async function inviteMember() {
    const normalizedEmail = email.trim().toLowerCase();
    if (!membersPath || !normalizedEmail || !normalizedEmail.includes("@")) {
      setError("Escribe un correo electrónico válido.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await request(membersPath, "POST", { email: normalizedEmail, role_id: inviteRole });
      setEmail("");
      setNotice("La invitación se creó correctamente.");
      await loadMembers();
    } catch {
      setError("No se pudo invitar a la persona.");
    } finally {
      setSaving(false);
    }
  }

  async function changeRole(target: SellerMember, roleId: string) {
    if (!membersPath || target.is_owner) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await request(`${membersPath}/${target.id}`, "POST", { role_id: roleId });
      setRolePicker(null);
      setNotice(`Permisos actualizados para ${memberName(target)}.`);
      await loadMembers();
    } catch {
      setError("No se pudo cambiar el rol.");
    } finally {
      setSaving(false);
    }
  }

  function revokeMember(target: SellerMember) {
    if (!membersPath || target.is_owner) return;
    void confirmAction(
      `¿Quitar a ${memberName(target)} de ${seller?.name ?? "esta tienda"}? Perderá el acceso.`,
      "Revocar",
    ).then((accepted) => {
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
        title="Equipo"
        subtitle="Personas y permisos de esta tienda."
        loading={false}
        error=""
      >
        <View style={styles.accessNotice}>
          <Icon name="shieldCheck" color={theme.action} size={20} />
          <Text style={styles.accessText}>
            Solo el propietario puede administrar los miembros. La tienda aplica los permisos en el
            servidor.
          </Text>
        </View>
      </OperationList>
    );
  }

  return (
    <OperationList
      title="Equipo"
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
      <View style={isWideWeb ? styles.columns : undefined}>
        <View style={isWideWeb ? styles.columnInvite : undefined}>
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
                {roles.map((role) => (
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
        </View>
        <View style={isWideWeb ? styles.columnMembers : undefined}>
          <Section title={`Miembros (${members.length})`}>
            {members.length === 0 && !loading ? (
              <Text style={styles.empty}>Todavía no hay miembros en esta tienda.</Text>
            ) : null}
            {members.map((person) => (
              <View key={person.id} style={styles.memberCard}>
                <View style={styles.memberHeading}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>
                      {memberName(person).slice(0, 1).toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.memberInfo}>
                    <Text style={styles.memberName}>{memberName(person)}</Text>
                    {person.member?.email ? (
                      <Text style={styles.memberEmail}>{person.member.email}</Text>
                    ) : null}
                  </View>
                  <Text style={styles.roleBadge}>
                    {person.is_owner ? "Propietario" : roleName(person.role_id)}
                  </Text>
                </View>
                {!person.is_owner ? (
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
                ) : (
                  <Text style={styles.ownerNote}>
                    El propietario mantiene el control de esta tienda.
                  </Text>
                )}
                {rolePicker === person.id ? (
                  <View style={styles.roleChoices}>
                    {roles.map((role) => (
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
          </Section>
        </View>
      </View>
      <View style={styles.accessNotice}>
        <Icon name="shieldCheck" color={theme.action} size={20} />
        <Text style={styles.accessText}>
          Los permisos se vuelven a validar en el servidor en cada operación.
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
      <Text style={[styles.roleChoiceText, selected && styles.roleChoiceTextSelected]}>
        {role.label}
      </Text>
      {selected ? <Icon name="check" size={20} color={theme.action} /> : null}
    </Pressable>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    columns: { flexDirection: "row", alignItems: "flex-start", gap: 24 },
    columnInvite: { width: 400, flexShrink: 0 },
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
    roleChoiceText: { flex: 1, color: theme.text, fontSize: 14 },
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
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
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
    memberName: { color: theme.text, fontSize: 14, fontWeight: "600" },
    memberEmail: { color: theme.muted, fontSize: 12, marginTop: 3 },
    roleBadge: {
      color: theme.action,
      backgroundColor: theme.selectedSurface,
      paddingHorizontal: 9,
      paddingVertical: 6,
      borderRadius: 20,
      fontSize: 11,
      fontWeight: "600",
      overflow: "hidden",
    },
    memberActions: { flexWrap: "wrap", flexDirection: "row", gap: 9, marginTop: 13 },
    secondaryButton: {
      minHeight: 40,
      paddingHorizontal: 12,
      justifyContent: "center",
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 10,
    },
    secondaryText: { color: theme.action, fontSize: 12, fontWeight: "600" },
    revokeButton: { minHeight: 40, paddingHorizontal: 12, justifyContent: "center" },
    revokeText: { color: theme.error, fontSize: 12, fontWeight: "600" },
    ownerNote: { color: theme.muted, fontSize: 12, marginTop: 11 },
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
