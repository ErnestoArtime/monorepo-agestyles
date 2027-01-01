import { apiMessage, errorCause, explainError } from "@agestyles/api-client/error-cause";
import { Button } from "@agestyles/ui-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Link, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from "react-native";
import { AuthFrame } from "../components/auth-frame";
import { PasswordInput } from "../components/password-input";
import { useBusiness } from "../context/business-context";
import { buyerSdk } from "../context/buyer-actor";
import { native } from "../context/device-access";
import { useBusinessTheme } from "../hooks/use-business-theme";

type Draft = { name: string; description: string; whatsapp: string };
type Application = Draft & { status: string; reason?: string | null };
type Response = { application: Application | null };
type LoadState = "loading" | "guest" | "ready" | "failed";
type AccountMode = "choose" | "login" | "register";

/** Signs in a customer account, moving an account from the old catalog on its first use (AG-32). */
async function signIn(email: string, password: string) {
  try {
    await buyerSdk.auth.login("customer", "emailpass", { email, password });
  } catch (error) {
    const legacy = await buyerSdk.client
      .fetch<{ migrated: boolean }>("/store/agestyles/legacy-login", {
        method: "POST",
        body: { email, password },
      })
      .catch(() => ({ migrated: false }));
    if (!legacy.migrated) throw error;
    await buyerSdk.auth.login("customer", "emailpass", { email, password });
  }
}

/**
 * Registers the access of a new account, or takes up the one a dropped connection left without its
 * customer: with the same password it goes on instead of saying that it already exists (AG-304).
 * True while the customer is still to be created.
 */
async function openAccess(email: string, password: string) {
  try {
    await buyerSdk.auth.register("customer", "emailpass", { email, password });
    return true;
  } catch (cause) {
    if (!/exist/i.test(cause instanceof Error ? cause.message : "")) throw cause;
    // Another password: it is somebody's account.
    await buyerSdk.auth.login("customer", "emailpass", { email, password }).catch(() => {
      throw cause;
    });
    return buyerSdk.store.customer.retrieve().then(
      () => false,
      (missing: unknown) => {
        if (httpStatus(missing) === 401) return true;
        throw missing;
      },
    );
  }
}

