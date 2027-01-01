import { Button, useToast } from "@agestyles/ui-native";
import { Redirect, useRouter, type Href } from "expo-router";
import { useState, type ComponentProps, type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { PasswordInput } from "../components/password-input";
import { requestPasswordReset, useBusiness } from "../context/business-context";
import { useSalesQueue } from "../context/sales-queue";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { serverMessage } from "../lib/admin";

const MIN_LENGTH = 8;
type Task = "name" | "password" | "email" | "sessions";
const FAILED: Record<Task, string> = {
  name: "No se pudo guardar. Inténtalo de nuevo.",
  password: "No se pudo cambiar la contraseña. Inténtalo de nuevo.",
  email: "No se pudo enviar el correo. Inténtalo de nuevo.",
  sessions: "No se pudieron cerrar las otras sesiones. Inténtalo de nuevo.",
};
const NOT_REMEMBERED = " La próxima vez que abras la app tendrás que volver a entrar.";

/** «Mi cuenta» of who works in the store (AG-257): name, password and the other devices. */
export default function MyAccountScreen() {
  const { ready, seller, member } = useBusiness();
  if (!ready) return null;
  if (!seller || !member) return <Redirect href={"/entrada" as Href} />;
  // Mounted with the person already known: on a reload the fields were left empty, and saving
  // only the name erased the surnames (AG-301).
  return <MyAccount key={member.member?.id} />;
}

function MyAccount() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const router = useRouter();
  const { member, saveName, closeOthers, logout } = useBusiness();
  const { confirmLeaving } = useSalesQueue();
  const person = member?.member;
  const [first, setFirst] = useState(person?.first_name ?? "");
  const [last, setLast] = useState(person?.last_name ?? "");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [closing, setClosing] = useState("");
  const [busy, setBusy] = useState<"" | Task>("");
  const [error, setError] = useState<{ of: string; text: string } | null>(null);
  const toast = useToast();

  const dirty =
    first.trim() !== (person?.first_name ?? "") || last.trim() !== (person?.last_name ?? "");

  async function run(of: Task, task: () => Promise<string>) {
    if (busy) return;
    setBusy(of);
    setError(null);
    try {
      toast.show(await task());
    } catch (cause) {
      setError({ of, text: serverMessage(cause, FAILED[of]) });
    } finally {
      setBusy("");
    }
  }
  const saveNames = () =>
    run("name", async () => {
      await saveName({ first_name: first.trim(), last_name: last.trim() || null });
      return "Nombre guardado.";
    });
  const saveOnEnter = () => {
    if (dirty && first.trim()) void saveNames();
  };
  const savePassword = () =>
    run("password", async () => {
      const remembered = await closeOthers(current, next);
      setCurrent("");
      setNext("");
      return `Contraseña cambiada. Se ha cerrado la sesión en tus otros dispositivos.${remembered ? "" : NOT_REMEMBERED}`;
    });
  /** Straight to the address of this account: asking for it again was no help (AG-304). */
  const sendLink = () =>
    run("email", async () => {
      await requestPasswordReset(person?.email ?? "");
      return `Te hemos enviado a ${person?.email} un enlace para elegir otra contraseña.`;
    });
  const mayChange = Boolean(current) && next.length >= MIN_LENGTH;
  const closeSessions = () =>
    run("sessions", async () => {
      const remembered = await closeOthers(closing);
      setClosing("");
      return `Sesión cerrada en tus otros dispositivos.${remembered ? "" : NOT_REMEMBERED}`;
    });
  async function signOut() {
    if (!(await confirmLeaving("session"))) return;
    await logout();
    router.replace("/entrada" as Href);
  }

  const problem = (of: string): ReactNode =>
    error?.of === of ? (
      <Text accessibilityRole="alert" style={styles.error}>
        {error.text}
      </Text>
    ) : null;
  const password = (label: string, props: ComponentProps<typeof PasswordInput>) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <PasswordInput
        accessibilityLabel={label}
        editable={!busy}
        maxLength={200}
        style={styles.input}
        {...props}
      />
    </View>
  );

  return (
    <OperationList
      backLabel="Más"
      title="Mi cuenta"
      subtitle={person?.email ?? ""}
      loading={false}
      error=""
      save={{
        dirty,
        saving: busy === "name",
        problem: first.trim() ? "" : "Escribe tu nombre.",
        onSave: () => void saveNames(),
      }}
    >
      <Section icon="userCircle" title="Tu nombre">
        <View style={styles.form}>
          <View style={styles.field}>
            <Text style={styles.label}>Nombre</Text>
            <TextInput
              accessibilityLabel="Nombre"
              value={first}
              onChangeText={setFirst}
              editable={!busy}
              maxLength={60}
              autoComplete="given-name"
              onSubmitEditing={saveOnEnter}
              style={styles.input}
            />
          </View>
          <View style={styles.field}>
            <Text style={styles.label}>Apellidos (opcional)</Text>
            <TextInput
              accessibilityLabel="Apellidos"
              value={last}
              onChangeText={setLast}
              editable={!busy}
              maxLength={60}
              autoComplete="family-name"
              onSubmitEditing={saveOnEnter}
              style={styles.input}
            />
          </View>
          <Text style={styles.hint}>
            Lo ve tu equipo en todas tus tiendas. Para cambiar el correo, escribe a AgeStyles.
          </Text>
          {problem("name")}
        </View>
      </Section>
      <Section icon="lock" title="Contraseña">
        <View style={styles.form}>
          {password("Contraseña actual", {
            value: current,
            onChangeText: setCurrent,
            autoComplete: "current-password",
          })}
          {password("Contraseña nueva", {
            value: next,
            onChangeText: setNext,
            autoComplete: "new-password",
            returnKeyType: "go",
            onSubmitEditing: () => mayChange && void savePassword(),
          })}
          <Text style={styles.hint}>
            Al menos {MIN_LENGTH} caracteres. Es la misma con la que compras en la Tienda. Se
            cerrará la sesión de Negocio en tus otros dispositivos.
          </Text>
          {problem("password")}
          <Button
            title="Cambiar contraseña"
            loading={busy === "password"}
            disabled={Boolean(busy) || !mayChange}
            onPress={() => void savePassword()}
          />
          {person?.email ? (
            <Pressable
              accessibilityRole="button"
              disabled={Boolean(busy)}
              onPress={() => void sendLink()}
            >
              <Text style={styles.link}>
                {busy === "email" ? "Enviando…" : "No recuerdo la actual: enviarme un correo"}
              </Text>
            </Pressable>
          ) : null}
          {problem("email")}
        </View>
      </Section>
      <Section icon="shieldCheck" title="Otros dispositivos">
        <View style={styles.form}>
          <Text style={styles.hint}>
            ¿Perdiste un teléfono o entraste en uno prestado? Cierra Negocio en todos los demás y
            dejarán de recibir avisos. En{" "}
            {Platform.OS === "web" ? "este navegador" : "este teléfono"} sigues dentro.
          </Text>
          {password("Tu contraseña", {
            value: closing,
            onChangeText: setClosing,
            autoComplete: "current-password",
            returnKeyType: "go",
            onSubmitEditing: () => closing && void closeSessions(),
          })}
          {problem("sessions")}
          <Button
            title="Cerrar en los demás dispositivos"
            variant="secondary"
            loading={busy === "sessions"}
            disabled={Boolean(busy) || !closing}
            onPress={() => void closeSessions()}
          />
        </View>
      </Section>
      <Button
        title="Cerrar sesión"
        icon="logOut"
        variant="secondary"
        style={styles.signOut}
        onPress={() => void signOut()}
      />
    </OperationList>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
    form: { padding: 14, gap: 12 },
    field: { gap: 6, maxWidth: 440 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    input: theme.field,
    link: { color: theme.action, fontSize: 15, fontWeight: "600", paddingVertical: 10 },
    signOut: { marginTop: 18 },
  });
