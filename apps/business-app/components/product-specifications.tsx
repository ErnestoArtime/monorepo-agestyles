import { specificationInput } from "../lib/ai-product-input";
import { Button, PillGroup } from "@agestyles/ui-native";
import { useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { aiErrorMessage } from "../lib/ai-errors";

export type SpecField = {
  key: string;
  type: "text" | "number" | "boolean" | "select" | "multiselect";
  required: boolean;
  options: string[];
  unit_symbol?: string;
  unit?: string;
};
export type SpecificationsView = {
  family: { id: string; name: string } | null;
  fields: SpecField[];
  specifications: Record<string, string>;
  can_edit: boolean;
};

/**
 * Características del producto según la familia de su categoría (AG-28): lo que alimenta los
 * filtros de la Tienda. No se muestra si la categoría aún no tiene familia. Reading shows the
 * filled values; editing hands every change to the sheet, which saves it all together (AG-177).
 */
export function ProductSpecifications({
  productId,
  canSuggest,
  draft,
  onSuggesting,
  loaded,
  editing,
  disabled,
  onChange,
}: {
  productId: string;
  canSuggest: boolean;
  onSuggesting: (busy: boolean) => void;
  draft: {
    title: string;
    description: string;
    brand: string;
    category: string;
    category_id?: string;
  };
  /** Already read with the sheet; null while it comes. Without it, it asks for its own. */
  loaded?: SpecificationsView | null;
  editing: boolean;
  disabled: boolean;
  onChange: (values: Record<string, string> | undefined) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const [data, setData] = useState<SpecificationsView | null>(loaded ?? null);
  const [values, setValues] = useState<Record<string, string>>(loaded?.specifications ?? {});
  const [message, setMessage] = useState("");
  const [suggesting, setSuggesting] = useState(false);
  const [suggested, setSuggested] = useState<string[]>([]);

  useEffect(() => {
    if (loaded !== undefined) {
      setData(loaded);
      setValues(loaded?.specifications ?? {});
      return;
    }
    let current = true;
    request<SpecificationsView>(`/vendor/agestyles/products/${productId}/specifications`)
      .then((result) => {
        if (!current) return;
        setData(result);
        setValues(result.specifications ?? {});
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [request, productId, loaded]);

  if (!data?.family || !data.fields.length) return null;
  const { fields, specifications } = data;

  function change(next: Record<string, string>) {
    setValues(next);
    const touched = fields.some(
      ({ key }) => (next[key] ?? "").trim() !== (specifications[key] ?? "").trim(),
    );
    onChange(touched ? next : undefined);
  }

  async function suggest() {
    setSuggesting(true);
    onSuggesting(true);
    setMessage("");
    try {
      const result = await request<{ suggestions: Record<string, string> }>(
        "/vendor/agestyles/ai-studio/specifications",
        "POST",
        draft.category_id
          ? specificationInput(
              draft.category_id,
              draft.title,
              draft.description,
              draft.brand,
              draft.category,
            )
          : { product_id: productId },
      );
      const fresh = Object.entries(result.suggestions).filter(([key]) => !values[key]?.trim());
      change({ ...values, ...Object.fromEntries(fresh) });
      setSuggested((current) => [...new Set([...current, ...fresh.map(([key]) => key)])]);
      setMessage(
        fresh.length
          ? `La IA rellenó ${fresh.length === 1 ? "1 característica" : `${fresh.length} características`}. Revísalas y guarda.`
          : "La IA no encontró datos seguros en el nombre ni en la descripción.",
      );
    } catch (cause) {
      setMessage(
        aiErrorMessage(cause, "No se pudieron sugerir características. Inténtalo más tarde."),
      );
    } finally {
      setSuggesting(false);
      onSuggesting(false);
    }
  }

  const filled = fields.filter(({ key }) => values[key]?.trim());
  const writable = editing && data.can_edit;

  return (
    <View style={styles.box}>
      <Text accessibilityRole="header" style={styles.title}>
        Características · {data.family.name}
      </Text>
      {writable ? (
        // Fields wait while the AI answers, so a value typed meanwhile is not overwritten.
        <View style={styles.fields} pointerEvents={disabled || suggesting ? "none" : "auto"}>
          <Text style={styles.hint}>Sirven para filtrar tus productos en la Tienda.</Text>
          <SpecificationFields
            fields={fields}
            values={values}
            onChange={(key, value) => {
              change({ ...values, [key]: value });
              setSuggested((current) => current.filter((item) => item !== key));
            }}
            suggested={suggested}
          />
          {message ? (
            <Text accessibilityRole="alert" style={styles.hint}>
              {message}
            </Text>
          ) : null}
          {canSuggest && filled.length < fields.length ? (
            <Button
              title="Sugerir con IA"
              variant="secondary"
              loading={suggesting}
              disabled={disabled}
              onPress={() => void suggest()}
            />
          ) : null}
        </View>
      ) : (
        <>
          {filled.map(({ key, unit_symbol }) => (
            <View key={key} style={styles.pair}>
              <Text style={[styles.hint, styles.key]}>{key}</Text>
              <Text style={styles.value}>
                {values[key]}
                {unit_symbol ? ` ${unit_symbol}` : ""}
              </Text>
            </View>
          ))}
          {!filled.length ? <Text style={styles.hint}>Sin completar.</Text> : null}
          {editing ? (
            <Text style={styles.hint}>
              Solo las editan el propietario y la administración de la tienda, y solo en productos
              exclusivos de ella.
            </Text>
          ) : null}
        </>
      )}
    </View>
  );
}

/**
 * The inputs for one family's fields; shared by the product detail and «Nuevo producto»
 * (AG-124). Values use the canonical text the server stores (`Sí`/`No`, «a, b» for lists).
 */
export function SpecificationFields({
  fields,
  values,
  onChange,
  editable = true,
  suggested = [],
  errors = {},
  fieldRef,
}: {
  fields: SpecField[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  editable?: boolean;
  /** Keys filled by the AI and not yet touched by the seller (AG-127). */
  suggested?: string[];
  /** What is wrong with each one, by its key. */
  errors?: Record<string, string>;
  /** To take the focus to the one that has to be corrected. */
  fieldRef?: (key: string, node: View | TextInput | null) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  return (
    <>
      {fields.map((field) => {
        const unit = field.unit_symbol ? ` (${field.unit_symbol})` : "";
        const label = `${field.key}${unit}${field.required ? " *" : ""}`;
        const value = values[field.key] ?? "";
        return (
          <View
            key={field.key}
            ref={(node) => {
              if (!["text", "number"].includes(field.type)) fieldRef?.(field.key, node);
            }}
            style={styles.field}
          >
            <Text style={styles.label}>
              {label}
              {suggested.includes(field.key) ? (
                <Text style={styles.suggested}> · sugerido por la IA, revísalo</Text>
              ) : null}
            </Text>
            {field.type === "boolean" ? (
              <PillGroup
                accessibilityLabel={field.key}
                value={value || null}
                onChange={(next) => onChange(field.key, next)}
                options={[
                  { value: "Sí", label: "Sí" },
                  { value: "No", label: "No" },
                ]}
              />
            ) : field.type === "select" ? (
              <PillGroup
                accessibilityLabel={field.key}
                value={value || null}
                onChange={(next) => onChange(field.key, next)}
                options={field.options.map((option) => ({ value: option, label: option }))}
              />
            ) : field.type === "multiselect" ? (
              <PillGroup
                accessibilityLabel={field.key}
                value={null}
                onChange={(next) => {
                  const chosen = value ? value.split(", ") : [];
                  onChange(
                    field.key,
                    (chosen.includes(next)
                      ? chosen.filter((item) => item !== next)
                      : [...chosen, next]
                    ).join(", "),
                  );
                }}
                options={field.options.map((option) => ({
                  value: option,
                  label: value.split(", ").includes(option) ? `✓ ${option}` : option,
                }))}
              />
            ) : (
              <TextInput
                ref={(node) => fieldRef?.(field.key, node)}
                value={value}
                onChangeText={(text) => onChange(field.key, text)}
                editable={editable}
                keyboardType={field.type === "number" ? "decimal-pad" : "default"}
                accessibilityLabel={field.key}
                placeholderTextColor={theme.placeholderText}
                aria-invalid={!!errors[field.key]}
                style={[styles.input, !!errors[field.key] && { borderColor: theme.error }]}
              />
            )}
            {errors[field.key] ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {errors[field.key]}
              </Text>
            ) : null}
          </View>
        );
      })}
    </>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    box: {
      gap: 8,
      paddingTop: 14,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    fields: { gap: 12 },
    pair: { flexDirection: "row", gap: 12, paddingVertical: 4 },
    key: { width: "40%" },
    value: { flex: 1, color: theme.text, fontSize: 14, lineHeight: 19 },
    title: { color: theme.text, fontSize: 17, fontWeight: "700" },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    field: { gap: 6 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    suggested: { color: theme.muted, fontSize: 13, fontWeight: "400" },
    input: theme.field,
    error: { color: theme.error, fontSize: 13, lineHeight: 18 },
  });