function accountError(cause: unknown, mode: AccountMode) {
  const message = cause instanceof Error ? cause.message : "";
  if (mode === "login") {
    return errorCause(cause) === "session" || /unauthorized|invalid/i.test(message)
      ? "El correo y la contraseña no coinciden. Inténtalo de nuevo."
      : ((httpStatus(cause) === 403 ? apiMessage(cause) : null) ??
          explainError(cause, "No se pudo iniciar sesión. Revisa tus datos e inténtalo de nuevo."));
  }
  return /exist/i.test(message)
    ? "Ya hay una cuenta con ese correo. Entra con «Ya tengo cuenta»."
    : explainError(cause, "No se pudo crear la cuenta. Revisa tus datos e inténtalo de nuevo.");
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const endpoint = "/store/agestyles/store-application";
const emptyDraft = { name: "", description: "", whatsapp: "" };

const statusMessage: Record<string, string> = {
  pending_approval:
    "AgeStyles está revisando tu tienda. Te avisaremos por correo. Mientras tanto puedes prepararla: productos, precios y entrega. Los compradores la verán en la Tienda cuando se apruebe.",
  open: "Tu tienda está aprobada y ya puede vender.",
  suspended: "Tu tienda está suspendida: no vende nada nuevo.",
  terminated: "AgeStyles cerró esta tienda.",
};

function httpStatus(cause: unknown) {
  return (cause as { status?: number } | null)?.status;
}

const REFERRAL_KEY = "agestyles_referral";

export default function MerchantOnboardingScreen() {
  const theme = useBusinessTheme();
  const router = useRouter();
  const { login, sellers } = useBusiness();
  // Only while this page is open, to go into Negocio without writing them again (AG-253).
  const credentials = useRef<{ email: string; password: string } | null>(null);
  // AG-80: an invitation from another store arrives as `?ref=<handle>`. It is remembered, because
  // the person may have to sign in or register before submitting.
  const { ref } = useLocalSearchParams<{ ref?: string }>();
  const [referral, setReferral] = useState("");
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (typeof ref === "string" && ref) await AsyncStorage.setItem(REFERRAL_KEY, ref);
        const stored = await AsyncStorage.getItem(REFERRAL_KEY);
        if (active && stored) setReferral(stored);
      } catch {
        // Storage can be unavailable; the invitation is optional.
      }
    })();
    return () => {
      active = false;
    };
  }, [ref]);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [retry, setRetry] = useState(0);
  const [application, setApplication] = useState<Application | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [busy, setBusy] = useState<"submit" | "enter" | null>(null);
  const [error, setError] = useState("");
  // AG-82 (revisión): signing in or registering happens here, inside the onboarding card, so the
  // person never lands in the Tienda with its own menus halfway through creating a store.
  const [accountMode, setAccountMode] = useState<AccountMode>("choose");
  const [account, setAccount] = useState({ firstName: "", lastName: "", email: "", password: "" });
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountError_, setAccountError] = useState("");
  const [accountNotice, setAccountNotice] = useState("");

  async function forgotPassword() {
    const email = account.email.trim().toLowerCase();
    if (!EMAIL.test(email)) {
      setAccountError("Escribe tu correo y vuelve a pulsar «¿Olvidaste tu contraseña?».");
      return;
    }
    setAccountBusy(true);
    setAccountError("");
    try {
      await buyerSdk.auth.resetPassword("customer", "emailpass", { identifier: email });
    } catch {
      // The answer is the same whether the account exists or not.
    } finally {
      setAccountBusy(false);
      setAccountNotice(
        "Si hay una cuenta con ese correo, te enviamos un enlace para elegir una contraseña nueva.",
      );
    }
  }

  async function submitAccount() {
    const email = account.email.trim().toLowerCase();
    if (accountBusy) return;
    // Before anything is created: the server registered whatever was written (AG-304).
    if (!EMAIL.test(email)) {
      setAccountError("Escribe un correo válido, como nombre@ejemplo.com.");
      return;
    }
    if (!account.password) {
      setAccountError("Escribe tu contraseña.");
      return;
    }
    if (accountMode === "register") {
      if (!account.firstName.trim() || !account.lastName.trim()) {
        setAccountError("Escribe tu nombre y tus apellidos.");
        return;
      }
      if (account.password.length < 8) {
        setAccountError("La contraseña debe tener al menos 8 caracteres.");
        return;
      }
    }
    setAccountBusy(true);
    setAccountError("");
    try {
      if (accountMode === "register") {
        if (await openAccess(email, account.password))
          await buyerSdk.store.customer.create({
            email,
            first_name: account.firstName.trim(),
            last_name: account.lastName.trim(),
          });
      }
      await signIn(email, account.password);
      credentials.current = { email, password: account.password };
      setAccount({ firstName: "", lastName: "", email: "", password: "" });
      setAccountMode("choose");
      setLoadState("loading");
      setRetry((value) => value + 1);
    } catch (cause) {
      setAccountError(accountError(cause, accountMode));
    } finally {
      setAccountBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    buyerSdk.client.fetch<Response>(endpoint).then(
      ({ application: current }) => {
        if (!active) return;
        setApplication(current);
        setDraft(current ? { ...current, whatsapp: current.whatsapp ?? "" } : emptyDraft);
        setLoadState("ready");
      },
      (cause: unknown) => {
        if (!active) return;
        setLoadState(httpStatus(cause) === 401 ? "guest" : "failed");
      },
    );
    return () => {
      active = false;
    };
  }, [retry]);

  const name = draft.name.trim();
  const description = draft.description.trim();
  const whatsapp = draft.whatsapp.trim();
  const rejected = application?.status === "rejected";
  const submitted = application && application.status !== "draft" && !rejected;
  const linkStyle = { color: theme.action, ...styles.link };

  async function submit() {
    setBusy("submit");
    setError("");
    try {
      const { application: current } = await buyerSdk.client.fetch<Response>(`${endpoint}/submit`, {
        method: "POST",
        body: { name, description, whatsapp, ...(referral ? { referral } : {}) },
      });
      if (!current) throw new Error("Missing application");
      setApplication(current);
    } catch (cause) {
      if (httpStatus(cause) === 401) setLoadState("guest");
      else
        setError(
          apiMessage(cause) ??
            explainError(cause, "No pudimos confirmar el envío. Pulsa otra vez: no se duplicará."),
        );
    } finally {
      setBusy(null);
    }
  }

  /** With the session that is already open, or the password written a moment ago in this page. */
  async function enter() {
    if (!sellers.length && credentials.current) {
      setBusy("enter");
      setError("");
      try {
        const { email, password } = credentials.current;
        await login(email, password, native ? "remember" : "once");
        credentials.current = null;
      } catch (cause) {
        setError(explainError(cause, "No se pudo entrar. Prueba desde la entrada de Negocio."));
        return;
      } finally {
        setBusy(null);
      }
    }
    router.replace("/entrada");
  }

  return (
    <AuthFrame>
      <View style={styles.content}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
          Crea tu tienda
        </Text>
        {loadState === "loading" ? (
          <ActivityIndicator accessibilityLabel="Consultando solicitud" color={theme.action} />
        ) : null}
        {loadState === "guest" && accountMode === "choose" ? (
          <>
            <Text style={{ color: theme.muted }}>
              Primero, tu cuenta de AgeStyles. Después solo faltan el nombre de la tienda, qué vende
              y su WhatsApp.
            </Text>
            <Button title="Crear cuenta" onPress={() => setAccountMode("register")} />
            <Button
              title="Ya tengo cuenta"
              variant="secondary"
              onPress={() => setAccountMode("login")}
            />
          </>
        ) : null}
        {loadState === "guest" && accountMode !== "choose" ? (
          <>
            <Text style={{ color: theme.muted }}>
              {accountMode === "login"
                ? "Entra con tu cuenta de AgeStyles para continuar el alta de tu tienda."
                : "Crea tu cuenta de AgeStyles. Es la misma con la que entrarás en Negocio."}
            </Text>
            {accountMode === "register" ? (
              <View style={styles.row}>
                {(
                  [
                    ["firstName", "Nombre", "given-name"],
                    ["lastName", "Apellidos", "family-name"],
                  ] as const
                ).map(([key, label, autoComplete]) => (
                  <View key={key} style={[styles.field, styles.grow]}>
                    <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
                    <TextInput
                      accessibilityLabel={label}
                      autoComplete={autoComplete}
                      value={account[key]}
                      onChangeText={(value) =>
                        setAccount((current) => ({ ...current, [key]: value }))
                      }
                      editable={!accountBusy}
                      style={[
                        styles.input,
                        {
                          color: theme.text,
                          backgroundColor: theme.surface,
                          borderColor: theme.border,
                        },
                      ]}
                    />
                  </View>
                ))}
              </View>
            ) : null}
            <View style={styles.field}>
              <Text style={[styles.label, { color: theme.text }]}>Correo electrónico</Text>
              <TextInput
                accessibilityLabel="Correo electrónico"
                autoComplete="email"
                keyboardType="email-address"
                autoCapitalize="none"
                placeholder="nombre@ejemplo.com"
                placeholderTextColor={theme.muted}
                value={account.email}
                onChangeText={(value) => setAccount((current) => ({ ...current, email: value }))}
                onSubmitEditing={() => void submitAccount()}
                editable={!accountBusy}
                style={[
                  styles.input,
                  { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              />
            </View>
            <View style={styles.field}>
              <Text style={[styles.label, { color: theme.text }]}>Contraseña</Text>
              <PasswordInput
                accessibilityLabel="Contraseña"
                autoComplete={accountMode === "login" ? "current-password" : "new-password"}
                placeholder={accountMode === "login" ? "Tu contraseña" : "Al menos 8 caracteres"}
                placeholderTextColor={theme.muted}
                value={account.password}
                onChangeText={(value) => setAccount((current) => ({ ...current, password: value }))}
                onSubmitEditing={() => void submitAccount()}
                editable={!accountBusy}
                style={[
                  styles.input,
                  { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              />
            </View>
            {accountError_ ? (
              <Text accessibilityRole="alert" style={{ color: theme.error }}>
                {accountError_}
              </Text>
            ) : null}
            <Button
              title={
                accountBusy
                  ? accountMode === "login"
                    ? "Entrando…"
                    : "Creando la cuenta…"
                  : accountMode === "login"
                    ? "Entrar y continuar"
                    : "Crear cuenta y continuar"
              }
              loading={accountBusy}
              disabled={accountBusy}
              onPress={() => void submitAccount()}
            />
            <Button
              title={accountMode === "login" ? "No tengo cuenta: crearla" : "Ya tengo cuenta"}
              variant="secondary"
              disabled={accountBusy}
              onPress={() => {
                setAccountError("");
                setAccountMode(accountMode === "login" ? "register" : "login");
              }}
            />
            {accountMode === "login" ? (
              <Button
                title="¿Olvidaste tu contraseña?"
                variant="secondary"
                disabled={accountBusy}
                onPress={() => void forgotPassword()}
              />
            ) : null}
            {accountNotice ? (
              <Text accessibilityLiveRegion="polite" style={{ color: theme.success }}>
                {accountNotice}
              </Text>
            ) : null}
          </>
        ) : null}
        {loadState === "failed" ? (
          <>
            <Text accessibilityRole="alert" style={{ color: theme.error }}>
              No se pudo consultar la solicitud.
            </Text>
            <Button
              title="Volver a consultar"
              onPress={() => {
                setLoadState("loading");
                setRetry((value) => value + 1);
              }}
            />
          </>
        ) : null}
        {loadState === "ready" && submitted ? (
          <View style={[styles.status, { backgroundColor: theme.quietSurface }]}>
            <Text style={[styles.statusTitle, { color: theme.text }]}>{application.name}</Text>
            <Text accessibilityLiveRegion="polite" style={{ color: theme.text }}>
              {statusMessage[application.status] ?? "Tu solicitud ya está enviada."}
              {application.reason ? ` Motivo: ${application.reason}` : ""}
            </Text>
            {error ? (
              <Text accessibilityRole="alert" style={{ color: theme.error }}>
                {error}
              </Text>
            ) : null}
            {application.status === "terminated" ? null : (
              <Button
                title={
                  application.status === "pending_approval"
                    ? "Preparar mi tienda"
                    : "Entrar en Negocio"
                }
                loading={busy === "enter"}
                disabled={Boolean(busy)}
                onPress={() => void enter()}
              />
            )}
          </View>
        ) : null}
        {loadState === "ready" && !submitted ? (
          <>
            {rejected ? (
              <View style={[styles.status, { backgroundColor: theme.warningSoft }]}>
                <Text style={[styles.statusTitle, { color: theme.text }]}>
                  Tu solicitud necesita cambios
                </Text>
                <Text accessibilityRole="alert" style={{ color: theme.text }}>
                  {application.reason}
                </Text>
                <Text style={{ color: theme.text }}>
                  Corrige los datos y vuelve a enviarla. No tienes que empezar de nuevo.
                </Text>
              </View>
            ) : (
              <Text style={{ color: theme.muted }}>
                AgeStyles revisa cada tienda antes de abrirla.
              </Text>
            )}
            <View style={styles.field}>
              <Text style={[styles.label, { color: theme.text }]}>Nombre de la tienda</Text>
              <TextInput
                accessibilityLabel="Nombre de la tienda"
                autoComplete="organization"
                value={draft.name}
                maxLength={100}
                onChangeText={(value) => setDraft((current) => ({ ...current, name: value }))}
                editable={!busy}
                style={[
                  styles.input,
                  { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              />
            </View>
            <View style={styles.field}>
              <Text style={[styles.label, { color: theme.text }]}>Qué vende tu tienda</Text>
              <TextInput
                accessibilityLabel="Qué vende tu tienda"
                multiline
                value={draft.description}
                maxLength={800}
                onChangeText={(value) =>
                  setDraft((current) => ({ ...current, description: value }))
                }
                editable={!busy}
                style={[
                  styles.input,
                  styles.description,
                  { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              />
              <Text style={{ color: theme.muted }}>Al menos 10 caracteres.</Text>
            </View>
            <View style={styles.field}>
              <Text style={[styles.label, { color: theme.text }]}>WhatsApp de la tienda</Text>
              <TextInput
                accessibilityLabel="WhatsApp de la tienda"
                keyboardType="phone-pad"
                autoComplete="tel"
                placeholder="5 123 4567"
                placeholderTextColor={theme.muted}
                value={draft.whatsapp}
                maxLength={40}
                onChangeText={(value) => setDraft((current) => ({ ...current, whatsapp: value }))}
                editable={!busy}
                style={[
                  styles.input,
                  { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              />
              <Text style={{ color: theme.muted }}>
                Lo verán los compradores para acordar contigo el pago y la entrega.
              </Text>
            </View>
            {error ? (
              <Text accessibilityRole="alert" style={{ color: theme.error }}>
                {error}
              </Text>
            ) : null}
            <Button
              title={rejected ? "Volver a enviar" : "Enviar a revisión"}
              loading={busy === "submit"}
              disabled={
                Boolean(busy) ||
                name.length < 2 ||
                description.length < 10 ||
                whatsapp.replace(/\D/g, "").length < 8
              }
              onPress={() => void submit()}
            />
          </>
        ) : null}
        <Link href="/" style={linkStyle}>
          Volver a Negocio
        </Link>
      </View>
    </AuthFrame>
  );
}

const styles = StyleSheet.create({
  content: { gap: 16 },
  title: { fontSize: 28, fontWeight: "700" },
  status: { padding: 16, gap: 8, borderRadius: 12 },
  statusTitle: { fontSize: 17, fontWeight: "600" },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: "600" },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 48,
    fontSize: 16,
  },
  description: { minHeight: 100, textAlignVertical: "top" },
  link: { fontSize: 15, fontWeight: "600", paddingVertical: 14 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  grow: { flexGrow: 1, flexBasis: 160 },
});
