import { explainError } from "@agestyles/api-client/error-cause";
import { validContactEmail } from "../../../../lib/delivery-validation";
import { AccessPanel, styles } from "../../../../components/account/access";
import { useToast } from "@agestyles/ui-native";
import { FormField } from "../../../../components/account/form-field";
import { Button } from "../../../../components/ui/button";
import { Colors } from "../../../../constants/theme";
import { useCustomer } from "../../../../context/customer-context";
import { useColorScheme } from "../../../../hooks/use-color-scheme";
import { useResponsive } from "../../../../hooks/use-responsive";
import { Link, Redirect, router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from "react-native";
import { buyerHref, merchantOnboardingHref } from "../../../../config";

function registrationError(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (/identity.*already exists|already.*registered|email.*already/i.test(message)) {
    return "Ya existe una cuenta con este correo electrónico. Inicia sesión en su lugar.";
  }
  return explainError(error, "No se pudo crear la cuenta. Revisa los datos e inténtalo de nuevo.");
}

export default function RegisterScreen() {
  const { intent, correo, volver, producto, variante } = useLocalSearchParams<{
    intent?: string;
    /** Of a purchase just made without an account (AG-255). */
    correo?: string;
    volver?: string;
    producto?: string;
    variante?: string;
  }>();
  const onboarding = merchantOnboardingHref(intent);
  const lastNameField = useRef<TextInput>(null);
  const emailField = useRef<TextInput>(null);
  const passwordField = useRef<TextInput>(null);
  const { register } = useCustomer();
  const { isWideWeb } = useResponsive();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState(correo ?? "");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const toast = useToast();
  const setError = (text: string) => toast.show(text, "error");

  const handleRegister = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (
      !firstName.trim() ||
      !lastName.trim() ||
      !validContactEmail(normalizedEmail) ||
      password.length < 8
    ) {
      setError(
        "Escribe tu nombre, un correo electrónico válido y una contraseña de al menos 8 caracteres.",
      );
      return;
    }

    setLoading(true);

    try {
      await register({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: normalizedEmail,
        password,
      });
      if (volver && !onboarding && router.canGoBack()) router.back();
      // To the product whose notice was asked for without an account (AG-304).
      else if (producto && !onboarding)
        router.replace(
          buyerHref({
            pathname: "/(drawer)/(tabs)/(home)/product/[id]",
            params: { id: producto, variant: variante },
          }),
        );
      else router.replace(onboarding ?? buyerHref("/(drawer)/(tabs)/account"));
    } catch (cause) {
      setError(registrationError(cause));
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
        <AccessPanel icon="user">
          <View style={styles.intro}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
              Crea tu cuenta
            </Text>
            <Text style={[styles.description, { color: colors.icon }]}>
              Guarda y consulta tus pedidos desde tu cuenta.
            </Text>
          </View>

          <View style={styles.form}>
            <View style={isWideWeb ? styles.nameColumns : styles.form}>
              <View style={isWideWeb && styles.nameColumn}>
                <FormField
                  label="Nombre"
                  value={firstName}
                  onChangeText={setFirstName}
                  autoComplete="given-name"
                  textContentType="givenName"
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => lastNameField.current?.focus()}
                />
              </View>
              <View style={isWideWeb && styles.nameColumn}>
                <FormField
                  ref={lastNameField}
                  label="Apellidos"
                  value={lastName}
                  onChangeText={setLastName}
                  autoComplete="family-name"
                  textContentType="familyName"
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => emailField.current?.focus()}
                />
              </View>
            </View>
            <FormField
              ref={emailField}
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
              placeholder="Al menos 8 caracteres"
              secureTextEntry
              autoCapitalize="none"
              autoComplete="new-password"
              textContentType="newPassword"
              onSubmitEditing={handleRegister}
              returnKeyType="go"
            />
            {password && password.length < 8 ? (
              <Text style={{ color: colors.icon, fontSize: 13 }}>
                {`Faltan ${8 - password.length} para llegar a los 8 caracteres.`}
              </Text>
            ) : null}

            <Button
              title="Crear cuenta"
              loading={loading}
              disabled={
                !firstName.trim() || !lastName.trim() || !email.trim() || password.length < 8
              }
              onPress={handleRegister}
            />
          </View>

          <Text style={[styles.footer, { color: colors.icon }]}>
            ¿Ya tienes una cuenta?{" "}
            <Link
              href={buyerHref({
                pathname: "/(drawer)/(tabs)/account/login",
                params: onboarding ? { intent: "merchant" } : undefined,
              })}
              style={{ color: colors.tint }}
            >
              Iniciar sesión
            </Link>
          </Text>
        </AccessPanel>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
