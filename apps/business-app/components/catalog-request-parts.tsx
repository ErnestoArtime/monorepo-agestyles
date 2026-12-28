import { useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { useNotice } from "../hooks/use-notice";
import { useBusinessTheme, type BusinessTheme } from "../hooks/use-business-theme";
import { shortDate } from "../lib/admin";
import { CATALOG_STATUS, fileSize, type CatalogRequest } from "../lib/catalog-request";
import { savePrivateFile, type PrivateFile } from "../lib/private-file";
import { Row, Section } from "./operation-list";

/** Files, links and note of a request, for the store and for the administration. */
export function CatalogContents({
  request,
  source,
}: {
  request: CatalogRequest;
  /** Where a file of this request is downloaded from. */
  source: (fileId: string) => Promise<PrivateFile>;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const [, setNotice] = useNotice();
  const [busy, setBusy] = useState("");

  async function download(file: CatalogRequest["files"][number]) {
    setBusy(file.id);
    try {
      const saved = await savePrivateFile(await source(file.id), file.name, file.mime);
      if (saved) setNotice(saved);
    } catch {
      setNotice("No se pudo descargar el archivo. Inténtalo de nuevo.");
    } finally {
      setBusy("");
    }
  }

  return (
    <Section title="Lo que se envió">
      {request.files.map((file) => (
        <Row
          key={file.id}
          icon="arrowDown"
          title={file.name}
          detail={busy === file.id ? "Descargando…" : `${fileSize(file.size)} · Descargar`}
          disabled={!!busy}
          action={() => void download(file)}
        />
      ))}
      {request.files_deleted_at ? (
        <Text style={[styles.muted, styles.pad]}>
          Los archivos se borraron 60 días después de cerrar la solicitud.
        </Text>
      ) : null}
      {request.links.map((link) => (
        <Row
          key={link}
          icon="arrowUpRight"
          title={link.replace(/^https?:\/\/(www\.)?/, "").slice(0, 90)}
          detail="Abrir enlace"
          action={() =>
            void Linking.openURL(link).catch(() => setNotice("No se pudo abrir el enlace."))
          }
        />
      ))}
      <Row
        title={`Precios en ${request.currency.toUpperCase()}`}
        detail={request.note ? `Nota: ${request.note}` : undefined}
      />
    </Section>
  );
}

/** What each side has written and the states it went through. */
export function CatalogMessages({
  request,
  admin = false,
}: {
  request: CatalogRequest;
  admin?: boolean;
}) {
  const styles = createStyles(useBusinessTheme());
  if (!request.messages.length) return null;
  return (
    <Section title="Mensajes">
      {request.messages.map((message) => {
        const own = message.author === (admin ? "admin" : "store");
        const author = own ? "Tú" : admin ? "La tienda" : "AgeStyles";
        const status = message.status ? ` · ${CATALOG_STATUS[message.status].label}` : "";
        return (
          <View key={message.id} style={styles.message}>
            <Text style={styles.muted}>
              {author} · {shortDate(message.created_at)}
              {status}
            </Text>
            {message.body ? (
              <Text selectable style={styles.body}>
                {message.body}
              </Text>
            ) : null}
          </View>
        );
      })}
    </Section>
  );
}

const createStyles = (theme: BusinessTheme) =>
  StyleSheet.create({
    pad: { padding: 14 },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    body: { color: theme.text, fontSize: 15, lineHeight: 21 },
    message: {
      gap: 4,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
  });
