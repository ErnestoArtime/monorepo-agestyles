import { Icon } from "@agestyles/icons";
import { BottomSheet, useUiTheme } from "@agestyles/ui-native";
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useResponsive } from "../hooks/use-responsive";
import type { CatalogSort } from "../lib/list-filters";

const SORTS: { value: CatalogSort; label: string; short: string }[] = [
  { value: "featured", label: "Recomendados", short: "Recomendados" },
  { value: "newest", label: "Más nuevos primero", short: "Más nuevos" },
  { value: "price_asc", label: "Precio: de menor a mayor", short: "Menor precio" },
  { value: "price_desc", label: "Precio: de mayor a menor", short: "Mayor precio" },
  { value: "name_asc", label: "Nombre: de la A a la Z", short: "Nombre A-Z" },
  { value: "name_desc", label: "Nombre: de la Z a la A", short: "Nombre Z-A" },
];

/**
 * The order of a product list, always in sight above it, with its own sheet (AG-165). A wide
 * browser opens its own menu next to the button instead (AG-304).
 */
export function SortButton({
  value,
  onChange,
}: {
  value: CatalogSort;
  onChange: (value: CatalogSort) => void;
}) {
  const { color, scheme } = useUiTheme();
  const { isWideWeb } = useResponsive();
  const [open, setOpen] = useState(false);
  const current = SORTS.find((sort) => sort.value === value) ?? SORTS[0]!;
  if (isWideWeb) {
    return (
      <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
        <select
          aria-label="Ordenar por"
          value={current.value}
          onChange={(event) => onChange(event.target.value as CatalogSort)}
          style={{
            appearance: "none",
            minHeight: 44,
            padding: "0 38px 0 16px",
            borderRadius: 22,
            border: `1px solid ${color.border}`,
            background: color.surface,
            color: color.text,
            colorScheme: scheme,
            font: "600 14px system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif",
            cursor: "pointer",
          }}
        >
          {SORTS.map((sort) => (
            <option key={sort.value} value={sort.value}>
              {sort.label}
            </option>
          ))}
        </select>
        <span style={{ position: "absolute", right: 14, pointerEvents: "none", display: "flex" }}>
          <Icon name="chevronDown" size={16} color={color.muted} />
        </span>
      </div>
    );
  }
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Ordenar por: ${current.label}`}
        style={({ pressed }: { pressed: boolean }) => [
          styles.button,
          {
            borderColor: color.border,
            backgroundColor: pressed ? color.placeholder : color.surface,
          },
        ]}
      >
        <Text style={[styles.text, { color: color.text }]} numberOfLines={1}>
          {current.short}
        </Text>
        <Icon name="chevronDown" size={16} color={color.muted} />
      </Pressable>
      <BottomSheet visible={open} onClose={() => setOpen(false)} title="Ordenar por">
        <View accessibilityRole="radiogroup" accessibilityLabel="Ordenar por">
          {SORTS.map((sort) => {
            const selected = sort.value === current.value;
            return (
              <Pressable
                key={sort.value}
                onPress={() => {
                  setOpen(false);
                  if (!selected) onChange(sort.value);
                }}
                accessibilityRole="radio"
                aria-checked={selected}
                accessibilityState={{ checked: selected }}
                style={[styles.option, { borderBottomColor: color.border }]}
              >
                <Text
                  style={[
                    styles.optionText,
                    { color: selected ? color.action : color.text },
                    selected && styles.selected,
                  ]}
                >
                  {sort.label}
                </Text>
                {selected ? <Icon name="check" size={18} color={color.action} /> : null}
              </Pressable>
            );
          })}
        </View>
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    maxWidth: "60%",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
  },
  text: { flexShrink: 1, fontSize: 14, fontWeight: "600" },
  option: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  optionText: { flex: 1, fontSize: 16 },
  selected: { fontWeight: "700" },
});
