import { Icon } from "@agestyles/icons";
import { AppSwitch, PillGroup } from "@agestyles/ui-native";
import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { activeValues, type Attribute } from "../lib/codifiers";
import { useResponsive } from "../hooks/use-responsive";
import { combinations, ONLY, saleField, type SaleText, type VariantForm } from "../lib/new-product";

export function VariantChips({
  values,
  selected,
  name,
  disabled,
  onChange,
}: {
  values: string[];
  selected: string[];
  name: string;
  disabled: boolean;
  onChange: (next: string[]) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  return (
    <View style={styles.wrap}>
      {values.map((value) => {
        const on = selected.includes(value);
        return (
          <Pressable
            key={value}
            accessibilityRole="checkbox"
            aria-checked={on}
            accessibilityState={{ checked: on, disabled }}
            accessibilityLabel={name + " " + value}
            disabled={disabled}
            onPress={() =>
              onChange(values.filter((other) => (other === value ? !on : selected.includes(other))))
            }
            style={[styles.chip, on && styles.chipOn]}
          >
            <Text style={[styles.chipText, on && { color: theme.onAction }]}>{value}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const NONE = "__none__";

/** Sizes, colours, price and units of a product that is being created (AG-250). */
export function NewVariants({
  form,
  onChange,
  sizeLists,
  sizeListId,
  onSizeList,
  colors,
  canSell,
  disabled,
  errors = {},
  fieldRef,
}: {
  form: VariantForm;
  onChange: (form: VariantForm) => void;
  sizeLists: Attribute[];
  sizeListId: string | null;
  onSizeList: (id: string | null) => void;
  colors: string[];
  canSell: boolean;
  disabled: boolean;
  /** What is wrong, by the field of `variantIssues`. */
  errors?: Record<string, string>;
  /** To take the focus to the one that has to be corrected. */
  fieldRef?: (field: string, node: TextInput | null) => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { width } = useResponsive();
  // One line for each variant, like a table, where the column has room for it.
  const table = Platform.OS === "web" && width >= 1100;
  const [colorsOpen, setColorsOpen] = useState(false);
  const list = sizeLists.find(({ id }) => id === sizeListId);
  const all = combinations(form);
  const withColors = colorsOpen || form.colors.length > 0;
  const setSale = (title: string, change: Partial<SaleText>) =>
    onChange({
      ...form,
      sales: {
        ...form.sales,
        [title]: { ...(form.sales[title] ?? { price: "", stock: "" }), ...change },
      },
    });

  const chips = (values: string[], key: "sizes" | "colors", name: string) => (
    <VariantChips
      values={values}
      selected={form[key]}
      name={name}
      disabled={disabled}
      onChange={(next) => onChange({ ...form, [key]: next })}
    />
  );
  const input = (
    label: string,
    name: string,
    value: string,
    change: (text: string) => void,
    field: string,
    { stock = false, row = false }: { stock?: boolean; row?: boolean } = {},
  ) => (
    <View style={[styles.field, row && (table && name ? styles.cell : styles.half)]}>
      {row && table && name ? null : <Text style={styles.label}>{label}</Text>}
      <TextInput
        ref={(node) => fieldRef?.(field, node)}
        value={value}
        onChangeText={change}
        editable={!disabled}
        keyboardType={stock ? "number-pad" : "decimal-pad"}
        placeholder={stock ? "0" : "0,00"}
        placeholderTextColor={theme.placeholderText}
        accessibilityLabel={name ? `${label}, ${name}` : label}
        aria-invalid={!!errors[field]}
        style={[styles.input, !!errors[field] && { borderColor: theme.error }]}
      />
      {errors[field] ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {errors[field]}
        </Text>
      ) : null}
    </View>
  );
  const price = (title: string) =>
    input(
      "Precio (USD)",
      title,
      form.sales[title]?.price ?? "",
      (text) => setSale(title, { price: text }),
      saleField("price", title),
      { row: true },
    );
  const stock = (title: string) =>
    input(
      "Existencias",
      title,
      form.sales[title]?.stock ?? "",
      (text) => setSale(title, { stock: text }),
      saleField("stock", title),
      { stock: true, row: true },
    );

  return (
    <View style={styles.box}>
      {sizeLists.length ? (
        <PillGroup
          accessibilityLabel="Tipo de talla"
          value={sizeListId ?? NONE}
          onChange={(value) => onSizeList(value === NONE ? null : value)}
          options={[
            { value: NONE, label: "Sin tallas" },
            ...sizeLists.map(({ id, name }) => ({ value: id, label: name })),
          ]}
        />
      ) : null}
      {list
        ? chips(
            activeValues(list).map(({ name }) => name),
            "sizes",
            "Talla",
          )
        : null}
      {colors.length ? (
        <PillGroup
          accessibilityLabel="Colores"
          value={withColors ? "yes" : NONE}
          onChange={(value) => {
            setColorsOpen(value === "yes");
            if (value === NONE) onChange({ ...form, colors: [] });
          }}
          options={[
            { value: NONE, label: "Sin colores" },
            { value: "yes", label: "Con colores" },
          ]}
        />
      ) : null}
      {withColors ? chips(colors, "colors", "Color") : null}
      {!all.length ? (
        canSell ? (
          <View style={styles.pair}>
            {input(
              "Precio (USD)",
              "",
              form.price,
              (text) => onChange({ ...form, price: text }),
              saleField("price", ONLY),
              { row: true },
            )}
            {stock(ONLY)}
          </View>
        ) : null
      ) : (
        <>
          {canSell ? (
            <>
              <View style={styles.switchRow}>
                <Text style={styles.switchText}>Usar el mismo precio en todas</Text>
                <AppSwitch
                  accessibilityLabel="Usar el mismo precio en todas"
                  value={form.samePrice}
                  disabled={disabled}
                  onValueChange={(samePrice) =>
                    onChange({
                      ...form,
                      samePrice,
                      // Each one starts from the common price instead of from nothing.
                      sales: samePrice
                        ? form.sales
                        : Object.fromEntries(
                            all.map(({ title }) => [
                              title,
                              {
                                price: form.sales[title]?.price || form.price,
                                stock: form.sales[title]?.stock ?? "",
                              },
                            ]),
                          ),
                    })
                  }
                />
              </View>
              {form.samePrice
                ? input(
                    "Precio (USD)",
                    "todas las variantes",
                    form.price,
                    (text) => onChange({ ...form, price: text }),
                    saleField("price", ONLY),
                  )
                : null}
            </>
          ) : null}
          {errors[""] ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {errors[""]}
            </Text>
          ) : null}
          {table && canSell ? (
            <View style={styles.headings}>
              <Text style={[styles.label, styles.headingName]}>Variante</Text>
              {form.samePrice ? null : (
                <Text style={[styles.label, styles.cell]}>Precio (USD)</Text>
              )}
              <Text style={[styles.label, styles.cell]}>Existencias</Text>
              <View style={styles.headingAction} />
            </View>
          ) : null}
          {all.map(({ title }) =>
            form.removed.includes(title) ? (
              <View key={title} style={styles.head}>
                <Text style={[styles.title, styles.off]}>{title}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Volver a poner ${title}`}
                  disabled={disabled}
                  onPress={() =>
                    onChange({ ...form, removed: form.removed.filter((other) => other !== title) })
                  }
                  style={styles.action}
                >
                  <Text style={styles.link}>Volver a poner</Text>
                </Pressable>
              </View>
            ) : (
              <View key={title} style={styles.variant}>
                <View style={[styles.head, table && styles.headTable]}>
                  <Text style={[styles.title, table && styles.titleTable]}>{title}</Text>
                  {table && canSell ? (
                    <>
                      {form.samePrice ? null : price(title)}
                      {stock(title)}
                    </>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Quitar ${title}`}
                    disabled={disabled}
                    onPress={() => onChange({ ...form, removed: [...form.removed, title] })}
                    style={styles.action}
                  >
                    <Icon name="close" size={18} color={theme.muted} />
                  </Pressable>
                </View>
                {canSell && !table ? (
                  <View style={styles.pair}>
                    {form.samePrice ? null : price(title)}
                    {stock(title)}
                  </View>
                ) : null}
              </View>
            ),
          )}
        </>
      )}
    </View>
  );
}

const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    box: { gap: 12 },
    wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      minWidth: 48,
      minHeight: 44,
      paddingHorizontal: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    chipOn: { borderColor: theme.action, backgroundColor: theme.action },
    chipText: { color: theme.text, fontSize: 15, fontWeight: "600" },
    pair: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    field: { gap: 6 },
    half: { flexGrow: 1, flexBasis: 120 },
    cell: { width: 110 },
    headings: { flexDirection: "row", gap: 8 },
    headingName: { flex: 1 },
    headingAction: { width: 44 },
    headTable: { alignItems: "flex-start" },
    titleTable: { paddingTop: 13 },
    error: { color: theme.error, fontSize: 13, lineHeight: 18 },
    label: { color: theme.text, fontSize: 13, fontWeight: "600" },
    input: { ...theme.field, paddingVertical: 11 },
    switchRow: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 12 },
    switchText: { flex: 1, color: theme.text, fontSize: 14 },
    variant: {
      gap: 4,
      paddingTop: 6,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    head: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 },
    title: { flex: 1, color: theme.text, fontSize: 15, fontWeight: "600" },
    off: { color: theme.muted, fontWeight: "400", textDecorationLine: "line-through" },
    action: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
    link: { color: theme.action, fontSize: 14, fontWeight: "600" },
  });
