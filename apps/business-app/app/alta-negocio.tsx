import { errorCause, explainError } from "@agestyles/api-client/error-cause";
import { Button } from "@agestyles/ui-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Link, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from "react-native";
import { AuthFrame } from "../components/auth-frame";
import { PasswordInput } from "../components/password-input";
import { buyerSdk } from "../context/buyer-actor";
import { useBusinessTheme } from "../hooks/use-business-theme";

type Draft = { name: string; description: string; public_email: string };
type Application = Draft & { status: string };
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

function accountError(cause: unknown, mode: AccountMode) {
  const message = cause instanceof Error ? cause.message : "";
  if (mode === "login") {
    return errorCause(cause) === "session" || /unauthorized|invalid/i.test(message)
      ? "El correo y la contraseña no coinciden. Inténtalo de nuevo."
      : explainError(cause, "No se pudo iniciar sesión. Revisa tus datos e inténtalo de nuevo.");
  }
  return /exist/i.test(message)
    ? "Ya hay una cuenta con ese correo. Entra con «Ya tengo cuenta»."
    : explainError(cause, "No se pudo crear la cuenta. Revisa tus datos e inténtalo de nuevo.");
}

const endpoint = "/store/agestyles/store-application";
const emptyDraft = { name: "", description: "", public_email: "" };

const statusMessage: Record<string, string> = {
  pending_approval:
    "Administración recibió tu solicitud. Tu tienda aparecerá en el catálogo cuando la apruebe.",
  open: "Administración aprobó tu tienda. Entra en Negocio con el mismo correo y contraseña para configurarla.",
  suspended: "Tu tienda está suspendida. Puedes consultar el motivo con Administración.",
  terminated: "La tienda asociada a esta solicitud fue cerrada.",
};

function httpStatus(cause: unknown) {
  return (cause as { status?: number } | null)?.status;
}

const REFERRAL_KEY = "agestyles_referral";

export default function MerchantOnboardingScreen() {
  const theme = useBusinessTheme();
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
  const [busy, setBusy] = useState<"save" | "submit" | null>(null);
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
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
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
    if (!email || !account.password) {
      setAccountError("Introduce tu correo electrónico y tu contraseña.");
      return;
    }
    if (accountMode === "register") {
      if (!account.firstName.trim() || !account.lastName.trim()) {
        setAccountError("Escribe tu nombre y tu apellido.");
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
        await buyerSdk.auth.register("customer", "emailpass", {
          email,
          password: account.password,
        });
        await buyerSdk.store.customer.create({
          email,
          first_name: account.firstName.trim(),
          last_name: account.lastName.trim(),
        });
      }
      await signIn(email, account.password);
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
        setDraft(current ?? emptyDraft);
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
  const publicEmail = draft.public_email.trim().toLowerCase();
  const validPublicEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(publicEmail);
  const changed =
    !application ||
    name !== application.name ||
    description !== application.description ||
    publicEmail !== application.public_email;
  const submitted = application && application.status !== "draft";
  const linkStyle = { color: theme.action, ...styles.link };

  async function update(action: "save" | "submit") {
    setBusy(action);
    setError("");
    try {
      const { application: current } = await buyerSdk.client.fetch<Response>(
        action === "submit" ? `${endpoint}/submit` : endpoint,
        {
          method: "POST",
          body: {
            name,
            description,
            public_email: publicEmail,
            ...(action === "submit" && referral ? { referral } : {}),
          },
        },
      );
      if (!current) throw new Error("Missing application");
      setApplication(current);
      setDraft(current);
    } catch (cause) {
      const status = httpStatus(cause);
      if (status === 401) {
        setLoadState("guest");
      } else {
        setError(
          status === 409
            ? "La solicitud cambió o el correo ya pertenece a un equipo. Vuelve a abrir la solicitud para comprobar su estado."
            : status === 400
              ? "Revisa los datos de la tienda antes de continuar."
              : action === "submit"
                ? "No pudimos confirmar el envío. Vuelve a intentarlo para comprobar su estado."
                : "No se pudo guardar el borrador. Inténtalo de nuevo.",
        );
      }
    } finally {
      setBusy(null);
    }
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
              Usa tu cuenta de AgeStyles para guardar el borrador y enviarlo a revisión cuando esté
              listo.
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
                : "Crea tu cuenta de AgeStyles. Con ella guardas el borrador y entras luego en Negocio."}
            </Text>
            {accountMode === "register" ? (
              <View style={styles.row}>
                {(
                  [
                    ["firstName", "Nombre", "given-name"],
                    ["lastName", "Apellido", "family-name"],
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
              {statusMessage[application.status] ?? "La solicitud ya fue enviada a Administración."}
            </Text>
          </View>
        ) : null}
        {loadState === "ready" && !submitted ? (
          <>
            <Text style={{ color: theme.muted }}>
              El borrador es privado. Administración verá la tienda cuando envíes la solicitud.
            </Text>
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
              <Text style={{ color: theme.muted }}>
                Escribe al menos 10 caracteres para enviarla a revisión.
              </Text>
            </View>
            <View style={styles.field}>
              <Text style={[styles.label, { color: theme.text }]}>Correo público de la tienda</Text>
              <TextInput
                accessibilityLabel="Correo público de la tienda"
                keyboardType="email-address"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect={false}
                value={draft.public_email}
                maxLength={254}
                onChangeText={(value) =>
                  setDraft((current) => ({ ...current, public_email: value }))
                }
                editable={!busy}
                style={[
                  styles.input,
                  { color: theme.text, backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              />
              <Text style={{ color: theme.muted }}>
                Se hará público al aprobarse la tienda. Puedes dejarlo vacío en el borrador.
              </Text>
            </View>
            {error ? (
              <Text accessibilityRole="alert" style={{ color: theme.error }}>
                {error}
              </Text>
            ) : null}
            {application && !changed ? (
              <Text accessibilityLiveRegion="polite" style={{ color: theme.text }}>
                Borrador guardado
              </Text>
            ) : null}
            <Button
              title="Guardar borrador"
              variant={application && !changed ? "secondary" : "primary"}
              loading={busy === "save"}
              disabled={
                Boolean(busy) || !changed || name.length < 2 || (!!publicEmail && !validPublicEmail)
              }
              onPress={() => void update("save")}
            />
            {application ? (
              <Button
                title="Enviar a revisión"
                loading={busy === "submit"}
                disabled={Boolean(busy) || changed || description.length < 10 || !validPublicEmail}
                onPress={() => void update("submit")}
              />
            ) : null}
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
