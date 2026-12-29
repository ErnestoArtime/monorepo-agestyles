import { useEffect, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { Button } from "@agestyles/ui-native";
import { explainError } from "@agestyles/api-client/error-cause";
import { useAdmin } from "../context/admin-context";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { Suggestions } from "./admin-choices";
import { labelKey } from "../lib/admin-choices";

export type Brand = { id: string; name: string };
type List = { id: string; values: Brand[] };
const key = (name: string) => labelKey(name).normalize("NFC");
export function useBrands(enabled = true) {
  const { request, seller } = useBusiness();
  const [list, setList] = useState<List | null>();
  const [error, setError] = useState("");
  const [adding, busy] = useState(false);
  const [revision, retry] = useState(0);
  useEffect(() => {
    let active = true;
    setList(undefined);
    setError("");
    if (enabled)
      request<{ attribute: List | null }>("/vendor/agestyles/brands")
        .then(({ attribute }) => {
          if (active) setList(attribute);
        })
        .catch(() => {
          if (active) setError("No se pudieron cargar las marcas.");
        });
    return () => {
      active = false;
    };
  }, [request, seller?.id, enabled, revision]);
  return { list, setList, adding, busy, error, reload: () => retry((n) => n + 1) };
}
export function BrandPicker({
  data,
  selected,
  choose,
  canAdd,
  disabled,
}: {
  data: ReturnType<typeof useBrands>;
  selected: Brand | null;
  choose: (b: Brand | null) => void;
  canAdd: boolean;
  disabled: boolean;
}) {
  const { request } = useBusiness();
  const { admin } = useAdmin();
  const theme = useBusinessTheme();
  const [query, search] = useState("");
  const [limit, show] = useState(8);
  const { adding, busy } = data;
  const [error, fail] = useState("");
  const { list, setList } = data;
  const term = query.trim().replace(/\s+/g, " ");
  const values = list?.values ?? [];
  const matches = values
    .filter((v) => key(v.name).includes(key(term)))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
  function pick(v: Brand | null) {
    choose(v);
    search("");
    fail("");
    show(8);
  }
  async function add() {
    if (!list || adding || disabled || !term) return;
    busy(true);
    try {
      const { value } = await request<{ value: Brand }>("/vendor/agestyles/brands", "POST", {
        name: term,
      });
      setList({ ...list, values: [...values.filter((v) => v.id !== value.id), value] });
      pick(value);
    } catch (e) {
      fail(explainError(e, "No se pudo añadir la marca."));
    } finally {
      busy(false);
    }
  }
  return (
    <View style={{ gap: 8 }}>
      {selected ? (
        <Suggestions
          label="Quitar marca"
          items={[selected.name]}
          select={() => pick(null)}
          disabled={disabled || adding}
          remove
        />
      ) : null}
      {data.error ? (
        <Button title="Reintentar carga de marcas" onPress={data.reload} variant="secondary" />
      ) : list === undefined ? (
        <Text style={{ color: theme.muted }}>Cargando marcas…</Text>
      ) : list === null ? (
        <Text style={{ color: theme.muted }}>
          {admin
            ? "Activa Marcas en Administración → Codificadores."
            : "Todavía no hay marcas para elegir. Puedes guardar el producto sin marca."}
        </Text>
      ) : (
        <>
          <TextInput
            style={theme.field}
            value={query}
            editable={!adding && !disabled}
            onChangeText={(s) => {
              search(s);
              show(8);
              fail("");
            }}
            placeholder="Buscar marca"
            accessibilityLabel="Buscar marca"
            placeholderTextColor={theme.placeholderText}
            maxLength={80}
          />
          <Suggestions
            label="Elegir marca"
            items={matches.slice(0, limit).map((v) => v.name)}
            selected={selected?.name}
            disabled={disabled || adding}
            select={(s) => pick(matches.find((v) => v.name === s)!)}
          />
          {matches.length > limit ? (
            <Button title="Ver más marcas" variant="secondary" onPress={() => show(limit + 20)} />
          ) : null}
          {!matches.length ? (
            <Text style={{ color: theme.muted }}>No hay marcas que coincidan.</Text>
          ) : null}
          {canAdd && term && !matches.some((v) => key(v.name) === key(term)) ? (
            <>
              <Text style={{ color: theme.muted }}>
                Se añadirá a la lista compartida aunque luego canceles la ficha.
              </Text>
              <Button
                title={"Añadir «" + term + "» y seleccionar"}
                variant="secondary"
                loading={adding}
                disabled={disabled}
                onPress={() => void add()}
              />
            </>
          ) : null}
        </>
      )}
      {error || data.error ? (
        <Text accessibilityRole="alert" style={{ color: theme.error }}>
          {error || data.error}
        </Text>
      ) : null}
    </View>
  );
}
