import {
  inHavana,
  lookupPlaces,
  placeAddress,
  placeMunicipality,
  type Place,
} from "@agestyles/api-client/places";
import { Button, MapPicker, currentPosition, useToast, type MapPoint } from "@agestyles/ui-native";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { sdk } from "../../config";
import { Colors } from "../../constants/theme";
import { useColorScheme } from "../../hooks/use-color-scheme";
import { deliveryPinDecision, isCurrentDeliveryDraft } from "../../lib/delivery-pin";
import { keepDoor, namesDoor } from "../../lib/house-number";

export type AddressSuggestions = {
  places: Place[];
  status: string;
  choose: (place: Place) => void;
};

type Candidate = {
  point: MapPoint;
  before: { address: string; city: string };
  mismatch?: { area: string; label: string };
};

const lookup = (body: Parameters<typeof lookupPlaces>[1], signal: AbortSignal) =>
  lookupPlaces(sdk.client, body, signal);
const municipality = placeMunicipality;

export function DeliveryLocation({
  address,
  city,
  location,
  onLocationChange,
  onAddressChange,
  onCityChange,
  onSuggestions,
  wide,
}: {
  address: string;
  city: string;
  location?: MapPoint | null;
  wide: boolean;
  onLocationChange: (point: MapPoint | null) => void;
  onAddressChange: (value: string) => void;
  onCityChange: (value: string) => void;
  /** The form shows them under the street: below the map they were never seen while typing. */
  onSuggestions: (suggestions: AddressSuggestions) => void;
}) {
  const scheme = useColorScheme() ?? "light";
  const colors = Colors[scheme];
  const toast = useToast();
  const [open, setOpen] = useState(Boolean(location));
  const [places, setPlaces] = useState<Place[]>([]);
  const [search, setSearch] = useState("");
  const [hint, setHint] = useState("");
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [skip, setSkip] = useState("");
  const autoStreet = useRef("");
  const reverseStreet = useRef("");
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
    if (!inHavana(point)) {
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

    // The map knows the street but rarely the door: the one written stays (AG-255).
    const line = selected && placeAddress(selected).line;
    const picked = line && keepDoor(before.address, line);
    if (picked) {
      // Chosen from the list: that is the street, not the few words typed to find it.
      reverseStreet.current = "";
      autoStreet.current = picked;
      setSkip(picked);
      onAddressChange(picked);
    } else if (
      found.street &&
      (!before.address.trim() || before.address === reverseStreet.current)
    ) {
      reverseStreet.current = found.label;
      autoStreet.current = found.label;
      setSkip(found.label.trim());
      onAddressChange(found.label);
    }
    if (!municipality(before.city)) onCityChange(match);
    setCandidate(null);
    onLocationChange(point);
    setHint(`Dirección aproximada: ${found.label} · ${match}.`);
  }

  const latestChoose = useRef(choose);
  latestChoose.current = choose;
  const chosen = Boolean(address) && address === autoStreet.current;
  useEffect(() => {
    onSuggestions({
      places,
      status: search,
      choose: (place) => void latestChoose.current(place, place),
    });
  }, [onSuggestions, places, search]);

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
      {chosen && !namesDoor(address) ? (
        <Text accessibilityLiveRegion="polite" style={{ color: colors.icon }}>
          Falta el número de la casa o el apartamento.
        </Text>
      ) : null}
      <Text style={{ color: colors.icon, fontSize: 13 }}>
        Ubicación en el mapa (opcional). Algunas tiendas calculan la entrega por distancia.
      </Text>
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
          scheme={scheme}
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
