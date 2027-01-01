import { HAVANA_MUNICIPALITIES, findMunicipality } from "@agestyles/api-client/havana";
import { Icon } from "@agestyles/icons";
import { BottomSheet, SearchField } from "@agestyles/ui-native";
import { lookupPlaces, type Place } from "@agestyles/api-client/places";
import { buyerSdk } from "../context/buyer-actor";
import { useEffect, useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

export function StoreAreaField({
  value,
  onChange,
  editable = true,
}: {
  value: string;
  onChange: (area: string, place?: Place) => void;
  editable?: boolean;
}) {
  const theme = useBusinessTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [message, setMessage] = useState("");
  const term = query.trim();
  useEffect(() => {
    if (!open || term.length < 3) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      lookupPlaces(buyerSdk.client, { query: term, zonesOnly: true }, controller.signal)
        .then((found) => {
          if (controller.signal.aborted) return;
          setResults(found);
          setMessage(found.length ? "" : "Ruta Habana no encontró barrios. Prueba otro nombre.");
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setMessage("No se pudo consultar Ruta Habana. Vuelve a buscar.");
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term, open]);
  const words = plain(query).split(/\s+/);
  const matches = HAVANA_MUNICIPALITIES.filter(
    (name) =>
      !results.some((place) => place.label === name) &&
      words.every((word) => plain(name).includes(word)),
  );
  function search(next: string) {
    if (next.trim() !== term) {
      setResults([]);
      setMessage(next.trim().length >= 3 ? "Buscando en Ruta Habana…" : "");
    }
    setQuery(next);
  }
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
      <Pressable
        disabled={!editable}
        accessibilityRole="button"
        accessibilityLabel={`Municipio o barrio, ${value || "sin elegir"}`}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          Keyboard.dismiss();
          search("");
          setOpen(true);
        }}
        style={[theme.field, styles.input, !editable && styles.disabled]}
      >
        <Text style={{ color: value ? theme.text : theme.muted, fontSize: 16 }}>
          {value || "Elegir municipio o barrio"}
        </Text>
        <View style={styles.trigger}>
          <Icon name="chevronDown" size={22} color={theme.action} />
        </View>
      </Pressable>
      {open && editable ? (
        <BottomSheet visible onClose={close} title="Municipio o barrio">
          <SearchField
            value={query}
            onChangeText={search}
            maxLength={80}
            accessibilityLabel="Buscar barrio o municipio"
            placeholder="Buscar barrio o municipio"
          />
          <View>
            <Text
              accessibilityLiveRegion="polite"
              style={{ color: theme.muted, paddingVertical: 8 }}
            >
              {message ||
                (term.length < 3
                  ? "Escribe al menos tres letras para buscar barrios en Ruta Habana."
                  : "Zonas de Ruta Habana")}
            </Text>
            {results.map((place) => (
              <Pressable
                key={place.label}
                accessibilityRole="button"
                onPress={() => {
                  onChange(place.label, place);
                  close();
                }}
                style={[styles.option, { borderBottomColor: theme.border }]}
              >
                <Text style={{ color: theme.text, fontSize: 16 }}>{place.label}</Text>
              </Pressable>
            ))}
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
          </View>
        </BottomSheet>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { justifyContent: "center" },
  input: { paddingRight: 48, paddingVertical: 10, justifyContent: "center", minHeight: 48 },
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
