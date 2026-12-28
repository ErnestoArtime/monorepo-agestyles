import { type Brand, BrandPicker, useBrands } from "./brand-picker";
import {
  activeValues,
  ATTRIBUTE_FIELDS,
  isGlobal,
  isSizeAttribute,
  type Attribute,
} from "../lib/codifiers";
import { explainError } from "@agestyles/api-client/error-cause";
import { Icon, type IconName } from "@agestyles/icons";
import {
  BottomSheet,
  Button,
  ConfirmDialog,
  PillGroup,
  Reveal,
  StatusBadge,
  type BadgeTone,
} from "@agestyles/ui-native";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import type { OfferPrice } from "../lib/offer-skus";
import {
  hasEdits,
  isDefaultVariant,
  priceText,
  productEditBody,
  saleProblem,
  saleRows,
  type NewVariant,
  type SaleDraft,
  type SellerProduct,
  type SellerVariant,
  type VariantDraft,
  type VariantSale,
} from "../lib/product-edit";
import { money } from "../lib/admin";
import type { ProductMediaUpdate } from "../lib/product-media";
import { productStatusLabel } from "../lib/status-labels";
import {
  canAddDefaultVariant,
  deriveVariantAxes,
  remainingValues,
  sizeChoices,
  withListedValues,
  hasVariantCombination,
  type VariantAxis,
} from "../lib/variant-options";
import { ProductDiscounts } from "./product-discounts";
import { ProductPhotoEditor } from "./product-photo-editor";
import { ProductShare } from "./product-share";
import { ProductSpecifications } from "./product-specifications";

export const STATUS_TONE: Record<string, BadgeTone> = {
  published: "success",
  proposed: "warning",
  draft: "neutral",
  rejected: "error",
};

type Props = {
  item: SellerProduct;
  price?: OfferPrice;
  canEdit: boolean;
  canManage: boolean;
  photoLimit?: number | null;
  /** Opens straight in edit mode (links from other screens). */
  startEditing?: boolean;
  onClose: () => void;
  /** The product changed at once (drafts): the list has to be read again. */
  onApplied: () => void;
};

/**
 * One product sheet with two modes (AG-177). Reading and editing show the same blocks in the
 * same order: photos, information, variants, characteristics. Reading never writes; editing
 * turns each block into fields and everything leaves with a single «Guardar cambios».
 */
