import { ChoiceEditor, Suggestions } from "../../components/admin-choices";
import {
  compatibleSizes,
  chosen,
  distinct,
  emptyChoices,
  type Choices,
} from "../../lib/admin-choices";
import { mediaVariant } from "@agestyles/api-client/media";
import { useNotice } from "../../hooks/use-notice";
import { Icon } from "@agestyles/icons";
import {
  AppSwitch,
  BottomSheet,
  Button,
  PillGroup,
  SearchField,
  StatusBadge,
  useDialog,
} from "@agestyles/ui-native";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { ALL_PRESET_BRANDS } from "../../lib/brand-presets";
import { CategoryPicker, categoryPath, type CategoryNode } from "../../components/category-picker";
import { Action, askRemoval, Position, RenameField } from "../../components/codifier-actions";
import { ColorsTab } from "../../components/colors-tab";
import { FamiliesTab } from "../../components/families-tab";
import { OperationList, Section } from "../../components/operation-list";
import { useAdmin } from "../../context/admin-context";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { useDiscard } from "../../hooks/use-discard";
import { adminError } from "../../lib/admin";
import { tellApart } from "../../lib/admin-categories";
import {
  ATTRIBUTE_FIELDS,
  byRank,
  CODIFIER_KEY,
  handleFrom,
  isBrandAttribute,
  isColorAttribute,
  isSizeAttribute,
  movedIds,
  SIZE_PRESETS,
  sortedValues,
  usedText,
  type Attribute,
  type AttributeValue,
} from "../../lib/codifiers";

type Category = CategoryNode & {
  handle: string;
  description: string | null;
  rank: number | null;
  is_active: boolean;
  is_internal: boolean;
  metadata: Record<string, unknown> | null;
  product_count: number;
};
type Tab = "categories" | "sizes" | "colors" | "brands" | "families";

const TABS: { value: Tab; label: string }[] = [
  { value: "categories", label: "Categorías" },
  { value: "sizes", label: "Tallas" },
  { value: "colors", label: "Colores" },
  { value: "brands", label: "Marcas" },
  { value: "families", label: "Familias" },
];

/** API messages written in Spanish by our routes are shown as they are. */
function message(cause: unknown, fallback: string) {
  const text = cause instanceof Error ? cause.message : "";
  return /[áéíóúñ]|categor|subcategor|producto/i.test(text) && text.length < 220
    ? text
    : adminError(cause, fallback);
}

/**
 * Administración → «Codificadores» (AG-42), as in the old catalog: categories and
 * subcategories (Medusa product categories), sizes by type and brands (Mercur global
 * attributes). What a product uses is deactivated instead of deleted, so products keep it (AG-243).
 */
export default function CodifiersScreen() {
  const theme = useBusinessTheme();
  const dialog = useDialog();
  const styles = createStyles(theme);
  const { adminRequest } = useAdmin();
  const [tab, setTab] = useState<Tab>("categories");
  const [categories, setCategories] = useState<Category[]>([]);
  const [attributes, setAttributes] = useState<Attribute[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [cats, attrs] = await Promise.all([
        adminRequest<{ categories: Category[] }>("/admin/agestyles/codifiers/categories"),
        adminRequest<{ product_attributes: Attribute[] }>(
          `/admin/product-attributes?limit=200&fields=${ATTRIBUTE_FIELDS}`,
        ),
      ]);
      setCategories(cats.categories ?? []);
      setAttributes(attrs.product_attributes ?? []);
    } catch (cause) {
      setError(message(cause, "No se pudieron cargar los codificadores."));
    } finally {
      setLoading(false);
    }
  }, [adminRequest]);

  useEffect(() => {
    void load();
  }, [load]);

  const done = async (text: string) => {
    setNotice(text);
    setError("");
    await load();
  };
  // In its own window: under an open sheet, a line on the page would not be seen.
  const fail = useCallback(
    (cause: unknown, fallback: string) => {
      setNotice("");
      void dialog.notify({
        tone: "error",
        title: "No se pudo completar",
        message: message(cause, fallback),
      });
    },
    [dialog, setNotice],
  );

  return (
    <OperationList
      title="Codificadores"
      subtitle="Categorías, tallas, colores, marcas y familias de características que usan todas las tiendas."
      loading={loading && !categories.length}
      error={error}
      onRefresh={() => void load()}
    >
      <View style={styles.toolbar}>
        <PillGroup
          accessibilityLabel="Codificador"
          value={tab}
          onChange={(next) => {
            // What was done in one tab says nothing in the others.
            setNotice("");
            setTab(next);
          }}
          options={TABS}
        />
      </View>
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {tab === "categories" ? (
        <CategoriesTab categories={categories} onDone={done} onFail={fail} />
      ) : tab === "sizes" ? (
        <SizesTab
          attributes={attributes.filter(isSizeAttribute).sort(byRank)}
          onDone={done}
          onFail={fail}
        />
      ) : tab === "colors" ? (
        <ColorsTab
          attribute={attributes.find(isColorAttribute) ?? null}
          onDone={done}
          onFail={fail}
        />
      ) : tab === "families" ? (
        <FamiliesTab attributes={attributes} categories={categories} onDone={done} onFail={fail} />
      ) : (
        <BrandsTab
          attribute={attributes.find(isBrandAttribute) ?? null}
          onDone={done}
          onFail={fail}
        />
      )}
    </OperationList>
  );
}

/** Products that use a list of Codificadores and each of its values. */
type Usage = { products: number; values: Record<string, number> };

type TabProps = {
  onDone: (notice: string) => Promise<void>;
  onFail: (cause: unknown, fallback: string) => void;
};

// Categorías ------------------------------------------------------------------

/** Our routes for a list or one of its values: they check that no product uses it. */
const codifierPath = (attribute: Attribute, value?: AttributeValue) =>
  `/admin/agestyles/codifiers/attributes/${attribute.id}${value ? `/values/${value.id}` : ""}`;

const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const productCount = (count: number) => `${count} ${count === 1 ? "producto" : "productos"}`;

