import { Button, PillGroup } from "@agestyles/ui-native";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useAdmin } from "../context/admin-context";
import { useBusinessTheme, type BusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { money } from "../lib/admin";
import {
  parsePrepareCsv,
  prepareBatches,
  readingRows,
  type CatalogReading,
  type PrepareRow,
} from "../lib/catalog-csv";
import {
  catalogError,
  CURRENCIES,
  isSpreadsheet,
  type CatalogFile,
  type CatalogRequest,
} from "../lib/catalog-request";
import { readPrivateFile, type PrivateFile } from "../lib/private-file";
import { spreadsheetText } from "../lib/spreadsheet";
import { pickSpreadsheet } from "../lib/spreadsheet-file";
import { Row, Section } from "./operation-list";

type Result = {
  status: "created" | "exists" | "limit" | "error" | "pending";
  message?: string;
};
const SHOWN = 30;
const products = (count: number) => `${count} ${count === 1 ? "producto" : "productos"}`;

/**
 * «Preparar la tienda» (AG-223): from a spreadsheet of the request, or one made from its PDF or
 * photos, to drafts of that store. The server recognises what it already created, so stopping
 * halfway and starting again never duplicates.
 */
export function CatalogPrepare({
  request,
  source,
  productsLeft,
  rate,
  onCreated,
}: {
  request: CatalogRequest;
  source: (fileId: string) => Promise<PrivateFile>;
  /** Null without a limit. */
  productsLeft: number | null;
  rate: number | null;
  onCreated: () => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { adminRequest } = useAdmin();
  const [, setNotice] = useNotice();
  const [name, setName] = useState("");
  const [rows, setRows] = useState<PrepareRow[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [currency, setCurrency] = useState(request.currency);
  const [busy, setBusy] = useState("");
  const [results, setResults] = useState<{ row: PrepareRow; result: Result }[]>([]);
  const [warnings, setWarnings] = useState<Map<number, string>>(new Map());
  const sheets = request.files.filter(isSpreadsheet);
  const readable = request.files.filter(({ mime }) => /^(image\/|application\/pdf)/.test(mime));

  async function readWithAi(file: CatalogFile) {
    setBusy("La IA está leyendo el archivo. Puede tardar un minuto…");
    setErrors([]);
    try {
      const reading = await adminRequest<CatalogReading>(
        `/admin/agestyles/catalog-requests/${request.id}/files/${file.id}/read`,
        "POST",
      );
      const read = readingRows(reading, request.currency);
      // It does not stop the creation: it is said above the rows.
      if (reading.truncated)
        read.warnings.set(0, "El documento tiene más productos de los que caben en una lectura.");
      setName(file.name);
      setRows(read.rows);
      setWarnings(read.warnings);
      setCurrency(read.currency);
      setResults([]);
      setNotice(`Leídos ${products(read.rows.length)}. Compáralos con el original.`);
    } catch (cause) {
      setErrors([catalogError(cause, "No se pudo leer el archivo con IA.")]);
    } finally {
      setBusy("");
    }
  }

  async function open(read: () => Promise<{ name: string; text: string } | null>) {
    setBusy("Leyendo…");
    setWarnings(new Map());
    try {
      const file = await read();
      if (!file) return;
      const parsed = parsePrepareCsv(file.text);
      const tooMany = parsed.rows.length > 1500;
      setName(file.name);
      setRows(parsed.rows);
      setResults([]);
      setErrors(tooMany ? ["Divide el archivo: admite hasta 1.500 productos."] : parsed.errors);
    } catch (cause) {
      setName("");
      setRows([]);
      setResults([]);
      setErrors([cause instanceof Error ? cause.message : "No se pudo leer el archivo."]);
    } finally {
      setBusy("");
    }
  }

  const fromRequest = (file: CatalogFile) =>
    open(async () => ({
      name: file.name,
      text: await spreadsheetText(await readPrivateFile(await source(file.id), file.name)),
    }));

  async function create() {
    setResults([]);
    setErrors([]);
    const done: { row: PrepareRow; result: Result }[] = [];
    const queue = prepareBatches(rows);
    try {
      while (queue.length) {
        setBusy(`Creando ${done.length + 1} de ${rows.length}…`);
        const batch = queue.shift()!;
        const answer = await adminRequest<{ results: Result[] }>(
          `/admin/agestyles/catalog-requests/${request.id}/products`,
          "POST",
          { currency, rows: batch.map(({ rowNumber: _, ...row }) => row) },
        );
        // A slow server leaves the last ones for the next call.
        const later = batch.filter((_, index) => answer.results[index]?.status === "pending");
        if (later.length) queue.unshift(later);
        batch.forEach((row, index) => {
          const result = answer.results[index];
          if (result && result.status !== "pending") done.push({ row, result });
        });
        setResults([...done]);
      }
      setNotice(`Terminado: ${products(count(done, "created"))} en borrador.`);
    } catch (cause) {
      setErrors([
        `${catalogError(cause, "Se detuvo antes de terminar.")} Vuelve a pulsar «Crear»: lo que ya está no se repite.`,
      ]);
    } finally {
      setBusy("");
      onCreated();
    }
  }

  const unpriced = rows.filter(({ price }) => price === null).length;
  const over = productsLeft === null ? 0 : Math.max(0, rows.length - productsLeft);
  const noRate = currency === "cup" && !rate && unpriced < rows.length;
  const failed = results.filter(({ result }) => result.message);
  return (
    <Section title="Preparar la tienda">
      {sheets.map((file) => (
        <Row
          key={file.id}
          icon="list"
          title={file.name}
          detail="Leer y ver los productos"
          disabled={!!busy}
          action={() => void fromRequest(file)}
        />
      ))}
      {readable.map((file) => (
        <Row
          key={file.id}
          icon="scan"
          title={file.name}
          detail="Leer con IA y revisar los productos"
          disabled={!!busy}
          action={() => void readWithAi(file)}
        />
      ))}
      <View style={styles.form}>
        {readable.length ? (
          <Text style={styles.muted}>
            La IA es un servicio externo y puede equivocarse. No la uses con documentos que lleven
            datos de personas, y compara el resultado con el original.
          </Text>
        ) : null}
        <Button
          variant="secondary"
          title={sheets.length ? "Usar otro Excel o CSV" : "Elegir Excel o CSV"}
          disabled={!!busy}
          onPress={() => void open(pickSpreadsheet)}
        />
        <Text style={styles.muted}>
          Una fila por producto. Columnas: nombre (obligatoria), sku, descripcion, variante, precio
          y existencias. Se crean como borradores; la tienda los revisa y los publica.
        </Text>
        {errors.slice(0, 20).map((message) => (
          <Text key={message} accessibilityRole="alert" style={styles.error}>
            {message}
          </Text>
        ))}
        {errors.length > 20 ? (
          <Text style={styles.error}>Y {errors.length - 20} avisos más.</Text>
        ) : null}
        {rows.length ? (
          <>
            <Text style={styles.title}>
              {name} · {products(rows.length)}
            </Text>
            {warnings.size ? (
              <Text style={styles.warning}>
                {warnings.get(0) ? `${warnings.get(0)} ` : ""}
                {[...warnings.keys()].filter(Boolean).length} con algo que revisar. Lo que no se
                leyó bien va sin precio.
              </Text>
            ) : null}
            <Text style={styles.label}>Moneda de los precios</Text>
            <PillGroup
              accessibilityLabel="Moneda de los precios"
              value={currency}
              onChange={(value) => !busy && setCurrency(value)}
              options={CURRENCIES}
            />
            {currency === "cup" && rate ? (
              <Text style={styles.muted}>
                Se guardan en USD con la tasa de la tienda: 1 USD = {rate} CUP.
              </Text>
            ) : null}
            {noRate ? (
              <Text style={styles.error}>
                No hay una tasa de cambio para pasar los precios de CUP a USD.
              </Text>
            ) : null}
            {unpriced ? (
              <Text style={styles.muted}>
                {products(unpriced)} sin precio: la tienda tendrá que ponerlo, y también las
                existencias.
              </Text>
            ) : null}
            {over ? (
              <Text style={styles.error}>
                {productsLeft
                  ? `En el plan de la tienda caben ${productsLeft} más. Los nuevos que pasen de ahí no se crearán.`
                  : "El plan de la tienda está lleno: no se crearán productos nuevos."}
              </Text>
            ) : null}
            {rows.slice(0, warnings.size ? rows.length : SHOWN).map((row) => {
              const usd =
                row.price === null
                  ? null
                  : currency === "usd"
                    ? row.price
                    : rate
                      ? row.price / rate
                      : null;
              return (
                <View key={row.rowNumber} style={styles.preview}>
                  <Text style={styles.body}>
                    {[row.title, row.variant].filter(Boolean).join(" · ")}
                  </Text>
                  <Text style={styles.muted}>
                    {[
                      row.sku && `SKU ${row.sku}`,
                      usd === null ? "Sin precio" : money(usd),
                      row.stock === null ? "Sin existencias" : `${row.stock} uds.`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                  {warnings.get(row.rowNumber) ? (
                    <Text style={styles.warning}>{warnings.get(row.rowNumber)}</Text>
                  ) : null}
                </View>
              );
            })}
            {rows.length > SHOWN && !warnings.size ? (
              <Text style={styles.muted}>Y {rows.length - SHOWN} más.</Text>
            ) : null}
            <Button
              title={busy || `Crear ${products(rows.length)} en borrador`}
              loading={!!busy}
              disabled={noRate || (errors.length > 0 && !results.length)}
              onPress={() => void create()}
            />
          </>
        ) : null}
        {results.length ? (
          <View accessibilityLiveRegion="polite" style={styles.summary}>
            <Text style={styles.body}>Creados: {count(results, "created")}</Text>
            {count(results, "exists") ? (
              <Text style={styles.body}>Ya estaban: {count(results, "exists")}</Text>
            ) : null}
            {count(results, "limit") ? (
              <Text style={styles.error}>
                No caben en el plan de la tienda: {count(results, "limit")}
              </Text>
            ) : null}
            {count(results, "error") ? (
              <Text style={styles.error}>Con problemas: {count(results, "error")}</Text>
            ) : null}
            {failed.slice(0, 20).map(({ row, result }) => (
              <Text key={row.rowNumber} style={styles.muted}>
                Fila {row.rowNumber}, {row.title}: {result.message}
              </Text>
            ))}
          </View>
        ) : null}
      </View>
    </Section>
  );
}

const count = (results: { result: Result }[], status: Result["status"]) =>
  results.filter(({ result }) => result.status === status).length;

const createStyles = (theme: BusinessTheme) =>
  StyleSheet.create({
    form: { padding: 14, gap: 10 },
    summary: { gap: 4 },
    title: { color: theme.text, fontSize: 15, fontWeight: "700" },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    body: { color: theme.text, fontSize: 15, lineHeight: 21 },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
    warning: { color: theme.warning, fontSize: 13, lineHeight: 18 },
    preview: {
      gap: 2,
      paddingBottom: 8,
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
  });
