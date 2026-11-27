import { AppSwitch, Button, PillGroup, StatusBadge } from "@agestyles/ui-native";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useAdmin } from "../context/admin-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { handleFrom } from "../lib/codifiers";
import { CategoryPicker, categoryPath, type CategoryNode } from "./category-picker";
import { Section } from "./operation-list";

type FieldType = "text" | "number" | "boolean" | "select" | "multiselect";

/** The editable shape of a family field; `options` is a comma separated text while typing. */
export type FieldDraft = {
  key: string;
  type: FieldType;
  required: boolean;
  comparable: boolean;
  filterable: boolean;
  options: string;
  unit: string;
};

type FamilyField = {
  attribute_handle: string;
  key: string;
  type: FieldType;
  required: boolean;
  comparable?: boolean;
  filterable?: boolean;
  options: string[];
  unit?: string;
  unit_symbol?: string;
};
type Family = {
  id: string;
  handle: string;
  name: string;
  category_id: string;
  is_active: boolean;
};
type Version = {
  id: string;
  version: number;
  status: "draft" | "published" | "archived";
  fields: FamilyField[];
};

const TYPE_OPTIONS: { value: FieldType; label: string }[] = [
  { value: "text", label: "Texto" },
  { value: "number", label: "Número" },
  { value: "select", label: "Una opción" },
  { value: "multiselect", label: "Varias" },
  { value: "boolean", label: "Sí/No" },
];

const emptyField = (): FieldDraft => ({
  key: "",
  type: "text",
  required: false,
  comparable: true,
  filterable: false,
  options: "",
  unit: "",
});

export const draftFromField = (field: FamilyField): FieldDraft => ({
  key: field.key,
  type: field.type,
  required: field.required,
  comparable: field.comparable !== false,
  filterable: field.filterable === true,
  options: field.options.join(", "),
  unit: field.unit_symbol ?? field.unit ?? "",
});

/** Turns the typed drafts into the API shape, or the first problem in Spanish. */
export function fieldsFromDrafts(
  drafts: FieldDraft[],
): { fields: FamilyField[] } | { error: string } {
  const fields: FamilyField[] = [];
  for (const draft of drafts) {
    const key = draft.key.trim();
    if (!key) return { error: "Cada característica necesita un nombre." };
    const options = draft.options
      .split(",")
      .map((option) => option.trim())
      .filter(Boolean);
    if ((draft.type === "select" || draft.type === "multiselect") && !options.length) {
      return { error: `«${key}» necesita al menos una opción separada por comas.` };
    }
    const unit = draft.type === "number" ? handleFrom(draft.unit).replace(/-/g, "_") : "";
    fields.push({
      attribute_handle: handleFrom(key).replace(/^[^a-z]+/, "a$&"),
      key,
      type: draft.type,
      required: draft.required,
      comparable: draft.comparable,
      // Text and multi-select filters are not supported yet.
      ...(draft.filterable && draft.type !== "text" && draft.type !== "multiselect"
        ? { filterable: true }
        : {}),
      options: draft.type === "select" || draft.type === "multiselect" ? options : [],
      ...(unit && unit !== "item" ? { unit, unit_symbol: draft.unit.trim() } : {}),
    });
  }
  if (!fields.length) return { error: "Añade al menos una característica." };
  return { fields };
}

/**
 * Administración → Codificadores → «Familias» (AG-42/AG-28): the characteristics a category's
 * products share, so the comparator and the attribute filters work with real data. Editing a
 * family publishes a new version; products keep the version they were saved with.
 */
