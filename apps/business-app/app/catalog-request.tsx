import { Icon } from "@agestyles/icons";
import { Button, PillGroup, StatusBadge, useDialog } from "@agestyles/ui-native";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { CatalogContents, CatalogMessages } from "../components/catalog-request-parts";
import { OperationList, Row, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useAttempt } from "../hooks/use-attempt";
import { useBusinessTheme, type BusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { shortDate } from "../lib/admin";
import {
  CATALOG_ACCEPT,
  CATALOG_STATUS,
  catalogError,
  CURRENCIES,
  fileSize,
  filesProblem,
  isOpen,
  linksFrom,
  type CatalogCurrency,
  type CatalogFile,
  type CatalogRequest,
} from "../lib/catalog-request";
import { pickFiles, type PickedFile } from "../lib/pick-files";
import { managesStore } from "../lib/sections";

const PATH = "/vendor/agestyles/catalog-requests";
const HELP: Partial<Record<CatalogRequest["status"], string>> = {
  received: "Ya la tenemos. Te avisaremos cuando empecemos.",
  preparing: "Estamos pasando tu lista a productos. Te avisaremos cuando esté.",
  needs_info: "Necesitamos algo más para seguir. Míralo en los mensajes y respóndenos aquí.",
};

/** «Trae tu catálogo» (AG-223): the store sends its list as it has it and AgeStyles prepares it. */
export default function CatalogRequestScreen() {
  const { seller, member } = useBusiness();
  if (!seller || !managesStore(member))
    return (
      <OperationList
        title="Trae tu catálogo"
        subtitle=""
        loading={false}
        error="Solo el propietario o la administración de la tienda pueden enviar el catálogo."
      />
    );
  return <StoreCatalog key={seller.id} />;
}

function StoreCatalog() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request, uploadFile, privateFile } = useBusiness();
  const dialog = useDialog();
  const attempt = useAttempt();
  const [, setNotice] = useNotice();
  const [requests, setRequests] = useState<CatalogRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  /** What is missing, under what it is about and not at the top of the page. */
  const [problem, setProblem] = useState<{ at: "files" | "currency" | "text"; text: string }>();
  const working = useRef(false);
  // The same fields serve the first request and the later answers.
  const [picked, setPicked] = useState<PickedFile[]>([]);
  const [links, setLinks] = useState("");
  const [text, setText] = useState("");
  const [currency, setCurrency] = useState<CatalogCurrency | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await request<{ catalog_requests: CatalogRequest[] }>(PATH);
      setRequests(data.catalog_requests);
      const draft = data.catalog_requests.find(({ status }) => status === "draft");
      setPicked([]);
      setLinks(draft?.links.join("\n") ?? "");
      setText(draft?.note ?? "");
      setCurrency(draft?.currency ?? null);
    } catch (cause) {
      setError(catalogError(cause, "No se pudo cargar tu solicitud."));
    } finally {
      setLoading(false);
    }
  }, [request]);
  useEffect(() => {
    void load();
  }, [load]);

  const draft = requests.find(({ status }) => status === "draft");
  const open = requests.find(isOpen);
  const closed = requests.filter((entry) => entry !== draft && entry !== open);
  const stored: CatalogFile[] = (open ?? draft)?.files ?? [];
  const dirty =
    picked.length > 0 ||
    links !== (draft?.links.join("\n") ?? "") ||
    text !== (draft?.note ?? "") ||
    currency !== (draft?.currency ?? null);

  // What is being corrected is no longer wrong.
  useEffect(() => {
    setProblem(undefined);
  }, [picked, links, text, currency]);

  async function choose() {
    setError("");
    setProblem(undefined);
    try {
      const files = await pickFiles(CATALOG_ACCEPT);
      const wrong = filesProblem([...stored, ...picked], files);
      if (wrong) setProblem({ at: "files", text: wrong });
      else setPicked((current) => [...current, ...files]);
    } catch {
      setError("No se pudo abrir el archivo. Cópialo al teléfono y vuelve a elegirlo.");
    }
  }

  /** Runs one operation at a time: a second tap does nothing. */
  async function run(job: () => Promise<void>, fallback: string) {
    if (working.current) return;
    working.current = true;
    setError("");
    try {
      await job();
    } catch (cause) {
      setError(catalogError(cause, fallback));
    } finally {
      working.current = false;
      setBusy("");
    }
  }

  /** One by one; the ones that arrived are kept if the connection drops halfway. */
  async function upload(target: CatalogRequest) {
    for (const [index, file] of picked.entries()) {
      setBusy(`Subiendo archivo ${index + 1} de ${picked.length}…`);
      const saved = await uploadFile<{ file: CatalogFile }>(
        `${PATH}/${target.id}/files?name=${encodeURIComponent(file.name)}`,
        await file.bytes(),
      );
      setPicked((current) => current.filter((entry) => entry !== file));
      setRequests((current) =>
        current.map((entry) =>
          entry.id === target.id
            ? {
                ...entry,
                files: [...entry.files.filter(({ id }) => id !== saved.file.id), saved.file],
              }
            : entry,
        ),
      );
    }
    setBusy("Enviando…");
  }

  const send = () =>
    run(async () => {
      if (!stored.length && !picked.length && !linksFrom(links).length)
        return setProblem({ at: "files", text: "Añade al menos un archivo o un enlace." });
      if (!currency)
        return setProblem({
          at: "currency",
          text: "Elige si los precios de tu lista están en USD o en CUP.",
        });
      setBusy("Enviando…");
      const { catalog_request: saved } = await request<{ catalog_request: CatalogRequest }>(
        PATH,
        "POST",
        { currency, note: text.trim() || null, links: linksFrom(links) },
      );
      setRequests((current) => [saved, ...current.filter(({ id }) => id !== saved.id)]);
      await upload(saved);
      // Sending twice is harmless, so it is repeated if the connection drops.
      await request(`${PATH}/${saved.id}/send`, "POST", { request_id: saved.id });
      setNotice("Solicitud enviada. Te avisaremos de cada novedad.");
      await load();
    }, "No se pudo enviar. Lo que ya subió no se pierde: vuelve a pulsar «Enviar».");

  const reply = (target: CatalogRequest) =>
    run(async () => {
      if (!text.trim() && !picked.length && !linksFrom(links).length)
        return setProblem({
          at: "text",
          text: "Escribe un mensaje o añade un archivo o un enlace.",
        });
      setBusy("Enviando…");
      await upload(target);
      await request(
        `${PATH}/${target.id}/reply`,
        "POST",
        attempt.mark({ message: text.trim() || null, links: linksFrom(links) }),
      );
      attempt.done();
      setNotice("Respuesta enviada.");
      await load();
    }, "No se pudo enviar. Lo que ya subió no se pierde: vuelve a pulsar «Enviar respuesta».");

  const removeStored = (target: CatalogRequest, file: CatalogFile) =>
    run(async () => {
      setBusy("Quitando…");
      await request(`${PATH}/${target.id}/files/${file.id}`, "DELETE");
      setRequests((current) =>
        current.map((entry) =>
          entry.id === target.id
            ? { ...entry, files: entry.files.filter(({ id }) => id !== file.id) }
            : entry,
        ),
      );
    }, "No se pudo quitar el archivo.");

  async function cancel(target: CatalogRequest) {
    const accepted = await dialog.confirm({
      tone: "danger",
      title:
        target.status === "draft" ? "¿Borrar lo que has preparado?" : "¿Cancelar la solicitud?",
      message:
        target.status === "draft"
          ? "Se borran los archivos que ya habías subido."
          : "Dejaremos de preparar tu catálogo. Podrás enviar otra solicitud cuando quieras.",
      confirmLabel: target.status === "draft" ? "Borrar" : "Cancelar solicitud",
      cancelLabel: "Volver",
    });
    if (!accepted) return;
    await run(async () => {
      setBusy("Cancelando…");
      await request(`${PATH}/${target.id}/cancel`, "POST");
      setNotice(target.status === "draft" ? "Borrado." : "Solicitud cancelada.");
      await load();
    }, "No se pudo cancelar.");
  }

  const wrong = (at: NonNullable<typeof problem>["at"]) =>
    problem?.at === at ? (
      <Text accessibilityRole="alert" style={styles.problem}>
        {problem.text}
      </Text>
    ) : null;
  const attachments = (
    <>
      <Text style={styles.label}>{open ? "Añadir archivos (opcional)" : "Archivos"}</Text>
      {!open
        ? stored.map((file) => (
            <FileLine
              key={file.id}
              file={file}
              detail="Subido"
              disabled={!!busy}
              onRemove={() => draft && void removeStored(draft, file)}
            />
          ))
        : null}
      {picked.map((file, index) => (
        <FileLine
          key={`${index}-${file.name}`}
          file={file}
          disabled={!!busy}
          onRemove={() => setPicked((current) => current.filter((entry) => entry !== file))}
        />
      ))}
      <Button
        icon="plus"
        variant="secondary"
        title="Añadir archivo"
        disabled={!!busy}
        onPress={() => void choose()}
      />
      <Text style={styles.muted}>
        Excel, CSV, PDF, Word, fotos o ZIP. Hasta 10 archivos de 10 MB, 40 MB en total.
      </Text>
      <Text style={styles.label}>Enlaces (opcional)</Text>
      <TextInput
        value={links}
        onChangeText={setLinks}
        editable={!busy}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        placeholder="Tu web, Facebook, Instagram o Google Drive. Uno por línea."
        placeholderTextColor={theme.muted}
        accessibilityLabel="Enlaces a tu catálogo, uno por línea"
        style={[styles.input, styles.multiline]}
      />
      {wrong("files")}
    </>
  );

  return (
    <OperationList
      title="Trae tu catálogo"
      subtitle=""
      loading={loading}
      error={error}
      dirty={dirty}
      onRefresh={() => void load()}
    >
      {open ? (
        <>
          <Section first title="Tu solicitud">
            <View style={styles.form}>
              <View style={styles.head}>
                <Text style={styles.muted}>Enviada el {shortDate(open.sent_at)}</Text>
                <StatusBadge {...CATALOG_STATUS[open.status]} />
              </View>
              <Text style={styles.body}>{HELP[open.status]}</Text>
            </View>
          </Section>
          <CatalogMessages request={open} />
          <Section title={open.status === "needs_info" ? "Responder" : "Añadir algo más"}>
            <View style={styles.form}>
              <Text style={styles.label}>Mensaje</Text>
              <TextInput
                value={text}
                onChangeText={setText}
                editable={!busy}
                maxLength={1000}
                multiline
                accessibilityLabel="Mensaje para AgeStyles"
                style={[styles.input, styles.multiline]}
              />
              {wrong("text")}
              {attachments}
              <Button
                icon="send"
                title={busy || "Enviar respuesta"}
                loading={!!busy}
                onPress={() => void reply(open)}
              />
            </View>
          </Section>
          <CatalogContents
            request={open}
            source={(fileId) => privateFile(`${PATH}/${open.id}/files/${fileId}`)}
          />
          <Button
            title="Cancelar solicitud"
            variant="secondary"
            disabled={!!busy}
            onPress={() => void cancel(open)}
            style={styles.apart}
          />
        </>
      ) : (
        <>
          <Text style={styles.body}>
            Mándanos tu lista de productos como la tengas y nosotros la pasamos a tu tienda. Cuando
            esté, la revisas y la publicas tú.
          </Text>
          <Section title="Tu catálogo">
            <View style={styles.form}>
              {attachments}
              <Text style={styles.label}>¿En qué moneda están los precios?</Text>
              <PillGroup
                accessibilityLabel="Moneda de los precios"
                value={currency}
                onChange={setCurrency}
                options={CURRENCIES}
              />
              {wrong("currency")}
              <Text style={styles.label}>Nota (opcional)</Text>
              <TextInput
                value={text}
                onChangeText={setText}
                editable={!busy}
                maxLength={1000}
                multiline
                placeholder="Por ejemplo: no incluyas los agotados."
                placeholderTextColor={theme.muted}
                accessibilityLabel="Nota para AgeStyles"
                style={[styles.input, styles.multiline]}
              />
              <Button
                icon="send"
                title={busy || "Enviar"}
                loading={!!busy}
                onPress={() => void send()}
              />
              {draft ? (
                <Button
                  title="Borrar y empezar de nuevo"
                  variant="secondary"
                  disabled={!!busy}
                  onPress={() => void cancel(draft)}
                />
              ) : null}
            </View>
          </Section>
        </>
      )}
      {closed.length ? (
        <Section title="Solicitudes anteriores">
          {closed.map((entry) => {
            const last = entry.messages.filter(({ author }) => author === "admin").pop();
            return (
              <Row
                key={entry.id}
                title={CATALOG_STATUS[entry.status].label}
                detail={[shortDate(entry.closed_at), last?.body].filter(Boolean).join(" · ")}
                trailing={entry.status === "ready" ? "Ver productos" : undefined}
                action={
                  entry.status === "ready" ? () => router.push("/(tabs)/products") : undefined
                }
              />
            );
          })}
        </Section>
      ) : null}
    </OperationList>
  );
}

