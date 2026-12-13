import { useAndroidTracking } from "@agestyles/ui-native";
import { Icon } from "@agestyles/icons";
import type { ReactNode } from "react";
import { StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { AuthFrame } from "./auth-frame";
import { PasswordInput } from "./password-input";

/** Public page (no session needed) for the account recovery screens. */
export function AuthScreen({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  const theme = useBusinessTheme();
  const tracking = useAndroidTracking();
  const styles = createStyles(theme, tracking);
  return (
    <AuthFrame>
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      <Text style={styles.subtitle}>{subtitle}</Text>
      <View style={styles.form}>{children}</View>
    </AuthFrame>
  );
}

export function AuthInput({
  label,
  secureTextEntry,
  ...props
}: TextInputProps & { label: string }) {
  const theme = useBusinessTheme();
  const tracking = useAndroidTracking();
  const styles = createStyles(theme, tracking);
  const Input = secureTextEntry ? PasswordInput : TextInput;
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Input
        accessibilityLabel={label}
        placeholderTextColor={theme.placeholderText}
        style={styles.input}
        {...props}
      />
    </View>
  );
}

/** Result of an action, announced to screen readers; never carries raw backend text. */
export function AuthNotice({ tone, children }: { tone: "error" | "success"; children: ReactNode }) {
  const theme = useBusinessTheme();
  const tracking = useAndroidTracking();
  const styles = createStyles(theme, tracking);
  const error = tone === "error";
  return (
    <View
      accessibilityRole={error ? "alert" : undefined}
      accessibilityLiveRegion="polite"
      style={[styles.notice, { backgroundColor: error ? theme.errorSoft : theme.successSoft }]}
    >
      <Icon
        name={error ? "alert" : "check"}
        size={20}
        color={error ? theme.error : theme.success}
      />
      <Text style={[styles.noticeText, { color: theme.text }]}>{children}</Text>
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>, tracking: number) =>
  StyleSheet.create({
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
      marginBottom: 18,
      maxWidth: 440,
    },
    form: { gap: 14, maxWidth: 440 },
    field: { gap: 8 },
    label: { color: theme.text, letterSpacing: tracking, fontSize: 14, fontWeight: "500" },
    input: { ...theme.field, height: 52 },
    notice: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: 10,
      padding: 14,
      borderRadius: 12,
    },
    noticeText: { flex: 1, letterSpacing: tracking, fontSize: 14, lineHeight: 20 },
  });
