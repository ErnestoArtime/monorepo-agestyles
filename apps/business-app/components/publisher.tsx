import { Button, PillGroup, useDialog } from "@agestyles/ui-native";
import { useEffect, useState } from "react";
import { Text, TextInput, View, Image } from "react-native";
import { useAdmin } from "../context/admin-context";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { serverMessage } from "../lib/admin";

const path = "/admin/agestyles/publisher";
type Selection = { message: string; products: { id: string; title: string }[]; option?: string };
type Schedule = {
  request_id: string;
  zone: string;
  tomorrow: string;
  author: string;
  groups: { id: number; name: string; automatic: number }[];
  library: { id: number; title: string; body: string; photos: number; updated_at: number }[];
  turns: {
    id: number;
    title: string;
    destination: string;
    state: string;
    due: string;
    mode: string;
  }[];
};

export function Publisher({ selection }: { selection?: Selection }) {
  const { admin, adminRequest } = useAdmin();
  const [allowed, setAllowed] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let active = true;
    if (admin)
      void adminRequest<{ enabled: boolean }>(path + "/access")
        .then((r) => {
          if (active) setAllowed(r.enabled ? admin.id : "");
        })
        .catch(() => {
          if (active) setAllowed("");
        });
    return () => {
      active = false;
    };
  }, [admin, adminRequest]);
  if (!admin || allowed !== admin.id) return null;
  return (
    <View style={{ gap: 12, marginVertical: 8 }}>
      <Button
        variant="secondary"
        icon="send"
        title={
          open
            ? "Cerrar Publicador"
            : selection
              ? "Programar esta selección"
              : "Publicador · Programar publicaciones"
        }
        onPress={() => setOpen(!open)}
      />
      {open ? (
        <ScheduleForm key={admin.id + (selection?.message ?? "")} selection={selection} />
      ) : null}
    </View>
  );
}

