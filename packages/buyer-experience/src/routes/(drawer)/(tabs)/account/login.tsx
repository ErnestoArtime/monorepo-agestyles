import { apiMessage, errorCause, explainError } from "@agestyles/api-client/error-cause";
import { validContactEmail } from "../../../../lib/delivery-validation";
import { AccessPanel, styles } from "../../../../components/account/access";
import { useToast } from "@agestyles/ui-native";
import { FormField } from "../../../../components/account/form-field";
import { Button } from "../../../../components/ui/button";
import { Colors } from "../../../../constants/theme";
import { useCustomer } from "../../../../context/customer-context";
import { useColorScheme } from "../../../../hooks/use-color-scheme";
import { Link, Redirect, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from "react-native";
import { buyerHref, merchantOnboardingHref } from "../../../../config";

function signInError(error: unknown) {
  // A blocked account reads why (AG-253).
  if ((error as { status?: number } | null)?.status === 403 && apiMessage(error))
    return apiMessage(error)!;
  const message = error instanceof Error ? error.message : "";
  return errorCause(error) === "session" ||
    /unauthorized|invalid.*(email|password|credential)/i.test(message)
    ? "El correo y la contraseña no coinciden. Inténtalo de nuevo."
    : explainError(error, "No se pudo iniciar sesión. Revisa tus datos e inténtalo de nuevo.");
}

export default function LoginScreen() {
  const { intent, pedido, volver, producto, variante } = useLocalSearchParams<{
    intent?: string;
    pedido?: string;
    volver?: string;
    producto?: string;
    variante?: string;
  }>();
  const onboarding = merchantOnboardingHref(intent);
  const { login, customer } = useCustomer();
  // Signing in to go on elsewhere leaves this page in its tab: coming back to it, the account.
  const signedIn = useRef(false);
  signedIn.current = Boolean(customer);
  useFocusEffect(
    useCallback(() => {
      if (signedIn.current && !onboarding) router.replace(buyerHref("/(drawer)/(tabs)/account"));
    }, [onboarding]),
  );
  const passwordField = useRef<TextInput>(null);
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const toast = useToast();
  const setError = (text: string) => toast.show(text, "error");

  const handleLogin = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!validContactEmail(normalizedEmail) || !password) {
      setError("Escribe tu correo electrónico y tu contraseña.");
      return;
    }

    setLoading(true);

    try {
      await login(normalizedEmail, password);
      if (onboarding) router.replace(onboarding);
      // Back to what asked for the session: a purchase opened by its link, a store to follow…
      else if (pedido)
        router.replace(
          buyerHref({ pathname: "/(drawer)/(tabs)/account/orders/[id]", params: { id: pedido } }),
        );
      else if (volver && router.canGoBack()) router.back();
      else if (producto)
        router.replace(
          buyerHref({
            pathname: "/(drawer)/(tabs)/(home)/product/[id]",
            params: { id: producto, variant: variante },
          }),
        );
      else router.replace(buyerHref("/(drawer)/(tabs)/account"));
    } catch (cause) {
      setError(signInError(cause));
    } finally {
      setLoading(false);
    }
  };

  // Signing in or registering to create a store happens inside the onboarding card now: an old
  // link here goes back there instead of opening the Tienda with its menus.
  if (onboarding) return <Redirect href={onboarding} />;

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: colors.background }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <AccessPanel icon="userCircle">
          <View style={styles.intro}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
              Bienvenido de nuevo
            </Text>
            <Text style={[styles.description, { color: colors.icon }]}>
              {onboarding
                ? "Inicia sesión con tu cuenta de AgeStyles para continuar el alta de tu tienda."
                : "Inicia sesión para ver tus compras y seguir comprando."}
            </Text>
          </View>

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
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => passwordField.current?.focus()}
            />
            <FormField
              ref={passwordField}
              label="Contraseña"
              value={password}
              onChangeText={setPassword}
              placeholder="Escribe tu contraseña"
              secureTextEntry
              autoCapitalize="none"
              autoComplete="current-password"
              textContentType="password"
              onSubmitEditing={handleLogin}
              returnKeyType="go"
            />

            <Button
              title="Iniciar sesión"
              loading={loading}
              disabled={!email.trim() || !password}
              onPress={handleLogin}
            />
            <Link
              href={buyerHref({
                pathname: "/(drawer)/(tabs)/account/forgot-password",
                params: onboarding ? { intent: "merchant" } : undefined,
              })}
              accessibilityRole="link"
              style={[styles.forgot, { color: colors.tint }]}
            >
              ¿Olvidaste tu contraseña?
            </Link>
          </View>

          <Text style={[styles.footer, { color: colors.icon }]}>
            ¿Nuevo en AgeStyles?{" "}
            <Link
              href={buyerHref({
                pathname: "/(drawer)/(tabs)/account/register",
                params: onboarding ? { intent: "merchant" } : { producto, variante },
              })}
              style={{ color: colors.tint }}
            >
              Crear una cuenta
            </Link>
          </Text>
        </AccessPanel>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