function FileLine({
  file,
  detail,
  disabled,
  onRemove,
}: {
  file: { name: string; size: number };
  detail?: string;
  disabled: boolean;
  onRemove: () => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  return (
    <View style={styles.file}>
      <View style={styles.fileText}>
        <Text style={styles.body}>{file.name}</Text>
        <Text style={styles.muted}>
          {[fileSize(file.size), detail].filter(Boolean).join(" · ")}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Quitar ${file.name}`}
        disabled={disabled}
        onPress={onRemove}
        style={[styles.remove, disabled && { opacity: 0.45 }]}
      >
        <Icon name="trash" size={20} color={theme.error} />
      </Pressable>
    </View>
  );
}

const createStyles = (theme: BusinessTheme) =>
  StyleSheet.create({
    form: { padding: 14, gap: 10 },
    head: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    body: { color: theme.text, fontSize: 15, lineHeight: 21 },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    problem: { color: theme.error, fontSize: 13, lineHeight: 18 },
    input: { ...theme.field, paddingVertical: 10 },
    multiline: { minHeight: 84, textAlignVertical: "top" },
    apart: { marginTop: 14 },
    file: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingLeft: 12,
      borderRadius: 12,
      backgroundColor: theme.quietSurface,
    },
    fileText: { flex: 1, paddingVertical: 8 },
    remove: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  });
