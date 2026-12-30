import { HAVANA_MUNICIPALITIES, findMunicipality } from "@agestyles/api-client/havana";
import { Icon } from "@agestyles/icons";
import { BottomSheet, SearchField } from "@agestyles/ui-native";
import { useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

/** A barrio is free text. Keep the municipality list outside the clipped form card. */
export function StoreAreaField({
  value,
  onChange,
  editable = true,
}: {
  value: string;
  onChange: (area: string) => void;
  editable?: boolean;
}) {
  const theme = useBusinessTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const words = plain(query).split(/\s+/);
  const matches = HAVANA_MUNICIPALITIES.filter((name) =>
    words.every((word) => plain(name).includes(word)),
  );
  const close = () => {
    Keyboard.dismiss();
    setOpen(false);
  };
  const choose = (area: string) => {
    if (editable) onChange(area);
    close();
  };
  return (
    <View style={styles.row}>
      <TextInput
        editable={editable}
        accessibilityLabel="Municipio o barrio"
        value={value}
        onChangeText={onChange}
        maxLength={80}
        placeholder="Escribe un barrio o municipio"
        placeholderTextColor={theme.muted}
        style={[theme.field, styles.input, !editable && styles.disabled]}
      />
      {editable ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Elegir municipio"
          accessibilityState={{ expanded: open }}
          style={styles.trigger}
          onPress={() => {
            Keyboard.dismiss();
            setQuery("");
            setOpen(true);
          }}
        >
          <Icon name="chevronDown" size={22} color={theme.action} />
        </Pressable>
      ) : null}
      {open && editable ? (
        <BottomSheet visible onClose={close} title="Municipio o barrio">
          <SearchField
            value={query}
            onChangeText={setQuery}
            maxLength={80}
            accessibilityLabel="Buscar municipio o escribir barrio"
            placeholder="Buscar municipio o escribir barrio"
          />
          <View>
            {matches.map((name) => {
              const selected = findMunicipality(value) === name;
              return (
                <Pressable
                  key={name}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => choose(name)}
                  style={({ pressed }) => [
                    styles.option,
                    { borderBottomColor: theme.border },
                    (pressed || selected) && { backgroundColor: theme.quietSurface },
                  ]}
                >
                  <Text style={{ color: theme.text, fontSize: 16, flex: 1 }}>{name}</Text>
                  {selected ? <Icon name="check" size={20} color={theme.action} /> : null}
                </Pressable>
              );
            })}
            {query.trim() && !findMunicipality(query) ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => choose(query.trim())}
                style={[styles.option, { borderBottomColor: theme.border }]}
              >
                <Text style={{ color: theme.action, fontSize: 16, flex: 1 }}>
                  Usar «{query.trim()}» como barrio
                </Text>
              </Pressable>
            ) : null}
          </View>
        </BottomSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { justifyContent: "center" },
  input: { paddingRight: 48, paddingVertical: 10 },
  disabled: { opacity: 0.6 },
  trigger: {
    position: "absolute",
    right: 0,
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  option: {
    minHeight: 50,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
