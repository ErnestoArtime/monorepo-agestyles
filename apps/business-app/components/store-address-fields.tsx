import { explainError } from "@agestyles/api-client/error-cause";
import { HAVANA_MUNICIPALITIES, HAVANA_PROVINCE } from "@agestyles/api-client/havana";
import { inHavana, lookupPlaces, placeAddress, type Place } from "@agestyles/api-client/places";
import { AppSwitch, Button, ComboBox, MapPicker, useToast } from "@agestyles/ui-native";
import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { buyerSdk } from "../context/buyer-actor";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { currentPosition } from "../lib/geolocate";

export type StoreAddress = {
  line: string;
  area: string;
  city: string;
  reference: string;
  lat: string;
  lng: string;
  /** Whether buyers see the exact place or only the municipality. */
  locationPublic: boolean;
};
type Suggestion = { line: string; area: string };

/**
 * Address and map of a store, each filling the other (AG-178): marking the point writes the
 * street and the municipality, and typing the street suggests addresses that place the point.
 * What the person typed is never replaced without asking.
 */
export function StoreAddressFields({
  value,
  editable,
  onChange,
}: {
  value: StoreAddress;
  editable: boolean;
  onChange: (patch: Partial<StoreAddress>) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const toast = useToast();
  const [places, setPlaces] = useState<Place[]>([]);
  const [hint, setHint] = useState("");
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  /** Only what is being typed is searched, not the address loaded or filled from the map. */
  const [typed, setTyped] = useState("");
  const latest = useRef(value);
  latest.current = value;
  /** Address written by the map: the next point may replace it. */
  const filled = useRef<Suggestion | null>(null);
  const reverse = useRef<AbortController | null>(null);

  useEffect(() => () => reverse.current?.abort(), []);

  useEffect(() => {
    const query = typed.trim();
    setPlaces([]);
    if (query.length < 3) return;
    const search = new AbortController();
    const timer = setTimeout(() => {
      lookupPlaces(
        buyerSdk.client,
        {
          query: query.slice(0, 120),
          area: HAVANA_MUNICIPALITIES.find((name) => name === latest.current.area),
        },
        search.signal,
      )
        .then((found) => {
          if (!search.signal.aborted) setPlaces(found);
        })
        // Suggestions are a convenience: the address can always be written by hand.
        .catch(() => undefined);
    }, 380);
    return () => {
      clearTimeout(timer);
      search.abort();
    };
  }, [typed]);

  function fill(next: Suggestion) {
    filled.current = next;
    setSuggestion(null);
    setTyped("");
    onChange({ ...next, city: latest.current.city.trim() || HAVANA_PROVINCE });
  }

  async function mark(point: { lat: number; lng: number }) {
    reverse.current?.abort();
    const request = new AbortController();
    reverse.current = request;
    setSuggestion(null);
    setTyped("");
    onChange({ lat: point.lat.toFixed(6), lng: point.lng.toFixed(6) });
    if (!inHavana(point)) {
      setHint("El punto está fuera de La Habana. Escribe la dirección a mano.");
      return;
    }
    setHint("Buscando la dirección del punto…");
    try {
      const [place] = await lookupPlaces(buyerSdk.client, { point }, request.signal);
      if (request.signal.aborted) return;
      const found = place && placeAddress(place);
      if (!found?.area) {
        setHint("No encontramos la dirección de ese punto. Escríbela a mano.");
        return;
      }
      const next = { line: found.line, area: found.area as string };
      const { line, area } = latest.current;
      const auto = filled.current;
      const untouched =
        (!line.trim() && !area.trim()) || (!!auto && line === auto.line && area === auto.area);
      if (untouched) {
        fill(next);
        setHint("Dirección tomada del mapa. Añade el número si falta.");
      } else {
        setHint("");
        if (next.line !== line.trim() || next.area !== area.trim()) setSuggestion(next);
      }
    } catch (cause) {
      if (!request.signal.aborted)
        setHint(explainError(cause, "No se pudo buscar la dirección. Escríbela a mano."));
    }
  }

  function choose(place: Place) {
    const { line, area } = placeAddress(place);
    reverse.current?.abort();
    fill({ line, area: area ?? "" });
    onChange({ lat: place.lat.toFixed(6), lng: place.lng.toFixed(6) });
    setHint("Punto colocado en el mapa. Muévelo si no es exacto.");
  }

  async function locate() {
    const result = await currentPosition();
    if (result.ok) return void mark({ lat: result.lat, lng: result.lng });
    toast.show(
      result.reason === "unavailable"
        ? "No se pudo obtener la ubicación. Elígela en el mapa."
        : result.reason === "blocked"
          ? "El permiso de ubicación está bloqueado. Actívalo en los ajustes."
          : "Necesitamos el permiso de ubicación para usar tu posición.",
      "error",
      result.reason === "blocked"
        ? { label: "Ajustes", onPress: () => void Linking.openSettings().catch(() => undefined) }
        : { label: "Reintentar", onPress: () => void locate() },
    );
  }

  const lat = Number(value.lat);
  const lng = Number(value.lng);
  const point =
    value.lat.trim() && value.lng.trim() && Number.isFinite(lat) && Number.isFinite(lng)
      ? { lat, lng }
      : null;
  const input = [styles.input, !editable && styles.disabled];

  return (
    <View style={styles.block}>
      <View style={styles.field}>
        <Text style={styles.label}>Calle y número</Text>
        <TextInput
          value={value.line}
          onChangeText={(line) => {
            onChange({ line });
            setSuggestion(null);
            setTyped(line);
          }}
          editable={editable}
          maxLength={120}
          placeholder="Calle 26 #102A e/ 1ra y 3ra"
          placeholderTextColor={theme.muted}
          accessibilityLabel="Calle y número"
          style={input}
        />
        {places.length ? (
          <View style={styles.list} accessibilityLabel="Direcciones encontradas">
            {places.map((place, index) => {
              const { line, area } = placeAddress(place);
              return (
                <Pressable
                  key={`${place.lat}:${place.lng}:${index}`}
                  onPress={() => choose(place)}
                  accessibilityRole="button"
                  accessibilityLabel={`Usar ${line || area}, ${area}`}
                  style={({ pressed }) => [
                    styles.option,
                    index > 0 && styles.divider,
                    pressed && styles.disabled,
                  ]}
                >
                  <Text style={styles.text}>{line || area}</Text>
                  <Text style={styles.hint}>{area}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </View>
      <View style={styles.columns}>
        <View style={[styles.field, styles.half]}>
          <Text style={styles.label}>Municipio o barrio</Text>
          <ComboBox
            value={value.area}
            onChange={(area) => onChange({ area })}
            options={HAVANA_MUNICIPALITIES}
            placeholder="Buscar"
            accessibilityLabel="Municipio o barrio"
            inputStyle={input}
          />
        </View>
        <View style={[styles.field, styles.half]}>
          <Text style={styles.label}>Provincia o ciudad</Text>
          <TextInput
            value={value.city}
            onChangeText={(city) => onChange({ city })}
            editable={editable}
            maxLength={80}
            placeholder={HAVANA_PROVINCE}
            placeholderTextColor={theme.muted}
            accessibilityLabel="Provincia o ciudad"
            style={input}
          />
        </View>
      </View>
      <Text style={styles.hint}>
        Con el municipio apareces cuando los compradores buscan tiendas por zona.
      </Text>
      <View style={styles.field}>
        <Text style={styles.label}>Referencia</Text>
        <TextInput
          value={value.reference}
          onChangeText={(reference) => onChange({ reference })}
          editable={editable}
          maxLength={160}
          placeholder="Al lado del antiguo DHL"
          placeholderTextColor={theme.muted}
          accessibilityLabel="Referencia"
          style={input}
        />
      </View>

      {editable ? (
        <>
          <Text style={styles.label}>Punto en el mapa</Text>
          <Text style={styles.hint}>Toca el mapa y rellenamos la dirección por ti.</Text>
          <Button
            title="Usar mi ubicación actual"
            icon="mapPin"
            variant="secondary"
            onPress={() => void locate()}
          />
          <MapPicker
            scheme={theme.scheme}
            value={point}
            onChange={(next) => void mark(next)}
            showSearch={false}
          />
          {hint ? (
            <Text accessibilityLiveRegion="polite" style={styles.hint}>
              {hint}
            </Text>
          ) : null}
          {suggestion ? (
            <View style={styles.suggestion} accessibilityLiveRegion="polite">
              <Text style={styles.hint}>El punto está en:</Text>
              <Text style={styles.text}>
                {[suggestion.line, suggestion.area].filter(Boolean).join(", ")}
              </Text>
              <View style={styles.actions}>
                <Pressable
                  onPress={() => {
                    // Keeps the written street when the map only knows the municipality.
                    fill({ ...suggestion, line: suggestion.line || latest.current.line });
                    setHint("Dirección tomada del mapa. Añade el número si falta.");
                  }}
                  accessibilityRole="button"
                  style={styles.action}
                >
                  <Text style={styles.link}>Usar esta dirección</Text>
                </Pressable>
                <Pressable
                  onPress={() => setSuggestion(null)}
                  accessibilityRole="button"
                  style={styles.action}
                >
                  <Text style={styles.hint}>Dejar la mía</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
          {point ? (
            <Pressable
              onPress={() => {
                reverse.current?.abort();
                setHint("");
                setSuggestion(null);
                onChange({ lat: "", lng: "" });
              }}
              accessibilityRole="button"
              style={styles.action}
            >
              <Text style={styles.link}>Quitar el punto del mapa</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}

      <View style={styles.privacy}>
        <View style={styles.column}>
          <Text style={styles.label}>Mostrar la ubicación exacta a los clientes</Text>
          <Text style={styles.hint}>
            {value.locationPublic
              ? "Ven tu dirección, el botón «Cómo llegar» y a qué distancia estás."
              : "Solo ven tu municipio. La dirección y el punto quedan guardados para tu equipo y para calcular la entrega."}
          </Text>
        </View>
        <AppSwitch
          value={value.locationPublic}
          onValueChange={(locationPublic) => onChange({ locationPublic })}
          disabled={!editable}
          accessibilityLabel="Mostrar la ubicación exacta a los clientes"
        />
      </View>
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    block: { padding: 14, gap: 12 },
    field: { gap: 6 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    text: { color: theme.text, fontSize: 15, lineHeight: 21 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    input: theme.field,
    disabled: { opacity: 0.6 },
    columns: { flexDirection: "row", gap: 12, flexWrap: "wrap" },
    column: { flex: 1, minWidth: 0 },
    // «Plaza de la Revolución» needs the whole width of a phone.
    half: { flexGrow: 1, flexBasis: 240 },
    list: { borderWidth: 1, borderColor: theme.border, borderRadius: 12, overflow: "hidden" },
    option: { minHeight: 52, paddingHorizontal: 14, paddingVertical: 8, justifyContent: "center" },
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    suggestion: {
      gap: 4,
      padding: 12,
      borderRadius: 12,
      backgroundColor: theme.quietSurface,
    },
    actions: { flexDirection: "row", flexWrap: "wrap", columnGap: 20 },
    action: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
    link: { color: theme.action, fontSize: 14, fontWeight: "600" },
    privacy: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingTop: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
  });
