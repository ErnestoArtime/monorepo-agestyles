import { useKeyboardCover } from "@agestyles/ui-native";
import { HAVANA_MUNICIPALITIES } from "@agestyles/api-client/havana";
import { Icon } from "@agestyles/icons";
import React, { useState } from "react";
import {
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

export function MunicipalityPicker({
  value,
  onChange,
  invalid,
  triggerRef,
}: {
  value: string;
  onChange: (city: string) => void;
  invalid: boolean;
  triggerRef: (node: View | null) => void;
}) {
  const colors = Colors[useColorScheme() ?? "light"];
  const insets = useSafeAreaInsets();
  const { cover, onLayout } = useKeyboardCover();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const options = HAVANA_MUNICIPALITIES.filter((city) =>
    normalize(city).includes(normalize(search)),
  );
  const close = () => {
    Keyboard.dismiss();
    setOpen(false);
  };
  return (
    <>
      <Pressable
        ref={triggerRef}
        accessibilityRole="button"
        accessibilityLabel="Municipio de La Habana"
        accessibilityValue={{ text: value || "Sin elegir" }}
        accessibilityState={{ expanded: open }}
        style={[
          styles.trigger,
          {
            borderColor: invalid ? colors.error : colors.border,
            backgroundColor: colors.surfaceMuted,
          },
        ]}
        onPress={() => {
          Keyboard.dismiss();
          setSearch("");
          setOpen(true);
        }}
      >
        <Text style={{ flex: 1, fontSize: 16, color: value ? colors.text : colors.icon }}>
          {value || "Elige un municipio"}
        </Text>
        <Icon name="chevronDown" size={20} color={colors.icon} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <View
          onLayout={onLayout}
          style={[styles.shade, { paddingTop: insets.top + 24, paddingBottom: cover }]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cerrar"
            style={StyleSheet.absoluteFill}
            onPress={close}
          />
          <View
            accessibilityViewIsModal
            style={[
              styles.sheet,
              { backgroundColor: colors.cardBackground, paddingBottom: insets.bottom + 12 },
            ]}
          >
            <View style={styles.row}>
              <Text
                accessibilityRole="header"
                style={{ flex: 1, color: colors.text, fontWeight: "700", fontSize: 19 }}
              >
                Elige un municipio
              </Text>
              <Pressable
                onPress={close}
                accessibilityRole="button"
                accessibilityLabel="Cerrar"
                style={styles.close}
              >
                <Icon name="close" size={22} color={colors.text} />
              </Pressable>
            </View>
            <TextInput
              value={search}
              onChangeText={setSearch}
              accessibilityLabel="Buscar municipio"
              placeholder="Buscar municipio"
              autoCorrect={false}
              placeholderTextColor={colors.icon}
              style={[styles.input, { backgroundColor: colors.surfaceMuted, color: colors.text }]}
            />
            <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
              {options.map((city) => (
                <Pressable
                  key={city}
                  accessibilityLabel={city}
                  accessibilityRole="button"
                  accessibilityState={{ selected: city === value }}
                  onPress={() => {
                    close();
                    onChange(city);
                  }}
                  style={({ pressed }) => [
                    styles.row,
                    {
                      backgroundColor:
                        pressed || city === value ? colors.surfaceMuted : "transparent",
                    },
                  ]}
                >
                  <Text style={{ flex: 1, fontSize: 16, color: colors.text }}>{city}</Text>
                  {city === value && <Icon name="check" size={18} color={colors.tint} />}
                </Pressable>
              ))}
              {!options.length && (
                <Text style={{ color: colors.icon, padding: 16 }}>No hay coincidencias.</Text>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}
const styles = StyleSheet.create({
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    marginBottom: 12,
  },
  shade: {
    flex: 1,
    justifyContent: "flex-start",
    paddingHorizontal: 12,
    backgroundColor: "rgba(0,0,0,0.42)",
  },
  sheet: {
    height: "58%",
    maxHeight: 420,
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  row: {
    minHeight: 48,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 10,
  },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  input: {
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 12,
    fontSize: 16,
    marginVertical: 8,
  },
});
