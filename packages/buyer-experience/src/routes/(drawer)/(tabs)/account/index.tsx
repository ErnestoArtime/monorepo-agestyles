import { apiMessage, explainError } from "@agestyles/api-client/error-cause";
import { palette } from "@agestyles/design-tokens";
import { useSectionHeader } from "../../../../components/use-section-header";
import { HAVANA_COUNTRY_CODE } from "@agestyles/api-client/havana";
import { Icon } from "@agestyles/icons";
import type { BuyerOrderGroup } from "@agestyles/api-client/buyer-orders";
import { useOptionalNotifications } from "@agestyles/features-notifications";
import {
  useToast,
  AppSwitch,
  BottomSheet,
  Button as UiButton,
  ConfirmDialog,
  SkeletonBlock,
  SkeletonCards,
  SkeletonRows,
} from "@agestyles/ui-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import {
  AccountIdentity,
  AccountLink,
  AccountNav,
  SignOutButton,
} from "../../../../components/account/account-nav";
import { FormField } from "../../../../components/account/form-field";
import { OrderGroupRow } from "../../../../components/account/order-group-row";
import { loadOrderGroups } from "../../../../lib/order-groups";
import { validPhone } from "../../../../lib/delivery-validation";
import { AddressForm } from "../../../../components/checkout/address-form";
import { Button } from "../../../../components/ui/button";
import { buyerHref, buyerPath } from "../../../../config";
import { Colors } from "../../../../constants/theme";
import { useCustomer } from "../../../../context/customer-context";
import { SessionUnreachable } from "../../../../components/session-unreachable";
import { useColorScheme } from "../../../../hooks/use-color-scheme";
import { useResponsive } from "../../../../hooks/use-responsive";
import {
  addressSummary,
  EMPTY_ADDRESS,
  fieldsFromSaved,
  missingAddressField,
  useSavedAddresses,
  type AddressFields,
  type SavedAddress,
} from "../../../../lib/addresses";

type Section = "resumen" | "datos" | "direcciones";
type Palette = (typeof Colors)[keyof typeof Colors];

const SECTIONS: { value: Section; label: string }[] = [
  { value: "resumen", label: "Resumen" },
  { value: "datos", label: "Datos personales" },
  { value: "direcciones", label: "Direcciones de entrega" },
];

/**
 * «Mi cuenta»: horizontal account links on wide browsers and summary first on phones.
 */
export default function AccountScreen() {
  const { customer, loading, unreachable } = useCustomer();
  const colors = Colors[useColorScheme() ?? "light"];
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { isWideWeb } = useResponsive();
  const params = useLocalSearchParams<{ seccion?: string }>();
  const section: Section = SECTIONS.some((s) => s.value === params.seccion)
    ? (params.seccion as Section)
    : "resumen";
  const unread = useOptionalNotifications()?.unreadCount ?? 0;
  const addressBook = useSavedAddresses();

  const go = (next: Section) =>
    router.setParams({ seccion: next === "resumen" ? undefined : next } as never);

  const backToAccount = useCallback(() => router.setParams({ seccion: undefined } as never), []);
  useSectionHeader(
    customer && section !== "resumen"
      ? SECTIONS.find((item) => item.value === section)!.label
      : null,
    "Mi cuenta",
    backToAccount,
  );

  if (loading) {
    return (
      <ScrollView contentContainerStyle={[styles.page, { backgroundColor: colors.background }]}>
        <View style={styles.stack} accessibilityLabel="Cargando tu cuenta">
          <SkeletonBlock width="40%" height={30} />
          <SkeletonBlock width="65%" height={14} />
          <SkeletonRows rows={3} />
          <SkeletonCards count={2} />
        </View>
      </ScrollView>
    );
  }

  if (unreachable) return <SessionUnreachable />;
  if (!customer) {
    return (
      <ScrollView contentContainerStyle={[styles.page, styles.signedOutPage]}>
        <View style={[styles.card, styles.signedOut]}>
          <View style={styles.avatarLarge}>
            <Icon name="user" size={28} color={palette.white} />
          </View>
          <Text style={[styles.h1, { textAlign: "center" }]}>Tu cuenta de AgeStyles</Text>
          <Text style={[styles.body, { textAlign: "center", color: colors.icon }]}>
            Guarda tus direcciones y sigue tus pedidos desde un solo lugar.
          </Text>
          <Button
            title="Iniciar sesión"
            onPress={() => router.push(buyerHref("/(drawer)/(tabs)/account/login"))}
          />
          <Button
            title="Crear una cuenta"
            variant="secondary"
            onPress={() => router.push(buyerHref("/(drawer)/(tabs)/account/register"))}
          />
        </View>
      </ScrollView>
    );
  }

  const content =
    section === "datos" ? (
      <ProfileSection styles={styles} />
    ) : section === "direcciones" ? (
      <AddressesSection key={customer.id} styles={styles} colors={colors} book={addressBook} />
    ) : (
      <SummarySection
        key={customer.id}
        styles={styles}
        colors={colors}
        book={addressBook}
        onOpen={go}
      />
    );

  return (
    <ScrollView
      key={section}
      contentContainerStyle={[styles.page, { backgroundColor: colors.background }]}
      keyboardShouldPersistTaps="handled"
    >
      {isWideWeb ? (
        <View style={styles.columns}>
          <AccountNav
            page={section}
            onOpen={(page) => {
              const inside = SECTIONS.some(({ value }) => value === page);
              if (inside) go(page as Section);
              return inside;
            }}
          />
          <View style={styles.main}>{content}</View>
        </View>
      ) : (
        <View style={styles.stack}>
          {section === "resumen" ? <AccountIdentity /> : null}
          {content}
          {section === "resumen" ? (
            <View style={styles.card}>
              <AccountLink label="Datos personales" icon="user" onPress={() => go("datos")} />
              <AccountLink
                icon="bell"
                label="Avisos"
                badge={unread}
                onPress={() => router.push(buyerHref("/notifications"))}
              />
              <AccountLink
                icon="settings"
                label="Preferencias de avisos"
                onPress={() => router.push(buyerHref("/notification-preferences"))}
              />
              <View style={styles.separator} />
              <SignOutButton />
            </View>
          ) : null}
        </View>
      )}
    </ScrollView>
  );
}

