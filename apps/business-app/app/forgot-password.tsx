import { Button } from "@agestyles/ui-native";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { AuthInput, AuthNotice, AuthScreen } from "../components/auth-screen";
import { useAdmin } from "../context/admin-context";
import { requestPasswordReset, useBusiness } from "../context/business-context";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { member } = useBusiness();
  const { admin } = useAdmin();
  // Opened from «Cambiar contraseña» with a session: the link goes to that account (AG-246).
  const own = member?.member?.email ?? admin?.email ?? "";
  const [typed, setEmail] = useState("");
  const email = own || typed;
  const [phase, setPhase] = useState<"idle" | "sending" | "sent" | "error" | "invalid">("idle");

  async function submit() {
    if (!EMAIL.test(email.trim())) return setPhase("invalid");
    setPhase("sending");
    try {
      await requestPasswordReset(email);
      setPhase("sent");
    } catch {
      setPhase("error");
    }
  }

  return (
    <AuthScreen
      title={own ? "Cambiar contraseña" : "Recupera tu contraseña"}
      subtitle={
        own
          ? `Te enviaremos a ${own} un enlace para elegir una contraseña nueva.`
          : "Escribe el correo de tu cuenta de equipo y te enviaremos un enlace para elegir una contraseña nueva."
      }
    >
      {phase === "sent" ? (
        <AuthNotice tone="success">
          {own
            ? "Solicitud enviada. Abre el enlace que te llegará al correo para elegir la contraseña nueva."
            : "Si existe una cuenta con ese correo, te hemos enviado un enlace para elegir una contraseña nueva."}
        </AuthNotice>
      ) : (
        <>
          {own ? null : (
            <AuthInput
              label="Correo del equipo"
              value={email}
              onChangeText={(value) => {
                setEmail(value);
                if (phase === "invalid" || phase === "error") setPhase("idle");
              }}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              placeholder="nombre@tienda.com"
              returnKeyType="send"
              onSubmitEditing={() => void submit()}
            />
          )}
          {phase === "invalid" ? (
            <AuthNotice tone="error">Escribe un correo válido.</AuthNotice>
          ) : null}
          {phase === "error" ? (
            <AuthNotice tone="error">
              No se pudo enviar la solicitud. Revisa tu conexión e inténtalo de nuevo.
            </AuthNotice>
          ) : null}
          <Button
            title="Enviar enlace"
            loading={phase === "sending"}
            disabled={!email.trim()}
            onPress={() => void submit()}
          />
        </>
      )}
      <Button
        title={own ? "Volver" : "Volver a iniciar sesión"}
        variant="secondary"
        onPress={() =>
          own && router.canGoBack() ? router.back() : router.replace("/entrada" as Href)
        }
      />
    </AuthScreen>
  );
}