function ScheduleForm({ selection }: { selection?: Selection }) {
  const { adminRequest } = useAdmin();
  const { requestImage } = useBusiness();
  const theme = useBusinessTheme();
  const dialog = useDialog();
  const [ctx, setCtx] = useState<Schedule>();
  const [title, setTitle] = useState(selection?.products[0]?.title ?? "");
  const [body, setBody] = useState(selection?.message ?? "");
  const [post, setPost] = useState<Schedule["library"][number]>();
  const [group, setGroup] = useState<Schedule["groups"][number]>();
  const [search, setSearch] = useState("");
  const [library, setLibrary] = useState("");
  const [mode, setMode] = useState<"assisted" | "auto" | "simulation">("assisted");
  const [day, setDay] = useState("");
  const [time, setTime] = useState("14:00");
  const [days, setDays] = useState("1");
  const [busy, setBusy] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [notice, setNotice] = useNotice();
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    void adminRequest<Schedule>(path)
      .then((data) => {
        if (active) {
          setCtx(data);
          setDay(data.tomorrow);
        }
      })
      .catch((cause) => {
        if (active) setError(serverMessage(cause, "No se pudo abrir el Publicador."));
      });
    return () => {
      active = false;
    };
  }, [adminRequest, reload]);
  const note = { color: theme.muted, fontSize: 14, lineHeight: 20 };
  const field = (
    label: string,
    value: string,
    set: (v: string) => void,
    max: number,
    multi = false,
  ) => (
    <View style={{ gap: 5 }}>
      <Text style={{ color: theme.text, fontWeight: "600" }}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        editable={!busy}
        value={value}
        onChangeText={set}
        multiline={multi}
        maxLength={max}
        style={{
          color: theme.text,
          borderColor: theme.border,
          borderRadius: 10,
          borderWidth: 1,
          padding: 12,
          minHeight: multi ? 132 : 46,
          textAlignVertical: multi ? "top" : "center",
        }}
      />
    </View>
  );
  const problem = error ? (
    <Text accessibilityRole="alert" style={{ color: theme.text }}>
      {error}
    </Text>
  ) : null;
  if (!ctx)
    return (
      <View>
        {notice ? <Text style={note}>{notice}</Text> : null}
        {problem}
        {error ? (
          <Button
            title="Reintentar"
            onPress={() => {
              setError("");
              setReload((n) => n + 1);
            }}
          />
        ) : (
          <Text style={note}>Consultando el Publicador…</Text>
        )}
      </View>
    );
  const groups = ctx.groups.filter(
    (g) =>
      (mode !== "auto" || g.automatic) &&
      g.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  async function prepare() {
    if (!selection) return;
    setBusy(true);
    setError("");
    try {
      const images: string[] = [];
      for (const p of selection.products.slice(0, 10)) {
        const image = await requestImage(
          `/vendor/agestyles/products/${p.id}/photo?currency=both&name=true&position=bottom&option=${encodeURIComponent(selection.option ?? "")}`,
        );
        images.push(image);
      }
      if (images.join("").length > 11 * 1024 * 1024) throw Error();
      setPhotos(images);
    } catch {
      setError(
        "No se pudieron adjuntar las fotos. Prueba con menos productos o revisa las existencias.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function schedule() {
    if (!ctx || !group || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const action =
        mode === "auto"
          ? "Publicación automática como " + ctx.author
          : mode === "simulation"
            ? "Simulación sin envío"
            : "Publicación asistida con envío manual";
      const accepted = await dialog.confirm({
        title: "¿Programar en " + group.name + "?",
        message: `${title}\n${action}. Desde el ${day} a las ${time} (${ctx.zone}), durante ${days} día(s). Fotos: ${post?.photos ?? photos.length}.`,
        confirmLabel: "Confirmar programación",
        icon: "send",
      });
      if (!accepted) return;
      const result = await adminRequest<{ planned: number; repeated?: boolean }>(path, "POST", {
        request_id: ctx.request_id,
        group_id: group.id,
        mode,
        day,
        start: time,
        end: time,
        days,
        title,
        body,
        photos,
        post_id: post?.id,
        updated_at: post?.updated_at,
        confirmAuthor: mode === "auto" ? ctx.author : undefined,
      });
      setNotice(
        result.repeated
          ? "La solicitud ya estaba registrada."
          : result.planned === 1
            ? "Se programó un turno."
            : `Se programaron ${result.planned} turnos.`,
      );
      setGroup(undefined);
      setCtx(undefined);
      setReload((n) => n + 1);
    } catch (cause) {
      setError(
        serverMessage(
          cause,
          "No se pudo confirmar la programación. Comprueba los próximos turnos antes de repetirla.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 12 }}>
      <Text style={note}>
        Un turno diario, en hora de {ctx.zone}. El Publicador aplica sus límites por cuenta y grupo.
      </Text>
      {notice ? <Text style={{ color: theme.successText }}>{notice}</Text> : null}
      {!selection && ctx.library.length ? (
        <>
          {field("Buscar una publicación guardada", library, setLibrary, 120)}
          {ctx.library
            .filter((p) => p.title.toLowerCase().includes(library.toLowerCase()))
            .slice(0, 4)
            .map((p) => (
              <Button
                key={p.id}
                disabled={busy}
                title={p.title}
                variant={post?.id === p.id ? "primary" : "secondary"}
                onPress={() => {
                  setPost(p);
                  setTitle(p.title);
                  setBody(p.body);
                }}
              />
            ))}
          {post ? (
            <>
              <Text style={note}>
                Se usará el texto visible y las {post.photos} fotos guardadas.
              </Text>
              <Button
                disabled={busy}
                title="Escribir otra publicación"
                variant="secondary"
                onPress={() => {
                  setPost(undefined);
                  setTitle("");
                  setBody("");
                }}
              />
            </>
          ) : null}
        </>
      ) : null}
      {field("Título", title, setTitle, 120)}
      {field("Texto para Facebook", body, setBody, 8000, true)}
      {selection ? (
        <>
          <Button
            title={
              photos.length
                ? "Quitar fotos"
                : `Adjuntar ${Math.min(selection.products.length, 10)} fotos con precio`
            }
            variant="secondary"
            disabled={busy}
            onPress={() => (photos.length ? setPhotos([]) : void prepare())}
          />
          {selection.products.length > 10 ? (
            <Text style={note}>
              Se adjuntan las primeras 10 fotos. El enlace incluye toda la selección.
            </Text>
          ) : null}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {photos.map((uri, i) => (
              <Image
                key={i}
                source={{ uri }}
                accessibilityLabel={selection.products[i].title}
                style={{ width: 78, height: 96 }}
                resizeMode="contain"
              />
            ))}
          </View>
        </>
      ) : null}
      <PillGroup
        wrap
        accessibilityLabel="Modo de publicación"
        value={mode}
        onChange={(v) => {
          setMode(v);
          setGroup(undefined);
        }}
        options={[
          { value: "assisted", label: "Asistida", disabled: busy },
          { value: "simulation", label: "Simulación", disabled: busy },
          { value: "auto", label: "Automática", disabled: busy || !ctx.author },
        ]}
      />
      <Text style={note}>
        {mode === "auto"
          ? "Publicará en Facebook como " + ctx.author
          : mode === "simulation"
            ? "Solo prueba el calendario. No publica en Facebook."
            : "Te avisará para publicar manualmente."}
        {!ctx.author ? " Vincula Facebook en el Publicador para habilitar el modo automático." : ""}
      </Text>
      {field(
        "Buscar grupo",
        search,
        (v) => {
          setSearch(v);
          setGroup(undefined);
        },
        150,
      )}
      {!groups.length ? (
        <Text style={note}>No hay grupos disponibles para esta búsqueda y modo.</Text>
      ) : null}
      {groups.slice(0, 6).map((g) => (
        <Button
          key={g.id}
          disabled={busy}
          title={g.name}
          variant={g.id === group?.id ? "primary" : "secondary"}
          onPress={() => setGroup(g)}
        />
      ))}
      {groups.length > 6 ? (
        <Text style={note}>
          Se muestran 6 de {groups.length}. Escribe parte del nombre para encontrar tu grupo.
        </Text>
      ) : null}
      {field("Fecha inicial (AAAA-MM-DD)", day, setDay, 10)}
      {field("Hora (HH:MM)", time, setTime, 5)}
      {field("Días consecutivos (1 a 30)", days, setDays, 2)}
      {problem}
      <Button
        title="Revisar programación"
        disabled={busy || !title.trim() || !body.trim() || !group}
        loading={busy}
        onPress={() => void schedule()}
      />
      <Text style={{ fontWeight: "600", color: theme.text }}>Próximos turnos</Text>
      {!ctx.turns.length ? <Text style={note}>No hay turnos pendientes.</Text> : null}
      {ctx.turns.map((t) => (
        <Text key={t.id} style={note}>
          {t.due.replace("T", " ")} · {t.title} · {t.destination} · {t.mode} · {t.state}
        </Text>
      ))}
    </View>
  );
}