function SummarySection({
  styles,
  colors,
  book,
  onOpen,
}: {
  styles: ReturnType<typeof createStyles>;
  colors: Palette;
  book: ReturnType<typeof useSavedAddresses>;
  onOpen: (section: Section) => void;
}) {
  const [attempt, retry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [orders, setOrders] = useState<BuyerOrderGroup[] | null>(null);
  const seen = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (seen.current) retry((value) => value + 1);
      seen.current = true;
    }, []),
  );
  useEffect(() => {
    let active = true;
    setFailed(false);
    loadOrderGroups({ limit: 3 })
      .then((groups) => active && setOrders(groups))
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [attempt]);
  const { addresses } = book;
  const main = addresses[0];

  return (
    <View style={styles.stack}>
      <View style={styles.stackSmall}>
        <View style={styles.cardHeader}>
          <Text style={styles.h2}>Pedidos recientes</Text>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Ver todos los pedidos"
            style={styles.seeAll}
            onPress={() => router.push(buyerHref("/(drawer)/(tabs)/account/orders"))}
          >
            <Text style={styles.link}>Ver todos</Text>
          </Pressable>
        </View>
        {failed ? (
          <View style={styles.card}>
            <Text accessibilityRole="alert" style={styles.muted}>
              No pudimos cargar tus pedidos.
            </Text>
            <Button variant="secondary" title="Reintentar" onPress={() => retry((n) => n + 1)} />
          </View>
        ) : orders === null ? (
          <SkeletonRows rows={2} />
        ) : orders.length ? (
          <View style={styles.stackSmall}>
            {orders.map((group) => (
              <OrderGroupRow key={group.id} group={group} />
            ))}
          </View>
        ) : (
          <View style={styles.emptyRow}>
            <Text style={styles.muted}>Todavía no has hecho ninguna compra.</Text>
            <Pressable
              accessibilityRole="link"
              onPress={() =>
                router.navigate({
                  pathname: buyerPath("/(drawer)/(tabs)/(home)"),
                  params: { filtro: "todos" },
                } as never)
              }
            >
              <Text style={styles.link}>Explorar catálogo</Text>
            </Pressable>
          </View>
        )}
      </View>

      <Pressable
        accessibilityRole="link"
        onPress={() => onOpen("direcciones")}
        style={({ pressed }) => [styles.card, styles.addressLink, pressed && { opacity: 0.72 }]}
      >
        <View style={styles.pin}>
          <Icon name="mapPin" size={20} color={colors.tint} />
        </View>
        <View style={[styles.flex, styles.heading]}>
          <Text style={styles.h2}>Dirección de entrega</Text>
          {book.loading ? (
            <SkeletonRows rows={1} />
          ) : book.error ? (
            <Text style={styles.error}>{book.error}</Text>
          ) : main ? (
            <Text style={styles.muted} numberOfLines={3}>
              {main.address_name ? main.address_name + " · " : ""}
              {addressSummary(main)}
            </Text>
          ) : (
            <Text style={styles.link}>Añadir dirección</Text>
          )}
          {addresses.length > 1 ? (
            <Text style={styles.link}>Ver las {addresses.length} direcciones</Text>
          ) : null}
        </View>
        <Icon name="chevronRight" size={17} color={colors.icon} />
      </Pressable>
    </View>
  );
}

