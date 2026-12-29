import { Icon } from "@agestyles/icons";
import { PillGroup, SearchField } from "@agestyles/ui-native";
import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { plain } from "../lib/product-list";

type Kind = "all" | "categories" | "products";
export type CouponLimits = { kind: Kind; product_ids: string[]; category_ids: string[] };
type Choice = { id: string; name: string };

/** What a coupon discounts: everything, some categories or some products (AG-250). */
export function CouponScope({
  value,
  onChange,
  disabled,
}: {
  value: CouponLimits;
  onChange: (value: CouponLimits) => void;
  disabled: boolean;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const { kind } = value;
  const [products, setProducts] = useState<Choice[] | null>(null);
  const [categories, setCategories] = useState<Choice[]>([]);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const wanted = kind !== "all";

  useEffect(() => {
    if (!wanted || products || failed) return;
    let active = true;
    void (async () => {
      const found: Choice[] = [];
      const groups = new Map<string, string>();
      for (let offset = 0; ;) {
        const page = await request<{
          products: { id: string; title: string; categories?: Choice[] | null }[];
          count?: number;
        }>(
          `/vendor/products?limit=100&offset=${offset}&fields=id,title,categories.id,categories.name`,
        );
        for (const { id, title, categories: own } of page.products) {
          found.push({ id, name: title });
          for (const category of own ?? []) groups.set(category.id, category.name);
        }
        offset += page.products.length;
        if (!page.products.length || offset >= (page.count ?? 0)) break;
      }
      if (!active) return;
      const byName = (a: Choice, b: Choice) => a.name.localeCompare(b.name, "es");
      setProducts(found.sort(byName));
      setCategories([...groups].map(([id, name]) => ({ id, name })).sort(byName));
    })().catch(() => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [wanted, products, failed, request]);

  const key = kind === "products" ? "product_ids" : "category_ids";
  const choices = kind === "products" ? (products ?? []) : categories;
  const chosen = value[key];
  const shown = useMemo(() => {
    const words = plain(query).split(/\s+/).filter(Boolean);
    const matches = choices.filter(({ name }) => words.every((word) => plain(name).includes(word)));
    // The chosen ones stay in sight whatever is being searched.
    return [
      ...choices.filter(({ id }) => chosen.includes(id)),
      ...matches.filter(({ id }) => !chosen.includes(id)).slice(0, 12),
    ];
  }, [choices, chosen, query]);

  return (
    <View style={styles.box}>
      <Text style={styles.label}>Para qué productos</Text>
      <PillGroup
        accessibilityLabel="Para qué productos"
        wrap
        value={kind}
        onChange={(next) => {
          if (disabled || next === kind) return;
          setQuery("");
          onChange({ kind: next, product_ids: [], category_ids: [] });
        }}
        options={[
          { value: "all", label: "Todos" },
          { value: "categories", label: "Por categoría" },
          { value: "products", label: "Los que elija" },
        ]}
      />
      {!wanted ? null : failed ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setFailed(false)}
          style={styles.option}
        >
          <Text style={styles.link}>No se pudieron cargar tus productos. Reintentar</Text>
        </Pressable>
      ) : !products ? (
        <Text style={styles.hint}>Cargando tus productos…</Text>
      ) : (
        <>
          {choices.length > 12 ? (
            <SearchField value={query} onChangeText={setQuery} placeholder="Buscar" />
          ) : null}
          {shown.map(({ id, name }) => {
            const on = chosen.includes(id);
            return (
              <Pressable
                key={id}
                accessibilityRole="checkbox"
                aria-checked={on}
                accessibilityLabel={name}
                disabled={disabled}
                onPress={() =>
                  onChange({
                    ...value,
                    [key]: on ? chosen.filter((other) => other !== id) : [...chosen, id],
                  })
                }
                style={styles.option}
              >
                <View style={[styles.mark, on && styles.markOn]}>
                  {on ? <Icon name="check" size={14} color={theme.onAction} /> : null}
                </View>
                <Text style={styles.text}>{name}</Text>
              </Pressable>
            );
          })}
          {!shown.length ? <Text style={styles.hint}>No hay nada que coincida.</Text> : null}
        </>
      )}
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    box: { gap: 8 },
    label: { color: theme.text, fontSize: 15, fontWeight: "600" },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    text: { flex: 1, color: theme.text, fontSize: 14, lineHeight: 20 },
    link: { color: theme.action, fontSize: 14, fontWeight: "600" },
    option: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 },
    mark: {
      width: 24,
      height: 24,
      borderRadius: 6,
      borderWidth: 2,
      borderColor: theme.muted,
      alignItems: "center",
      justifyContent: "center",
    },
    markOn: { borderColor: theme.action, backgroundColor: theme.action },
  });