export function ProductSheet({
  item,
  price,
  canEdit,
  canManage,
  photoLimit,
  startEditing = false,
  onClose,
  onApplied,
}: Props) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const [editing, setEditing] = useState(startEditing && canEdit);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useNotice();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const submitting = useRef(false);

  const [title, setTitle] = useState(item.title ?? "");
  const [description, setDescription] = useState(item.description ?? "");
  const [media, setMedia] = useState<ProductMediaUpdate>({});
  const [mediaBusy, setMediaBusy] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, VariantDraft>>({});
  const [removed, setRemoved] = useState<string[]>([]);
  const [added, setAdded] = useState<NewVariant[]>([]);
  const [specifications, setSpecifications] = useState<Record<string, string> | undefined>();
  const [adding, setAdding] = useState(false);
  const [sale, setSale] = useState<VariantSale[] | null>(null);
  const [directEdit, setDirectEdit] = useState(false);
  const [canSell, setCanSell] = useState(false);
  const [saleDrafts, setSaleDrafts] = useState<Record<string, SaleDraft>>({});
  const [publishing, setPublishing] = useState(false);
  const [revision, setRevision] = useState(0);

  const variants = item.variants ?? [];
  const published = item.status === "published";
  const brands = useBrands(editing && directEdit);
  const [currentBrand, setCurrentBrand] = useState<Brand | null>(null);
  const [brand, setBrand] = useState<Brand | null | undefined>();
  const changedBrand = brand !== undefined && brand?.id !== currentBrand?.id;
  const edit = {
    title,
    description,
    media,
    drafts,
    removed,
    added,
    specifications,
    sale: saleDrafts,
  };
  const known = sale ?? undefined;
  const dirty = changedBrand || hasEdits(item, edit, known) || adding;
  const priced = (sale ?? []).filter((row) => row.price != null).length;

  useEffect(() => {
    let current = true;
    // One request per product waits for AgeStyles at a time: say so before anything is typed.
    request<{
      brand?: Brand | null;
      direct_edit?: boolean;
      pending?: boolean;
      sale?: VariantSale[] | null;
      can_sell?: boolean;
    }>(`/vendor/agestyles/products/${item.id}/changes`)
      .then((result) => {
        if (!current) return;
        setCurrentBrand(result.brand ?? null);
        setSale(result.sale ?? null);
        setDirectEdit(result.direct_edit === true);
        setCanSell(result.can_sell === true);
        if (!result.pending) return;
        setPending(true);
        setEditing(false);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [item.id, request, revision]);

  function begin() {
    setBrand(undefined);
    setTitle(item.title ?? "");
    setDescription(item.description ?? "");
    setMedia({});
    setDrafts({});
    setRemoved([]);
    setAdded([]);
    setSpecifications(undefined);
    setAdding(false);
    setSaleDrafts({});
    setNotice("");
    setError("");
    setEditing(true);
  }

  function leaveEditor() {
    if (saving || mediaBusy) return;
    if (dirty) setDiscarding(true);
    else setEditing(false);
  }

  async function save() {
    if (submitting.current || mediaBusy) return;
    setError("");
    if (brands.adding) return;
    if (!title.trim()) return setError("El nombre del producto no puede quedar vacío.");
    if (adding)
      return setError("Termina de añadir la variante nueva o cancélala antes de guardar.");
    if (variants.some(({ id }) => drafts[id] && !drafts[id].title.trim()))
      return setError("El nombre de la variante no puede quedar vacío.");
    const problem = saleProblem(saleRows(item, edit, known));
    if (problem) return setError(problem);
    if (!dirty) return setEditing(false);
    submitting.current = true;
    setSaving(true);
    try {
      const { status } = await request<{ status: "pending" | "applied" | null }>(
        `/vendor/agestyles/products/${item.id}/changes`,
        "POST",
        {
          ...productEditBody(item, edit, known),
          ...(changedBrand ? { brand_value_id: brand?.id ?? null } : {}),
        },
      );
      if (brand !== undefined) setCurrentBrand(brand);
      setBrand(undefined);
      setPending(status === "pending");
      setNotice(
        status === "pending"
          ? "Cambios enviados. AgeStyles los revisará; hasta entonces se ve la ficha actual. Los precios ya están guardados."
          : "Cambios guardados.",
      );
      setEditing(false);
      setRevision((count) => count + 1);
      if (status === "applied" || saleRows(item, edit, known).length) onApplied();
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "";
      setError(
        /en revisión/i.test(text)
          ? "Este producto ya tiene cambios en revisión. Podrás enviar otros cuando AgeStyles los revise."
          : /obligatoria|required/i.test(text)
            ? "Faltan características obligatorias."
            : /^El SKU «|almacén|WhatsApp|lista de tallas/.test(text)
              ? text
              : explainError(cause, "No se pudieron guardar los cambios. Revisa los datos."),
      );
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  async function publish() {
    if (submitting.current) return;
    submitting.current = true;
    setPublishing(true);
    setError("");
    try {
      await request(`/vendor/agestyles/products/${item.id}/changes`, "POST", { publish: true });
      setNotice("Publicado. En un minuto aparece en la Tienda.");
      onApplied();
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "";
      setNotice(
        /WhatsApp/.test(text)
          ? `No se publicó. ${text}`
          : /precio/i.test(text)
            ? "No se publicó: pon antes el precio de al menos una variante."
            : `No se publicó. ${explainError(cause, "Inténtalo de nuevo.")}`,
      );
    } finally {
      submitting.current = false;
      setPublishing(false);
    }
  }

  return (
    <>
      <BottomSheet
        visible
        editor={editing}
        onClose={editing ? leaveEditor : onClose}
        title={editing ? "Editar producto" : item.title || "Producto"}
        footer={
          editing ? (
            <View style={styles.footer}>
              {error ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {error}
                </Text>
              ) : null}
              <View style={styles.footerActions}>
                <Button
                  title="Cancelar"
                  variant="secondary"
                  disabled={saving || brands.adding || mediaBusy}
                  onPress={leaveEditor}
                />
                <Button
                  title="Guardar cambios"
                  loading={saving}
                  disabled={mediaBusy || brands.adding || !dirty}
                  onPress={() => void save()}
                  style={styles.flex}
                />
              </View>
            </View>
          ) : canEdit && !pending ? (
            <Button title="Editar producto" icon="edit" style={styles.flex} onPress={begin} />
          ) : undefined
        }
      >
        {/* The same blocks fade from reading to editing, so it reads as one sheet. */}
        <Reveal key={editing ? "editing" : "reading"} style={styles.sheet}>
          <StatusBadge
            label={productStatusLabel(item.status)}
            tone={STATUS_TONE[(item.status ?? "").toLowerCase()] ?? "neutral"}
          />
          {editing ? (
            <Text style={styles.hint}>
              {published && !directEdit
                ? "AgeStyles revisa el nombre, las fotos y las variantes antes de publicarlos. Los precios de tu tienda se guardan al momento."
                : "Los cambios se aplican al guardar."}
            </Text>
          ) : pending ? (
            <View style={styles.pending}>
              <Icon name="info" size={18} color={theme.warning} />
              <Text style={[styles.text, styles.flex]}>
                Hay cambios en revisión. Podrás editar otra vez cuando AgeStyles los revise.
              </Text>
            </View>
          ) : null}
          {notice && !editing ? (
            <Text accessibilityRole="alert" style={styles.hint}>
              {notice}
            </Text>
          ) : null}

          {!editing && !pending && canEdit && canSell && sale && variants.length && !priced ? (
            <View style={styles.pending}>
              <Icon name="info" size={18} color={theme.warning} />
              <Text style={[styles.text, styles.flex]}>
                Aún no se vende: pulsa «Editar producto» y pon el precio y las existencias.
              </Text>
            </View>
          ) : null}
          {!editing && item.status === "draft" && canManage && directEdit && !pending && priced ? (
            <Button
              title="Publicar en la Tienda"
              loading={publishing}
              onPress={() => void publish()}
            />
          ) : null}

          <ProductPhotoEditor
            key={editing ? "edit" : "view"}
            id={item.id}
            preview={!editing}
            thumbnail={item.thumbnail}
            limit={photoLimit}
            disabled={!editing || saving}
            onChange={setMedia}
            onBusy={setMediaBusy}
            onEdit={!editing && canEdit && !pending ? begin : undefined}
          />

          <SheetSection title="Información">
            {currentBrand && (!editing || !directEdit) ? (
              <Text style={styles.text}>Marca · {currentBrand.name}</Text>
            ) : null}
            {editing ? (
              <>
                <Field label="Nombre">
                  <TextInput
                    accessibilityLabel="Nombre del producto"
                    value={title}
                    onChangeText={setTitle}
                    editable={!saving}
                    maxLength={200}
                    placeholder="Nombre del producto"
                    placeholderTextColor={theme.placeholderText}
                    style={styles.input}
                  />
                </Field>
                {directEdit ? (
                  <Field label="Marca">
                    <BrandPicker
                      data={brands}
                      selected={brand === undefined ? currentBrand : brand}
                      choose={setBrand}
                      disabled={saving}
                      canAdd
                    />
                  </Field>
                ) : null}
                <Field label="Descripción">
                  <TextInput
                    accessibilityLabel="Descripción del producto"
                    value={description}
                    onChangeText={setDescription}
                    editable={!saving}
                    multiline
                    maxLength={5000}
                    textAlignVertical="top"
                    placeholder="Describe el producto"
                    placeholderTextColor={theme.placeholderText}
                    style={[styles.input, styles.description]}
                  />
                </Field>
              </>
            ) : (
              <Text style={item.description ? styles.text : styles.hint}>
                {item.description || "Sin descripción."}
              </Text>
            )}
          </SheetSection>

          <SheetSection
            title={variants.length > 1 ? `Variantes (${variants.length})` : "Variantes"}
          >
            {variants.map((variant) => (
              <VariantRow
                key={variant.id}
                variant={variant}
                editing={editing}
                draft={drafts[variant.id]}
                removed={editing && removed.includes(variant.id)}
                canRemove={canManage}
                disabled={saving}
                sale={sale?.find((row) => row.variant_id === variant.id)}
                canSell={canSell}
                saleDraft={saleDrafts[variant.id]}
                onSale={(draft) => setSaleDrafts((all) => ({ ...all, [variant.id]: draft }))}
                onDraft={(draft) => setDrafts((all) => ({ ...all, [variant.id]: draft }))}
                onRemove={(remove) =>
                  setRemoved((ids) =>
                    remove ? [...ids, variant.id] : ids.filter((id) => id !== variant.id),
                  )
                }
              />
            ))}
            {!variants.length && !added.length ? (
              <Text style={styles.hint}>Sin variantes.</Text>
            ) : null}
            {editing
              ? added.map((variant, index) => (
                  <View key={`${variant.title}-${index}`} style={styles.row}>
                    <View style={styles.flex}>
                      <Text style={styles.rowTitle}>{variant.title}</Text>
                      <Text style={styles.hint}>
                        Nueva · {variant.sku ? `SKU ${variant.sku}` : "Sin SKU"}
                      </Text>
                    </View>
                    <IconAction
                      icon="trash"
                      label={`Quitar la variante nueva ${variant.title}`}
                      color={theme.error}
                      disabled={saving}
                      onPress={() => setAdded((all) => all.filter((_, i) => i !== index))}
                    />
                  </View>
                ))
              : null}
            {editing ? (
              <AddVariant
                item={item}
                added={added}
                open={adding}
                disabled={saving}
                onOpen={setAdding}
                onAdd={(variant) => setAdded((all) => [...all, variant])}
              />
            ) : null}
          </SheetSection>

          {/* Applied at once and over the saved price, so not while that price is being edited. */}
          {!editing && priced ? (
            <ProductDiscounts
              key={revision}
              productId={item.id}
              variants={variants}
              canSell={canSell}
              onChanged={onApplied}
            />
          ) : null}

          <ProductSpecifications
            key={editing ? "edit-specs" : "view-specs"}
            productId={item.id}
            editing={editing}
            disabled={saving}
            onChange={setSpecifications}
          />

          {!editing && published ? (
            <ProductShare product={item} price={price} onNotice={setNotice} />
          ) : null}
        </Reveal>
      </BottomSheet>
      <ConfirmDialog
        visible={discarding}
        tone="warning"
        title="¿Descartar los cambios?"
        message="Lo que has cambiado en este producto no se guardará."
        primary={{
          label: "Seguir editando",
          onPress: () => setDiscarding(false),
        }}
        secondary={{
          label: "Descartar",
          onPress: () => {
            setDiscarding(false);
            setError("");
            setEditing(false);
          },
        }}
        onClose={() => setDiscarding(false)}
      />
    </>
  );
}

function VariantRow({
  variant,
  editing,
  draft,
  removed,
  canRemove,
  disabled,
  sale,
  canSell,
  saleDraft,
  onSale,
  onDraft,
  onRemove,
}: {
  variant: SellerVariant;
  editing: boolean;
  draft?: VariantDraft;
  removed: boolean;
  canRemove: boolean;
  disabled: boolean;
  sale?: VariantSale;
  canSell: boolean;
  saleDraft?: SaleDraft;
  onSale: (draft: SaleDraft) => void;
  onDraft: (draft: VariantDraft) => void;
  onRemove: (remove: boolean) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const [open, setOpen] = useState(false);
  const single = isDefaultVariant(variant);
  const name = single ? "Variante única" : (variant.title ?? "");
  const shown = draft ?? { title: variant.title ?? "", sku: variant.sku ?? "" };
  const expanded = editing && open && !removed;
  const typed = saleDraft ?? { price: priceText(sale?.price), stock: "" };
  const first = sale?.available == null;
  return (
    <View style={styles.variant}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <Text style={[styles.rowTitle, removed && styles.removed]}>
            {editing && !single ? shown.title || name : name}
          </Text>
          <Text style={styles.hint}>
            {removed ? "Se retirará al guardar" : (editing ? shown.sku : variant.sku) || "Sin SKU"}
          </Text>
        </View>
        {!editing && sale ? (
          <View style={styles.saleInfo}>
            <Text style={sale.price == null ? styles.hint : styles.rowTitle}>
              {sale.price == null ? "Sin precio" : money(sale.price)}
            </Text>
            {sale.available == null ? null : (
              <Text style={[styles.hint, sale.available <= 0 && { color: theme.error }]}>
                {sale.available > 0 ? `Quedan ${sale.available}` : "Agotada"}
              </Text>
            )}
          </View>
        ) : null}
        {editing && removed ? (
          <Pressable
            onPress={() => onRemove(false)}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={`No retirar ${name}`}
            style={styles.textAction}
          >
            <Text style={styles.link}>Deshacer</Text>
          </Pressable>
        ) : editing ? (
          <>
            <IconAction
              icon={open ? "chevronUp" : "edit"}
              label={open ? `Cerrar la edición de ${name}` : `Editar variante ${name}`}
              color={theme.action}
              expanded={open}
              disabled={disabled}
              onPress={() => setOpen((current) => !current)}
            />
            {canRemove ? (
              <IconAction
                icon="trash"
                label={`Retirar variante ${name}`}
                color={theme.error}
                disabled={disabled}
                onPress={() => onRemove(true)}
              />
            ) : null}
          </>
        ) : null}
      </View>
      {editing && canSell && sale && !removed ? (
        <View style={styles.saleFields}>
          <View style={styles.flex}>
            <Field label="Precio (USD)">
              <TextInput
                accessibilityLabel={`Precio de ${name} en USD`}
                value={typed.price}
                onChangeText={(price) => onSale({ ...typed, price })}
                editable={!disabled}
                keyboardType="decimal-pad"
                inputMode="decimal"
                placeholder="0,00"
                placeholderTextColor={theme.placeholderText}
                style={styles.input}
              />
            </Field>
          </View>
          <View style={styles.flex}>
            {first ? (
              <Field label="Existencias">
                <TextInput
                  accessibilityLabel={`Existencias iniciales de ${name}`}
                  value={typed.stock}
                  onChangeText={(stock) => onSale({ ...typed, stock })}
                  editable={!disabled}
                  keyboardType="number-pad"
                  inputMode="numeric"
                  placeholder="0"
                  placeholderTextColor={theme.placeholderText}
                  style={styles.input}
                />
              </Field>
            ) : (
              <Field label="Existencias">
                <Text style={[styles.hint, styles.stockText]}>
                  Quedan {sale.available}. Se cambian en Inventario.
                </Text>
              </Field>
            )}
          </View>
        </View>
      ) : null}
      {expanded ? (
        <View style={styles.fields}>
          {single ? null : (
            <Field label="Nombre de la variante">
              <TextInput
                accessibilityLabel={`Nombre de la variante ${name}`}
                value={shown.title}
                onChangeText={(title) => onDraft({ ...shown, title })}
                editable={!disabled}
                maxLength={200}
                placeholder="Nombre de la variante"
                placeholderTextColor={theme.placeholderText}
                style={styles.input}
              />
            </Field>
          )}
          <Field label="SKU">
            <TextInput
              accessibilityLabel={`SKU de la variante ${name}`}
              value={shown.sku}
              onChangeText={(sku) => onDraft({ ...shown, sku })}
              editable={!disabled}
              maxLength={100}
              autoCapitalize="characters"
              placeholder="Sin SKU"
              placeholderTextColor={theme.placeholderText}
              style={styles.input}
            />
          </Field>
        </View>
      ) : null}
    </View>
  );
}

function AddVariant({
  item,
  added,
  open,
  disabled,
  onOpen,
  onAdd,
}: {
  item: SellerProduct;
  added: NewVariant[];
  open: boolean;
  disabled: boolean;
  onOpen: (open: boolean) => void;
  onAdd: (variant: NewVariant) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [existing, setExisting] = useState<SellerVariant[]>([]);
  const [baseAxes, setAxes] = useState<VariantAxis[]>([]);
  const [lists, setLists] = useState<ReturnType<typeof sizeChoices>>([]);
  const [listId, setListId] = useState("");
  const selectedList = lists.find((l) => l.id === listId);
  const axes = selectedList
    ? baseAxes.map((a) => (a.title === "Talla" ? { ...a, values: selectedList.values } : a))
    : baseAxes;
  const needsList = lists.length > 0 && !selectedList;
  const full =
    axes.length > 0 && !needsList && !remainingValues(axes, 0, {}, existing, added).length;
  const [options, setOptions] = useState<Record<string, string>>({});
  const [title, setTitle] = useState("");
  const [sku, setSku] = useState("");

  async function begin() {
    setLoading(true);
    setError("");
    try {
      const [{ variants = [] }, { product_attributes: lists = [] }] = await Promise.all([
        request<{ variants?: SellerVariant[] }>(
          `/vendor/products/${item.id}/variants?limit=100&fields=id,title,sku,options.value,options.option.title`,
        ),
        // Every size of the list, not only the ones already on sale (AG-203).
        request<{ product_attributes?: Attribute[] }>(
          `/vendor/product-attributes?limit=200&fields=${ATTRIBUTE_FIELDS}`,
        ),
      ]);
      const found = withListedValues(
        deriveVariantAxes(variants),
        lists
          .filter((list) => list.is_variant_axis && list.is_active !== false && isGlobal(list))
          .map((list) => ({
            title: list.name,
            values: activeValues(list).map(({ name }) => name),
          })),
      );
      if (!found.length && !(canAddDefaultVariant(variants) && !added.length)) {
        setError(
          "Este producto se creó sin tallas ni colores, así que tiene una sola variante. Para venderlo por tallas, crea un producto nuevo y elígelas allí.",
        );
        return;
      }
      const size = found.find((a) => a.title === "Talla");
      const choices = size
        ? sizeChoices(
            size.values,
            lists
              .filter((l) => isSizeAttribute(l) && l.is_variant_axis && l.is_active !== false)
              .map((l) => ({ id: l.id, name: l.name, values: activeValues(l).map((v) => v.name) })),
          )
        : [];
      const previous = added.find((v) => v.sizeListId)?.sizeListId;
      setLists(previous ? choices.filter((l) => l.id === previous) : choices);
      setListId(previous ?? (choices.length === 1 ? choices[0].id : ""));
      setExisting(variants);
      setAxes(found);
      setOptions({});
      setTitle("");
      setSku("");
      onOpen(true);
    } catch (cause) {
      setError(explainError(cause, "No se pudieron consultar las opciones del producto."));
    } finally {
      setLoading(false);
    }
  }

  function add() {
    if (needsList) return setError("Elige el tipo de talla.");
    if (axes.some((axis) => !options[axis.title]))
      return setError("Elige un valor para cada opción.");
    // The options name the variant; a product without them needs one typed.
    const name = axes.length ? axes.map((axis) => options[axis.title]).join(" / ") : title.trim();
    if (!name) return setError("El nombre de la variante no puede quedar vacío.");
    const repeated =
      hasVariantCombination(existing, options) ||
      added.some((variant) => JSON.stringify(variant.options) === JSON.stringify(options));
    if (axes.length && repeated)
      return setError("Ya existe una variante con esa combinación de opciones.");
    setError("");
    onAdd({
      title: name,
      ...(selectedList ? { sizeListId: selectedList.id } : {}),
      ...(sku.trim() ? { sku: sku.trim() } : {}),
      ...(axes.length ? { options } : {}),
    });
    onOpen(false);
  }

  const blocked =
    disabled || loading || (open && (needsList || full || axes.some((a) => !options[a.title])));
  return (
    <View style={styles.fields}>
      {open ? (
        <>
          {lists.length ? (
            <Field label="Tipo de talla">
              <PillGroup
                accessibilityLabel="Tipo de talla"
                value={listId || null}
                options={lists.map((l) => ({ label: l.name, value: l.id }))}
                onChange={(value) => {
                  setListId(value);
                  setOptions({});
                  setError("");
                }}
              />
            </Field>
          ) : null}
          {full ? (
            <Text style={styles.hint}>Ya añadiste todas las combinaciones disponibles.</Text>
          ) : null}
          {!needsList && !full
            ? axes.map((axis, index) => {
                const values = remainingValues(axes, index, options, existing, added);
                if (!values.length) return null;
                return (
                  <Field key={axis.title} label={axis.title}>
                    <PillGroup
                      accessibilityLabel={axis.title}
                      value={options[axis.title] ?? null}
                      options={values.map((value) => ({ value, label: value }))}
                      onChange={(value) => {
                        setError("");
                        setOptions(
                          Object.fromEntries(
                            axes
                              .slice(0, index + 1)
                              .map((a) => [
                                a.title,
                                a.title === axis.title ? value : options[a.title],
                              ]),
                          ),
                        );
                      }}
                    />
                  </Field>
                );
              })
            : null}
          {axes.length ? null : (
            <Field label="Nombre de la variante">
              <TextInput
                accessibilityLabel="Nombre de la nueva variante"
                value={title}
                onChangeText={setTitle}
                maxLength={200}
                placeholder="Nombre de la variante"
                placeholderTextColor={theme.placeholderText}
                style={styles.input}
              />
            </Field>
          )}
          {!needsList && !full ? (
            <>
              <Field label="SKU (opcional)">
                <TextInput
                  accessibilityLabel="SKU de la nueva variante"
                  value={sku}
                  onChangeText={setSku}
                  maxLength={100}
                  autoCapitalize="characters"
                  placeholder="Sin SKU"
                  placeholderTextColor={theme.placeholderText}
                  style={styles.input}
                />
              </Field>
              <Text style={styles.hint}>
                Al guardar podrás asignar precio y existencias cuando la variante esté disponible.
              </Text>
            </>
          ) : null}
        </>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <View style={styles.inlineActions}>
        {open ? (
          <Pressable
            onPress={() => {
              setError("");
              onOpen(false);
            }}
            accessibilityRole="button"
            style={styles.textAction}
          >
            <Text style={styles.hint}>Cancelar</Text>
          </Pressable>
        ) : null}
        <Pressable
          onPress={() => (open ? add() : void begin())}
          disabled={blocked}
          accessibilityRole="button"
          accessibilityState={{ disabled: blocked, busy: loading }}
          style={({ pressed }) => [styles.textAction, (pressed || blocked) && styles.dim]}
        >
          <Icon name="plus" size={18} color={theme.action} />
          <Text style={styles.link}>
            {loading ? "Cargando opciones…" : open ? "Añadir a la lista" : "Añadir variante"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Same heading for every block of the sheet, in both modes. */
export function SheetSection({ title, children }: { title: string; children: ReactNode }) {
  const styles = createStyles(useBusinessTheme());
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {title}
      </Text>
      {children}
    </View>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  const styles = createStyles(useBusinessTheme());
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

function IconAction({
  icon,
  label,
  color,
  disabled,
  expanded,
  onPress,
}: {
  icon: IconName;
  label: string;
  color: string;
  disabled?: boolean;
  expanded?: boolean;
  onPress: () => void;
}) {
  const styles = createStyles(useBusinessTheme());
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, expanded }}
      style={({ pressed }) => [styles.iconAction, (pressed || disabled) && styles.dim]}
    >
      <Icon name={icon} size={20} color={color} />
    </Pressable>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    flex: { flex: 1 },
    sheet: { gap: 16 },
    section: {
      gap: 8,
      paddingTop: 14,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    sectionTitle: { color: theme.text, fontSize: 17, fontWeight: "700" },
    text: { color: theme.text, fontSize: 15, lineHeight: 22 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 19 },
    error: { color: theme.error, fontSize: 14, lineHeight: 20 },
    pending: {
      flexDirection: "row",
      gap: 10,
      padding: 12,
      borderRadius: 12,
      backgroundColor: theme.warningSoft,
    },
    field: { gap: 6 },
    fields: { gap: 12 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    input: theme.field,
    description: { minHeight: 112 },
    variant: { gap: 8 },
    row: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 4 },
    rowTitle: { color: theme.text, fontSize: 15, fontWeight: "600" },
    saleInfo: { alignItems: "flex-end" },
    saleFields: { flexDirection: "row", gap: 12, paddingBottom: 8 },
    stockText: { minHeight: 44, paddingTop: 4 },
    removed: { color: theme.muted, textDecorationLine: "line-through" },
    iconAction: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    inlineActions: { flexDirection: "row", alignItems: "center", gap: 20 },
    textAction: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 },
    link: { color: theme.action, fontSize: 14, fontWeight: "600" },
    dim: { opacity: 0.5 },
    // The sheet lays its footer out in a row: without flex the buttons get no width.
    footer: { flex: 1, gap: 10 },
    footerActions: { flexDirection: "row", gap: 10 },
  });
