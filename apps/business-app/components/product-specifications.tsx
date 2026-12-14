import { Button, PillGroup } from "@agestyles/ui-native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";

export type SpecField = {
  key: string;
  type: "text" | "number" | "boolean" | "select" | "multiselect";
  required: boolean;
  options: string[];
  unit_symbol?: string;
  unit?: string;
};
type Response = {
  family: { id: string; name: string } | null;
  fields: SpecField[];
  specifications: Record<string, string>;
  can_edit: boolean;
};

/**
 * Características del producto según la familia de su categoría (AG-28): lo que alimenta el
 * comparador y los filtros de la Tienda. No se muestra si la categoría aún no tiene familia.
 */
export function ProductSpecifications({ productId }: { productId: string }) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const [data, setData] = useState<Response | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      const result = await request<Response>(
        `/vendor/agestyles/products/${productId}/specifications`,
      );
      setData(result);
      setValues(result.specifications ?? {});
    } catch {
      setData(null);
    }
  }, [request, productId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!data?.family || !data.fields.length) return null;

  async function save() {
    setSaving(true);
    setMessage("");
    try {
      await request(`/vendor/agestyles/products/${productId}/specifications`, "POST", {
        specifications: values,
      });
      setMessage("Características guardadas.");
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "";
      setMessage(
        /obligatoria|required/i.test(text)
          ? "Faltan características obligatorias."
          : "No se pudieron guardar las características. Revisa los valores.",
      );
    } finally {
      setSaving(false);
    }
  }

  const set = (key: string, value: string) =>
    setValues((current) => ({ ...current, [key]: value }));

  return (
    <View style={styles.box}>
      <Text style={styles.title}>Características · {data.family.name}</Text>
      <Text style={styles.hint}>Sirven para comparar y filtrar tus productos en la Tienda.</Text>
      <SpecificationFields
        fields={data.fields}
        values={values}
        onChange={set}
        editable={data.can_edit}
      />
      {message ? (
        <Text accessibilityRole="alert" style={styles.hint}>
          {message}
        </Text>
      ) : null}
      {data.can_edit ? (
        <Button title="Guardar características" loading={saving} onPress={() => void save()} />
      ) : (
        <Text style={styles.hint}>Solo el propietario o la administración pueden editarlas.</Text>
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
}: {
  fields: SpecField[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  editable?: boolean;
  /** Keys filled by the AI and not yet touched by the seller (AG-127). */
  suggested?: string[];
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
          <View key={field.key} style={styles.field}>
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
                value={value}
                onChangeText={(text) => onChange(field.key, text)}
                editable={editable}
                keyboardType={field.type === "number" ? "decimal-pad" : "default"}
                accessibilityLabel={field.key}
                placeholderTextColor={theme.placeholderText}
                style={styles.input}
              />
            )}
          </View>
        );
      })}
    </>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    box: { gap: 10, paddingVertical: 14 },
    title: { color: theme.text, fontSize: 16, fontWeight: "700" },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    field: { gap: 6 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    suggested: { color: theme.muted, fontSize: 13, fontWeight: "400" },
    input: theme.field,
  });
