import { Button, PillGroup } from "@agestyles/ui-native";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import {
  activeValues,
  ATTRIBUTE_FIELDS,
  byRank,
  isSizeAttribute,
  type Attribute,
} from "../lib/codifiers";
import {
  catalogPatch,
  missingSizes,
  type Snapshot,
  type CatalogAction,
  type SizeList,
  type Choice,
  type Patch,
} from "../lib/batch-catalog";
import type { SellerProduct } from "../lib/product-edit";
import { BrandPicker, useBrands, type Brand } from "./brand-picker";
import { SpecificationFields } from "./product-specifications";

export const catalogPath = (id: string) => `/vendor/agestyles/products/${id}/changes`;
export class ChangedSheet extends Error {}
export function useCatalogEditor(action: CatalogAction | null, products: SellerProduct[]) {
  const { request, seller } = useBusiness();
  const theme = useBusinessTheme();
  const brands = useBrands(action === "brand");
  const [brand, setBrand] = useState<Brand | null>(null);
  const [items, setItems] = useState<Map<string, Snapshot>>();
  const [lists, setLists] = useState<SizeList[]>([]);
  const [picked, pick] = useState("");
  const [replace, setReplace] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  const ids = JSON.stringify(products.map((p) => p.id));
  const full = action === "attributes" || action === "copy";
  const path = (id: string) => catalogPath(id) + (full ? "?full=1" : "");
  useEffect(() => {
    let active = true;
    setItems(undefined);
    fail(false);
    pick("");
    setValues({});
    setReplace(false);
    setBrand(null);
    if (!action) return;
    async function load() {
      const rows = new Map<string, Snapshot>();
      const queue: string[] = JSON.parse(ids);
      if (action === "sizes") {
        const { product_attributes } = await request<{ product_attributes: Attribute[] }>(
          `/vendor/product-attributes?limit=200&fields=${ATTRIBUTE_FIELDS}`,
        );
        if (!active) return;
        setLists(
          product_attributes
            .filter((a) => isSizeAttribute(a) && a.is_variant_axis && a.is_active !== false)
            .sort(byRank)
            .map((a) => ({ id: a.id, name: a.name, values: activeValues(a).map((v) => v.name) })),
        );
      }
      async function worker() {
        while (active && queue.length) {
          const id = queue.shift()!;
          rows.set(id, await request<Snapshot>(catalogPath(id) + (full ? "?full=1" : "")));
        }
      }
      await Promise.all([worker(), worker(), worker()]);
      if (active) setItems(rows);
    }
    void load().catch(() => {
      if (active) {
        fail(true);
        active = false;
      }
    });
    return () => {
      active = false;
    };
  }, [ids, action, request, seller?.id, attempt, full]);

  const patches = new Map<string, Patch>();
  const hint = { color: theme.muted, fontSize: 14 };
  if (!action || !items)
    return {
      patches,
      editor: failed ? (
        <Button title="Error al cargar · Reintentar" onPress={() => retry((n) => n + 1)} />
      ) : (
        <Text style={hint}>Leyendo fichas…</Text>
      ),
    };
  const families = new Map<string, NonNullable<Snapshot["specifications"]>>();
  const sources: { value: string; label: string }[] = [];
  for (const p of products) {
    const spec = items.get(p.id)?.specifications;
    if (!spec?.family || !spec.can_edit) continue;
    families.set(spec.family.id, spec);
    if (Object.values(spec.specifications).some((v) => v.trim()))
      sources.push({ value: p.id, label: p.title });
  }
  const family =
    action === "copy"
      ? items.get(picked)?.specifications?.family?.id
      : picked || (families.size === 1 ? [...families.keys()][0] : undefined);
  const fields = family ? families.get(family)?.fields : undefined;
  const compatible =
    action === "sizes"
      ? lists.filter((l) => [...items.values()].some((p) => missingSizes(p, l)))
      : [];
  const list = compatible.find((l) => l.id === picked);
  const choice: Choice = {
    action,
    replace,
    brand,
    list,
    family,
    values,
    source: action === "copy" ? picked : undefined,
  };
  const ready =
    action === "brand"
      ? !!brand && !brands.adding
      : action === "sizes"
        ? !!list
        : Object.values(values).some((v) => v.trim());
  const preview = ready
    ? products.map((p) => {
        const item = items.get(p.id);
        const patch = item ? catalogPatch(p.id, item, choice) : "Sin datos";
        if (typeof patch !== "string") patches.set(p.id, patch);
        return (
          <View key={p.id}>
            <Text style={{ color: theme.text, fontWeight: "600" }}>{p.title}</Text>
            <Text style={hint}>{typeof patch === "string" ? patch : patch.summary}</Text>
          </View>
        );
      })
    : null;
  async function check(id: string) {
    const latest = await request<Snapshot>(path(id));
    const fresh = catalogPatch(id, latest, choice);
    if (typeof fresh === "string" || JSON.stringify(fresh) !== JSON.stringify(patches.get(id)))
      throw new ChangedSheet();
  }
  const editor = (
    <>
      {action === "brand" ? (
        <BrandPicker data={brands} selected={brand} choose={setBrand} canAdd disabled={false} />
      ) : null}
      {action === "sizes" ? (
        compatible.length ? (
          <>
            <Text style={hint}>
              Elige la lista de tallas. Solo se añadirán las que falten, sin unidades disponibles ni
              precio. Las demás se conservan. Algunas fichas pueden requerir revisión.
            </Text>
            <PillGroup
              wrap
              accessibilityLabel="Lista de tallas"
              value={picked}
              onChange={pick}
              options={compatible.map((l) => ({ value: l.id, label: l.name }))}
            />
          </>
        ) : (
          <Text style={hint}>
            No hay listas compatibles. Revisa las fichas sin talla o con varias opciones por
            variante.
          </Text>
        )
      ) : null}
      {action === "copy" ? (
        sources.length ? (
          <>
            <Text style={hint}>
              Elige la ficha de origen entre las seleccionadas. Puedes ajustar los valores antes de
              copiar.
            </Text>
            <PillGroup
              wrap
              accessibilityLabel="Ficha de origen"
              value={picked}
              options={sources}
              onChange={(id) => {
                pick(id);
                setValues({ ...items.get(id)?.specifications?.specifications });
              }}
            />
          </>
        ) : (
          <Text style={hint}>Incluye una ficha con características guardadas en la selección.</Text>
        )
      ) : null}
      {action === "attributes" && !families.size ? (
        <Text style={hint}>No se encontraron fichas con características editables.</Text>
      ) : null}
      {action === "attributes" && families.size > 1 ? (
        <PillGroup
          wrap
          accessibilityLabel="Familia"
          value={picked}
          onChange={(id) => {
            pick(id);
            setValues({});
          }}
          options={[...families].map(([value, s]) => ({ value, label: s.family!.name }))}
        />
      ) : null}
      {action !== "sizes" ? (
        <PillGroup
          wrap
          accessibilityLabel="Cómo aplicar"
          value={replace ? "replace" : "fill"}
          onChange={(v) => setReplace(v === "replace")}
          options={[
            { value: "fill", label: "Solo vacíos" },
            { value: "replace", label: "Sustituir valores" },
          ]}
        />
      ) : null}
      {full && fields ? (
        <>
          <Text style={hint}>
            Solo se aplican los campos con valor. Toca «Omitir» para excluir uno.
          </Text>
          {fields.map((f) => (
            <View key={f.key}>
              <SpecificationFields
                fields={[f]}
                values={values}
                onChange={(k, v) => setValues({ ...values, [k]: v })}
              />
              {values[f.key] ? (
                <Button
                  title="Omitir"
                  variant="secondary"
                  onPress={() => setValues({ ...values, [f.key]: "" })}
                />
              ) : null}
            </View>
          ))}
        </>
      ) : null}
      {preview ? (
        <>
          <Text accessibilityRole="header" style={{ color: theme.text, fontWeight: "700" }}>
            Vista previa · {patches.size} de {products.length} con cambios
          </Text>
          {preview}
        </>
      ) : null}
    </>
  );
  return { editor, patches, check };
}
