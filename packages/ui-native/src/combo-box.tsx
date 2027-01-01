import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { useUiTheme } from "./theme";
import { TopLayer } from "./top-layer";
import { matches, plain, settledOption } from "./combo-box-match";

/**
 * A text field that suggests options while typing (municipalities, for instance): the list
 * narrows with each letter, and a suggestion is chosen with a click, a tap or the arrow keys and
 * Enter. With `strict`, leaving the field completes what can only be one option; anything else
 * stays as it was written, marked with `unknownHint`. Without it, free text is fine (a
 * neighbourhood that is not in the list).
 */
export function ComboBox({
  value,
  onChange,
  options,
  placeholder,
  accessibilityLabel,
  strict = false,
  ambiguous,
  unknownHint,
  onSubmitEditing,
  maxSuggestions = 8,
  inputStyle,
  style,
  placeholderTextColor,
  inputRef,
  errorId,
  autoComplete = "off",
  scrollable = false,
}: {
  value: string;
  onChange: (value: string) => void;
  options: readonly string[];
  placeholder?: string;
  accessibilityLabel: string;
  strict?: boolean;
  /** A wider name that is not an option («La Habana», the province): never taken for one. */
  ambiguous?: string;
  /** Said under a strict field left with something that is not in the list. */
  unknownHint?: string;
  onSubmitEditing?: () => void;
  maxSuggestions?: number;
  inputStyle?: StyleProp<TextStyle>;
  style?: StyleProp<ViewStyle>;
  placeholderTextColor?: string;
  inputRef?: (node: TextInput | null) => void;
  errorId?: string;
  autoComplete?: TextInputProps["autoComplete"];
  scrollable?: boolean;
}) {
  const { color } = useUiTheme();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [focused, setFocused] = useState(false);
  const closing = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A click on an option also blurs the field; that blur must not undo the choice.
  const justChose = useRef(false);
  const input = useRef<TextInput>(null);
  const listId = useId();
  const holdingScrollbar = useRef(false);
  const releaseScrollbar = useRef<(() => void) | null>(null);
  // Web: where the field is on the page. The list is drawn in the page's top layer, because
  // React Native Web gives every view its own stacking context and the next fields would
  // cover a list drawn in place.
  // Near the bottom of the window the list opens upwards.
  const [anchor, setAnchor] = useState<{
    left: number;
    width: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
  } | null>(null);
  const web = Platform.OS === "web";
  useEffect(() => {
    if (!web || !open) return;
    const node = input.current as unknown as HTMLElement | null;
    if (!node?.getBoundingClientRect) return;
    const place = () => {
      const box = node.getBoundingClientRect();
      const below = window.innerHeight - box.bottom - 12;
      const above = box.top - 12;
      const wanted = Math.min(maxSuggestions, options.length) * 38 + 10;
      setAnchor(
        below >= Math.min(wanted, 220) || below >= above
          ? { left: box.left, width: box.width, top: box.bottom, maxHeight: below }
          : {
              left: box.left,
              width: box.width,
              bottom: window.innerHeight - box.top + 8,
              maxHeight: above,
            },
      );
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [web, open, maxSuggestions, options.length]);

  const suggestions = useMemo(() => {
    const wanted = plain(value);
    const exact = options.some((option) => plain(option) === wanted);
    // An exact choice shows the whole list again, so it can be changed in one click.
    const list = !wanted || exact ? options : options.filter((o) => matches(o, wanted));
    return list.slice(0, maxSuggestions);
  }, [options, value, maxSuggestions]);

  function choose(option: string) {
    justChose.current = true;
    onChange(option);
    setOpen(false);
    setActive(-1);
  }

  // Web: a click on the list is taken on mousedown, which is also kept from moving the focus
  // out of the field (React Native Web's press events do not reach a list drawn in a portal).
  const chooseLatest = useRef(choose);
  chooseLatest.current = choose;
  const listNode = useRef<HTMLElement | null>(null);
  const listRef = useCallback((node: unknown) => {
    const element = node as HTMLElement | null;
    if (listNode.current === element) return;
    listNode.current?.removeEventListener("mousedown", onListMouseDown);
    holdingScrollbar.current = false;
    if (releaseScrollbar.current) window.removeEventListener("mouseup", releaseScrollbar.current);
    releaseScrollbar.current = null;
    listNode.current = element;
    element?.addEventListener?.("mousedown", onListMouseDown);
    function onListMouseDown(event: MouseEvent) {
      const option = (event.target as HTMLElement).closest?.('[role="option"]');
      const label = option?.getAttribute("aria-label");
      if (label) {
        event.preventDefault();
        chooseLatest.current(label);
        return;
      }
      // Let Chrome drag the scrollbar without dismissing the list on input blur.
      holdingScrollbar.current = true;
      const release = () => {
        holdingScrollbar.current = false;
        releaseScrollbar.current = null;
        if (listNode.current === element) input.current?.focus();
      };
      releaseScrollbar.current = release;
      window.addEventListener("mouseup", release, { once: true });
    }
  }, []);

  useEffect(() => {
    if (!web || !open || active < 0) return;
    const option = document.getElementById(`${listId}-${active}`);
    if (option && listNode.current?.contains(option)) {
      option.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }
  }, [active, listId, open, web]);

  useEffect(() => {
    return () => {
      if (closing.current) clearTimeout(closing.current);
    };
  }, []);

  function leave() {
    setFocused(false);
    if (holdingScrollbar.current) return;
    closing.current = setTimeout(() => {
      setOpen(false);
      setActive(-1);
      if (justChose.current) {
        justChose.current = false;
        return;
      }
      if (strict && value) {
        const settled = settledOption(options, value, ambiguous);
        if (settled && settled !== value) onChange(settled);
      }
    }, 150);
  }

  const items = suggestions.map((option, index) => {
    const selected = plain(option) === plain(value);
    return (
      <Pressable
        key={option}
        nativeID={`${listId}-${index}`}
        role={"option" as never}
        aria-selected={selected}
        accessibilityLabel={option}
        onPress={web ? undefined : () => choose(option)}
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
  });

  const unknown =
    strict &&
    !focused &&
    !errorId &&
    Boolean(unknownHint && value.trim()) &&
    !options.some((option) => plain(option) === plain(value));

  return (
    <View style={[styles.wrap, open && styles.raised, style]}>
      <TextInput
        ref={(node) => {
          input.current = node;
          inputRef?.(node);
        }}
        {...(errorId || unknown
          ? { "aria-invalid": true, "aria-describedby": errorId ?? `${listId}-unknown` }
          : {})}
        value={value}
        onChangeText={(text) => {
          justChose.current = false;
          onChange(text);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => {
          setFocused(true);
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
            setActive((current) =>
              current < 0
                ? key === "ArrowDown"
                  ? 0
                  : suggestions.length - 1
                : (current + (key === "ArrowDown" ? 1 : -1) + suggestions.length) %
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
        autoComplete={autoComplete}
        {...(web
          ? {
              "aria-controls": open && suggestions.length ? listId : undefined,
              "aria-activedescendant": open && active >= 0 ? `${listId}-${active}` : undefined,
            }
          : {})}
        role="combobox"
        aria-expanded={open && suggestions.length > 0}
        returnKeyType={onSubmitEditing ? "next" : undefined}
        onSubmitEditing={onSubmitEditing}
        style={[inputStyle, unknown && { borderColor: color.error }]}
      />
      {unknown ? (
        <Text
          nativeID={`${listId}-unknown`}
          accessibilityLiveRegion="polite"
          style={[styles.unknown, { color: color.error }]}
        >
          {unknownHint}
        </Text>
      ) : null}
      {open && suggestions.length > 0 && (!web || anchor) ? (
        <Layer web={web}>
          <View
            ref={web ? (listRef as never) : undefined}
            nativeID={listId}
            role={"listbox" as never}
            accessibilityLabel="Sugerencias"
            style={[
              styles.list,
              { backgroundColor: color.surface, borderColor: color.border },
              web && anchor
                ? ({
                    position: "fixed",
                    top: anchor.top ?? "auto",
                    marginTop: anchor.top === undefined ? 0 : 4,
                    bottom: anchor.bottom,
                    left: anchor.left,
                    width: anchor.width,
                    maxHeight: anchor.maxHeight,
                    overflowY: "auto",
                    overscrollBehavior: "contain",
                    right: undefined,
                    pointerEvents: "auto",
                  } as unknown as ViewStyle)
                : null,
            ]}
          >
            {!web && scrollable ? (
              <ScrollView
                nestedScrollEnabled
                keyboardShouldPersistTaps="always"
                style={{ maxHeight: 245 }}
              >
                {items}
              </ScrollView>
            ) : (
              items
            )}
          </View>
        </Layer>
      ) : null}
    </View>
  );
}

/** Web: the list goes to the top layer; native: it stays in place. */
function Layer({ web, children }: { web: boolean; children: React.ReactNode }) {
  return web ? <TopLayer>{children}</TopLayer> : <>{children}</>;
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
  unknown: { fontSize: 13, fontWeight: "600", marginTop: -7, marginBottom: 9 },
  bold: { fontWeight: "700" },
});
