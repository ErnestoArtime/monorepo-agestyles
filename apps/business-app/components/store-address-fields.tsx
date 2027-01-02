import { explainError } from "@agestyles/api-client/error-cause";
import { HAVANA_MUNICIPALITIES, HAVANA_PROVINCE } from "@agestyles/api-client/havana";
import { inHavana, lookupPlaces, placeAddress, type Place } from "@agestyles/api-client/places";
import { Button, MapPicker, useToast } from "@agestyles/ui-native";
import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { buyerSdk } from "../context/buyer-actor";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { StoreAreaField } from "./store-area-field";
import { currentPosition } from "../lib/geolocate";

export type StoreAddress = {
  line: string;
  area: string;
  city: string;
  reference: string;
  lat: string;
  lng: string;
  /** Whether buyers see the exact place or only the municipality. */
  pickupMode: "exact" | "approximate" | "whatsapp";
  publicReference: string;
};
export function pickupMode(info: {
  location_public: boolean;
  pickup_reference?: string | null;
}): StoreAddress["pickupMode"] {
  return info.location_public !== false
    ? "exact"
    : info.pickup_reference
      ? "approximate"
      : "whatsapp";
}
const choices = [
  ["exact", "Ubicación exacta", "Se publican la calle, la referencia y el punto en el mapa."],
  [
    "approximate",
    "Zona y referencia pública",
    "Se muestran la zona y una referencia pública. La calle y el pin quedan privados.",
  ],
  [
    "whatsapp",
    "Coordinar por WhatsApp",
    "Solo se muestra la zona. Acuerda el punto de recogida con el comprador.",
  ],
] as const;
type Suggestion = { line: string; area: string };

/**
 * Address and map of a store, each filling the other (AG-178): marking the point writes the
 * street and the municipality, and typing the street suggests addresses that place the point.
 * What the person typed is never replaced without asking.
 */
