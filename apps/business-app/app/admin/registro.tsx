import { Button, PillGroup } from "@agestyles/ui-native";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { DateRangePicker, NO_RANGE, type DateRange } from "../../components/date-range";
import { ManagementPager } from "../../components/management-list";
import { OperationList, Row, Section } from "../../components/operation-list";
import { useAdmin } from "../../context/admin-context";
import { serverMessage } from "../../lib/admin";

type Entry = {
  id: string;
  at: string;
  by: string;
  area: string;
  label: string;
  target: string | null;
  opens: string | null;
};
type Log = {
  entries: Entry[];
  people: { id: string; name: string }[];
  areas: { value: string; label: string }[];
  count: number;
  limit: number;
};

const when = new Intl.DateTimeFormat("es-ES", {
  timeZone: "America/Havana",
  dateStyle: "medium",
  timeStyle: "short",
});
/** Where the thing that changed is seen today. */
function placeOf(id: string | null) {
  if (!id) return null;
  if (id.startsWith("order_")) return `/admin/pedidos?pedido=${id}`;
  if (id.startsWith("prod_")) return `/admin/productos?producto=${id}`;
  if (id.startsWith("sel_")) return `/admin/tiendas?tienda=${id}`;
  return null;
}

/** Who changed what in the administration, newest first (AG-254). */
export default function AdminLogScreen() {
  const { adminRequest } = useAdmin();
  const router = useRouter();
  const [log, setLog] = useState<Log | null>(null);
  const [area, setArea] = useState("");
  const [actor, setActor] = useState("");
  const [range, setRange] = useState<DateRange>(NO_RANGE);
  const [dates, setDates] = useState(false);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const version = useRef(0);

  const load = useCallback(async () => {
    const ticket = ++version.current;
    setLoading(true);
    setError("");
    try {
      const data = await adminRequest<Log>(
        `/admin/agestyles/activity?${new URLSearchParams({ area, actor, ...range, offset: String(offset) })}`,
      );
      if (ticket === version.current) setLog(data);
    } catch (cause) {
      if (ticket === version.current)
        setError(serverMessage(cause, "No se pudo cargar el registro."));
    } finally {
      if (ticket === version.current) setLoading(false);
    }
  }, [actor, adminRequest, area, offset, range]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <OperationList
      title="Registro de cambios"
      subtitle="Quién cambió qué en la administración, y cuándo."
      loading={loading}
      error={error}
      onRefresh={() => void load()}
    >
      <View style={styles.tools}>
        <PillGroup
          accessibilityLabel="Apartado"
          value={area}
          onChange={(value) => {
            setArea(value);
            setOffset(0);
          }}
          options={[{ value: "", label: "Todo" }, ...(log?.areas ?? [])]}
        />
        {(log?.people.length ?? 0) > 1 ? (
          <PillGroup
            accessibilityLabel="Persona"
            value={actor}
            onChange={(value) => {
              setActor(value);
              setOffset(0);
            }}
            options={[
              { value: "", label: "Cualquier persona" },
              ...log!.people.map(({ id, name }) => ({ value: id, label: name })),
            ]}
          />
        ) : null}
        <Button
          title={dates ? "Quitar las fechas" : "Elegir fechas"}
          variant="secondary"
          style={styles.start}
          onPress={() => {
            setDates(!dates);
            setRange(NO_RANGE);
            setOffset(0);
          }}
        />
        {dates ? (
          <DateRangePicker
            value={range}
            onChange={(value) => {
              setRange(value);
              setOffset(0);
            }}
          />
        ) : null}
      </View>
      <Section title={`Cambios (${log?.count ?? 0})`}>
        {log?.entries.map((entry) => {
          const place = placeOf(entry.opens);
          return (
            <Row
              key={entry.id}
              title={[entry.label, entry.target].filter(Boolean).join(": ")}
              detail={`${entry.by} · ${when.format(new Date(entry.at))}`}
              action={place ? () => router.push(place as never) : undefined}
            />
          );
        })}
        {log && !log.entries.length ? (
          <Row
            title="Nada con estos filtros"
            detail="Se anota desde que existe este registro; lo anterior no aparece."
          />
        ) : null}
        <ManagementPager
          count={log?.count ?? 0}
          offset={offset}
          limit={log?.limit ?? 30}
          loading={loading}
          onChange={setOffset}
        />
      </Section>
    </OperationList>
  );
}

const styles = StyleSheet.create({
  tools: { gap: 10 },
  start: { alignSelf: "flex-start" },
});