function ProfileSection({ styles }: { styles: ReturnType<typeof createStyles> }) {
  const colors = Colors[useColorScheme() ?? "light"];
  const { customer, updateProfile } = useCustomer();
  const [firstName, setFirstName] = useState(customer?.first_name ?? "");
  const [lastName, setLastName] = useState(customer?.last_name ?? "");
  const [phone, setPhone] = useState(customer?.phone ?? "");
  const [saving, setSaving] = useState(false);

  const toast = useToast();
  const { isWideWeb } = useResponsive();

  const save = async () => {
    if (!firstName.trim()) {
      toast.show("Escribe tu nombre.", "error");
      return;
    }
    if (phone.trim() && !validPhone(phone)) {
      toast.show("Escribe un teléfono válido, por ejemplo 5 123 4567.", "error");
      return;
    }
    setSaving(true);

    try {
      await updateProfile({ firstName, lastName, phone });
      toast.show("Datos personales guardados");
    } catch (cause) {
      toast.show(
        explainError(cause, "No se pudieron guardar tus datos. Inténtalo de nuevo."),
        "error",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.stack, styles.narrow]}>
      <View style={styles.heading}>
        {isWideWeb && <Text style={styles.h1}>Datos personales</Text>}
        <View style={styles.addressTitle}>
          <View style={styles.pin}>
            <Icon name="userCircle" size={22} color={colors.tint} />
          </View>
          <Text style={[styles.muted, styles.flex]}>Datos de contacto para tus pedidos.</Text>
        </View>
      </View>
      <View style={[styles.card, styles.form]}>
        <View style={styles.formRow}>
          <View style={styles.formCell}>
            <FormField
              label="Nombre"
              value={firstName}
              onChangeText={setFirstName}
              autoComplete="given-name"
            />
          </View>
          <View style={styles.formCell}>
            <FormField
              label="Apellidos"
              value={lastName}
              onChangeText={setLastName}
              autoComplete="family-name"
            />
          </View>
        </View>
        <FormField
          label="Teléfono"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          autoComplete="tel"
        />
        <FormField
          label="Correo electrónico"
          value={customer?.email ?? ""}
          editable={false}
          style={{ opacity: 0.6 }}
          accessibilityHint="El correo con el que entras no se puede cambiar aquí"
        />

        <View style={styles.actionsRow}>
          <Button title="Guardar cambios" loading={saving} onPress={() => void save()} />
        </View>
      </View>
      <ChangePassword styles={styles} />
      <DeleteAccount styles={styles} />
    </View>
  );
}

/** The password, with the current one: until now it took signing out and an email (AG-304). */
function ChangePassword({ styles }: { styles: ReturnType<typeof createStyles> }) {
  const { changePassword } = useCustomer();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeated, setRepeated] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const nextField = useRef<TextInput>(null);
  const repeatedField = useRef<TextInput>(null);

  const close = () => {
    setOpen(false);
    setCurrent("");
    setNext("");
    setRepeated("");
    setError("");
  };
  const save = async () => {
    if (saving) return;
    if (!current) return setError("Escribe tu contraseña actual.");
    if (next.length < 8) return setError("La contraseña nueva debe tener al menos 8 caracteres.");
    if (next !== repeated) return setError("Las contraseñas nuevas no coinciden.");
    setSaving(true);
    setError("");
    try {
      const stays = await changePassword(current, next);
      close();
      toast.show(
        stays
          ? "Contraseña cambiada. Cerramos la sesión en tus otros dispositivos."
          : "Contraseña cambiada. Entra con la nueva.",
      );
    } catch (cause) {
      setError(
        apiMessage(cause) ??
          explainError(cause, "No se pudo cambiar la contraseña. Inténtalo de nuevo."),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.card, styles.form]}>
      <Text style={styles.body}>Contraseña</Text>
      <Text style={styles.muted}>
        Al cambiarla se cierra la sesión en los demás dispositivos donde hayas entrado.
      </Text>
      {open ? (
        <>
          <FormField
            label="Contraseña actual"
            value={current}
            onChangeText={setCurrent}
            secureTextEntry
            autoFocus
            autoCapitalize="none"
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => nextField.current?.focus()}
          />
          <FormField
            ref={nextField}
            label="Contraseña nueva"
            placeholder="Al menos 8 caracteres"
            value={next}
            onChangeText={setNext}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => repeatedField.current?.focus()}
          />
          <FormField
            ref={repeatedField}
            label="Repite la contraseña nueva"
            value={repeated}
            onChangeText={setRepeated}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="go"
            onSubmitEditing={() => void save()}
          />
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : null}
        </>
      ) : null}
      <View style={styles.actionsRow}>
        {open ? (
          <>
            <Button title="Cancelar" variant="secondary" disabled={saving} onPress={close} />
            <Button title="Guardar contraseña" loading={saving} onPress={() => void save()} />
          </>
        ) : (
          <Button title="Cambiar contraseña" variant="secondary" onPress={() => setOpen(true)} />
        )}
      </View>
    </View>
  );
}

