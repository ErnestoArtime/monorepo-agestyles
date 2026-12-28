import { explainError } from "@agestyles/api-client/error-cause";
import { useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { useBusiness } from "../context/business-context";
import { hasPermission, Row, Section } from "../components/operation-list";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useResponsive } from "../hooks/use-responsive";
import { parseCatalogCsv, type CatalogCsvRow } from "../lib/catalog-csv";
import { loadOfferSkus, withOfferSkus } from "../lib/offer-skus";
import { downloadText } from "../lib/spreadsheet";
import { managesStore } from "../lib/sections";
import { pickSpreadsheet } from "../lib/spreadsheet-file";
import { usePlan } from "../hooks/use-plan";

type SellerVariant = { id: string; title?: string; sku?: string | null };
type SellerProduct = {
  id: string;
  title?: string;
  description?: string | null;
  variants?: SellerVariant[];
};
type CatalogResponse = { products?: SellerProduct[]; count?: number; limit?: number };
type PreviewRow = {
  row: CatalogCsvRow;
  action: "crear" | "actualizar";
  product?: SellerProduct;
  variant?: SellerVariant;
  error?: string;
};

const CSV_TEMPLATE =
  "sku;titulo;descripcion;variante\nCAMISA-001;Camisa AgeStyles;Camisa de algodón;Talla M";

