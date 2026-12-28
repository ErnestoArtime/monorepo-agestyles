import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { Button } from "@agestyles/ui-native";
import {
  chosen,
  distinct,
  matchingPeople,
  type Choices,
  type DirectoryEntry,
} from "../lib/admin-choices";
import { useBusinessTheme } from "../hooks/use-business-theme";

export function Suggestions({
  items,
  select,
  label,
  disabled = false,
  remove = false,
  selected,
}: {
  items: string[];
  select: (value: string) => void;
  label: string;
  disabled?: boolean;
  remove?: boolean;
  selected?: string;
}) {
  const theme = useBusinessTheme();
  if (!items.length) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {items.map((item) => (
        <Pressable
          key={item}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={label + " " + item}
          accessibilityState={selected !== undefined ? { selected: selected === item } : undefined}
          onPress={() => select(item)}
          style={({ pressed }) => ({
            maxWidth: "100%",
            minHeight: 44,
            justifyContent: "center",
            paddingHorizontal: 12,
            paddingVertical: 6,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: remove || selected === item ? theme.action : theme.border,
            opacity: disabled || pressed ? 0.55 : 1,
          })}
        >
          <Text style={{ color: remove || selected === item ? theme.action : theme.text }}>
            {item}
            {remove ? "  ×" : ""}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
export function ChoiceEditor({
  label,
  value,
  onChange,
  suggestions = [],
  excluded = [],
}: {
  label: string;
  value: Choices;
  onChange: (value: Choices) => void;
  suggestions?: string[];
  excluded?: string[];
}) {
  const theme = useBusinessTheme();
  const next = chosen(value, excluded);
  const add = () => onChange({ values: next, pending: "" });
  const [expanded, expand] = useState(false);
  const available = distinct(suggestions, [...excluded, ...next]);
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: theme.text, fontWeight: "600" }}>{label}</Text>
      <Suggestions
        items={value.values}
        label="Quitar"
        remove
        select={(item) => onChange({ ...value, values: value.values.filter((v) => v !== item) })}
      />
      <Suggestions
        items={expanded ? available : available.slice(0, 10)}
        label="Añadir"
        select={(item) => onChange({ ...value, values: [...value.values, item] })}
      />
      {available.length > 10 ? (
        <Button
          title={expanded ? "Ver menos" : "Ver más opciones"}
          variant="secondary"
          onPress={() => expand(!expanded)}
        />
      ) : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <TextInput
          accessibilityLabel={label + " · otro valor"}
          style={[theme.field, { flex: 1 }]}
          placeholder="Otro valor"
          placeholderTextColor={theme.muted}
          value={value.pending}
          onChangeText={(pending) => onChange({ ...value, pending })}
          onSubmitEditing={add}
          returnKeyType="done"
        />
        <Button title="Añadir" variant="secondary" disabled={!value.pending.trim()} onPress={add} />
      </View>
      {value.pending.trim() && next.length === value.values.length ? (
        <Text style={{ color: theme.muted }}>Ese valor ya está en la lista.</Text>
      ) : null}
    </View>
  );
}

export function DirectorySuggestions({
  people,
  query,
  excluded,
  select,
}: {
  people: DirectoryEntry[];
  query: string;
  excluded: string[];
  select: (email: string) => void;
}) {
  const theme = useBusinessTheme();
  const results = matchingPeople(people, query, excluded);
  if (
    !results.length ||
    (query.includes("@") &&
      people.some((p) => p.email.toLowerCase() === query.trim().toLowerCase()))
  )
    return null;
  return (
    <View>
      {results.map((person) => (
        <Pressable
          key={person.email}
          onPress={() => select(person.email)}
          accessibilityRole="button"
          style={({ pressed }) => ({
            minHeight: 48,
            paddingVertical: 8,
            justifyContent: "center",
            borderBottomColor: theme.border,
            borderBottomWidth: 1,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          {person.first_name || person.last_name ? (
            <Text style={{ color: theme.text, fontWeight: "600" }}>
              {[person.first_name, person.last_name].filter(Boolean).join(" ")}
            </Text>
          ) : null}
          <Text style={{ color: theme.action }}>{person.email}</Text>
        </Pressable>
      ))}
    </View>
  );
}