export function StoreAddressFields({
  value,
  radiusKm,
  deliveryOnly = false,
  editable,
  onChange,
}: {
  radiusKm?: number;
  deliveryOnly?: boolean;
  value: StoreAddress;
  editable: boolean;
  onChange: (patch: Partial<StoreAddress>) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const toast = useToast();
  const [privateOpen, setPrivateOpen] = useState(false);
  const exact = value.pickupMode === "exact";
  const details = exact || privateOpen || deliveryOnly;
  const [places, setPlaces] = useState<Place[]>([]);
  const [zone, setZone] = useState<Place | null>(null);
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
          area: HAVANA_MUNICIPALITIES.find(
            (name) => name === latest.current.area.split(" · ").at(-1),
          ),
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
    setZone(null);
    filled.current = next;
    setSuggestion(null);
    setTyped("");
    onChange({ ...next, city: latest.current.city.trim() || HAVANA_PROVINCE });
  }

  async function mark(point: { lat: number; lng: number }) {
    reverse.current?.abort();
    setZone(null);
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
      // Fill each part independently. A house number or a manually named barrio stays intact.
      const sameMunicipality = area.trim().split(" · ").at(-1) === next.area;
      const fillArea = !area.trim() || area === auto?.area || (!exact && !sameMunicipality);
      const fillLine = !!next.line && (!line.trim() || line === auto?.line);
      const patch = {
        ...(fillArea ? { area: next.area } : {}),
        ...(fillLine ? { line: next.line } : {}),
        city: latest.current.city.trim() || HAVANA_PROVINCE,
      };
      onChange(patch);
      filled.current = { area: fillArea ? next.area : "", line: fillLine ? next.line : "" };
      if (
        (!fillArea && !sameMunicipality) ||
        (!fillLine && next.line && next.line !== line.trim())
      ) {
        setHint("");
        setSuggestion(next);
      } else {
        setHint(
          exact
            ? "Municipio tomado del mapa. Revisa la calle y el número."
            : "Punto fijo privado marcado. Revisa la zona que verá el comprador.",
        );
      }
    } catch (cause) {
      if (!request.signal.aborted)
        setHint(explainError(cause, "No se pudo buscar la dirección. Escríbela a mano."));
    }
  }

  function choose(place: Place) {
    const { line, area } = placeAddress(place);
    reverse.current?.abort();
    const selected = latest.current.area;
    const keep = selected.includes(" · ") && selected.endsWith(" · " + area);
    fill({ line, area: keep ? selected : (area ?? "") });
    if (keep) filled.current = { line, area: "" };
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
      {!deliveryOnly && (
        <>
          <Text style={styles.label}>¿Qué verá el comprador?</Text>
          {choices.map(([mode, label, detail]) => {
            const active = mode === value.pickupMode;
            if (!editable && !active) return null;
            return (
              <Pressable
                key={mode}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityState={{ checked: active, disabled: !editable }}
                disabled={!editable}
                onPress={() => {
                  setPrivateOpen(false);
                  onChange({ pickupMode: mode });
                }}
                style={[
                  styles.choice,
                  {
                    borderColor: active ? theme.action : theme.border,
                    backgroundColor: active ? theme.quietSurface : theme.surface,
                  },
                ]}
              >
                <View style={[styles.dot, { borderColor: active ? theme.action : theme.muted }]}>
                  {active ? (
                    <View style={[styles.center, { backgroundColor: theme.action }]} />
                  ) : null}
                </View>
                <View style={styles.column}>
                  <Text style={styles.label}>{label}</Text>
                  {active ? <Text style={styles.hint}>{detail}</Text> : null}
                </View>
              </Pressable>
            );
          })}
        </>
      )}
      <View style={styles.columns}>
        <View style={[styles.field, styles.half]}>
          <Text style={styles.label}>Municipio o barrio</Text>
          <StoreAreaField
            value={value.area}
            onChange={(area, place) => {
              reverse.current?.abort();
              setTyped("");
              setSuggestion(null);
              setHint("");
              filled.current = null;
              setZone(place ?? null);
              onChange({ area, ...(place ? { city: HAVANA_PROVINCE } : {}) });
            }}
            editable={editable}
          />
        </View>
        {details ? (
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
        ) : null}
      </View>
      {zone && zone.label === value.area && editable ? (
        <View style={styles.field}>
          <Text style={styles.hint}>
            {exact
              ? "Marca la entrada exacta en el mapa. El centro del barrio es aproximado."
              : point &&
                  Math.abs(point.lat - zone.lat) < 0.000001 &&
                  Math.abs(point.lng - zone.lng) < 0.000001
                ? "La distancia se calculará desde el centro aproximado del barrio. Puedes ajustar el pin privado en el mapa."
                : point
                  ? "Se conserva el pin de la tienda para calcular distancias. Puedes sustituirlo por el centro aproximado de esta zona."
                  : "Elige el centro aproximado del barrio como origen de las entregas o marca un pin privado en el mapa."}
          </Text>
          {!exact && (
            <Button
              variant="secondary"
              title="Usar el centro de la zona para las entregas"
              onPress={() => {
                reverse.current?.abort();
                onChange({ lat: zone.lat.toFixed(6), lng: zone.lng.toFixed(6) });
                setPrivateOpen(true);
              }}
            />
          )}
        </View>
      ) : null}
      {deliveryOnly || value.pickupMode === "approximate" ? (
        <View style={styles.field}>
          <Text style={styles.label}>Referencia pública{deliveryOnly ? " (opcional)" : ""}</Text>
          <TextInput
            value={value.publicReference}
            onChangeText={(publicReference) => onChange({ publicReference })}
            editable={editable}
            maxLength={160}
            placeholder="Ej. Frente al parque"
            placeholderTextColor={theme.muted}
            accessibilityLabel="Referencia pública"
            style={input}
          />
          <Text style={styles.hint}>Evita incluir tu calle, número o apartamento.</Text>
        </View>
      ) : null}
      {!deliveryOnly && !exact && editable ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: privateOpen }}
          style={styles.action}
          onPress={() => setPrivateOpen((v) => !v)}
        >
          <Text style={styles.link}>
            {privateOpen ? "Ocultar dirección privada" : "Punto fijo privado y dirección"}
          </Text>
          <Text style={styles.hint}>
            El comprador verá la zona o la referencia pública. La calle y el punto fijo de salida
            son privados.
          </Text>
        </Pressable>
      ) : null}
      {details ? (
        <>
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
          <View style={styles.field}>
            <Text style={styles.label}>{exact ? "Referencia" : "Referencia privada"}</Text>
            <TextInput
              value={value.reference}
              onChangeText={(reference) => onChange({ reference })}
              editable={editable}
              maxLength={160}
              placeholder="Al lado del antiguo DHL"
              placeholderTextColor={theme.muted}
              accessibilityLabel={exact ? "Referencia" : "Referencia privada"}
              style={input}
            />
          </View>

          {editable ? (
            <>
              <Text style={styles.label}>
                {exact ? "Punto público en el mapa" : "Punto fijo privado de salida"}
              </Text>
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
                center={zone?.label === value.area ? zone : undefined}
                radiusKm={radiusKm}
                onChange={(next) => void mark(next)}
                showSearch={false}
              />
              {point && radiusKm && radiusKm > 0 && radiusKm <= 200 ? (
                <Text style={styles.hint}>
                  El círculo muestra el radio de entrega de {String(radiusKm).replace(".", ",")} km
                  en línea recta desde el pin.
                </Text>
              ) : null}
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
                    setZone(null);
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
        </>
      ) : null}
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    choice: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      padding: 12,
      minHeight: 48,
      borderWidth: 1,
      borderRadius: 12,
    },
    dot: {
      width: 20,
      height: 20,
      borderRadius: 10,
      borderWidth: 2,
      alignItems: "center",
      justifyContent: "center",
    },
    center: { width: 10, height: 10, borderRadius: 5 },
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
  });