/** Deleting the account from the app and from the web, as Google Play asks (AG-215). */
function DeleteAccount({ styles }: { styles: ReturnType<typeof createStyles> }) {
  const { deleteAccount } = useCustomer();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  const close = () => {
    if (deleting) return;
    setOpen(false);
    setPassword("");
    setError("");
  };
  const confirm = async () => {
    if (!password) return setError("Escribe tu contraseña para confirmar.");
    setDeleting(true);
    setError("");
    try {
      await deleteAccount(password);
      toast.show("Tu cuenta se ha borrado");
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "";
      setError(
        /contraseña|gestiona una tienda/.test(text)
          ? text
          : explainError(cause, "No se pudo borrar la cuenta. Inténtalo de nuevo."),
      );
      setDeleting(false);
    }
  };

  return (
    <View style={[styles.card, styles.form]}>
      <Text style={styles.body}>Borrar la cuenta</Text>
      <Text style={styles.muted}>
        Se eliminan tus datos personales, direcciones y avisos. No se puede deshacer.
      </Text>
      <View style={styles.actionsRow}>
        <Button title="Borrar mi cuenta" variant="secondary" onPress={() => setOpen(true)} />
      </View>
      <BottomSheet
        visible={open}
        onClose={close}
        title="¿Borrar tu cuenta?"
        footer={
          <View style={{ gap: 10 }}>
            {error ? (
              <Text accessibilityRole="alert" style={[styles.body, styles.danger]}>
                {error}
              </Text>
            ) : null}
            <UiButton
              title="Borrar para siempre"
              variant="danger"
              loading={deleting}
              onPress={() => void confirm()}
            />
            <UiButton
              title="Conservar mi cuenta"
              variant="secondary"
              disabled={deleting}
              onPress={close}
            />
          </View>
        }
      >
        <Text style={styles.body}>
          Se borran tu nombre, correo, teléfono, direcciones, tiendas seguidas y avisos.
        </Text>
        <Text style={styles.body}>
          Las tiendas conservan los pedidos sin tu nombre. Si tienes alguno en camino, guardan los
          datos de entrega hasta terminarlo, como mucho 60 días.
        </Text>
        <FormField
          label="Contraseña"
          value={password}
          onChangeText={(value) => {
            setPassword(value);
            setError("");
          }}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="current-password"
        />
      </BottomSheet>
    </View>
  );
}

