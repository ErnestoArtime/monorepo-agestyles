import { explainError } from "@agestyles/api-client/error-cause";
import { validContactEmail } from "../../../../lib/delivery-validation";
import { AccessPanel, styles } from "../../../../components/account/access";
import { useToast } from "@agestyles/ui-native";
import { FormField } from "../../../../components/account/form-field";
import { Button } from "../../../../components/ui/button";
import { Colors } from "../../../../constants/theme";
import { useColorScheme } from "../../../../hooks/use-color-scheme";
import { sdk, buyerHref } from "../../../../config";
import { Link, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

const SENT =
  "Si existe una cuenta con ese correo, te hemos enviado un enlace para elegir una contraseña nueva.";

export default function ForgotPasswordScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const { intent } = useLocalSearchParams<{ intent?: string }>();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const toast = useToast();
  const setError = (text: string) => toast.show(text, "error");

  const handleSubmit = async () => {
    const identifier = email.trim().toLowerCase();
    if (!validContactEmail(identifier)) {
      setError("Introduce el correo electrónico de tu cuenta.");
      return;
    }
    setLoading(true);

    try {
      // The server answers the same way whether or not the account exists.
      await sdk.auth.resetPassword("customer", "emailpass", { identifier });
      setSent(true);
    } catch (cause) {
      setError(
        explainError(
          cause,
          "No se pudo enviar la solicitud. Revisa tu conexión e inténtalo de nuevo.",
        ),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <AccessPanel icon="send">
          <View style={styles.intro}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
              Recupera tu contraseña
            </Text>
            <Text style={[styles.description, { color: colors.icon }]}>
              {sent
                ? "Revisa tu correo para continuar."
                : "Te enviaremos un enlace para elegir una contraseña nueva."}
            </Text>
          </View>

          {sent ? (
            <View style={styles.form}>
              <Text
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                style={[styles.body, { color: colors.text }]}
              >
                {SENT}
              </Text>
              <Text style={[styles.description, { color: colors.icon }]}>
                Revisa también la carpeta de correo no deseado. El enlace caduca pronto.
              </Text>
            </View>
          ) : (
            <View style={styles.form}>
              <FormField
                label="Correo electrónico"
                value={email}
                onChangeText={setEmail}
                placeholder="nombre@ejemplo.com"
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                textContentType="emailAddress"
                returnKeyType="go"
                onSubmitEditing={handleSubmit}
              />

              <Button
                title="Enviar enlace"
                loading={loading}
                disabled={!email.trim()}
                onPress={handleSubmit}
              />
            </View>
          )}
          <Link
            replace
            href={buyerHref({
              pathname: "/(drawer)/(tabs)/account/login",
              params: intent === "merchant" ? { intent } : undefined,
            })}
            style={[styles.forgot, { color: colors.tint }]}
          >
            Volver a iniciar sesión
          </Link>
        </AccessPanel>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
