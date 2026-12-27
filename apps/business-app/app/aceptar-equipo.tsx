import { Button } from "@agestyles/ui-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useState } from "react";
import { AuthInput, AuthNotice, AuthScreen } from "../components/auth-screen";
import { acceptTeamInvite, useBusiness } from "../context/business-context";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Accepting an invitation to a store's team, from the emailed link (AG-202). It used to open the
 * page for administrators, where a store's invitation could never be accepted.
 */
export default function AcceptTeamInviteScreen() {
  const router = useRouter();
  const { token } = useLocalSearchParams<{ token?: string }>();
  const { login } = useBusiness();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setError("");
    if (!token) return setError("El enlace no es válido. Pide una invitación nueva.");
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
    } catch {
      setError(
        "No se pudo aceptar la invitación. Usa el mismo correo al que llegó; si ya tenías cuenta, tu contraseña de siempre. También puede haber caducado: pide otra.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthScreen
      title="Únete al equipo"
      subtitle="Te han invitado a una tienda de AgeStyles. Si ya tienes cuenta de Negocio, usa tu contraseña; si no, elige una."
    >
      {error ? <AuthNotice tone="error">{error}</AuthNotice> : null}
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
      />
      <AuthInput
        label="Contraseña"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        placeholder="Al menos 8 caracteres"
      />
      <Button title="Entrar al equipo" onPress={() => void submit()} loading={busy} />
    </AuthScreen>
  );
}
