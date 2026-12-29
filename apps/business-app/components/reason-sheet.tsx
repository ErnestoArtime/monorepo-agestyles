import { BottomSheet, Button } from "@agestyles/ui-native";
import { useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";

/** Asks why before undoing something: voiding a payment, rejecting a proof, canceling (AG-251). */
export function ReasonSheet({
  visible,
  title,
  message,
  confirmLabel,
  suggestions = [],
  required = true,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  suggestions?: string[];
  required?: boolean;
  busy: boolean;
  error?: string;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const theme = useBusinessTheme();
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (visible) setReason("");
  }, [visible]);
  const written = reason.trim();
  return (
    <BottomSheet
      visible={visible}
      editor
      onClose={() => {
        if (!busy) onClose();
      }}
      title={title}
      footer={
        <Button
          title={confirmLabel}
          variant="danger"
          loading={busy}
          disabled={written ? written.length < 3 : required}
          style={styles.grow}
          onPress={() => onConfirm(written)}
        />
      }
    >
      <View style={styles.body}>
        <Text style={[styles.message, { color: theme.muted }]}>{message}</Text>
        {error ? (
          <Text accessibilityRole="alert" style={[styles.message, { color: theme.error }]}>
            {error}
          </Text>
        ) : null}
        {suggestions.length ? (
          <View style={styles.suggestions}>
            {suggestions.map((text) => (
              <Button
                key={text}
                title={text}
                variant="secondary"
                disabled={busy}
                onPress={() => setReason(text)}
              />
            ))}
          </View>
        ) : null}
        <TextInput
          value={reason}
          onChangeText={setReason}
          accessibilityLabel="Motivo"
          placeholder={required ? "Escribe el motivo" : "Motivo (opcional)"}
          placeholderTextColor={theme.placeholderText}
          maxLength={240}
          multiline
          style={[theme.field, styles.input]}
        />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: 14 },
  message: { fontSize: 14, lineHeight: 20 },
  suggestions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  input: { minHeight: 88, paddingVertical: 12, textAlignVertical: "top" },
  grow: { flex: 1 },
});