export default function CatalogImportScreen() {
  const theme = useBusinessTheme();
  const { isWideWeb } = useResponsive();
  const styles = createStyles(theme);
  const { request, seller, member } = useBusiness();
  const plan = usePlan();
  // The import runs in the app, so the plan is checked here; each product it creates is still
  // counted against the plan's product limit by the API (AG-82).
  const canEdit = hasPermission(member, "products", "edit") && plan.has("catalog_import");
  const canPublish = hasPermission(member, "products", "manage");
  const [csvText, setCsvText] = useState("");
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [results, setResults] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [fileName, setFileName] = useState("");

  async function loadSellerProducts(): Promise<SellerProduct[]> {
    const products: SellerProduct[] = [];
    let offset = 0;
    const limit = 100;
    let count = 0;
    do {
      const page = await request<CatalogResponse>(
        `/vendor/products?offset=${offset}&limit=${limit}&fields=id,title,description,variants.id,variants.title,variants.sku`,
      );
      products.push(...(page.products ?? []));
      count = page.count ?? products.length;
      if (!page.products?.length) break;
      offset += page.products.length;
    } while (offset < count && offset < 5000);
    // Variants have no SKU in production; match by the offer SKU instead (AG-29).
    const skus = seller
      ? await loadOfferSkus(request, seller.id).catch(() => new Map())
      : new Map();
    return products.map((product) => ({
      ...product,
      variants: withOfferSkus(product.variants, skus),
    }));
  }

  async function chooseFile() {
    setError("");
    try {
      const picked = await pickSpreadsheet();
      if (!picked) return;
      setCsvText(picked.text);
      setPreviewRows([]);
      setValidationErrors([]);
      setResults([]);
      setFileName(picked.name);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo leer el archivo.");
    }
  }

  async function createPreview() {
    setError("");
    setResults([]);
    setPreviewRows([]);
    const parsed = parseCatalogCsv(csvText);
    setValidationErrors(parsed.errors);
    if (parsed.errors.length) return;
    if (!seller) {
      setError("Selecciona primero una tienda.");
      return;
    }
    if (parsed.rows.length > 200) {
      setValidationErrors(["El archivo supera el máximo de 200 filas por importación."]);
      return;
    }

    setPreviewing(true);
    try {
      const products = await loadSellerProducts();
      const seenProducts = new Set<string>();
      const rows = parsed.rows.map<PreviewRow>((row) => {
        let product: SellerProduct | undefined;
        let variant: SellerVariant | undefined;
        if (row.productId) {
          product = products.find((candidate) => candidate.id === row.productId);
          if (!product) {
            return {
              row,
              action: "actualizar",
              error: "El product_id no pertenece a esta tienda o no existe.",
            };
          }
          if (row.sku) {
            const matches =
              product.variants?.filter(
                (candidate) =>
                  candidate.sku?.toLocaleLowerCase("es-ES") === row.sku.toLocaleLowerCase("es-ES"),
              ) ?? [];
            if (matches.length !== 1) {
              return {
                row,
                action: "actualizar",
                product,
                error: "El SKU no pertenece al product_id indicado.",
              };
            }
            variant = matches[0];
          }
        } else {
          const matches = products.flatMap((candidate) =>
            (candidate.variants ?? [])
              .filter(
                (item) =>
                  item.sku?.toLocaleLowerCase("es-ES") === row.sku.toLocaleLowerCase("es-ES"),
              )
              .map((item) => ({ product: candidate, variant: item })),
          );
          if (matches.length > 1) {
            return {
              row,
              action: "actualizar",
              error: "El SKU aparece en más de un producto; identifica el product_id.",
            };
          }
          if (matches.length === 1) {
            product = matches[0].product;
            variant = matches[0].variant;
          }
        }

        if (!product && !row.title.trim()) {
          return {
            row,
            action: "crear",
            error: "Para crear un producto, el título es obligatorio.",
          };
        }
        if (product && seenProducts.has(product.id)) {
          return {
            row,
            action: "actualizar",
            product,
            variant,
            error: "El producto aparece en más de una fila; usa una sola fila por producto.",
          };
        }
        if (product) seenProducts.add(product.id);
        return { row, action: product ? "actualizar" : "crear", product, variant };
      });
      setPreviewRows(rows);
      setValidationErrors(
        rows
          .filter((entry) => entry.error)
          .map((entry) => `Fila ${entry.row.rowNumber}: ${entry.error}`),
      );
    } catch (cause) {
      setError(explainError(cause, "No se pudo consultar el catálogo de esta tienda."));
    } finally {
      setPreviewing(false);
    }
  }

  async function applyImport() {
    if (!canEdit || !previewRows.length || validationErrors.length || applying) return;
    setApplying(true);
    setError("");
    setResults([]);
    const nextResults: string[] = [];
    for (const entry of previewRows) {
      const { row, product, variant } = entry;
      try {
        if (!product) {
          const { product: created } = await request<{ product: { status: string } }>(
            "/vendor/agestyles/products",
            "POST",
            {
              title: row.title.trim(),
              ...(row.description ? { description: row.description } : {}),
              variants: [{ title: row.variantTitle.trim() || "Única", sku: row.sku.trim() }],
            },
          );
          nextResults.push(
            created.status === "published"
              ? `Fila ${row.rowNumber}: ficha publicada. Completa el precio y las existencias.`
              : `Fila ${row.rowNumber}: ficha enviada a revisión.`,
          );
          continue;
        }

        const productUpdate: { title?: string; description?: string } = {};
        const title = row.title.trim();
        if (title && title !== product.title) productUpdate.title = title;
        if (row.description && row.description !== (product.description ?? "")) {
          productUpdate.description = row.description;
        }
        let changed = false;
        if (Object.keys(productUpdate).length) {
          await request(`/vendor/products/${product.id}`, "POST", productUpdate);
          changed = true;
        }
        if (
          variant &&
          row.variantTitle.trim() &&
          row.variantTitle.trim() !== (variant.title ?? "")
        ) {
          await request(`/vendor/products/${product.id}/variants/${variant.id}`, "POST", {
            title: row.variantTitle.trim(),
          });
          changed = true;
        }
        nextResults.push(
          changed
            ? `Fila ${row.rowNumber}: corrección enviada a revisión.`
            : `Fila ${row.rowNumber}: sin cambios; los datos ya coinciden.`,
        );
      } catch {
        nextResults.push(
          `Fila ${row.rowNumber}: no se pudo procesar. Revisa si alguna corrección quedó enviada a revisión.`,
        );
      }
      setResults([...nextResults]);
    }
    setResults(nextResults);
    setApplying(false);
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      {/* Phones show «Importar catálogo» in the app header; the title is for wide browsers. */}
      {isWideWeb ? (
        <>
          <Pressable onPress={() => router.back()} accessibilityRole="button">
            <Text style={styles.back}>‹ Volver a productos</Text>
          </Pressable>
          <Text style={styles.title}>Importar catálogo por CSV</Text>
        </>
      ) : null}
      <Text style={styles.subtitle}>
        Elige tu archivo de Excel (.xlsx) o CSV, o pega las filas copiadas de tu hoja de cálculo.
        Usa una fila por producto; cada alta debe incluir un SKU único.
      </Text>

      {!plan.has("catalog_import") ? (
        <Text style={styles.error}>
          Importar desde Excel no está incluido en el plan de tu tienda. Puedes ver qué incluye en
          Más › Equipo y cuenta › Mi plan.
        </Text>
      ) : !canEdit ? (
        <Text style={styles.error}>Tu rol no permite importar ni corregir productos.</Text>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {managesStore(member) ? (
        <Section icon="send" title="¿Prefieres que lo preparemos nosotros?">
          <Row
            title="Trae tu catálogo"
            detail="Mándanos tu lista como la tengas: Excel, PDF, fotos o enlaces."
            action={() => router.push("/catalog-request")}
          />
        </Section>
      ) : null}
      <Section icon="list" title="Formato de columnas">
        <Text style={[styles.body, styles.pad]}>
          Obligatorias: sku y titulo para altas. Opcionales: product_id, descripcion y variante. Se
          aceptan comas, punto y coma o tabuladores; los valores entre comillas pueden contener
          separadores y saltos de línea.
        </Text>
        <Text selectable style={styles.template}>
          {CSV_TEMPLATE}
        </Text>
      </Section>
      <Section icon="code" title="Contenido CSV">
        <View style={styles.fileRow}>
          <Pressable
            onPress={() => void chooseFile()}
            disabled={!canEdit || applying}
            accessibilityRole="button"
            style={[styles.button, (!canEdit || applying) && styles.disabled]}
          >
            <Text style={styles.buttonText}>Elegir archivo de Excel o CSV</Text>
          </Pressable>
          {Platform.OS === "web" ? (
            <Pressable
              onPress={() => downloadText("plantilla-catalogo.csv", CSV_TEMPLATE)}
              accessibilityRole="button"
            >
              <Text style={styles.link}>Descargar la plantilla</Text>
            </Pressable>
          ) : null}
          {fileName ? <Text style={styles.body}>Archivo: {fileName}</Text> : null}
        </View>
        <TextInput
          accessibilityLabel="Contenido del catálogo CSV"
          value={csvText}
          onChangeText={(value) => {
            setCsvText(value);
            setPreviewRows([]);
            setValidationErrors([]);
            setResults([]);
            setError("");
          }}
          multiline
          editable={canEdit && !applying}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={
            Platform.OS === "web"
              ? "Elige un archivo o pega aquí el contenido (también puedes copiar las celdas de Excel)"
              : "Pega aquí las filas copiadas de tu hoja de cálculo"
          }
          placeholderTextColor={theme.muted}
          style={styles.input}
        />
        <View style={styles.action}>
          <Pressable
            onPress={() => void createPreview()}
            disabled={!canEdit || !csvText.trim() || previewing || applying}
            accessibilityRole="button"
            style={[
              styles.button,
              (!canEdit || !csvText.trim() || previewing || applying) && styles.disabled,
            ]}
          >
            <Text style={styles.buttonText}>
              {previewing ? "Validando…" : "Validar y previsualizar"}
            </Text>
          </Pressable>
        </View>
      </Section>

      {validationErrors.length ? (
        <Section title="Corrige el CSV antes de importar">
          {validationErrors.map((message) => (
            <Text key={message} style={styles.error}>
              {message}
            </Text>
          ))}
        </Section>
      ) : null}
      {previewRows.length ? (
        <Section title={`Vista previa · ${previewRows.length} filas`}>
          {previewRows.map((entry) => (
            <View key={entry.row.rowNumber} style={styles.previewRow}>
              <Text style={styles.rowTitle}>
                {entry.action === "crear" ? "Nueva ficha" : "Corrección"} ·{" "}
                {entry.row.title || entry.product?.title || entry.row.sku}
              </Text>
              <Text style={styles.body}>
                Fila {entry.row.rowNumber} · SKU {entry.row.sku || "sin indicar"}
              </Text>
              {entry.error ? <Text style={styles.error}>{entry.error}</Text> : null}
            </View>
          ))}
          <Text style={styles.note}>
            {canPublish
              ? "Las altas se publican en tu tienda y las correcciones se envían a revisión."
              : "Las altas y correcciones se envían a revisión."}{" "}
            Completa el precio y las existencias en Productos para empezar a vender.
          </Text>
          <Pressable
            onPress={() => void applyImport()}
            disabled={!canEdit || !!validationErrors.length || applying}
            accessibilityRole="button"
            style={[styles.button, (validationErrors.length > 0 || applying) && styles.disabled]}
          >
            <Text style={styles.buttonText}>{applying ? "Importando…" : "Importar filas"}</Text>
          </Pressable>
        </Section>
      ) : null}
      {results.length ? (
        <Section title="Resultado de importación">
          {results.map((result) => (
            <Text key={result} style={styles.body}>
              {result}
            </Text>
          ))}
        </Section>
      ) : null}
    </ScrollView>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    page: { flex: 1, backgroundColor: theme.background },
    content: { padding: 20, paddingBottom: 44, gap: 14 },
    back: { color: theme.action, fontSize: 15, fontWeight: "600", paddingVertical: 8 },
    title: { color: theme.text, fontSize: 27, fontWeight: "700" },
    subtitle: { color: theme.muted, fontSize: 15, lineHeight: 22 },
    body: { color: theme.text, fontSize: 14, lineHeight: 21 },
    pad: { paddingHorizontal: 14, paddingTop: 14 },
    action: { paddingHorizontal: 14, paddingBottom: 14 },
    fileRow: { gap: 8, alignItems: "flex-start", paddingHorizontal: 14, paddingTop: 14 },
    link: { color: theme.action, fontSize: 14, fontWeight: "600" },
    template: {
      color: theme.text,
      backgroundColor: theme.surface,
      padding: 12,
      borderRadius: 10,
      fontFamily: "monospace",
    },
    input: {
      ...theme.field,
      minHeight: 190,
      margin: 14,
      textAlignVertical: "top",
      fontFamily: "monospace",
    },
    button: {
      minHeight: 48,
      borderRadius: 12,
      backgroundColor: theme.action,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 16,
      marginTop: 12,
    },
    buttonText: { color: theme.onAction, fontSize: 15, fontWeight: "700" },
    disabled: { opacity: 0.45 },
    previewRow: {
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
      paddingVertical: 10,
      gap: 3,
    },
    rowTitle: { color: theme.text, fontSize: 15, fontWeight: "600" },
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
    note: { color: theme.muted, fontSize: 13, lineHeight: 20, marginTop: 8 },
  });
