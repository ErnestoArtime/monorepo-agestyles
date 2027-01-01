import { StoreAvatar } from "../components/store-avatar";
import { apiMessage, errorCause, explainError } from "@agestyles/api-client/error-cause";
import { Button, useAndroidTracking } from "@agestyles/ui-native";
import { AndroidAppLink } from "@agestyles/buyer-experience/components/android-app-link";
import { Link, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Icon } from "@agestyles/icons";
import { AuthFrame } from "../components/auth-frame";
import { biometricAvailable, native } from "../context/device-access";
import { PasswordInput } from "../components/password-input";
import { useAdmin } from "../context/admin-context";
import { isStoreBlocked, Seller, useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";

const httpStatus = (cause: unknown) => (cause as { status?: number } | null)?.status;

export default function EntryScreen() {
  const theme = useBusinessTheme();
  const tracking = useAndroidTracking();
  const styles = createStyles(theme, tracking);
  const router = useRouter();
  const {
    ready,
    loading,
    error,
    sellers,
    seller,
    login,
    logout,
    selectSeller,
    unreachable,
    retrySession,
    openOffline,
  } = useBusiness();
  const toTill = useRef(false);
  const toOrders = useRef(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // On a phone, staying signed in is what lets it sell without connection (AG-257); a browser may
  // be shared, and there the choice does not exist.
  const [remember, setRemember] = useState(native);
  const [biometric, setBiometric] = useState(false);
  const [canLock] = useState(biometricAvailable);
  const passwordField = useRef<TextInput>(null);
  const [localError, setLocalError] = useState("");
  const [retrying, setRetrying] = useState(false);

  const { admin } = useAdmin();
  useEffect(() => {
    if (seller) {
      router.replace("/(tabs)");
      if (toTill.current) router.push("/agent-sale");
      if (toOrders.current) router.push("/(tabs)/orders");
      toTill.current = false;
      toOrders.current = false;
    }
    // An administrator without stores goes straight to the administration (AG-32).
    else if (admin && ready && !loading && sellers.every(isStoreBlocked)) router.replace("/admin");
  }, [admin, loading, ready, seller, sellers, router]);

  async function onLogin() {
    // The answer is written over the button, next to the fields.
    if (loading) return;
    Keyboard.dismiss();
    setLocalError("");
    try {
      await login(
        email.trim(),
        password,
        remember ? (biometric ? "biometric" : "remember") : "once",
      );
      setPassword("");
    } catch (cause) {
      // An existing account without team access gets the context's specific message.
      setLocalError(
        cause instanceof Error && cause.message === "REMEMBER_FAILED"
          ? "No se pudo guardar el acceso. Inténtalo de nuevo o entra sin marcar la casilla."
          : cause instanceof Error && cause.message === "NO_STAFF_ACCESS"
            ? ""
            : errorCause(cause) === "session"
              ? "El correo y la contraseña no coinciden."
              : // A blocked account reads why (AG-253).
                ((httpStatus(cause) === 403 ? apiMessage(cause) : null) ??
                explainError(cause, "No se pudo entrar. Revisa tus datos e inténtalo de nuevo.")),
      );
    }
  }
  async function onSelect(choice: Seller) {
    setLocalError("");
    try {
      await selectSeller(choice);
    } catch (cause) {
      setLocalError(explainError(cause, "No se pudo abrir esta tienda."));
    }
  }

  if (!ready)
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={theme.action} />
        <Text style={styles.muted}>Conectando con AgeStyles…</Text>
      </View>
    );

  if (unreachable)
    return (
      <AuthFrame>
        <Text style={styles.title}>No hay conexión con AgeStyles</Text>
        <Text style={styles.subtitle}>
          Tu sesión sigue abierta. Entraremos en cuanto haya conexión.
        </Text>
        <Button
          title="Reintentar"
          loading={retrying}
          onPress={() => {
            setRetrying(true);
            void retrySession().finally(() => setRetrying(false));
          }}
        />
        {openOffline ? (
          <Button
            title="Vender sin conexión"
            icon="shoppingCart"
            variant="secondary"
            style={{ marginTop: 10 }}
            onPress={() => {
              toTill.current = true;
              openOffline();
            }}
          />
        ) : null}
        {openOffline ? (
          <Button
            title="Ver los pedidos guardados"
            icon="list"
            variant="secondary"
            style={{ marginTop: 10 }}
            onPress={() => {
              toOrders.current = true;
              openOffline();
            }}
          />
        ) : null}
      </AuthFrame>
    );

  // With a single store it opens by itself: say so instead of asking to choose.
  if (loading && sellers.length > 0)
    return (
      <AuthFrame>
        <View style={styles.opening} accessibilityLiveRegion="polite">
          <ActivityIndicator color={theme.action} />
          <Text style={styles.subtitle}>
            {sellers.length === 1 ? `Abriendo ${sellers[0].name}…` : "Preparando tus tiendas…"}
          </Text>
        </View>
      </AuthFrame>
    );

  const problem =
    localError || error ? (
      <Text accessibilityRole="alert" style={styles.error}>
        {localError || error}
      </Text>
    ) : null;
  return (
    <AuthFrame>
      <Text style={styles.title}>{sellers.length ? "Elige una tienda" : "Gestiona tu tienda"}</Text>
      <Text style={styles.subtitle}>
        {sellers.length
          ? "Podrás cambiar de tienda cuando quieras desde el menú."
          : "Entra con tu cuenta de equipo para continuar."}
      </Text>

      {sellers.length > 0 && admin ? (
        // Whoever runs the marketplace may manage many stores: it is not one of them (AG-248).
        <Pressable
          onPress={() => router.replace("/admin")}
          style={({ pressed }) => [styles.seller, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          <View style={styles.adminMark}>
            <Icon name="shieldCheck" size={22} color={theme.onAction} />
          </View>
          <View style={styles.sellerInfo}>
            <Text style={styles.sellerName}>Administración de AgeStyles</Text>
            <Text style={styles.muted}>Todas las tiendas</Text>
          </View>
          <Icon name="chevronRight" size={20} color={theme.muted} />
        </Pressable>
      ) : null}
      {sellers.length > 0 ? (
        sellers.map((item) => (
          <Pressable
            key={item.id}
            disabled={loading || item.status === "terminated"}
            onPress={() =>
              item.status === "suspended"
                ? router.push(`/closing-orders?tienda=${encodeURIComponent(item.id)}`)
                : void onSelect(item)
            }
            style={({ pressed }) => [styles.seller, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <StoreAvatar name={item.name} logo={item.logo} size={42} />
            <View style={styles.sellerInfo}>
              <Text style={styles.sellerName}>{item.name}</Text>
              <Text style={styles.muted}>
                {item.handle ? `@${item.handle}` : "Tienda AgeStyles"}
              </Text>
              {isStoreBlocked(item) ? (
                <Text style={styles.error}>
                  {item.status === "suspended"
                    ? "AgeStyles ha suspendido esta tienda: no vende nada nuevo."
                    : "AgeStyles ha cerrado esta tienda."}
                  {item.status_reason
                    ? ` Motivo: ${item.status_reason.trim().replace(/\.$/, "")}.`
                    : ""}{" "}
                  Escribe a la administración para resolverlo.
                  {item.status === "suspended" ? " Toca aquí para terminar tus pedidos." : ""}
                </Text>
              ) : item.status === "pending_approval" ? (
                <Text style={styles.muted}>Pendiente de aprobación</Text>
              ) : null}
            </View>
            {item.status === "terminated" ? null : (
              <Icon name="chevronRight" size={20} color={theme.muted} />
            )}
          </Pressable>
        ))
      ) : (
        <View style={styles.form}>
          <Text style={styles.label}>Correo del equipo</Text>
          <TextInput
            accessibilityLabel="Correo del equipo"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            placeholder="nombre@tienda.com"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => passwordField.current?.focus()}
            placeholderTextColor={theme.placeholderText}
            style={styles.input}
          />
          <Text style={styles.label}>Contraseña</Text>
          <PasswordInput
            ref={passwordField}
            returnKeyType="go"
            onSubmitEditing={() => email && password && void onLogin()}
            accessibilityLabel="Contraseña"
            value={password}
            onChangeText={setPassword}
            autoComplete="password"
            placeholder="Tu contraseña"
            placeholderTextColor={theme.placeholderText}
            style={styles.input}
          />
          {native ? (
            <View style={{ marginTop: 10 }}>
              {[
                {
                  label: "Mantener mi sesión iniciada",
                  checked: remember,
                  toggle: () => {
                    setRemember(!remember);
                    setBiometric(false);
                  },
                },
                ...(remember && canLock
                  ? [
                      {
                        label: "Pedir huella o reconocimiento facial",
                        checked: biometric,
                        toggle: () => setBiometric(!biometric),
                      },
                    ]
                  : []),
              ].map(({ label, checked, toggle }) => (
                <Pressable
                  key={label}
                  accessibilityRole="checkbox"
                  accessibilityLabel={label}
                  accessibilityState={{ checked, disabled: loading }}
                  disabled={loading}
                  onPress={toggle}
                  style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 46 }}
                >
                  <View
                    style={{
                      borderRadius: 6,
                      width: 22,
                      height: 22,
                      borderWidth: 1.5,
                      borderColor: checked ? theme.action : theme.muted,
                      backgroundColor: checked ? theme.action : "transparent",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {checked ? <Icon name="check" color={theme.onAction} size={16} /> : null}
                  </View>
                  <Text style={{ flex: 1, fontSize: 15, color: theme.text }}>{label}</Text>
                </Pressable>
              ))}
              {remember ? (
                <Text style={[styles.noteText, { flex: 0 }]}>
                  {biometric
                    ? "Se pedirá al abrir la app o al volver después de un minuto."
                    : "Úsalo solo en tu teléfono personal."}{" "}
                  Tras 30 días sin usar la app tendrás que volver a entrar.
                </Text>
              ) : null}
            </View>
          ) : null}
          {problem}
          <Pressable
            onPress={() => void onLogin()}
            disabled={loading || !email || !password}
            style={({ pressed }) => [
              styles.primary,
              (loading || !email || !password) && styles.disabled,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
          >
            {loading ? (
              <ActivityIndicator color={theme.onAction} />
            ) : (
              <Text style={styles.primaryText}>Continuar</Text>
            )}
          </Pressable>
          <Pressable
            onPress={() => router.push("/forgot-password")}
            accessibilityRole="button"
            accessibilityLabel="¿Olvidaste tu contraseña? Recupérala"
            style={({ pressed }) => [styles.link, pressed && styles.pressed]}
          >
            <Text style={styles.linkText}>¿Olvidaste tu contraseña?</Text>
          </Pressable>
          <Link href="/alta-negocio" style={[styles.linkText, { textAlign: "center" }]}>
            Crear mi tienda o consultar mi solicitud
          </Link>
          {Platform.OS === "web" ? (
            <Pressable
              accessibilityRole="link"
              onPress={() => window.location.assign("/vender/")}
              style={({ pressed }) => [styles.link, pressed && styles.pressed]}
            >
              <Text style={styles.linkText}>Planes y cómo funciona</Text>
            </Pressable>
          ) : null}
        </View>
      )}
      {sellers.length > 0 ? problem : null}
      {sellers.length > 0 ? (
        <Button title="Cerrar sesión" variant="secondary" onPress={() => void logout()} />
      ) : null}
      {loading && sellers.length > 0 ? (
        <ActivityIndicator style={{ marginTop: 18 }} color={theme.action} />
      ) : null}
      <View style={styles.note}>
        <Icon name="shieldCheck" size={20} color={theme.action} />
        <Text style={styles.noteText}>
          Los permisos se comprueban en el servidor para cada tienda.
        </Text>
      </View>
      <AndroidAppLink
        placement="business"
        url="https://descargas.eav-labs.com/releases/agestyles-negocio-latest.apk"
      />
    </AuthFrame>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>, tracking: number) =>
  StyleSheet.create({
    loading: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 16,
      backgroundColor: theme.background,
    },
    opening: { alignItems: "center", gap: 14, paddingVertical: 40 },
    title: {
      fontSize: 25,
      lineHeight: 30,
      letterSpacing: -0.8 + tracking,
      fontWeight: "600",
      color: theme.text,
    },
    subtitle: {
      color: theme.muted,
      letterSpacing: tracking,
      fontSize: 16,
      lineHeight: 23,
      marginTop: 10,
      marginBottom: 16,
      maxWidth: 440,
    },
    form: { gap: 9 },
    label: {
      color: theme.text,
      letterSpacing: tracking,
      fontSize: 14,
      fontWeight: "500",
      marginTop: 12,
    },
    input: { ...theme.field, height: 52 },
    primary: {
      minHeight: 52,
      backgroundColor: theme.action,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 17,
    },
    primaryText: {
      color: theme.onAction,
      letterSpacing: tracking,
      fontSize: 16,
      fontWeight: "600",
    },
    disabled: { opacity: 0.45 },
    link: { minHeight: 44, alignItems: "center", justifyContent: "center", marginTop: 4 },
    linkText: { color: theme.action, letterSpacing: tracking, fontSize: 15, fontWeight: "500" },
    seller: {
      paddingVertical: 12,
      minHeight: 76,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      borderRadius: 14,
      paddingHorizontal: 15,
      flexDirection: "row",
      alignItems: "center",
      gap: 14,
      marginBottom: 10,
    },
    adminMark: {
      width: 42,
      height: 42,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.action,
    },
    sellerInfo: { flex: 1, gap: 4 },
    sellerName: { color: theme.text, letterSpacing: tracking, fontSize: 16, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 14 },
    pressed: { opacity: 0.72 },
    error: {
      color: theme.error,
      letterSpacing: tracking,
      fontSize: 14,
      lineHeight: 20,
      marginTop: 8,
    },
    note: {
      flexDirection: "row",
      alignItems: "center",
      gap: 9,
      borderTopColor: theme.border,
      borderTopWidth: 1,
      marginTop: 30,
      paddingTop: 18,
    },
    noteText: {
      flex: 1,
      color: theme.muted,
      letterSpacing: tracking,
      fontSize: 13,
      lineHeight: 19,
    },
  });
