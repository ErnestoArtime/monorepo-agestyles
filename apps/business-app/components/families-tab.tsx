import { ChoiceEditor, Suggestions } from "./admin-choices";
import { tellApart } from "../lib/admin-categories";
import { chosen, emptyChoices, type Choices } from "../lib/admin-choices";
import { activeValues, isGlobal, type Attribute } from "../lib/codifiers";
import {
  AppSwitch,
  BottomSheet,
  Button,
  PillGroup,
  StatusBadge,
  useDialog,
} from "@agestyles/ui-native";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useAdmin } from "../context/admin-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useDiscard } from "../hooks/use-discard";
import { familyRemovalText, handleFrom } from "../lib/codifiers";
import { CategoryPicker, categoryPath, type CategoryNode } from "./category-picker";
import { Action, askRemoval, RenameField } from "./codifier-actions";
import { Row, Section } from "./operation-list";

type FieldType = "text" | "number" | "boolean" | "select" | "multiselect";

/** The editable shape of a family field. */
export type FieldDraft = {
  key: string;
  type: FieldType;
  required: boolean;
  comparable: boolean;
  filterable: boolean;
  options: Choices;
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
  options: emptyChoices(),
  unit: "",
});

export const draftFromField = (field: FamilyField): FieldDraft => ({
  key: field.key,
  type: field.type,
  required: field.required,
  comparable: field.comparable !== false,
  filterable: field.filterable === true,
  options: { values: field.options, pending: "" },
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
    const handle = handleFrom(key).replace(/^[^a-z]+/, "a$&");
    if (fields.some((field) => field.attribute_handle === handle))
      return { error: "Ya hay otra característica con ese nombre." };
    const options = chosen(draft.options);
    if ((draft.type === "select" || draft.type === "multiselect") && !options.length) {
      return { error: `«${key}» necesita al menos una opción.` };
    }
    const unit = draft.type === "number" ? handleFrom(draft.unit).replace(/-/g, "_") : "";
    fields.push({
      attribute_handle: handle,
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
  attributes,
  categories,
  onDone,
  onFail,
}: {
  attributes: Attribute[];
  categories: CategoryNode[];
  onDone: (notice: string) => Promise<void>;
  onFail: (cause: unknown, fallback: string) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { adminRequest } = useAdmin();
  const [families, setFamilies] = useState<Family[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const latest = useRef(0);
  const [loaded, setLoaded] = useState(false);
  const [versions, setVersions] = useState<Version[]>([]);
  const [creating, setCreating] = useState(false);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [drafts, setDrafts] = useState<FieldDraft[]>([emptyField()]);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [productCount, setProductCount] = useState(0);
  const [formError, setFormError] = useState("");
  const dialog = useDialog();
  const discard = useDiscard();
  const renamed = useRef(false);
  /** The characteristics as the open window showed them at first. */
  const started = useRef("");
  const changed = () => JSON.stringify(drafts) !== started.current;
  const startDrafts = (next: FieldDraft[]) => {
    started.current = JSON.stringify(next);
    setDrafts(next);
  };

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
      const requestId = ++latest.current;
      setLoaded(false);
      setSelected(family.id);
      setVersions([]);
      setEditing(false);
      setRenaming(false);
      setFormError("");
      try {
        const result = await adminRequest<{ versions: Version[]; product_count?: number }>(
          `/admin/catalog-families/${family.id}`,
        );
        if (requestId !== latest.current) return;
        setVersions(result.versions ?? []);
        setProductCount(result.product_count ?? 0);
        setLoaded(true);
      } catch (cause) {
        if (requestId === latest.current) {
          setSelected(null);
          onFail(cause, "No se pudo abrir la familia.");
        }
      }
    },
    [adminRequest, onFail],
  );

  const family = families.find((item) => item.id === selected) ?? null;
  const published = versions.find((version) => version.status === "published") ?? null;
  const choices = useMemo(() => tellApart(categories), [categories]);
  const usedCategories = useMemo(
    () => new Set(families.map((item) => item.category_id)),
    [families],
  );

  function startEditing() {
    startDrafts(published?.fields.length ? published.fields.map(draftFromField) : [emptyField()]);
    setFormError("");
    setEditing(true);
  }

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    setFormError("");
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
    if (!categoryId) return setFormError("Elige la categoría de la familia.");
    if (name.trim().length < 2) return setFormError("Escribe el nombre de la familia.");
    if ("error" in parsed) return setFormError(parsed.error);
    // A family keeps its handle after being renamed, so the one of this name may be taken.
    const handle = handleFrom(name);
    const taken = families.some((item) => item.handle === handle);
    await run(async () => {
      const created = await adminRequest<{ family: Family; version: Version }>(
        "/admin/catalog-families",
        "POST",
        {
          handle: taken ? `${handle}-${Date.now().toString(36)}` : handle,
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
    if ("error" in parsed) return setFormError(parsed.error);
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

  /** Name and state: they do not make a new version. */
  async function update(item: Family, change: Partial<Family>, notice: string) {
    await run(async () => {
      await adminRequest(`/admin/catalog-families/${item.id}`, "POST", change);
      setRenaming(false);
      await loadFamilies();
      await onDone(notice);
    }, "No se pudo guardar la familia.");
  }

  async function toggle(item: Family, confirmed = false) {
    if (
      item.is_active &&
      !confirmed &&
      !(await dialog.confirm({
        tone: "warning",
        icon: "eyeOff",
        title: `¿Dejar de ofrecer «${item.name}»?`,
        message: `${familyRemovalText(item, families, categories)} Los que ya las tienen las conservan.`,
        confirmLabel: "Dejar de ofrecerla",
      }))
    )
      return;
    await update(
      item,
      { is_active: !item.is_active },
      item.is_active ? `«${item.name}» deja de ofrecerse.` : `«${item.name}» se vuelve a ofrecer.`,
    );
  }

  async function remove(item: Family) {
    const answer = await askRemoval(dialog, {
      name: item.name,
      count: productCount,
      article: "la",
      active: item.is_active,
      message: `No la usa ningún producto. ${familyRemovalText(item, families, categories)}`.trim(),
    });
    if (answer === "deactivate") await toggle(item, true);
    if (answer === "delete")
      await run(async () => {
        await adminRequest(`/admin/catalog-families/${item.id}`, "DELETE");
        setSelected(null);
        await loadFamilies();
        await onDone(`Familia «${item.name}» eliminada.`);
      }, "No se pudo eliminar la familia.");
  }

  const patch = (index: number, change: Partial<FieldDraft>) =>
    setDrafts((current) => current.map((item, i) => (i === index ? { ...item, ...change } : item)));

  const available = attributes.filter(
    (a) =>
      isGlobal(a) &&
      a.is_active !== false &&
      activeValues(a).length &&
      ["single_select", "multi_select"].includes(a.type),
  );
  const editor = (
    <View style={styles.fields}>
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
          {!draft.key && !chosen(draft.options).length ? (
            <Suggestions
              label="Usar lista"
              items={available
                .filter((a) => !drafts.some((d) => handleFrom(d.key) === handleFrom(a.name)))
                .map((a) => a.name)}
              select={(key) => {
                const attr = available.find((a) => a.name === key)!;
                patch(index, {
                  key,
                  type: attr.type === "multi_select" ? "multiselect" : "select",
                  options: { values: [], pending: "" },
                });
              }}
            />
          ) : null}
          <PillGroup
            accessibilityLabel="Tipo de dato"
            value={draft.type}
            onChange={(type) => patch(index, { type })}
            options={TYPE_OPTIONS}
          />
          {draft.type === "select" || draft.type === "multiselect" ? (
            <ChoiceEditor
              label="Opciones"
              value={draft.options}
              suggestions={available
                .filter((a) => handleFrom(a.name) === handleFrom(draft.key))
                .flatMap((a) => activeValues(a).map((v) => v.name))}
              onChange={(options) => patch(index, { options })}
            />
          ) : null}
          {draft.type === "number" ? (
            <>
              <TextInput
                value={draft.unit}
                onChangeText={(unit) => patch(index, { unit })}
                placeholder="Unidad (V, mm, kg…)"
                placeholderTextColor={theme.muted}
                accessibilityLabel="Unidad"
                style={styles.input}
              />
              <Suggestions
                label="Usar unidad"
                items={["mm", "cm", "m", "g", "kg", "ml", "L", "V", "W", "GB"]}
                select={(unit) => patch(index, { unit })}
              />
            </>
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

  const problem = formError ? (
    <Text accessibilityRole="alert" style={styles.error}>
      {formError}
    </Text>
  ) : null;

  return (
    <>
      <Text style={styles.muted}>
        Las características que comparten los productos de una categoría. Con ellas funcionan los
        filtros de la Tienda. Los productos ya guardados conservan las suyas al cambiarlas.
      </Text>
      <View style={styles.actions}>
        <Button
          title="Nueva familia"
          icon="plus"
          onPress={() => {
            setCategoryId(null);
            setName("");
            startDrafts([emptyField()]);
            setFormError("");
            setCreating(true);
          }}
        />
      </View>
      <Section title={`Familias (${families.length})`}>
        {families.map((item) => (
          <Row
            key={item.id}
            title={item.name}
            detail={`${categoryPath(choices, item.category_id) || "Categoría"}${
              item.is_active ? "" : " · sin ofrecer"
            }`}
            action={() => void open(item)}
          />
        ))}
        {!families.length ? (
          <Text style={[styles.muted, styles.pad]}>Todavía no hay familias. Crea la primera.</Text>
        ) : null}
      </Section>

      <BottomSheet
        visible={creating}
        onClose={() =>
          void discard(!!categoryId || !!name.trim() || changed(), () => setCreating(false))
        }
        title="Nueva familia"
        footer={
          <Button
            title="Crear y publicar"
            loading={busy}
            style={styles.grow}
            onPress={() => void createFamily()}
          />
        }
      >
        {problem}
        <CategoryPicker
          label="Categoría"
          categories={choices.filter((category) => !usedCategories.has(category.id))}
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
        {editor}
      </BottomSheet>

      <BottomSheet
        visible={!!family}
        onClose={() => void discard(editing ? changed() : renamed.current, () => setSelected(null))}
        title={family?.name}
        footer={
          editing ? (
            <>
              <Button
                title="Cancelar"
                variant="secondary"
                style={styles.grow}
                onPress={() => void discard(changed(), () => setEditing(false))}
              />
              <Button
                title="Publicar"
                accessibilityLabel="Publicar nueva versión"
                loading={busy}
                style={styles.grow}
                onPress={() => void publishChanges()}
              />
            </>
          ) : (
            <Button
              disabled={!loaded}
              title="Editar características"
              style={styles.grow}
              onPress={startEditing}
            />
          )
        }
      >
        {family ? (
          <>
            <StatusBadge
              label={published ? `Versión ${published.version} publicada` : "Sin versión publicada"}
              tone={published ? "success" : "warning"}
            />
            {problem}
            {editing
              ? editor
              : (published?.fields ?? []).map((field) => (
                  <View key={field.key} style={styles.flexCopy}>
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
                ))}
            {loaded && !editing ? (
              <View>
                {renaming ? (
                  <RenameField
                    key={family.id}
                    name={family.name}
                    busy={busy}
                    written={renamed}
                    onSave={(next) =>
                      void update(family, { name: next }, `Ahora se llama «${next}».`)
                    }
                  />
                ) : (
                  <Action icon="edit" label="Cambiar el nombre" onPress={() => setRenaming(true)} />
                )}
                <Action
                  icon={family.is_active ? "eyeOff" : "eye"}
                  label={family.is_active ? "Dejar de ofrecerla" : "Volver a ofrecerla"}
                  onPress={() => void toggle(family)}
                />
                <Action
                  icon="trash"
                  label="Eliminar familia"
                  danger
                  onPress={() => void remove(family)}
                />
              </View>
            ) : null}
          </>
        ) : null}
      </BottomSheet>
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
    pad: { padding: 14 },
    fields: { gap: 12 },
    actions: { flexDirection: "row", marginTop: 12 },
    grow: { flex: 1 },
    error: { color: theme.error, fontSize: 14, fontWeight: "600" },
    fieldBox: {
      gap: 10,
      padding: 12,
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
    },
    input: theme.field,
    switches: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
    toggle: { flexDirection: "row", alignItems: "center", gap: 8 },
    toggleLabel: { color: theme.text, fontSize: 14 },
    flexCopy: { gap: 3 },
    rowTitle: { color: theme.text, fontSize: 15, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
  });
