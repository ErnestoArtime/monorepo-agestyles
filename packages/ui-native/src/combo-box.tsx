import React, { useMemo, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { useUiTheme } from "./theme";

/** «Plaza de la Revolución» and «plaza revolucion» match: no accents, no case. */
const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/**
 * A text field that suggests options while typing (municipalities, for instance): the list
 * narrows with each letter, and a suggestion is chosen with a click, a tap or the arrow keys and
 * Enter. With `strict`, leaving the field keeps only an exact option (otherwise it is emptied);
 * without it, free text stays (a neighbourhood that is not in the list).
 */
export function ComboBox({
  value,
  onChange,
  options,
  placeholder,
  accessibilityLabel,
  strict = false,
  maxSuggestions = 8,
  inputStyle,
  style,
  placeholderTextColor,
}: {
  value: string;
  onChange: (value: string) => void;
  options: readonly string[];
  placeholder?: string;
  accessibilityLabel: string;
  strict?: boolean;
  maxSuggestions?: number;
  inputStyle?: StyleProp<TextStyle>;
  style?: StyleProp<ViewStyle>;
  placeholderTextColor?: string;
}) {
  const { color } = useUiTheme();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A click on an option also blurs the field; that blur must not undo the choice.
  const justChose = useRef(false);

  const suggestions = useMemo(() => {
    const wanted = plain(value);
    const exact = options.some((option) => plain(option) === wanted);
    // An exact choice shows the whole list again, so it can be changed in one click.
    const list = !wanted || exact ? options : options.filter((o) => plain(o).includes(wanted));
    return list.slice(0, maxSuggestions);
  }, [options, value, maxSuggestions]);

  function choose(option: string) {
    justChose.current = true;
    onChange(option);
    setOpen(false);
    setActive(-1);
  }

  function leave() {
    closing.current = setTimeout(() => {
      setOpen(false);
      setActive(-1);
      if (justChose.current) {
        justChose.current = false;
        return;
      }
      if (strict && value) {
        const match = options.find((option) => plain(option) === plain(value));
        if (match && match !== value) onChange(match);
        if (!match) {
          // A single suggestion left is what the person meant («cerro» → «Cerro»).
          const only = options.filter((o) => plain(o).includes(plain(value)));
          onChange(only.length === 1 ? only[0]! : "");
        }
      }
    }, 150);
  }

  return (
    <View style={[styles.wrap, open && styles.raised, style]}>
      <TextInput
        value={value}
        onChangeText={(text) => {
          onChange(text);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => {
          if (closing.current) clearTimeout(closing.current);
          setOpen(true);
        }}
        onBlur={leave}
        onKeyPress={(event) => {
          const key = event.nativeEvent.key;
          if (!suggestions.length) return;
          if (key === "ArrowDown" || key === "ArrowUp") {
            event.preventDefault?.();
            setOpen(true);
            setActive(
              (current) =>
                (current + (key === "ArrowDown" ? 1 : -1) + suggestions.length) %
                suggestions.length,
            );
          } else if (key === "Enter" && open && active >= 0) {
            event.preventDefault?.();
            choose(suggestions[active]!);
          } else if (key === "Escape") {
            setOpen(false);
          }
        }}
        placeholder={placeholder}
        placeholderTextColor={placeholderTextColor ?? color.muted}
        accessibilityLabel={accessibilityLabel}
        autoCorrect={false}
        autoComplete="off"
        role="combobox"
        aria-expanded={open && suggestions.length > 0}
        style={inputStyle}
      />
      {open && suggestions.length ? (
        <View
          role={"listbox" as never}
          accessibilityLabel={`Opciones de ${accessibilityLabel}`}
          style={[styles.list, { backgroundColor: color.surface, borderColor: color.border }]}
        >
          {suggestions.map((option, index) => {
            const selected = plain(option) === plain(value);
            return (
              <Pressable
                key={option}
                role={"option" as never}
                aria-selected={selected}
                accessibilityLabel={option}
                // Web: mousedown fires before the field's blur, so the choice is not lost.
                {...(Platform.OS === "web"
                  ? { onPressIn: () => choose(option) }
                  : { onPress: () => choose(option) })}
                style={({ pressed }) => [
                  styles.option,
                  (index === active || pressed) && { backgroundColor: color.placeholder },
                ]}
              >
                <Text style={[styles.optionText, { color: color.text }, selected && styles.bold]}>
                  {option}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "relative" },
  raised: { zIndex: 50 },
  list: {
    position: "absolute",
    top: "100%",
    left: 0,
    right: 0,
    marginTop: 4,
    paddingVertical: 4,
    borderWidth: 1,
    borderRadius: 10,
    zIndex: 50,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  option: { paddingHorizontal: 12, paddingVertical: 9 },
  optionText: { fontSize: 15 },
  bold: { fontWeight: "700" },
});