function AddressesSection({
  styles,
  colors,
  book,
}: {
  styles: ReturnType<typeof createStyles>;
  colors: Palette;
  book: ReturnType<typeof useSavedAddresses>;
}) {
  const { customer } = useCustomer();
  const [deleting, setDeleting] = useState<SavedAddress | null>(null);
  const [changing, setChanging] = useState<string | null>(null);
  const [editing, setEditing] = useState<SavedAddress | "new" | null>(null);
  const [fields, setFields] = useState<AddressFields>(EMPTY_ADDRESS);
  const [label, setLabel] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const { isWideWeb } = useResponsive();

  const open = (target: SavedAddress | "new") => {
    setEditing(target);

    if (target === "new") {
      setFields({
        ...EMPTY_ADDRESS,
        firstName: customer?.first_name ?? "",
        lastName: customer?.last_name ?? "",
        phone: customer?.phone ?? "",
        countryCode: HAVANA_COUNTRY_CODE,
      });
      setLabel("");
      setIsDefault(book.addresses.length === 0);
    } else {
      setFields(fieldsFromSaved(target));
      setLabel(target.address_name ?? "");
      setIsDefault(Boolean(target.is_default_shipping));
    }
  };
  const set = (field: keyof AddressFields) => (value: string) =>
    setFields((current) => ({ ...current, [field]: value }));

  const save = async () => {
    const missing = missingAddressField(fields);
    if (missing) {
      toast.show(missing, "error");
      return;
    }
    setSaving(true);

    try {
      await book.save(fields, {
        id: editing && editing !== "new" ? editing.id : undefined,
        name: label,
        isDefault,
      });
      setEditing(null);
      toast.show("Dirección guardada");
    } catch (cause) {
      toast.show(
        explainError(cause, "No se pudo guardar la dirección. Inténtalo de nuevo."),
        "error",
      );
    } finally {
      setSaving(false);
    }
  };

  const remove = async (item: SavedAddress) => {
    setDeleting(null);
    try {
      await book.remove(item.id);
      toast.show("Dirección eliminada");
    } catch (cause) {
      toast.show(
        explainError(cause, "No se pudo eliminar la dirección. Vuelve a intentarlo."),
        "error",
      );
    }
  };

  return (
    <View style={styles.stack}>
      <ConfirmDialog
        visible={!!deleting}
        title="¿Eliminar la dirección?"
        tone="danger"
        message={
          "Se quitará de tu cuenta la dirección «" +
          (deleting?.address_name || deleting?.address_1 || "") +
          "»."
        }
        onClose={() => setDeleting(null)}
        primary={{
          label: "Eliminar dirección",
          onPress: () => {
            if (deleting) void remove(deleting);
          },
        }}
        secondary={{ label: "Cancelar", onPress: () => setDeleting(null) }}
      />
      <View style={[styles.heading, isWideWeb && styles.headingRow]}>
        <View style={styles.flex}>
          {isWideWeb && <Text style={styles.h1}>Direcciones de entrega</Text>}
          <Text style={styles.muted}>Guarda tus direcciones para futuras compras.</Text>
        </View>
        {editing === null ? (
          <Button
            title="Añadir dirección"
            disabled={book.loading || Boolean(book.error)}
            onPress={() => open("new")}
          />
        ) : null}
      </View>

      {editing !== null ? (
        <View style={[styles.card, styles.form, styles.narrow]}>
          <Text style={styles.h2}>
            {editing === "new" ? "Nueva dirección" : "Editar dirección"}
          </Text>
          <FormField
            label="Nombre de la dirección (opcional)"
            placeholder="Casa, trabajo, casa de mamá…"
            value={label}
            onChangeText={setLabel}
          />
          <AddressForm
            firstName={fields.firstName}
            lastName={fields.lastName}
            address={fields.address}
            city={fields.city}
            phone={fields.phone}
            location={fields.location}
            onLocationChange={(point) => setFields((current) => ({ ...current, location: point }))}
            onFirstNameChange={set("firstName")}
            onLastNameChange={set("lastName")}
            onAddressChange={set("address")}
            onCityChange={set("city")}
            onPhoneChange={set("phone")}
            onSubmit={() => void save()}
          />
          <View style={styles.switchRow}>
            <Text style={[styles.body, styles.flex]}>Usar como dirección principal</Text>
            <AppSwitch value={isDefault} onValueChange={setIsDefault} />
          </View>

          <View style={styles.actionsRow}>
            <Button title="Cancelar" variant="secondary" onPress={() => setEditing(null)} />
            <Button title="Guardar dirección" loading={saving} onPress={() => void save()} />
          </View>
        </View>
      ) : null}

      {book.error ? (
        <View style={[styles.card, styles.form]}>
          <Text accessibilityRole="alert" style={styles.error}>
            {book.error}
          </Text>
          <Button
            title="Reintentar"
            variant="secondary"
            loading={book.loading}
            onPress={() => void book.reload()}
          />
        </View>
      ) : null}

      {book.loading && !book.addresses.length && !book.error ? (
        <SkeletonCards count={2} />
      ) : book.addresses.length ? (
        <View style={styles.grid}>
          {book.addresses.map((item) => (
            <View key={item.id} style={[styles.card, styles.gridItem]}>
              <View style={styles.cardHeader}>
                <View style={styles.addressTitle}>
                  <View style={styles.pin}>
                    <Icon name="mapPin" size={18} color={colors.tint} />
                  </View>
                  <Text style={styles.strong} numberOfLines={1}>
                    {item.address_name || item.address_1 || "Dirección"}
                  </Text>
                </View>
                {item.is_default_shipping ? (
                  <View style={styles.pill}>
                    <Text style={styles.pillText}>Principal</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.body}>
                {[item.first_name, item.last_name].filter(Boolean).join(" ")}
              </Text>
              <Text style={styles.muted}>
                {[item.address_1, item.city].filter(Boolean).join(", ")}
              </Text>
              {item.phone ? <Text style={styles.muted}>Tel. {item.phone}</Text> : null}
              <View style={styles.linkRow}>
                <Pressable accessibilityRole="button" onPress={() => open(item)}>
                  <Text style={styles.link}>Editar</Text>
                </Pressable>
                {!item.is_default_shipping ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={!!changing}
                    onPress={async () => {
                      setChanging(item.id);
                      try {
                        await book.makeDefault(item.id);
                        toast.show("Dirección principal actualizada");
                      } catch {
                        toast.show(
                          "No se pudo cambiar la dirección principal. Vuelve a intentarlo.",
                          "error",
                        );
                      } finally {
                        setChanging(null);
                      }
                    }}
                  >
                    <Text style={styles.link}>
                      {changing === item.id ? "Guardando…" : "Hacer principal"}
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable accessibilityRole="button" onPress={() => setDeleting(item)}>
                  <Text style={styles.danger}>Eliminar</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      ) : editing === null && !book.error ? (
        <View style={[styles.card, styles.emptyCard]}>
          <Icon name="mapPin" size={28} color={colors.icon} />
          <Text style={[styles.body, styles.centered]}>Aún no has guardado ninguna dirección.</Text>
          <Text style={[styles.muted, styles.centered]}>
            También puedes guardarla al hacer tu próxima compra.
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const createStyles = (colors: Palette) =>
  StyleSheet.create({
    page: { flexGrow: 1, padding: 16, paddingBottom: 40 },
    centered: { textAlign: "center" },
    signedOutPage: { justifyContent: "center", alignItems: "center" },
    columns: { gap: 20 },
    narrow: { maxWidth: 720 },
    main: { flex: 1, minWidth: 0 },
    stack: { gap: 12 },
    stackSmall: { gap: 10 },
    flex: { flex: 1, minWidth: 0 },
    card: {
      backgroundColor: colors.cardBackground,
      borderColor: colors.border,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: 14,
      padding: 18,
      gap: 10,
    },
    signedOut: { width: "100%", maxWidth: 440, alignItems: "stretch", gap: 14, padding: 22 },
    avatarLarge: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignSelf: "center",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: palette.nightBlue,
    },
    pin: {
      width: 38,
      height: 38,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.surfaceMuted,
    },
    addressLink: { flexDirection: "row", alignItems: "center", padding: 14 },
    seeAll: { minHeight: 44, justifyContent: "center" },

    separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
    heading: { gap: 6 },
    headingRow: { flexDirection: "row", alignItems: "flex-end", flexWrap: "wrap", gap: 12 },
    h1: { color: colors.text, fontSize: 26, fontWeight: "700" },
    h2: { color: colors.text, fontSize: 17, fontWeight: "700" },
    body: { color: colors.text, fontSize: 15, lineHeight: 22 },
    strong: { color: colors.text, fontSize: 15, fontWeight: "600", flexShrink: 1 },
    muted: { color: colors.icon, fontSize: 14, lineHeight: 20 },
    link: { color: colors.tint, fontSize: 14, fontWeight: "600" },
    danger: { color: colors.error, fontSize: 14, fontWeight: "600" },
    error: { color: colors.error, fontSize: 14 },
    cardHeader: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
    },
    emptyRow: { gap: 8, padding: 16, backgroundColor: colors.cardBackground, borderRadius: 14 },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
    gridItem: { flexGrow: 1, flexBasis: 280 },
    form: { gap: 14 },
    formRow: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
    formCell: { flexGrow: 1, flexBasis: 220 },
    actionsRow: { flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: 10 },
    switchRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    addressTitle: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 },
    pill: {
      paddingHorizontal: 10,
      paddingVertical: 3,
      borderRadius: 999,
      backgroundColor: colors.tint,
    },
    pillText: { color: colors.onTint, fontSize: 12, fontWeight: "600" },
    linkRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 18,
      paddingTop: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    emptyCard: { alignItems: "center", paddingVertical: 32 },
  });