function CategoriesTab({ categories, onDone, onFail }: TabProps & { categories: Category[] }) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { adminRequest } = useAdmin();
  const dialog = useDialog();
  const discard = useDiscard();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const started = useRef<Partial<Category> | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [editing, setEditing] = useState<(Partial<Category> & { id?: string }) | null>(null);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  /** Category whose products are being moved, and where to. */
  const [emptying, setEmptying] = useState<Category | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  /** Category being hidden, shown or deleted: its row says so until the list comes back. */
  const [working, setWorking] = useState<string | null>(null);

  const byParent = useMemo(() => {
    const known = new Set(categories.map((category) => category.id));
    const groups = new Map<string | null, Category[]>();
    for (const category of categories) {
      const parent = category.parent_category_id;
      const key = parent && known.has(parent) ? parent : null;
      groups.set(key, [...(groups.get(key) ?? []), category]);
    }
    return groups;
  }, [categories]);
  const childrenOf = (id: string) => byParent.get(id) ?? [];
  /** Products of a category and of everything inside it. */
  const branchCount = (category: Category): number =>
    childrenOf(category.id).reduce(
      (sum, child) => sum + branchCount(child),
      category.product_count,
    );

  // The open branches, each category followed by its subcategories; a search shows every match
  // with its path instead, so nothing found stays hidden inside a closed branch.
  const search = plain(query.trim());
  const rows = useMemo(() => {
    if (search)
      return categories
        .filter((category) => plain(category.name).includes(search))
        .map((category) => ({ category, depth: 0 }));
    const out: { category: Category; depth: number }[] = [];
    const walk = (parent: string | null, depth: number) => {
      for (const category of byParent.get(parent) ?? []) {
        out.push({ category, depth });
        if (open.has(category.id) && depth < 6) walk(category.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }, [byParent, categories, open, search]);

  const choices = useMemo(() => tellApart(categories), [categories]);
  const selected = categories.find((category) => category.id === chosen) ?? null;
  const siblings = selected
    ? ([...byParent.values()].find((group) => group.some((item) => item.id === selected.id)) ?? [])
    : [];
  const position = siblings.findIndex((item) => item.id === chosen);

  const descendants = (id: string): Set<string> => {
    const out = new Set<string>([id]);
    for (const parent of out) for (const child of childrenOf(parent)) out.add(child.id);
    return out;
  };

  function toggleBranch(id: string) {
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  /** Touching outside the form by mistake must not lose what was written. */
  const leaveForm = () =>
    discard(JSON.stringify(editing) !== JSON.stringify(started.current), () => setEditing(null));

  function edit(category: Partial<Category>) {
    started.current = category;
    setChosen(null);
    setFormError("");
    setEditing(category);
  }

  async function save() {
    if (!editing) return;
    const name = (editing.name ?? "").trim();
    if (name.length < 2) return setFormError("Escribe el nombre de la categoría.");
    const level = editing.parent_category_id ?? null;
    const twin = categories.find(
      (category) =>
        category.id !== editing.id &&
        (category.parent_category_id ?? null) === level &&
        plain(category.name.trim()) === plain(name),
    );
    if (
      twin &&
      !(await dialog.confirm({
        tone: "warning",
        title: `Ya hay una categoría «${twin.name}» aquí`,
        message: `Tiene ${productCount(twin.product_count)}. Con dos iguales, las tiendas y los compradores no sabrán cuál elegir.`,
        confirmLabel: "Guardar igualmente",
        cancelLabel: "Cambiar el nombre",
      }))
    )
      return;
    setBusy(true);
    setFormError("");
    try {
      const parent = editing.parent_category_id ?? null;
      const body = {
        name,
        // Empty on purpose when it is cleared: left out, the server keeps the old one.
        description: (editing.description ?? "").trim(),
        parent_category_id: parent,
        is_active: editing.is_active !== false,
        metadata: {
          ...(editing.metadata ?? {}),
          uses_gender: Boolean(editing.metadata?.uses_gender),
        },
      };
      if (editing.id) {
        await adminRequest(`/admin/product-categories/${editing.id}`, "POST", body);
      } else {
        await adminRequest("/admin/product-categories", "POST", {
          ...body,
          // Handles are unique across the catalog; the suffix avoids clashes between levels.
          handle: `${handleFrom(name)}-${Date.now().toString(36)}`,
          is_internal: false,
        });
      }
      // The saved category is in view, wherever it was put.
      if (parent) setOpen((current) => new Set(current).add(parent));
      setEditing(null);
      await onDone(editing.id ? `«${name}» guardada.` : `«${name}» creada.`);
    } catch (cause) {
      setFormError(message(cause, "No se pudo guardar la categoría."));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(category: Category) {
    setChosen(null);
    if (category.is_active) {
      const inside = childrenOf(category.id).length > 0;
      const accepted = await dialog.confirm({
        tone: "warning",
        icon: "eyeOff",
        title: `¿Ocultar «${category.name}»?`,
        message: `Dejará de verse en la Tienda${inside ? ", con sus subcategorías" : ""}. ${
          category.product_count
            ? `Sus ${productCount(category.product_count)} siguen a la venta y se encuentran buscando.`
            : "Puedes volver a mostrarla cuando quieras."
        }`,
        confirmLabel: "Ocultar",
      });
      if (!accepted) return;
    }
    setWorking(category.id);
    try {
      await adminRequest(`/admin/product-categories/${category.id}`, "POST", {
        is_active: !category.is_active,
      });
      await onDone(
        category.is_active
          ? `«${category.name}» oculta: deja de verse en la Tienda.`
          : `«${category.name}» ya se ve en la Tienda.`,
      );
    } catch (cause) {
      onFail(cause, "No se pudo cambiar el estado.");
    } finally {
      setWorking(null);
    }
  }

  async function move(delta: number) {
    if (!siblings[position + delta]) return;
    setBusy(true);
    try {
      // Ranks are rewritten for the whole level, so the order is always 0, 1, 2…
      const order = [...siblings];
      [order[position], order[position + delta]] = [order[position + delta]!, order[position]!];
      for (const [rank, entry] of order.entries()) {
        if ((entry.rank ?? -1) !== rank)
          await adminRequest(`/admin/product-categories/${entry.id}`, "POST", { rank });
      }
      await onDone("Orden guardado.");
    } catch (cause) {
      onFail(cause, "No se pudo cambiar el orden.");
    } finally {
      setBusy(false);
    }
  }

  function startEmptying(category: Category) {
    setChosen(null);
    setTarget(null);
    setFormError("");
    setEmptying(category);
  }

  async function moveProducts() {
    if (!emptying || busy) return;
    const place = categories.find(({ id }) => id === target);
    if (!place) return setFormError("Elige a qué categoría van.");
    setBusy(true);
    setFormError("");
    try {
      const { moved } = await adminRequest<{ moved: number }>(
        `/admin/agestyles/codifiers/categories/${emptying.id}/move`,
        "POST",
        { to: place.id },
      );
      setEmptying(null);
      await onDone(
        `${moved === 1 ? "1 producto pasa" : `${moved} productos pasan`} de «${emptying.name}» a «${place.name}».`,
      );
    } catch (cause) {
      setFormError(message(cause, "No se pudieron mover los productos. Puedes repetirlo."));
    } finally {
      setBusy(false);
    }
  }

  async function remove(category: Category) {
    setChosen(null);
    const inside = childrenOf(category.id).length;
    if (!inside && category.product_count) {
      const accepted = await dialog.confirm({
        tone: "info",
        title: `«${category.name}» no está vacía`,
        message: `Antes de borrarla, pasa ${category.product_count === 1 ? "su producto" : `sus ${category.product_count} productos`} a otra categoría. Si solo quieres que no se vea, puedes ocultarla.`,
        confirmLabel: "Mover sus productos",
        cancelLabel: "Ahora no",
      });
      if (accepted) startEmptying(category);
      return;
    }
    if (inside) {
      return dialog.notify({
        tone: "info",
        title: `«${category.name}» no está vacía`,
        message: `Antes de borrarla, mueve ${[
          inside ? `sus ${inside === 1 ? "subcategoría" : `${inside} subcategorías`}` : "",
          category.product_count
            ? `${inside ? "" : "sus "}${productCount(category.product_count)}`
            : "",
        ]
          .filter(Boolean)
          .join(" y ")} a otra categoría. Si solo quieres que no se vea, puedes ocultarla.`,
      });
    }
    const accepted = await dialog.confirm({
      tone: "danger",
      title: `¿Borrar «${category.name}»?`,
      message: "No tiene productos ni subcategorías. No se puede deshacer.",
      confirmLabel: "Borrar categoría",
    });
    if (!accepted) return;
    setWorking(category.id);
    try {
      await adminRequest(`/admin/agestyles/codifiers/categories/${category.id}`, "DELETE");
      await onDone(`«${category.name}» borrada.`);
    } catch (cause) {
      onFail(cause, "No se pudo borrar la categoría.");
    } finally {
      setWorking(null);
    }
  }

  const exclude = editing?.id ? descendants(editing.id) : new Set<string>();

  return (
    <>
      <View style={styles.searchBar}>
        <View style={styles.searchField}>
          <SearchField
            value={query}
            onChangeText={setQuery}
            placeholder="Buscar categoría"
            accessibilityLabel="Buscar categoría"
          />
        </View>
        <Button
          title="Nueva"
          icon="plus"
          accessibilityLabel="Nueva categoría"
          onPress={() => edit({ name: "", parent_category_id: null, is_active: true })}
        />
      </View>
      <Section
        title={
          search
            ? `Resultados (${rows.length})`
            : `Categorías principales (${byParent.get(null)?.length ?? 0})`
        }
      >
        {rows.length ? null : (
          <Text style={[styles.muted, styles.pad]}>
            {search ? "Ninguna categoría se llama así." : "Todavía no hay categorías."}
          </Text>
        )}
        {rows.map(({ category, depth }) => {
          const inside = childrenOf(category.id).length;
          const expanded = open.has(category.id);
          return (
            <View
              key={category.id}
              style={[styles.treeRow, { paddingLeft: 4 + Math.min(depth, 4) * 18 }]}
            >
              {inside && !search ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${expanded ? "Plegar" : "Ver"} las subcategorías de ${category.name}`}
                  accessibilityState={{ expanded }}
                  onPress={() => toggleBranch(category.id)}
                  style={styles.tool}
                >
                  <Icon
                    name={expanded ? "chevronDown" : "chevronRight"}
                    size={20}
                    color={theme.action}
                  />
                </Pressable>
              ) : (
                <View style={search ? styles.searchIndent : styles.tool} />
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${category.name}: opciones`}
                accessibilityState={{ busy: working === category.id }}
                disabled={working === category.id}
                onPress={() => setChosen(category.id)}
                style={({ pressed }) => [styles.treeMain, pressed && styles.pressed]}
              >
                <View style={styles.treeCopy}>
                  {search && category.parent_category_id ? (
                    <Text style={styles.muted}>
                      {categoryPath(categories, category.parent_category_id)}
                    </Text>
                  ) : null}
                  <Text style={[styles.rowTitle, !category.is_active && styles.off]}>
                    {category.name}
                  </Text>
                  <Text style={styles.muted}>
                    {[
                      productCount(branchCount(category)),
                      inside ? `${inside} ${inside === 1 ? "subcategoría" : "subcategorías"}` : "",
                      category.metadata?.uses_gender ? "usa género" : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                  {!category.is_active || category.is_internal ? (
                    <View style={styles.inline}>
                      {!category.is_active ? <StatusBadge label="Oculta" tone="neutral" /> : null}
                      {category.is_internal ? <StatusBadge label="Interna" tone="neutral" /> : null}
                    </View>
                  ) : null}
                </View>
                {working === category.id ? (
                  <ActivityIndicator color={theme.action} />
                ) : (
                  <Icon name="more" size={20} color={theme.muted} />
                )}
              </Pressable>
            </View>
          );
        })}
      </Section>

      <BottomSheet visible={!!selected} onClose={() => setChosen(null)} title={selected?.name}>
        {selected ? (
          <View>
            <Text style={[styles.muted, styles.sheetNote]}>
              {[
                selected.parent_category_id
                  ? `En ${categoryPath(categories, selected.parent_category_id)}`
                  : "Categoría principal",
                childrenOf(selected.id).length
                  ? `${productCount(branchCount(selected))}, ${selected.product_count} sin subcategoría`
                  : productCount(selected.product_count),
                selected.is_active ? "se ve en la Tienda" : "oculta",
              ].join(" · ")}
            </Text>
            <Action icon="edit" label="Editar" onPress={() => edit(selected)} />
            <Action
              icon="plus"
              label="Añadir una subcategoría"
              onPress={() => edit({ name: "", parent_category_id: selected.id, is_active: true })}
            />
            {siblings.length > 1 ? (
              <View style={styles.order}>
                <Text style={[styles.actionText, styles.orderText]}>
                  Posición {position + 1} de {siblings.length}
                </Text>
                <Tool
                  icon="chevronUp"
                  label="Subir"
                  disabled={busy || position === 0}
                  onPress={() => void move(-1)}
                />
                <Tool
                  icon="chevronDown"
                  label="Bajar"
                  disabled={busy || position === siblings.length - 1}
                  onPress={() => void move(1)}
                />
              </View>
            ) : null}
            <Action
              icon={selected.is_active ? "eyeOff" : "eye"}
              label={selected.is_active ? "Ocultar en la Tienda" : "Mostrar en la Tienda"}
              onPress={() => void toggle(selected)}
            />
            {selected.product_count ? (
              <Action
                icon="package"
                label={`Mover ${selected.product_count === 1 ? "su producto" : `sus ${selected.product_count} productos`} a…`}
                onPress={() => startEmptying(selected)}
              />
            ) : null}
            <Action icon="trash" label="Borrar" danger onPress={() => void remove(selected)} />
          </View>
        ) : null}
      </BottomSheet>

      <BottomSheet
        visible={!!emptying}
        onClose={() => {
          if (!busy) setEmptying(null);
        }}
        title={emptying ? `Mover los productos de «${emptying.name}»` : undefined}
        footer={
          <Button
            title="Mover productos"
            loading={busy}
            disabled={!target}
            style={styles.grow}
            onPress={() => void moveProducts()}
          />
        }
      >
        {emptying ? (
          <>
            {formError ? (
              <Text accessibilityRole="alert" style={styles.danger}>
                {formError}
              </Text>
            ) : null}
            <Text style={styles.muted}>
              {productCount(emptying.product_count)} de todas las tiendas, también los ocultos.
              Conservan las características que la nueva categoría también pide.
              {childrenOf(emptying.id).length ? " Los de sus subcategorías no cambian." : ""}
            </Text>
            <CategoryPicker
              label="Pasan a"
              categories={choices.filter(({ id }) => id !== emptying.id)}
              value={target}
              onChange={setTarget}
            />
          </>
        ) : null}
      </BottomSheet>

      <BottomSheet
        visible={!!editing}
        onClose={() => void leaveForm()}
        title={editing?.id ? "Editar categoría" : "Nueva categoría"}
        footer={
          <Button
            title={editing?.id ? "Guardar cambios" : "Crear categoría"}
            loading={busy}
            style={styles.grow}
            onPress={() => void save()}
          />
        }
      >
        {editing ? (
          <>
            {formError ? (
              <Text accessibilityRole="alert" style={styles.danger}>
                {formError}
              </Text>
            ) : null}
            <Field
              label="Nombre"
              value={editing.name ?? ""}
              onChange={(name) => setEditing({ ...editing, name })}
            />
            <CategoryPicker
              label="Dentro de"
              categories={choices.filter((c) => !exclude.has(c.id))}
              value={editing.parent_category_id ?? null}
              onChange={(parent) => setEditing({ ...editing, parent_category_id: parent })}
              rootLabel="Categoría principal"
            />
            <Field
              label="Descripción (opcional)"
              value={editing.description ?? ""}
              onChange={(description) => setEditing({ ...editing, description })}
            />
            <View style={styles.switchRow}>
              <View style={styles.treeCopy}>
                <Text style={styles.rowTitle}>Usa género</Text>
                <Text style={styles.muted}>
                  Al publicar aquí se elige hombre, mujer o unisex, y la Tienda deja filtrar por él.
                </Text>
              </View>
              <AppSwitch
                value={Boolean(editing.metadata?.uses_gender)}
                onValueChange={(uses_gender: boolean) =>
                  setEditing({ ...editing, metadata: { ...(editing.metadata ?? {}), uses_gender } })
                }
                accessibilityLabel="Usa género"
              />
            </View>
          </>
        ) : null}
      </BottomSheet>
    </>
  );
}

/** Names typed separated by commas, without blanks or repeated ones. */

// Tallas ----------------------------------------------------------------------

function SizesTab({ attributes, onDone, onFail }: TabProps & { attributes: Attribute[] }) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { adminRequest } = useAdmin();
  const [busy, setBusy] = useState("");
  const [newType, setNewType] = useState({ name: "", values: emptyChoices() });
  const [adding, setAdding] = useState<Record<string, Choices>>({});
  const [managing, setManaging] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState("");
  const dialog = useDialog();
  const discard = useDiscard();
  const renamed = useRef(false);
  const current = attributes.find((attribute) => attribute.id === managing) ?? null;
  /** The type whose options are open, and the size being edited inside the list of its type. */
  const [optionsOf, setOptionsOf] = useState<string | null>(null);
  const [sizeId, setSizeId] = useState<string | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const type = attributes.find((attribute) => attribute.id === optionsOf) ?? null;
  const size = current?.values?.find((value) => value.id === sizeId) ?? null;
  const sizeUse = size && usage ? (usage.values[size.id] ?? 0) : null;
  const missing = SIZE_PRESETS.filter(
    (preset) =>
      !attributes.some(
        (attribute) =>
          attribute.metadata?.size_type === preset.type ||
          handleFrom(attribute.name) === handleFrom(preset.name),
      ),
  );

  /** From a size back to its list, or out of the window. */
  const leaveSizes = () => {
    if (size) return discard(renamed.current, () => setSizeId(null));
    const typed = adding[managing ?? ""] ?? emptyChoices();
    return discard(chosen(typed).length > 0, () => {
      setAdding({ ...adding, [managing ?? ""]: emptyChoices() });
      setManaging(null);
    });
  };

  const suggestions = distinct([
    ...attributes.flatMap((a) =>
      sortedValues(a)
        .filter((v) => v.is_active !== false)
        .map((v) => v.name),
    ),
    ...SIZE_PRESETS.flatMap((p) => p.values),
  ]);
  async function create(name: string, sizeType: string, values: string[]) {
    await adminRequest("/admin/product-attributes", "POST", {
      name,
      // Handles are unique, and a type keeps its own after being renamed.
      handle: `talla-${handleFrom(sizeType)}-${Date.now().toString(36)}`,
      // Mercur only treats multi-select attributes as variant axes (one variant per size).
      type: "multi_select",
      is_variant_axis: true,
      is_filterable: true,
      metadata: { [CODIFIER_KEY]: "size", size_type: sizeType },
      values: values.map((value, rank) => ({ name: value, rank })),
    });
  }

  async function createPresets() {
    setBusy("presets");
    try {
      for (const preset of missing) await create(preset.name, preset.type, preset.values);
      await onDone(`Creados ${missing.length} tipos de talla con sus tallas.`);
    } catch (cause) {
      onFail(cause, "No se pudieron crear los tipos de talla.");
    } finally {
      setBusy("");
    }
  }

  async function createType() {
    const name = newType.name.trim();
    const values = chosen(newType.values);
    if (attributes.some((a) => handleFrom(a.name) === handleFrom(name)))
      return setFormError("Ese tipo de talla ya existe.");
    if (name.length < 2 || !values.length)
      return setFormError("Escribe el nombre del tipo y al menos una talla.");
    setBusy("new");
    setFormError("");
    try {
      const preset = missing.find((p) => handleFrom(p.name) === handleFrom(name));
      await create(name, preset?.type ?? handleFrom(name), values);
      setNewType({ name: "", values: emptyChoices() });
      setCreating(false);
      await onDone(`«${name}» creado.`);
    } catch (cause) {
      setFormError(message(cause, "No se pudo crear el tipo de talla."));
    } finally {
      setBusy("");
    }
  }

  async function addValue(attribute: Attribute) {
    const existing = sortedValues(attribute);
    const names = chosen(
      adding[attribute.id] ?? emptyChoices(),
      existing.map((v) => v.name),
    );
    if (!names.length)
      return void dialog.notify({
        title: "No hay tallas nuevas",
        message: `Las que has escrito ya están en ${attribute.name}.`,
      });
    setBusy(attribute.id);
    try {
      await adminRequest(`/admin/product-attributes/${attribute.id}/values`, "POST", {
        values: [
          ...existing.map((value) => ({ id: value.id })),
          ...names.map((name, i) => ({ name, rank: existing.length + i })),
        ],
      });
      setAdding({ ...adding, [attribute.id]: emptyChoices() });
      await onDone("Tallas añadidas.");
    } catch (cause) {
      onFail(cause, "No se pudieron añadir las tallas.");
    } finally {
      setBusy("");
    }
  }

  /** Counted only when something is going to be edited, not to see the list. */
  async function loadUsage(attribute: Attribute) {
    setUsage(null);
    try {
      setUsage(await adminRequest<Usage>(codifierPath(attribute)));
    } catch (cause) {
      setSizeId(null);
      setOptionsOf(null);
      onFail(cause, "No se pudo comprobar qué productos la usan.");
    }
  }

  async function change(run: () => Promise<unknown>, notice: string, failure: string) {
    setBusy("change");
    try {
      await run();
      setSizeId(null);
      setOptionsOf(null);
      await onDone(notice);
    } catch (cause) {
      onFail(cause, failure);
    } finally {
      setBusy("");
    }
  }

  /** One place up or down; the server writes the whole order at once. */
  async function reorder(items: { id: string }[], id: string, delta: 1 | -1, list?: string) {
    const ids = movedIds(items, id, delta);
    if (!ids || busy) return;
    setBusy("order");
    try {
      await adminRequest("/admin/agestyles/codifiers/order", "POST", { list, ids });
      await onDone("Orden guardado.");
    } catch (cause) {
      onFail(cause, "No se pudo cambiar el orden.");
    } finally {
      setBusy("");
    }
  }

  async function toggleType(attribute: Attribute, confirmed = false) {
    const active = attribute.is_active !== false;
    if (
      active &&
      !confirmed &&
      !(await dialog.confirm({
        tone: "warning",
        icon: "eyeOff",
        title: `¿Dejar de ofrecer «${attribute.name}»?`,
        message:
          "Las tiendas no podrán elegirlo en productos nuevos. Los que ya lo usan lo conservan, sin poder añadir más tallas.",
        confirmLabel: "Dejar de ofrecerlo",
      }))
    )
      return;
    await change(
      () =>
        adminRequest(`/admin/product-attributes/${attribute.id}`, "POST", { is_active: !active }),
      active
        ? `«${attribute.name}» deja de ofrecerse.`
        : `«${attribute.name}» se vuelve a ofrecer.`,
      "No se pudo cambiar el tipo de talla.",
    );
  }

  async function removeType(attribute: Attribute) {
    if (!usage) return;
    const answer = await askRemoval(dialog, {
      name: attribute.name,
      count: usage.products,
      article: "lo",
      active: attribute.is_active !== false,
      message: "No lo usa ningún producto. Se eliminará con todas sus tallas.",
    });
    if (answer === "deactivate") await toggleType(attribute, true);
    if (answer === "delete")
      await change(
        () => adminRequest(codifierPath(attribute), "DELETE"),
        `«${attribute.name}» eliminado.`,
        "No se pudo eliminar el tipo de talla.",
      );
  }

  async function removeSize(attribute: Attribute, value: AttributeValue) {
    const answer = await askRemoval(dialog, {
      name: value.name,
      count: 0,
      article: "la",
      active: value.is_active !== false,
    });
    if (answer === "delete")
      await change(
        () => adminRequest(codifierPath(attribute, value), "DELETE"),
        `Talla ${value.name} eliminada.`,
        "No se pudo eliminar la talla.",
      );
  }

  async function toggleValue(attribute: Attribute, value: AttributeValue) {
    if (value.is_active !== false) {
      const accepted = await dialog.confirm({
        tone: "warning",
        icon: "eyeOff",
        title: `¿Dejar de ofrecer la talla ${value.name}?`,
        message:
          "Las tiendas no podrán elegirla en productos nuevos. Los que ya la usan la conservan.",
        confirmLabel: "Dejar de ofrecerla",
      });
      if (!accepted) return;
    }
    try {
      await adminRequest(`/admin/product-attributes/${attribute.id}/values/${value.id}`, "POST", {
        is_active: value.is_active === false,
      });
      await onDone(
        value.is_active === false
          ? `La talla ${value.name} se vuelve a ofrecer.`
          : `La talla ${value.name} deja de ofrecerse.`,
      );
    } catch (cause) {
      onFail(cause, "No se pudo cambiar la talla.");
    }
  }

  return (
    <>
      <Text style={[styles.muted, styles.space]}>
        Las tiendas eligen las tallas de estas listas al dar de alta un producto. Cada talla elegida
        es una variante.
      </Text>
      <View style={styles.actionsBar}>
        <Button
          title="Nuevo tipo de talla"
          icon="plus"
          onPress={() => {
            setFormError("");
            setCreating(true);
          }}
        />
        {missing.length ? (
          <Button
            title={`Añadir ${missing.length} ${missing.length === 1 ? "tipo habitual" : "tipos habituales"}`}
            accessibilityLabel={`Añadir los tipos habituales: ${missing.map((m) => m.name).join(", ")}`}
            variant="secondary"
            loading={busy === "presets"}
            onPress={() => void createPresets()}
          />
        ) : null}
      </View>
      <Section title={`Tipos de talla (${attributes.length})`}>
        {attributes.length ? null : (
          <Text style={[styles.muted, styles.pad]}>Todavía no hay tipos de talla.</Text>
        )}
        {attributes.map((attribute) => {
          const values = sortedValues(attribute);
          const active = values.filter((value) => value.is_active !== false);
          return (
            <View key={attribute.id} style={styles.treeRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${attribute.name}: ver sus tallas`}
                onPress={() => {
                  setSizeId(null);
                  setManaging(attribute.id);
                }}
                style={({ pressed }) => [
                  styles.treeMain,
                  styles.rowStart,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.treeCopy}>
                  <Text style={[styles.rowTitle, attribute.is_active === false && styles.off]}>
                    {attribute.name}
                  </Text>
                  <Text style={styles.muted}>
                    {`${active.map((value) => value.name).join(" · ") || "Sin tallas"}${
                      active.length < values.length
                        ? ` · ${values.length - active.length} sin ofrecer`
                        : ""
                    }`}
                  </Text>
                  {attribute.is_active === false ? (
                    <View style={styles.inline}>
                      <StatusBadge label="Sin ofrecer" tone="neutral" />
                    </View>
                  ) : null}
                </View>
              </Pressable>
              <Tool
                icon="more"
                label={`${attribute.name}: cambiar el nombre, el orden o eliminar`}
                onPress={() => {
                  setOptionsOf(attribute.id);
                  void loadUsage(attribute);
                }}
              />
            </View>
          );
        })}
      </Section>

      <BottomSheet
        visible={!!type}
        onClose={() => void discard(renamed.current, () => setOptionsOf(null))}
        title={type?.name}
      >
        {type ? (
          <>
            <Text style={styles.muted}>
              {usage ? `${usedText(usage.products, "lo")}.` : "Comprobando qué productos lo usan…"}
              {usage?.products ? " Si cambias el nombre, también cambia en ellos." : ""}
            </Text>
            <RenameField
              key={type.id}
              name={type.name}
              busy={busy === "change"}
              written={renamed}
              onSave={(name) =>
                void change(
                  () => adminRequest(codifierPath(type), "POST", { name }),
                  `Ahora se llama «${name}».`,
                  "No se pudo cambiar el nombre.",
                )
              }
            />
            <View>
              <Position
                index={attributes.findIndex(({ id }) => id === type.id)}
                total={attributes.length}
                busy={!!busy}
                onMove={(delta) => void reorder(attributes, type.id, delta)}
              />
              <Action
                icon={type.is_active === false ? "eye" : "eyeOff"}
                label={type.is_active === false ? "Volver a ofrecerlo" : "Dejar de ofrecerlo"}
                onPress={() => void toggleType(type)}
              />
              {usage ? (
                <Action
                  icon="trash"
                  label="Eliminar tipo de talla"
                  danger
                  onPress={() => void removeType(type)}
                />
              ) : null}
            </View>
          </>
        ) : null}
      </BottomSheet>

      <BottomSheet
        visible={!!current}
        onClose={() => void leaveSizes()}
        title={size ? `${current?.name}: ${size.name}` : current?.name}
      >
        {current && size ? (
          <>
            <Text style={styles.muted}>
              {sizeUse === null
                ? "Comprobando qué productos la usan…"
                : sizeUse
                  ? `${usedText(sizeUse, "la")}. Su nombre está en variantes que ya se venden, así que no se puede cambiar ni eliminar. Puedes añadir otra talla y dejar de ofrecer esta.`
                  : `${usedText(0, "la")}.`}
            </Text>
            {sizeUse === 0 ? (
              <RenameField
                key={size.id}
                name={size.name}
                busy={busy === "change"}
                written={renamed}
                onSave={(name) =>
                  void change(
                    () => adminRequest(codifierPath(current, size), "POST", { name }),
                    `La talla ${size.name} ahora es ${name}.`,
                    "No se pudo cambiar el nombre.",
                  )
                }
              />
            ) : null}
            <View>
              <Position
                index={sortedValues(current).findIndex(({ id }) => id === size.id)}
                total={sortedValues(current).length}
                busy={!!busy}
                onMove={(delta) => void reorder(sortedValues(current), size.id, delta, current.id)}
              />
              <Action
                icon={size.is_active === false ? "eye" : "eyeOff"}
                label={size.is_active === false ? "Volver a ofrecerla" : "Dejar de ofrecerla"}
                onPress={() => void toggleValue(current, size)}
              />
              {sizeUse === 0 ? (
                <Action
                  icon="trash"
                  label="Eliminar talla"
                  danger
                  onPress={() => void removeSize(current, size)}
                />
              ) : null}
              <Action
                icon="arrowLeft"
                label="Volver a las tallas"
                onPress={() => void leaveSizes()}
              />
            </View>
          </>
        ) : current ? (
          <>
            <View style={styles.sheetList}>
              {sortedValues(current).map((value) => (
                <View key={value.id} style={styles.switchRow}>
                  <Text
                    style={[
                      styles.rowTitle,
                      styles.treeCopy,
                      value.is_active === false && styles.off,
                    ]}
                  >
                    {value.name}
                  </Text>
                  <Tool
                    icon="more"
                    label={`Talla ${value.name}: cambiar el nombre, el orden o eliminar`}
                    onPress={() => {
                      setSizeId(value.id);
                      void loadUsage(current);
                    }}
                  />
                  <AppSwitch
                    value={value.is_active !== false}
                    onValueChange={() => void toggleValue(current, value)}
                    accessibilityLabel={`Ofrecer la talla ${value.name}`}
                  />
                </View>
              ))}
            </View>
            <ChoiceEditor
              label="Añadir tallas"
              value={adding[current.id] ?? emptyChoices()}
              suggestions={compatibleSizes(
                suggestions,
                sortedValues(current).map((v) => v.name),
              )}
              excluded={sortedValues(current).map((v) => v.name)}
              onChange={(value) => setAdding({ ...adding, [current.id]: value })}
            />
            <Button
              title="Guardar tallas"
              variant="secondary"
              disabled={
                !chosen(
                  adding[current.id] ?? emptyChoices(),
                  sortedValues(current).map((v) => v.name),
                ).length
              }
              loading={busy === current.id}
              onPress={() => void addValue(current)}
            />
          </>
        ) : null}
      </BottomSheet>

      <BottomSheet
        visible={creating}
        onClose={() =>
          void discard(!!newType.name.trim() || chosen(newType.values).length > 0, () => {
            setNewType({ name: "", values: emptyChoices() });
            setCreating(false);
          })
        }
        title="Nuevo tipo de talla"
        footer={
          <Button
            title="Crear tipo de talla"
            loading={busy === "new"}
            style={styles.grow}
            onPress={() => void createType()}
          />
        }
      >
        {formError ? (
          <Text accessibilityRole="alert" style={styles.danger}>
            {formError}
          </Text>
        ) : null}
        <Field
          label="Nombre"
          value={newType.name}
          placeholder="Por ejemplo: Talla de anillo"
          onChange={(name) => setNewType({ ...newType, name })}
        />
        <Suggestions
          label="Usar tipo"
          items={chosen(newType.values).length ? [] : missing.map((p) => p.name)}
          select={(name) => {
            const preset = missing.find((p) => p.name === name)!;
            setNewType({
              name,
              values: {
                values: [...preset.values],
                pending: "",
              },
            });
          }}
        />
        <ChoiceEditor
          label="Tallas en orden"
          value={newType.values}
          suggestions={suggestions}
          onChange={(values) => setNewType({ ...newType, values })}
        />
      </BottomSheet>
    </>
  );
}

// Marcas ----------------------------------------------------------------------

function BrandsTab({ attribute, onDone, onFail }: TabProps & { attribute: Attribute | null }) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { adminRequest, adminUpload } = useAdmin();
  const [busy, setBusy] = useState("");
  const [name, setName] = useState("");
  const [logo, setLogo] = useState<string | null>(null);
  const [editing, setEditing] = useState<AttributeValue | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [formError, setFormError] = useState("");
  const [query, setQuery] = useState("");
  const dialog = useDialog();
  const discard = useDiscard();
  const logoOf = (value: AttributeValue | null) =>
    typeof value?.metadata?.logo_url === "string" ? value.metadata.logo_url : null;

  function openForm(value: AttributeValue | null) {
    setEditing(value);
    setName(value?.name ?? "");
    setLogo(logoOf(value));
    setFormError("");
    setFormOpen(true);
  }

  async function enable() {
    setBusy("enable");
    try {
      await adminRequest("/admin/product-attributes", "POST", {
        name: "Marca",
        handle: "marca",
        type: "single_select",
        is_variant_axis: false,
        is_filterable: true,
        metadata: { [CODIFIER_KEY]: "brand" },
        values: [],
      });
      await onDone("Marcas activadas. Ya puedes añadirlas.");
    } catch (cause) {
      onFail(cause, "No se pudieron activar las marcas.");
    } finally {
      setBusy("");
    }
  }

  async function pickLogo() {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      quality: 1,
    });
    if (picked.canceled || !picked.assets[0]) return;
    setBusy("logo");
    try {
      const asset = picked.assets[0];
      const longest = Math.max(asset.width, asset.height);
      const resize =
        longest > 600 ? (asset.width >= asset.height ? { width: 600 } : { height: 600 }) : null;
      const photo = await manipulateAsync(asset.uri, resize ? [{ resize }] : [], {
        compress: 0.9,
        format: SaveFormat.PNG,
      });
      const form = new FormData();
      const file = `marca-${Date.now()}.png`;
      if (Platform.OS === "web") form.append("files", await (await fetch(photo.uri)).blob(), file);
      else
        form.append("files", { uri: photo.uri, name: file, type: "image/png" } as unknown as Blob);
      const { files } = await adminUpload(form);
      setLogo(files[0]?.url ?? null);
    } catch (cause) {
      setFormError(message(cause, "No se pudo subir el logo."));
    } finally {
      setBusy("");
    }
  }

  async function save() {
    if (!attribute) return;
    const clean = name.trim();
    if (clean.length < 2) return setFormError("Escribe el nombre de la marca.");
    const existing = sortedValues(attribute);
    if (
      existing.some(
        (value) => value.id !== editing?.id && value.name.toLowerCase() === clean.toLowerCase(),
      )
    )
      return setFormError("Esa marca ya existe.");
    setBusy("save");
    setFormError("");
    try {
      if (editing) {
        await adminRequest(
          `/admin/product-attributes/${attribute.id}/values/${editing.id}`,
          "POST",
          {
            name: clean,
            metadata: { ...(editing.metadata ?? {}), logo_url: logo },
          },
        );
      } else {
        await adminRequest(`/admin/product-attributes/${attribute.id}/values`, "POST", {
          values: [
            ...existing.map((value) => ({ id: value.id })),
            { name: clean, rank: existing.length, metadata: { logo_url: logo } },
          ],
        });
      }
      setFormOpen(false);
      await onDone(editing ? `«${clean}» guardada.` : `«${clean}» añadida.`);
    } catch (cause) {
      setFormError(message(cause, "No se pudo guardar la marca."));
    } finally {
      setBusy("");
    }
  }

  const missingBrands = ALL_PRESET_BRANDS.filter(
    (brand) =>
      !(attribute?.values ?? []).some((value) => value.name.toLowerCase() === brand.toLowerCase()),
  );

  async function addPresets() {
    if (!attribute || !missingBrands.length) return;
    setBusy("presets");
    try {
      const existing = sortedValues(attribute);
      await adminRequest(`/admin/product-attributes/${attribute.id}/values`, "POST", {
        values: [
          ...existing.map((value) => ({ id: value.id })),
          ...missingBrands.map((brand, index) => ({
            name: brand,
            rank: existing.length + index,
            metadata: { logo_url: null },
          })),
        ],
      });
      await onDone(`Añadidas ${missingBrands.length} marcas.`);
    } catch (cause) {
      onFail(cause, "No se pudieron añadir las marcas.");
    } finally {
      setBusy("");
    }
  }

  async function remove(value: AttributeValue) {
    if (!attribute) return;
    setBusy("remove");
    try {
      const usage = await adminRequest<Usage>(codifierPath(attribute));
      const answer = await askRemoval(dialog, {
        name: value.name,
        count: usage.values[value.id] ?? 0,
        article: "la",
        active: value.is_active !== false,
      });
      if (answer === "deactivate") await toggle(value, true);
      if (answer === "delete") {
        await adminRequest(codifierPath(attribute, value), "DELETE");
        setFormOpen(false);
        await onDone(`«${value.name}» eliminada.`);
      }
    } catch (cause) {
      onFail(cause, "No se pudo eliminar la marca.");
    } finally {
      setBusy("");
    }
  }

  async function toggle(value: AttributeValue, confirmed = false) {
    if (!attribute) return;
    setFormOpen(false);
    if (value.is_active !== false && !confirmed) {
      const accepted = await dialog.confirm({
        tone: "warning",
        icon: "eyeOff",
        title: `¿Dejar de ofrecer «${value.name}»?`,
        message:
          "Las tiendas no podrán elegirla en productos nuevos. Los que ya la usan la conservan.",
        confirmLabel: "Dejar de ofrecerla",
      });
      if (!accepted) return;
    }
    try {
      await adminRequest(`/admin/product-attributes/${attribute.id}/values/${value.id}`, "POST", {
        is_active: value.is_active === false,
      });
      await onDone(
        value.is_active === false
          ? `«${value.name}» se vuelve a ofrecer.`
          : `«${value.name}» deja de ofrecerse.`,
      );
    } catch (cause) {
      onFail(cause, "No se pudo cambiar la marca.");
    }
  }

  if (!attribute) {
    return (
      <Section title="Marcas">
        <View style={styles.form}>
          <Text style={styles.muted}>
            Las marcas aún no están activadas. Al activarlas, las tiendas podrán elegir la marca de
            cada producto y los compradores filtrar por marca.
          </Text>
          <Button
            title="Activar marcas"
            loading={busy === "enable"}
            onPress={() => void enable()}
          />
        </View>
      </Section>
    );
  }

  // By name, as the stores choose them: a new one is found where it is looked for (AG-254).
  const all = [...(attribute.values ?? [])].sort((a, b) => a.name.localeCompare(b.name, "es"));
  const search = plain(query.trim());
  const shown = all.filter((value) => !search || plain(value.name).includes(search));

  return (
    <>
      <View style={styles.searchBar}>
        <View style={styles.searchField}>
          <SearchField
            value={query}
            onChangeText={setQuery}
            placeholder="Buscar marca"
            accessibilityLabel="Buscar marca"
          />
        </View>
        <Button
          title="Nueva"
          icon="plus"
          accessibilityLabel="Nueva marca"
          onPress={() => openForm(null)}
        />
      </View>
      {missingBrands.length ? (
        <Section title="Marcas más usadas">
          <View style={styles.form}>
            <Text style={styles.muted}>
              {`Hay ${missingBrands.length} marcas frecuentes sin añadir: ropa, calzado, electrónica, electrodomésticos, ferretería, belleza, alimentos y más.`}
            </Text>
            <Button
              title={`Añadir ${missingBrands.length} marcas`}
              variant="secondary"
              loading={busy === "presets"}
              onPress={() => void addPresets()}
            />
          </View>
        </Section>
      ) : null}
      <Section title={search ? `Resultados (${shown.length})` : `Marcas (${all.length})`}>
        {shown.length ? null : (
          <Text style={[styles.muted, styles.pad]}>
            {search ? "Ninguna marca se llama así." : "Todavía no hay marcas."}
          </Text>
        )}
        {shown.map((value) => {
          const url = logoOf(value);
          return (
            <Pressable
              key={value.id}
              accessibilityRole="button"
              accessibilityLabel={`${value.name}: editar`}
              onPress={() => openForm(value)}
              style={({ pressed }) => [styles.brand, pressed && styles.pressed]}
            >
              <View style={styles.logo}>
                {url ? (
                  <Image
                    source={{ uri: mediaVariant(url, 400) }}
                    style={StyleSheet.absoluteFill}
                    resizeMode="contain"
                  />
                ) : (
                  <Icon name="tag" size={18} color={theme.muted} />
                )}
              </View>
              <Text
                style={[styles.rowTitle, styles.treeCopy, value.is_active === false && styles.off]}
              >
                {value.name}
              </Text>
              {value.is_active === false ? (
                <StatusBadge label="Sin ofrecer" tone="neutral" />
              ) : null}
              <Icon name="chevronRight" size={20} color={theme.muted} />
            </Pressable>
          );
        })}
      </Section>

      <BottomSheet
        visible={formOpen}
        onClose={() =>
          void discard(name.trim() !== (editing?.name ?? "") || logo !== logoOf(editing), () =>
            setFormOpen(false),
          )
        }
        title={editing ? "Editar marca" : "Nueva marca"}
        footer={
          <Button
            title={editing ? "Guardar cambios" : "Añadir marca"}
            loading={busy === "save"}
            style={styles.grow}
            onPress={() => void save()}
          />
        }
      >
        {formError ? (
          <Text accessibilityRole="alert" style={styles.danger}>
            {formError}
          </Text>
        ) : null}
        <Field label="Nombre" value={name} onChange={setName} />
        {!editing ? (
          <Suggestions
            label="Elegir marca"
            items={distinct(
              ALL_PRESET_BRANDS,
              all.map((v) => v.name),
            )
              .filter((brand) => plain(brand).includes(plain(name.trim())) && brand !== name)
              .slice(0, 8)}
            select={setName}
          />
        ) : null}
        <View style={styles.inline}>
          <View style={styles.logo}>
            {logo ? (
              <Image
                source={{ uri: mediaVariant(logo, 400) }}
                style={StyleSheet.absoluteFill}
                resizeMode="contain"
              />
            ) : (
              <Icon name="tag" size={20} color={theme.muted} />
            )}
          </View>
          <Button
            title={logo ? "Cambiar logo" : "Subir logo (opcional)"}
            variant="secondary"
            loading={busy === "logo"}
            onPress={() => void pickLogo()}
          />
        </View>
        {editing ? (
          <View>
            <Action
              icon={editing.is_active === false ? "eye" : "eyeOff"}
              label={editing.is_active === false ? "Volver a ofrecerla" : "Dejar de ofrecerla"}
              onPress={() => void toggle(editing)}
            />
            <Action
              icon="trash"
              label="Eliminar marca"
              danger
              onPress={() => void (busy ? undefined : remove(editing))}
            />
          </View>
        ) : null}
      </BottomSheet>
    </>
  );
}

// Shared pieces ---------------------------------------------------------------

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={theme.muted}
        accessibilityLabel={label}
        style={styles.input}
      />
    </View>
  );
}

function Tool({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: "chevronUp" | "chevronDown" | "more";
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.tool, disabled && styles.disabled]}
    >
      <Icon name={icon} size={20} color={theme.text} />
    </Pressable>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    toolbar: { marginBottom: 12 },
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    actionsBar: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    space: { marginBottom: 12 },
    form: { padding: 14, gap: 10 },
    field: { gap: 6 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    input: theme.field,
    inline: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
    searchBar: { flexDirection: "row", alignItems: "center", gap: 10 },
    searchField: { flex: 1, minWidth: 0 },
    grow: { flex: 1 },
    treeRow: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: 60,
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    treeMain: {
      flex: 1,
      minHeight: 60,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 10,
      paddingRight: 14,
    },
    treeCopy: { flex: 1, minWidth: 0, gap: 3 },
    searchIndent: { width: 10 },
    pressed: { backgroundColor: theme.quietSurface },
    off: { color: theme.muted },
    sheetNote: { marginBottom: 8 },
    rowStart: { paddingLeft: 14 },
    sheetList: { borderTopColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth },
    actionText: { flex: 1, color: theme.text, fontSize: 16, fontWeight: "500" },
    order: { minHeight: 52, flexDirection: "row", alignItems: "center" },
    orderText: { paddingLeft: 38 },
    switchRow: {
      minHeight: 52,
      flexDirection: "row",
      alignItems: "center",
      gap: 14,
      paddingVertical: 6,
    },
    brand: {
      minHeight: 64,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    tool: { width: 44, height: 48, alignItems: "center", justifyContent: "center" },
    disabled: { opacity: 0.3 },
    rowTitle: { color: theme.text, fontSize: 15, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    danger: { color: theme.error, fontSize: 14, fontWeight: "600" },
    pad: { padding: 14 },
    logo: {
      width: 44,
      height: 44,
      borderRadius: 10,
      overflow: "hidden",
      backgroundColor: theme.quietSurface,
      alignItems: "center",
      justifyContent: "center",
    },
  });
