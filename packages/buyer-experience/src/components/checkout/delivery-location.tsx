import { findMunicipality } from "@agestyles/api-client/havana";
import { Button, MapPicker, currentPosition, useToast, type MapPoint } from "@agestyles/ui-native";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { sdk } from "../../config";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";

type Place = MapPoint & { label: string; area: string; street?: string };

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
  const [skip, setSkip] = useState("");
  const auto = useRef({ street: "", city: "" });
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
    if (query.length < 3 || query === skip || query === auto.current.street) return;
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
    if (point.lat < 22.9 || point.lat > 23.25 || point.lng < -82.65 || point.lng > -82.0) {
      onLocationChange(null);
      setHint("El punto está fuera del área de entrega de La Habana.");
      return;
    }
    onLocationChange(point);
    setHint(selected ? "Ubicación sugerida: " + selected.label : "Identificando la dirección…");
    const found = await lookup({ point }, request.signal)
      .then((rows) => rows[0] ?? null)
      .catch(() => undefined);
    if (
      request.signal.aborted ||
      ticket !== revision.current ||
      current.current.location?.lat !== point.lat ||
      current.current.location?.lng !== point.lng
    )
      return;
    if (found === null && !selected) {
      onLocationChange(null);
      setHint("No hay dirección comprobada para ese punto. Revisa que esté dentro de La Habana.");
      return;
    }
    if (!found && !selected) {
      setHint(
        "No se pudo identificar la dirección del punto. Revisa el pin y completa los datos manualmente.",
      );
      return;
    }
    const place = found ?? selected!;
    const match = municipality(place.area);
    if (!match) return;
    // Never replace manually typed number, apartment, between-streets or recipient instructions.
    if (
      place.street &&
      before.address === current.current.address &&
      (!before.address.trim() || before.address === auto.current.street)
    ) {
      auto.current.street = place.label;
      setSkip(place.label.trim());
      onAddressChange(place.label);
    }
    if (
      before.city === current.current.city &&
      (!municipality(before.city) || before.city === auto.current.city)
    ) {
      auto.current.city = match;
      onCityChange(match);
    }
    const mismatch =
      current.current.city !== before.city ||
      (!selected &&
        municipality(before.city) &&
        municipality(before.city) !== match &&
        before.city !== auto.current.city);
    setHint(
      `Dirección aproximada: ${place.label} · ${match}. ${mismatch ? "Revisa que el municipio y el pin coincidan." : "Confirma el pin, número y entrecalles."}`,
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
          value={location ?? null}
          onChange={(point) => void choose(point)}
          height={wide ? 280 : 320}
          showSearch={false}
        />
      ) : null}
      {hint ? (
        <Text accessibilityLiveRegion="polite" style={{ color: colors.icon }}>
          {location || /fuera|comprobada/.test(hint)
            ? hint
            : "Confirma la dirección colocando el punto en el mapa."}
        </Text>
      ) : null}
    </View>
  );
}
