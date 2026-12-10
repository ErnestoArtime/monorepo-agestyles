import { Icon } from "@agestyles/icons";
import { useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";

export type CategoryNode = { id: string; name: string; parent_category_id: string | null };

/** «Moda › Moda mujer»: a category with its parents, for choosing where something goes. */
export function categoryPath(categories: CategoryNode[], id: string | null | undefined): string {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const names: string[] = [];
  let current = id ? byId.get(id) : undefined;
  for (let depth = 0; current && depth < 8; depth += 1) {
    names.unshift(current.name);
    current = current.parent_category_id ? byId.get(current.parent_category_id) : undefined;
  }
  return names.join(" › ");
}

const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Searchable list of categories shown with their path. `rootLabel` adds a first choice
 * meaning «no parent» (a main category).
 */
export function CategoryPicker({
  categories,
  value,
  onChange,
  rootLabel,
  label,
}: {
  categories: CategoryNode[];
  value: string | null;
  onChange: (id: string | null) => void;
  rootLabel?: string;
  label: string;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const trigger = useRef<View>(null);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const options = useMemo(
    () =>
      categories
        .map((category) => ({ id: category.id, path: categoryPath(categories, category.id) }))
        .sort((a, b) => a.path.localeCompare(b.path, "es")),
    [categories],
  );
  const search = plain(query.trim());
  const filtered = options.filter((option) => !search || plain(option.path).includes(search));
  const chosen = options.find((option) => option.id === value)?.path;
  const currentLabel = chosen || (value === null ? rootLabel : undefined);

  function select(id: string | null) {
    onChange(id);
    setExpanded(false);
    setQuery("");
    if (Platform.OS === "web") trigger.current?.focus();
  }

  return (
    <View style={styles.box}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        ref={trigger}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${currentLabel || "Elegir categoría"}`}
        aria-expanded={expanded}
        onPress={() => {
          setExpanded(!expanded);
          setQuery("");
        }}
        style={({ pressed }) => [styles.trigger, pressed && styles.optionOn]}
      >
        <Text style={[styles.triggerText, !currentLabel && styles.muted]}>
          {currentLabel || "Elegir categoría"}
        </Text>
        <Icon name={expanded ? "chevronUp" : "chevronDown"} size={18} color={theme.muted} />
      </Pressable>
      {expanded ? (
        <>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Buscar categoría"
            placeholderTextColor={theme.muted}
            accessibilityLabel={`${label}: buscar`}
            style={styles.input}
          />
          <ScrollView
            style={styles.options}
            contentContainerStyle={styles.box}
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
          >
            {rootLabel ? (
              <Option
                text={rootLabel}
                selected={value === null}
                onPress={() => select(null)}
                styles={styles}
              />
            ) : null}
            {filtered.map((option) => (
              <Option
                key={option.id}
                text={option.path}
                selected={value === option.id}
                onPress={() => select(option.id)}
                styles={styles}
              />
            ))}
            {!filtered.length ? (
              <Text accessibilityLiveRegion="polite" style={styles.empty}>
                {search ? "No hay categorías que coincidan." : "No hay categorías disponibles."}
              </Text>
            ) : null}
          </ScrollView>
        </>
      ) : null}
    </View>
  );
}

function Option({
  text,
  selected,
  onPress,
  styles,
}: {
  text: string;
  selected: boolean;
  onPress: () => void;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={selected}
      onPress={onPress}
      style={[styles.option, selected && styles.optionOn]}
    >
      <Text style={styles.optionText}>{text}</Text>
    </Pressable>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    box: { gap: 6 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    trigger: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
      backgroundColor: theme.surface,
    },
    triggerText: { flex: 1, color: theme.text, fontSize: 15 },
    muted: { color: theme.muted },
    input: {
      minHeight: 44,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      color: theme.text,
      backgroundColor: theme.surface,
      fontSize: 15,
    },
    option: {
      minHeight: 40,
      paddingHorizontal: 12,
      paddingVertical: 6,
      justifyContent: "center",
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
    },
    optionOn: { borderColor: theme.action, backgroundColor: theme.quietSurface },
    optionText: { color: theme.text, fontSize: 14 },
    options: { maxHeight: 220, flexGrow: 0 },
    empty: { color: theme.muted, fontSize: 14, paddingVertical: 8 },
  });
