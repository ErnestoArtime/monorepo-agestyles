import { findMunicipality } from "@agestyles/api-client/havana";
import { Button, MapPicker, currentPosition, useToast, type MapPoint } from "@agestyles/ui-native";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { sdk } from "../../config";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import { deliveryPinDecision, isCurrentDeliveryDraft } from "../../lib/delivery-pin";

type Place = MapPoint & { label: string; area: string; street?: string };
type Candidate = {
  point: MapPoint;
  before: { address: string; city: string };
  mismatch?: { area: string; label: string };
};

async function lookup(
  body: { query: string; area?: string } | { point: MapPoint },
  signal: AbortSignal,
) {
  const data = await sdk.client.fetch<{ places: Place[] }>("/store/agestyles/delivery-location", {
    method: "POST",
    body,
    signal,
  });
  if (!Array.isArray(data.places)) throw new Error("Dirección no disponible");
  return data.places.filter(
    (p) => municipality(p.area) && Number.isFinite(p.lat) && Number.isFinite(p.lng),
  );
}

function municipality(area?: string) {
  return findMunicipality(area?.replace(/^La Habana del Este$/i, "Habana del Este"));
}

export function DeliveryLocation({
  address,
  city,
  location,
  onLocationChange,
  onAddressChange,
  onCityChange,
  wide,
}: {
  address: string;
  city: string;
  location?: MapPoint | null;
  wide: boolean;
  onLocationChange: (point: MapPoint | null) => void;
  onAddressChange: (value: string) => void;
  onCityChange: (value: string) => void;
}) {
  const colors = Colors[useColorScheme() ?? "light"];
  const toast = useToast();
  const [open, setOpen] = useState(Boolean(location));
  const [places, setPlaces] = useState<Place[]>([]);
  const [search, setSearch] = useState("");
  const [hint, setHint] = useState("");
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [skip, setSkip] = useState("");
  const autoStreet = useRef("");
  const current = useRef({ address, city, location });
  const revision = useRef(0);
  const reverse = useRef<AbortController | null>(null);
  current.current = { address, city, location };

  useEffect(
    () => () => {
      revision.current++;
      reverse.current?.abort();
    },
    [],
  );

  useEffect(() => {
    const query = address.trim();
    setPlaces([]);
    setSearch("");
    if (query.length < 3 || query === skip || query === autoStreet.current) return;
    const request = new AbortController();
    const timer = setTimeout(async () => {
      setSearch("Buscando direcciones…");
      try {
        const results = await lookup(
          { query: query.slice(0, 120), area: municipality(city) ?? undefined },
          request.signal,
        );
        if (request.signal.aborted) return;
        setPlaces(results);
        setSearch(results.length ? "" : "Sin coincidencias. Puedes marcar el punto.");
      } catch {
        if (!request.signal.aborted) setSearch("No se pudo buscar. Puedes escribir la dirección.");
      }
    }, 380);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [address, city, skip]);

  const visibleCandidate =
    candidate && isCurrentDeliveryDraft(candidate.before, { address, city }) ? candidate : null;

  async function choose(point: MapPoint, selected?: Place) {
    const ticket = ++revision.current;
    reverse.current?.abort();
    const request = new AbortController();
    reverse.current = request;
    const before = current.current;
    setSkip(before.address.trim());
    setOpen(true);
    setPlaces([]);
    setSearch("");
    // Remove any previously quoted point immediately. A preview pin is not a delivery point.
    onLocationChange(null);
    if (point.lat < 22.9 || point.lat > 23.25 || point.lng < -82.65 || point.lng > -82.0) {
      setCandidate(null);
      setHint("El punto está fuera del área de entrega de La Habana.");
      return;
    }
    setCandidate({ point, before });
    setHint(selected ? "Verificando: " + selected.label : "Identificando la dirección…");
    const found = await lookup({ point }, request.signal)
      .then((rows) => rows[0])
      .catch(() => undefined);
    if (
      request.signal.aborted ||
      ticket !== revision.current ||
      !isCurrentDeliveryDraft(before, current.current)
    )
      return;

    const match = found && municipality(found.area);
    const decision = deliveryPinDecision(match, municipality(before.city));
    if (!found || !match || decision === "unverified") {
      setHint("No pude comprobar este pin. Muévelo o quítalo para usar la dirección escrita.");
      return;
    }
    if (decision === "mismatch") {
      setCandidate({ point, before, mismatch: { area: match, label: found.label } });
      setHint(
        `El pin está en ${match}, pero la dirección dice ${before.city}. No se usará el pin hasta que lo confirmes.`,
      );
      return;
    }

    if (found.street && (!before.address.trim() || before.address === autoStreet.current)) {
      autoStreet.current = found.label;
      setSkip(found.label.trim());
      onAddressChange(found.label);
    }
    if (!municipality(before.city)) onCityChange(match);
    setCandidate(null);
    onLocationChange(point);
    setHint(`Dirección aproximada: ${found.label} · ${match}. Revisa el número y las entrecalles.`);
  }

  function clearPin() {
    revision.current++;
    reverse.current?.abort();
    setCandidate(null);
    setHint("Pin quitado. Se conserva la dirección escrita.");
    onLocationChange(null);
  }

  function useMapMunicipality() {
    if (
      !visibleCandidate?.mismatch ||
      !isCurrentDeliveryDraft(visibleCandidate.before, current.current)
    )
      return;
    const { point, mismatch } = visibleCandidate;
    // Explicit confirmation changes only municipality, never the typed street or apartment.
    onCityChange(mismatch.area);
    onLocationChange(point);
    setCandidate(null);
    setHint(
      `Dirección aproximada: ${mismatch.label} · ${mismatch.area}. Se conserva la calle escrita.`,
    );
  }

  async function locate() {
    const ticket = ++revision.current;
    reverse.current?.abort();
    const result = await currentPosition();
    if (ticket !== revision.current) return;
    if (result.ok) await choose({ lat: result.lat, lng: result.lng });
    else
      toast.show(
        "No se pudo obtener tu ubicación. Revisa el permiso o marca el punto en el mapa.",
        "error",
      );
  }

  return (
    <View style={{ gap: 8, marginBottom: 12 }}>
      <Text style={{ color: colors.icon, fontSize: 13 }}>
        Ubicación en el mapa (opcional). Algunas tiendas calculan la entrega por distancia.
      </Text>
      {search ? (
        <Text accessibilityLiveRegion="polite" style={{ color: colors.icon }}>
          {search}
        </Text>
      ) : null}
      {places.map((place, index) => (
        <Pressable
          key={place.lat + ":" + place.lng + ":" + index}
          accessibilityRole="button"
          onPress={() => void choose(place, place)}
          style={{
            padding: 10,
            minHeight: 44,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 8,
          }}
        >
          <Text style={{ color: colors.text }}>{place.label}</Text>
          <Text style={{ color: colors.icon }}>{municipality(place.area)}</Text>
        </Pressable>
      ))}
      <View style={{ flexWrap: "wrap", flexDirection: "row", gap: 8 }}>
        {wide ? null : (
          <Button
            title={open ? "Ocultar mapa" : "Marcar en el mapa"}
            variant="secondary"
            onPress={() => setOpen((value) => !value)}
          />
        )}
        <Button title="Usar mi ubicación" variant="secondary" onPress={() => void locate()} />
      </View>
      {open || wide ? (
        <MapPicker
          value={visibleCandidate?.point ?? location ?? null}
          onChange={(point) => void choose(point)}
          height={wide ? 280 : 320}
          showSearch={false}
        />
      ) : null}
      {visibleCandidate?.mismatch ? (
        <Button title={`Usar ${visibleCandidate.mismatch.area}`} onPress={useMapMunicipality} />
      ) : null}
      {visibleCandidate || location ? (
        <Button title="Quitar pin" variant="secondary" onPress={clearPin} />
      ) : null}
      {hint ? (
        <Text accessibilityLiveRegion="polite" style={{ color: colors.icon }}>
          {visibleCandidate || location || /fuera|quitado/.test(hint)
            ? hint
            : "Confirma la dirección colocando el punto en el mapa."}
        </Text>
      ) : null}
    </View>
  );
}
