import { apiMessage, explainError } from "@agestyles/api-client/error-cause";
import { Button } from "@agestyles/ui-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useState } from "react";
import { AuthInput, AuthNotice, AuthScreen } from "../components/auth-screen";
import { acceptTeamInvite, useBusiness } from "../context/business-context";
import { acceptProblem, inviteLinkProblem, readTeamInvite } from "../lib/team-invite";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Accepting an invitation to a store's team, from the emailed link (AG-202). It used to open the
 * page for administrators, where a store's invitation could never be accepted.
 */
export default function AcceptTeamInviteScreen() {
  const router = useRouter();
  const { token } = useLocalSearchParams<{ token?: string }>();
  const { login } = useBusiness();
  const invite = readTeamInvite(token);
  const [refused, setRefused] = useState("");
  const broken = refused || inviteLinkProblem(invite);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [typed, setEmail] = useState<string | null>(null);
  const email = typed ?? invite?.email ?? "";
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setError("");
    if (!token || busy) return;
    if (!firstName.trim()) return setError("Escribe tu nombre.");
    if (!EMAIL.test(email.trim())) return setError("Escribe el correo al que llegó la invitación.");
    if (password.length < 8) return setError("La contraseña necesita al menos 8 caracteres.");
    setBusy(true);
    try {
      await acceptTeamInvite({
        token,
        email: email.trim().toLowerCase(),
        password,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
      });
      await login(email.trim().toLowerCase(), password);
      router.replace("/entrada" as Href);
    } catch (cause) {
      const problem = acceptProblem(cause);
      if (problem?.broken) setRefused(problem.text);
      else
        setError(
          problem?.text ??
            apiMessage(cause) ??
            explainError(
              cause,
              "No se pudo aceptar la invitación. Revisa tus datos e inténtalo de nuevo.",
            ),
        );
    } finally {
      setBusy(false);
    }
  }

  if (broken)
    return (
      <AuthScreen
        title="Invitación no válida"
        subtitle={
          invite?.store
            ? `Te invitaron al equipo de ${invite.store}.`
            : "Con este enlace no se puede entrar en ningún equipo."
        }
      >
        <AuthNotice tone="error">{broken}</AuthNotice>
        <Button title="Ir a la entrada" onPress={() => router.replace("/entrada" as Href)} />
      </AuthScreen>
    );

  return (
    <AuthScreen
      title={invite?.store ? `Únete a ${invite.store}` : "Únete al equipo"}
      subtitle="Te han invitado a su equipo en AgeStyles. Si ya tienes cuenta, usa tu contraseña; si no, elige una."
    >
      <AuthInput
        label="Nombre"
        value={firstName}
        onChangeText={setFirstName}
        autoComplete="given-name"
      />
      <AuthInput
        label="Apellidos"
        value={lastName}
        onChangeText={setLastName}
        autoComplete="family-name"
      />
      <AuthInput
        label="Correo"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
        autoComplete="email"
        placeholder="El correo de la invitación"
        onSubmitEditing={() => void submit()}
      />
      <AuthInput
        label="Contraseña"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        placeholder="Al menos 8 caracteres"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      {error ? <AuthNotice tone="error">{error}</AuthNotice> : null}
      <Button title="Entrar al equipo" onPress={() => void submit()} loading={busy} />
    </AuthScreen>
  );
}
