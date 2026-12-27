import { Icon } from "@agestyles/icons";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import { useState, type Ref } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
} from "react-native";

type FormFieldProps = TextInputProps & { label: string; ref?: Ref<TextInput> };

/** Labelled input; password fields get a «show/hide» eye. */
export function FormField({ label, style, secureTextEntry, ref, ...props }: FormFieldProps) {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? "light"];
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);

  return (
    <View style={styles.container}>
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      <View>
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          placeholderTextColor={colors.icon}
          selectionColor={colors.tint}
          secureTextEntry={secureTextEntry && !visible}
          style={[
            styles.input,
            secureTextEntry && styles.withEye,
            {
              backgroundColor: focused ? colors.cardBackground : colors.background,
              ...(Platform.OS === "web"
                ? {
                    outlineWidth: 0,
                    outlineStyle: "solid",
                    boxShadow: focused ? `0 0 0 3px ${colors.tint}20` : "none",
                  }
                : {}),
              borderColor: focused ? colors.tint : colors.border,
              color: colors.text,
            },
            style,
          ]}
          {...props}
          onFocus={(e) => {
            setFocused(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            props.onBlur?.(e);
          }}
        />
        {secureTextEntry ? (
          <Pressable
            onPress={() => setVisible((current) => !current)}
            accessibilityRole="button"
            accessibilityLabel={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
            hitSlop={8}
            style={styles.eye}
          >
            <Icon name={visible ? "eyeOff" : "eye"} size={20} color={colors.icon} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 7 },
  label: { fontSize: 14, fontWeight: "600" },
  input: {
    minHeight: Platform.OS === "web" ? 44 : 48,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 16,
  },
  withEye: { paddingRight: 48 },
  eye: {
    position: "absolute",
    right: 6,
    top: 0,
    bottom: 0,
    width: 40,
    alignItems: "center",
    justifyContent: "center",
  },
});