export function FamiliesTab({
  categories,
  onDone,
  onFail,
}: {
  categories: CategoryNode[];
  onDone: (notice: string) => Promise<void>;
  onFail: (cause: unknown, fallback: string) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { adminRequest } = useAdmin();
  const [families, setFamilies] = useState<Family[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [versions, setVersions] = useState<Version[]>([]);
  const [creating, setCreating] = useState(false);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [drafts, setDrafts] = useState<FieldDraft[]>([emptyField()]);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  const loadFamilies = useCallback(async () => {
    try {
      const result = await adminRequest<{ catalog_families: Family[] }>("/admin/catalog-families");
      setFamilies(result.catalog_families ?? []);
    } catch (cause) {
      onFail(cause, "No se pudieron cargar las familias.");
    }
  }, [adminRequest, onFail]);

  useEffect(() => {
    void loadFamilies();
  }, [loadFamilies]);

  const open = useCallback(
    async (family: Family) => {
      setSelected(family.id);
      setEditing(false);
      setCreating(false);
      try {
        const result = await adminRequest<{ versions: Version[] }>(
          `/admin/catalog-families/${family.id}`,
        );
        setVersions(result.versions ?? []);
      } catch (cause) {
        onFail(cause, "No se pudo abrir la familia.");
      }
    },
    [adminRequest, onFail],
  );

  const family = families.find((item) => item.id === selected) ?? null;
  const published = versions.find((version) => version.status === "published") ?? null;
  const usedCategories = useMemo(
    () => new Set(families.map((item) => item.category_id)),
    [families],
  );

  function startEditing() {
    setDrafts(published?.fields.length ? published.fields.map(draftFromField) : [emptyField()]);
    setEditing(true);
  }

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    try {
      await action();
    } catch (cause) {
      onFail(cause, failure);
    } finally {
      setBusy(false);
    }
  }

  async function createFamily() {
    const parsed = fieldsFromDrafts(drafts);
    if (!categoryId) return onFail(new Error("Elige la categoría de la familia."), "");
    if (name.trim().length < 2) return onFail(new Error("Escribe el nombre de la familia."), "");
    if ("error" in parsed) return onFail(new Error(parsed.error), "");
    await run(async () => {
      const created = await adminRequest<{ family: Family; version: Version }>(
        "/admin/catalog-families",
        "POST",
        {
          handle: handleFrom(name),
          name: name.trim(),
          category_id: categoryId,
          fields: parsed.fields,
        },
      );
      await adminRequest(
        `/admin/catalog-families/${created.family.id}/versions/${created.version.id}/publish`,
        "POST",
        {},
      );
      setCreating(false);
      setName("");
      setCategoryId(null);
      setDrafts([emptyField()]);
      await loadFamilies();
      await onDone(`Familia «${created.family.name}» creada y publicada.`);
    }, "No se pudo crear la familia.");
  }

  async function publishChanges() {
    const parsed = fieldsFromDrafts(drafts);
    if (!family) return;
    if ("error" in parsed) return onFail(new Error(parsed.error), "");
    await run(async () => {
      const created = await adminRequest<{ version: Version }>(
        `/admin/catalog-families/${family.id}/versions`,
        "POST",
        { fields: parsed.fields },
      );
      await adminRequest(
        `/admin/catalog-families/${family.id}/versions/${created.version.id}/publish`,
        "POST",
        {},
      );
      setEditing(false);
      await open(family);
      await onDone(`Versión ${created.version.version} de «${family.name}» publicada.`);
    }, "No se pudo publicar la nueva versión.");
  }

  const patch = (index: number, change: Partial<FieldDraft>) =>
    setDrafts((current) => current.map((item, i) => (i === index ? { ...item, ...change } : item)));

  const editor = (
    <View style={styles.form}>
      {drafts.map((draft, index) => (
        <View key={index} style={styles.fieldBox}>
          <TextInput
            value={draft.key}
            onChangeText={(key) => patch(index, { key })}
            placeholder="Característica (p. ej. Material)"
            placeholderTextColor={theme.muted}
            accessibilityLabel={`Nombre de la característica ${index + 1}`}
            style={styles.input}
          />
          <PillGroup
            accessibilityLabel="Tipo de dato"
            value={draft.type}
            onChange={(type) => patch(index, { type })}
            options={TYPE_OPTIONS}
          />
          {draft.type === "select" || draft.type === "multiselect" ? (
            <TextInput
              value={draft.options}
              onChangeText={(options) => patch(index, { options })}
              placeholder="Opciones separadas por comas"
              placeholderTextColor={theme.muted}
              accessibilityLabel="Opciones"
              style={styles.input}
            />
          ) : null}
          {draft.type === "number" ? (
            <TextInput
              value={draft.unit}
              onChangeText={(unit) => patch(index, { unit })}
              placeholder="Unidad (V, mm, kg…)"
              placeholderTextColor={theme.muted}
              accessibilityLabel="Unidad"
              style={styles.input}
            />
          ) : null}
          <View style={styles.switches}>
            <Toggle
              label="Obligatoria"
              value={draft.required}
              onChange={(required) => patch(index, { required })}
            />
            <Toggle
              label="Se compara"
              value={draft.comparable}
              onChange={(comparable) => patch(index, { comparable })}
            />
            {draft.type !== "text" && draft.type !== "multiselect" ? (
              <Toggle
                label="Filtro"
                value={draft.filterable}
                onChange={(filterable) => patch(index, { filterable })}
              />
            ) : null}
          </View>
          {drafts.length > 1 ? (
            <Button
              title="Quitar"
              variant="secondary"
              onPress={() => setDrafts((current) => current.filter((_, i) => i !== index))}
            />
          ) : null}
        </View>
      ))}
      <Button
        title="Añadir característica"
        variant="secondary"
        onPress={() => setDrafts((current) => [...current, emptyField()])}
      />
    </View>
  );

  return (
    <>
      <Section title="Familias de características">
        <View style={styles.pad}>
          <Text style={styles.muted}>
            Cada categoría puede tener una familia: las características que comparten sus productos.
            Con ella funcionan el comparador y los filtros. Al cambiarla se publica una versión
            nueva; los productos conservan la versión con la que se guardaron.
          </Text>
        </View>
        {families.map((item) => (
          <View key={item.id} style={styles.row}>
            <View style={styles.flex}>
              <Text style={styles.rowTitle}>{item.name}</Text>
              <Text style={styles.muted}>
                {categoryPath(categories, item.category_id) || "Categoría"}
              </Text>
            </View>
            <Button
              title={selected === item.id ? "Abierta" : "Ver"}
              variant="secondary"
              onPress={() => void open(item)}
            />
          </View>
        ))}
        {!families.length ? (
          <View style={styles.pad}>
            <Text style={styles.muted}>Todavía no hay familias. Crea la primera.</Text>
          </View>
        ) : null}
        <View style={styles.pad}>
          <Button
            title={creating ? "Cancelar" : "Nueva familia"}
            variant="secondary"
            onPress={() => {
              setCreating((value) => !value);
              setSelected(null);
              setEditing(false);
            }}
          />
        </View>
      </Section>

      {creating ? (
        <Section title="Nueva familia">
          <View style={styles.form}>
            <CategoryPicker
              label="Categoría"
              categories={categories.filter((category) => !usedCategories.has(category.id))}
              value={categoryId}
              onChange={setCategoryId}
            />
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Nombre de la familia (p. ej. Calzado)"
              placeholderTextColor={theme.muted}
              accessibilityLabel="Nombre de la familia"
              style={styles.input}
            />
          </View>
          {editor}
          <View style={styles.pad}>
            <Button title="Crear y publicar" loading={busy} onPress={() => void createFamily()} />
          </View>
        </Section>
      ) : null}

      {family ? (
        <Section title={family.name}>
          <View style={styles.pad}>
            <StatusBadge
              label={published ? `Versión ${published.version} publicada` : "Sin versión publicada"}
              tone={published ? "success" : "warning"}
            />
          </View>
          {!editing ? (
            <>
              {(published?.fields ?? []).map((field) => (
                <View key={field.key} style={styles.row}>
                  <View style={styles.flex}>
                    <Text style={styles.rowTitle}>{field.key}</Text>
                    <Text style={styles.muted}>
                      {TYPE_OPTIONS.find((option) => option.value === field.type)?.label}
                      {field.unit_symbol ? ` · ${field.unit_symbol}` : ""}
                      {field.options.length ? ` · ${field.options.join(", ")}` : ""}
                      {field.required ? " · obligatoria" : ""}
                      {field.comparable === false ? " · no se compara" : ""}
                      {field.filterable ? " · filtro" : ""}
                    </Text>
                  </View>
                </View>
              ))}
              <View style={styles.pad}>
                <Button title="Editar características" variant="secondary" onPress={startEditing} />
              </View>
            </>
          ) : (
            <>
              {editor}
              <View style={styles.pad}>
                <Button
                  title="Publicar nueva versión"
                  loading={busy}
                  onPress={() => void publishChanges()}
                />
                <Button title="Cancelar" variant="secondary" onPress={() => setEditing(false)} />
              </View>
            </>
          )}
        </Section>
      ) : null}
    </>
  );
}

function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  return (
    <View style={styles.toggle}>
      <AppSwitch value={value} onValueChange={onChange} accessibilityLabel={label} />
      <Text style={styles.toggleLabel}>{label}</Text>
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    pad: { padding: 14, gap: 10 },
    form: { padding: 14, gap: 12 },
    fieldBox: {
      gap: 10,
      padding: 12,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
    },
    input: {
      minHeight: 44,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      color: theme.text,
      backgroundColor: theme.surface,
      fontSize: 15,
    },
    switches: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
    toggle: { flexDirection: "row", alignItems: "center", gap: 8 },
    toggleLabel: { color: theme.text, fontSize: 14 },
    row: {
      minHeight: 60,
      paddingHorizontal: 14,
      paddingVertical: 10,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    flex: { flex: 1, gap: 3 },
    rowTitle: { color: theme.text, fontSize: 15, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
  });
