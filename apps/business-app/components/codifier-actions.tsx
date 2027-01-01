import { Icon, type IconName } from "@agestyles/icons";
import { Button, type useDialog } from "@agestyles/ui-native";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { usedText } from "../lib/codifiers";

/** One option of a sheet: what it does in words, not only an icon. */
export function Action({
  icon,
  label,
  onPress,
  danger,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  danger?: boolean;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}
    >
      <Icon name={icon} size={20} color={danger ? theme.error : theme.action} />
      <Text style={[styles.actionText, danger && { color: theme.error }]}>{label}</Text>
    </Pressable>
  );
}

/** The name of something that already exists. Mount it with a `key`: it keeps what is typed. */
export function RenameField({
  name,
  busy,
  onSave,
  written,
}: {
  name: string;
  busy: boolean;
  onSave: (name: string) => void;
  /** Kept at «there is a name typed and not saved», for its window to ask before closing. */
  written?: { current: boolean };
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const [text, setText] = useState(name);
  const clean = text.trim();
  useEffect(() => {
    if (!written) return;
    written.current = clean !== name;
    return () => {
      written.current = false;
    };
  }, [clean, name, written]);
  const ready = !!clean && clean !== name && !busy;
  return (
    <View style={styles.rename}>
      <Text style={styles.label}>Nombre</Text>
      <TextInput
        value={text}
        onChangeText={setText}
        accessibilityLabel="Nombre"
        returnKeyType="done"
        onSubmitEditing={() => ready && onSave(clean)}
        style={theme.field}
      />
      <Button
        title="Guardar nombre"
        variant="secondary"
        disabled={!ready}
        loading={busy}
        onPress={() => onSave(clean)}
      />
    </View>
  );
}

/** «Posición 2 de 6», with its buttons to go up and down (AG-254). */
export function Position({
  index,
  total,
  busy,
  onMove,
}: {
  index: number;
  total: number;
  busy: boolean;
  onMove: (delta: 1 | -1) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  if (total < 2 || index < 0) return null;
  return (
    <View style={styles.action}>
      <Text style={styles.actionText}>
        Posición {index + 1} de {total}
      </Text>
      {(
        [
          ["chevronUp", "Subir", -1, index === 0],
          ["chevronDown", "Bajar", 1, index === total - 1],
        ] as const
      ).map(([icon, label, delta, last]) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled: busy || last }}
          disabled={busy || last}
          onPress={() => onMove(delta)}
          style={({ pressed }) => [
            styles.step,
            pressed && styles.pressed,
            (busy || last) && { opacity: 0.35 },
          ]}
        >
          <Icon name={icon} size={20} color={theme.action} />
        </Pressable>
      ))}
    </View>
  );
}

/**
 * What to do with something the person wants to delete (AG-243): what no product uses is deleted
 * after confirming; what is in use can only stop being offered. The server checks it again.
 */
export async function askRemoval(
  dialog: ReturnType<typeof useDialog>,
  {
    name,
    count,
    article,
    active,
    message = "",
  }: { name: string; count: number; article: "la" | "lo"; active: boolean; message?: string },
): Promise<"delete" | "deactivate" | null> {
  if (!count)
    return (await dialog.confirm({
      tone: "danger",
      title: `¿Eliminar «${name}»?`,
      message: `${message || `${usedText(0, article)}.`} No se puede deshacer.`,
      confirmLabel: "Eliminar",
    }))
      ? "delete"
      : null;
  const reason = `${usedText(count, article)}, así que no se puede eliminar.`;
  if (!active) {
    await dialog.notify({
      tone: "info",
      title: `«${name}» está en uso`,
      message: `${reason} Ya no se ofrece para productos nuevos.`,
    });
    return null;
  }
  return (await dialog.confirm({
    tone: "warning",
    icon: "eyeOff",
    title: `«${name}» está en uso`,
    message: `${reason} Si dejas de ${article === "la" ? "ofrecerla" : "ofrecerlo"}, no se podrá elegir en productos nuevos y los que ya ${article} usan no cambian.`,
    confirmLabel: article === "la" ? "Dejar de ofrecerla" : "Dejar de ofrecerlo",
  }))
    ? "deactivate"
    : null;
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    action: {
      minHeight: 52,
      flexDirection: "row",
      alignItems: "center",
      gap: 14,
      borderRadius: 10,
      paddingHorizontal: 4,
    },
    actionText: { flex: 1, color: theme.text, fontSize: 16, fontWeight: "500" },
    step: {
      width: 44,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 10,
    },
    pressed: { backgroundColor: theme.quietSurface },
    rename: { gap: 10 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
  });
