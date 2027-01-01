import { apiMessage, explainError } from "@agestyles/api-client/error-cause";
import { useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { useBusiness } from "../context/business-context";
import { hasPermission, Row, Section } from "../components/operation-list";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useResponsive } from "../hooks/use-responsive";
import {
  createBody,
  CSV_TEMPLATE,
  exportCsv,
  parseStoreCsv,
  planImport,
  type CsvPlan,
} from "../lib/catalog-csv-store";
import { activeValues, ATTRIBUTE_FIELDS, isSizeAttribute, type Attribute } from "../lib/codifiers";
import { deliverCsv, MOVEMENT_PATH, movementErrorMessage } from "../lib/inventory-movements";
import { newAttemptId } from "../hooks/use-attempt";
import type { VariantSale } from "../lib/product-edit";
import { stockChanges } from "../lib/stock-edit";
import { loadStoreCatalog } from "../lib/store-catalog";
import { managesStore } from "../lib/sections";
import { pickSpreadsheet } from "../lib/spreadsheet-file";
import { useUnloadGuard } from "../hooks/use-leave-guard";
import { usePlan } from "../hooks/use-plan";

export default function CatalogImportScreen() {
  const theme = useBusinessTheme();
  const { isWideWeb } = useResponsive();
  const styles = createStyles(theme);
  const { request, seller, member } = useBusiness();
  const plan = usePlan();
  // The import runs in the app, so the plan is checked here; each product it creates is still
  // counted against the plan's product limit by the API (AG-82).
  const canEdit = hasPermission(member, "products", "edit") && plan.has("catalog_import");
  const canPublish = managesStore(member) && hasPermission(member, "products", "manage");
  const canPrice = hasPermission(member, "offers", "edit");
  const canStock = hasPermission(member, "inventory_items", "edit");
  const [csvText, setCsvText] = useState("");
  const [plans, setPlans] = useState<CsvPlan[]>([]);
  const [sizeLists, setSizeLists] = useState<Attribute[]>([]);
  const [colorName, setColorName] = useState("Color");
  const [ignored, setIgnored] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [applying, setApplying] = useState(false);
  useUnloadGuard(applying);
  const [results, setResults] = useState<{ text: string; failed: boolean }[]>([]);
  const [error, setError] = useState("");
  const [fileName, setFileName] = useState("");

  function clear() {
    setPlans([]);
    setIgnored([]);
    setValidationErrors([]);
    setResults([]);
    setError("");
  }

  async function exportCatalog() {
    setExporting(true);
    setError("");
    try {
      const { products, offers } = await loadStoreCatalog(request);
      await deliverCsv(
        exportCsv(products, offers),
        `catalogo-${new Date().toISOString().slice(0, 10)}.csv`,
      );
    } catch (cause) {
      setError(explainError(cause, "No se pudo exportar el catálogo."));
    } finally {
      setExporting(false);
    }
  }

  async function chooseFile() {
    setError("");
    try {
      const picked = await pickSpreadsheet();
      if (!picked) return;
      clear();
      setCsvText(picked.text);
      setFileName(picked.name);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo leer el archivo.");
    }
  }

  async function createPreview() {
    clear();
    const parsed = parseStoreCsv(csvText);
    setIgnored(parsed.ignored);
    setValidationErrors(parsed.errors);
    if (parsed.errors.length) return;
    if (!seller) return setError("Selecciona primero una tienda.");
    setPreviewing(true);
    try {
      const [catalog, { product_attributes: attributes = [] }, palette] = await Promise.all([
        loadStoreCatalog(request),
        request<{ product_attributes?: Attribute[] }>(
          `/vendor/product-attributes?limit=200&fields=${ATTRIBUTE_FIELDS}`,
        ),
        request<{ name: string; colors: string[] }>("/vendor/agestyles/colors"),
      ]);
      const lists = attributes.filter((list) => isSizeAttribute(list) && list.is_active !== false);
      const { plans: found, errors } = planImport(parsed.rows, {
        ...catalog,
        sizeLists: lists.map((list) => ({
          id: list.id,
          name: list.name,
          values: activeValues(list).map(({ name }) => name),
        })),
        colors: palette.colors,
        canPrice,
        canStock,
      });
      setSizeLists(lists);
      setColorName(palette.name);
      setPlans(found);
      setValidationErrors(errors);
    } catch (cause) {
      setError(
        explainError(
          cause,
          "No se pudieron leer los productos y los SKU de tu tienda. No se ha importado nada.",
        ),
      );
    } finally {
      setPreviewing(false);
    }
  }

  /** Units typed in the file for variants with inventory, as movements like any other count. */
  async function applyStock(plan: Extract<CsvPlan, { kind: "update" }>) {
    if (!plan.stock.length) return;
    const { sale } = await request<{ sale: VariantSale[] | null }>(
      `/vendor/agestyles/products/${plan.id}/changes`,
    );
    const rows = (sale ?? []).filter((row) =>
      plan.stock.some(({ variant_id }) => variant_id === row.variant_id),
    );
    if (rows.length < plan.stock.length || rows.some((row) => !row.stock_at))
      throw Object.assign(new Error(), {
        shown: "las existencias se cambian en Inventario: esta tienda tiene varios almacenes.",
      });
    const drafts = Object.fromEntries(
      plan.stock.map(({ variant_id, units }) => [variant_id, String(units)]),
    );
    for (const { variant_id: _, ...movement } of stockChanges(rows, drafts))
      await request(MOVEMENT_PATH, "POST", {
        ...movement,
        reason: "Importación del catálogo",
        request_id: newAttemptId(),
      }).catch((cause) => {
        throw Object.assign(new Error(), {
          shown: movementErrorMessage(cause, "no se pudieron guardar las existencias."),
        });
      });
  }

  async function applyPlan(plan: CsvPlan): Promise<string> {
    if (plan.kind === "create") {
      const list = sizeLists.find(({ id }) => id === plan.sizeListId);
      const attributes = list
        ? [
            {
              id: list.id,
              value_ids: activeValues(list).flatMap(({ id, name }) =>
                plan.sizes.includes(name) ? [id] : [],
              ),
            },
          ]
        : [];
      const body = { ...createBody(plan, colorName), ...(attributes.length ? { attributes } : {}) };
      const create = () =>
        request<{ product: { status: string }; pending_sales?: number }>(
          "/vendor/agestyles/products",
          "POST",
          body,
        );
      const { product, pending_sales = 0 } = await create();
      let left = pending_sales;
      while (left) {
        const next = (await create()).pending_sales ?? 0;
        if (next >= left) throw new Error("prices do not advance");
        left = next;
      }
      return product.status === "published" ? "ficha publicada." : "ficha enviada a revisión.";
    }
    if (!plan.changes.length) return "sin cambios.";
    let status: string | null = null;
    if (Object.keys(plan.body).length)
      status = (
        await request<{ status: string | null }>(
          `/vendor/agestyles/products/${plan.id}/changes`,
          "POST",
          plan.body,
        )
      ).status;
    await applyStock(plan);
    return status === "pending" ? "corrección enviada a revisión." : "corregido.";
  }

  async function applyImport() {
    if (!canEdit || !plans.length || validationErrors.length || applying) return;
    setApplying(true);
    setError("");
    setResults([]);
    const done: typeof results = [];
    for (const plan of plans) {
      const where = `${plan.title}: `;
      try {
        done.push({ text: where + (await applyPlan(plan)), failed: false });
      } catch (cause) {
        const reason = (cause as { shown?: string }).shown ?? apiMessage(cause);
        done.push({
          text: where + (reason ?? explainError(cause, "no se pudo guardar.")),
          failed: true,
        });
        // The plan's limit, the role or a missing contact stop all the others too.
        if (reason && /^Tu plan|WhatsApp|^Tu rol/.test(reason)) {
          setError(`${reason} El resto del archivo no se ha importado.`);
          break;
        }
      }
      setResults([...done]);
    }
    setResults([...done]);
    setApplying(false);
  }

  const pending = plans.filter((plan) => plan.kind === "create" || plan.changes.length);
  const failed = results.filter((result) => result.failed).length;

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
        Usa una fila por cada talla o color; las filas con el mismo título son un producto.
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
          Para crear hace falta el título. Para corregir, el SKU o el product_id. El resto es
          opcional: descripcion, talla, color, variante, precio (en USD) y existencias. Una celda
          vacía no cambia nada.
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
          <Pressable
            onPress={() => void deliverCsv(CSV_TEMPLATE, "plantilla-catalogo.csv")}
            accessibilityRole="button"
            style={styles.linkRow}
          >
            <Text style={styles.link}>Descargar la plantilla</Text>
          </Pressable>
          <Pressable
            onPress={() => void exportCatalog()}
            disabled={exporting}
            accessibilityRole="button"
            style={styles.linkRow}
          >
            <Text style={styles.link}>
              {exporting ? "Preparando el archivo…" : "Exportar mi catálogo con estas columnas"}
            </Text>
          </Pressable>
          {fileName ? <Text style={styles.body}>Archivo: {fileName}</Text> : null}
        </View>
        <TextInput
          accessibilityLabel="Contenido del catálogo CSV"
          value={csvText}
          onChangeText={(value) => {
            clear();
            setCsvText(value);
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
      {ignored.length ? (
        <Text accessibilityRole="alert" style={styles.warning}>
          No se usarán estas columnas: {ignored.join(", ")}.
        </Text>
      ) : null}
      {plans.length ? (
        <Section
          title={`Vista previa · ${plans.length === 1 ? "1 producto" : `${plans.length} productos`}`}
        >
          <View style={styles.preview}>
            {plans.map((plan) => (
              <View key={`${plan.kind}-${plan.rows[0]}`} style={styles.previewRow}>
                <Text style={styles.rowTitle}>
                  {plan.kind === "create"
                    ? "Nuevo"
                    : plan.changes.length
                      ? "Corrección"
                      : "Sin cambios"}{" "}
                  · {plan.title}
                </Text>
                {plan.kind === "create" ? (
                  plan.variants.map((variant) => (
                    <Text key={variant.title} style={styles.body}>
                      {[
                        variant.title,
                        variant.price === null
                          ? "sin precio"
                          : `${variant.price.toFixed(2).replace(".", ",")} USD`,
                        variant.stock ? `${variant.stock} en existencias` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                  ))
                ) : plan.changes.length ? (
                  <Text style={styles.body}>{plan.changes.join(" · ")}</Text>
                ) : null}
              </View>
            ))}
            <Text style={styles.note}>
              {canPublish
                ? "Los productos nuevos se publican en tu tienda y las correcciones se aplican al momento."
                : "Los productos nuevos y las correcciones de lo publicado se envían a revisión."}
              {canPrice ? "" : " Tu rol no permite cambiar precios ni poner existencias iniciales."}
              {canStock ? "" : " Tu rol no permite cambiar existencias."}
            </Text>
            <Pressable
              onPress={() => void applyImport()}
              disabled={!canEdit || !!validationErrors.length || applying || !pending.length}
              accessibilityRole="button"
              style={[
                styles.button,
                (validationErrors.length > 0 || applying || !pending.length) && styles.disabled,
              ]}
            >
              <Text style={styles.buttonText}>
                {applying
                  ? `Importando ${Math.min(results.length + 1, plans.length)} de ${plans.length}…`
                  : pending.length
                    ? "Importar"
                    : "No hay nada que cambiar"}
              </Text>
            </Pressable>
          </View>
        </Section>
      ) : null}
      {results.length ? (
        <Section
          title={
            failed && !applying
              ? `Resultado · ${failed === 1 ? "1 producto sin guardar" : `${failed} productos sin guardar`}`
              : "Resultado"
          }
        >
          <View style={styles.preview}>
            {results.map((result, index) => (
              <Text key={index} style={result.failed ? styles.error : styles.body}>
                {result.text}
              </Text>
            ))}
            {failed && !applying ? (
              <Text style={styles.note}>
                Corrige lo que falla y vuelve a importar el mismo archivo: lo ya guardado no se
                repite.
              </Text>
            ) : null}
          </View>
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
    preview: { padding: 14, gap: 6 },
    linkRow: { minHeight: 44, justifyContent: "center" },
    warning: { color: theme.warning, fontSize: 14, lineHeight: 20 },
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
