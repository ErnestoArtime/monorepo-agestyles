import {
  ACCENTS,
  ACCENT_LABEL,
  CARDS,
  CARD_LABEL,
  DEFAULT_TEMPLATE,
  HEADERS,
  HEADER_LABEL,
  STRUCTURES,
  STRUCTURE_HINT,
  STRUCTURE_LABEL,
  customAccentPairs,
  effectiveCard,
  isDefaultTemplate,
  type StoreTemplate,
} from "@agestyles/api-client/store-template";
import { palette, storeAccents } from "@agestyles/design-tokens";
import { Stack } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme, type BusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { serverMessage } from "../lib/admin";

type Response = { template: StoreTemplate; can_edit: boolean };

const SAMPLE = ["Producto uno", "Producto dos", "Producto tres", "Producto cuatro"];
/** Where «Color de mi marca» starts: the platform blue, which the store then replaces. */
const BRAND_START = palette.nightBlue;

/** The brand color's problem in Spanish, or "" when it can be used (AG-125). */
function brandColorProblem(template: StoreTemplate): string {
  if (template.accent !== "propio") return "";
  try {
    customAccentPairs(template.color ?? "");
    return "";
  } catch (cause) {
    return cause instanceof Error ? cause.message : "Revisa el color.";
  }
}

/**
 * «Diseño» (AG-80): the store picks one option on each of four axes and sees a
 * preview before saving. Every combination is a checked design, so there is nothing to break.
 */
export default function StoreTemplateScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request } = useBusiness();
  const [saved, setSaved] = useState<StoreTemplate | null>(null);
  const [draft, setDraft] = useState<StoreTemplate>(DEFAULT_TEMPLATE);
  const [canEdit, setCanEdit] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useNotice();

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await request<Response>("/vendor/agestyles/store-template");
      setSaved(data.template);
      setDraft(data.template);
      setCanEdit(data.can_edit);
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo cargar el diseño de tu tienda."));
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(next: StoreTemplate) {
    setSaving(true);
    setError("");
    try {
      const data = await request<Response>("/vendor/agestyles/store-template", "POST", next);
      setSaved(data.template);
      setDraft(data.template);
      setNotice("Diseño guardado. Tus clientes lo verán en unos minutos.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar el diseño."));
    } finally {
      setSaving(false);
    }
  }

  const changed = saved !== null && JSON.stringify(saved) !== JSON.stringify(draft);
  const colorProblem = brandColorProblem(draft);
  const card = effectiveCard(draft);

  function options<T extends string>(
    title: string,
    key: keyof StoreTemplate,
    values: readonly T[],
    labels: Record<T, string>,
  ) {
    return (
      <View style={styles.field}>
        <Text style={styles.label}>{title}</Text>
        <View style={styles.chips}>
          {values.map((value) => {
            const selected = draft[key] === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityState={{ selected, disabled: !canEdit }}
                disabled={!canEdit}
                onPress={() => {
                  const next = { ...draft, [key]: value } as StoreTemplate;
                  // Only «Color de mi marca» carries a color code.
                  if (key === "accent") {
                    if (value === "propio") next.color = draft.color ?? BRAND_START;
                    else delete next.color;
                  }
                  setDraft(next);
                }}
                style={[styles.chip, selected && styles.chipSelected]}
              >
                {key === "accent" ? <AccentDot accent={value} color={draft.color} /> : null}
                <Text style={styles.chipText}>{labels[value]}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  }

  return (
    <OperationList
      title="Diseño"
      subtitle="Elige cómo se ve tu página para tus clientes."
      loading={loading && !saved}
      error={error}
      onRefresh={() => void load()}
      save={
        canEdit
          ? {
              dirty: changed,
              saving,
              onSave: () => void save(draft),
              problem: colorProblem ? "Revisa el código del color" : undefined,
            }
          : undefined
      }
    >
      <Stack.Screen options={{ title: "Diseño" }} />
      {notice ? (
        <Text accessibilityRole="alert" style={styles.notice}>
          {notice}
        </Text>
      ) : null}
      {saved ? (
        <>
          <Section icon="eye" title="Vista previa">
            <View style={styles.form}>
              <Preview template={draft} theme={theme} />
              <Text style={styles.hint}>
                Es una muestra: tu página usa tu logo, tu portada y tus productos reales. Si no
                tienes portada o logo, se usa la variante más cercana.
              </Text>
            </View>
          </Section>
          <Section icon="monitor" title="Elige tu diseño">
            <View style={styles.form}>
              {options("Estructura", "structure", STRUCTURES, STRUCTURE_LABEL)}
              <Text style={styles.hint}>{STRUCTURE_HINT[draft.structure]}</Text>
              {options("Color", "accent", ACCENTS, ACCENT_LABEL)}
              {draft.accent === "propio" ? (
                <View style={styles.field}>
                  <Text style={styles.label}>Código del color</Text>
                  <View style={styles.colorRow}>
                    <View
                      style={[
                        styles.swatch,
                        { backgroundColor: colorProblem ? theme.quietSurface : draft.color },
                      ]}
                    />
                    <TextInput
                      value={draft.color ?? ""}
                      onChangeText={(text) => setDraft({ ...draft, color: text.trim() })}
                      editable={canEdit}
                      autoCapitalize="characters"
                      autoCorrect={false}
                      maxLength={7}
                      placeholder="#1F6B45"
                      placeholderTextColor={theme.placeholderText}
                      accessibilityLabel="Código del color de tu marca"
                      style={[theme.field, styles.colorInput]}
                    />
                  </View>
                  <Text
                    accessibilityLiveRegion="polite"
                    style={[styles.hint, colorProblem ? { color: theme.error } : null]}
                  >
                    {colorProblem ||
                      "Se comprueba que se lea bien en modo claro y oscuro. En modo oscuro se usa un tono más claro del mismo color."}
                  </Text>
                </View>
              ) : null}
              {options("Tarjeta de producto", "card", CARDS, CARD_LABEL)}
              {card !== draft.card ? (
                <Text style={styles.hint}>
                  Con «{STRUCTURE_LABEL[draft.structure]}» los productos van siempre en horizontal.
                </Text>
              ) : null}
              {options("Cabecera", "header", HEADERS, HEADER_LABEL)}
              {canEdit ? (
                isDefaultTemplate(draft) ? null : (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setDraft(DEFAULT_TEMPLATE)}
                    style={styles.toggle}
                  >
                    <Text style={styles.toggleText}>Volver al diseño original</Text>
                  </Pressable>
                )
              ) : (
                <Text style={styles.hint}>
                  Solo el titular o quien gestiona la tienda puede cambiar el diseño.
                </Text>
              )}
            </View>
          </Section>
        </>
      ) : null}
    </OperationList>
  );
}

/** The color itself next to its name (AG-210): «Granate» alone says little. */
function AccentDot({ accent, color }: { accent: string; color?: string }) {
  const theme = useBusinessTheme();
  let fill: string = BRAND_START;
  if (accent !== "propio")
    fill = storeAccents[accent as keyof typeof storeAccents][theme.scheme].action;
  else if (/^#[0-9a-f]{6}$/i.test(color ?? "")) fill = color!;
  return (
    <View
      style={{
        width: 20,
        height: 20,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: theme.border,
        backgroundColor: fill,
      }}
    />
  );
}

/** A small stand-in of the public page, drawn with the same four choices. */
function Preview({ template, theme }: { template: StoreTemplate; theme: BusinessTheme }) {
  // A brand color that does not pass yet previews as the default blue until it is fixed.
  const accent =
    template.accent === "propio"
      ? (() => {
          try {
            return customAccentPairs(template.color ?? "")[theme.scheme];
          } catch {
            return storeAccents.azul[theme.scheme];
          }
        })()
      : storeAccents[template.accent][theme.scheme];
  const card = effectiveCard(template);
  const list = card === "horizontal";
  const bannerHeight =
    template.structure === "escaparate" ? 72 : template.structure === "vitrina" ? 44 : 22;
  const showBanner = template.structure !== "menu";
  const columns = list ? 1 : 2;
  const imageRatio = card === "cuadrada" ? 1 : 0.75;
  const centered = template.header === "centrado";
  const logo = template.header !== "texto";
  const base = {
    box: { borderWidth: 1, borderColor: theme.border, borderRadius: 12, overflow: "hidden" },
    block: { backgroundColor: theme.quietSurface },
  } as const;
  return (
    <View
      accessible
      accessibilityLabel={`Vista previa: ${STRUCTURE_LABEL[template.structure]}, color ${ACCENT_LABEL[template.accent]}, tarjeta ${CARD_LABEL[card].toLowerCase()}, ${HEADER_LABEL[template.header].toLowerCase()}`}
      style={[base.box, { backgroundColor: theme.surface }]}
    >
      {showBanner ? <View style={[base.block, { height: bannerHeight }]} /> : null}
      <View
        style={{
          flexDirection: centered ? "column" : "row",
          alignItems: "center",
          gap: 8,
          padding: 10,
        }}
      >
        {logo ? (
          <View
            style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: accent.action }}
          />
        ) : null}
        <Text style={{ color: theme.text, fontWeight: "700", fontSize: 14 }}>Mi tienda</Text>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 10, paddingTop: 0 }}>
        {SAMPLE.slice(0, list ? 3 : 4).map((name) => (
          <View
            key={name}
            style={{
              width: columns === 1 ? "100%" : "48%",
              flexDirection: list ? "row" : "column",
              alignItems: list ? "center" : "stretch",
              gap: 8,
            }}
          >
            <View
              style={[
                base.block,
                list
                  ? { width: 36, height: 36 }
                  : { width: "100%", aspectRatio: imageRatio, borderRadius: 6 },
              ]}
            />
            <View style={{ flex: list ? 1 : undefined, gap: 2 }}>
              <Text style={{ color: theme.text, fontSize: 11 }}>{name}</Text>
              <Text
                style={{
                  color: template.structure === "menu" ? accent.action : theme.muted,
                  fontSize: 11,
                  fontWeight: "600",
                }}
              >
                12,00 USD
              </Text>
            </View>
            <View
              style={{
                backgroundColor: accent.action,
                borderRadius: 999,
                paddingVertical: 4,
                paddingHorizontal: 8,
                alignSelf: list ? "center" : "flex-start",
              }}
            >
              <Text style={{ color: accent.onAction, fontSize: 10, fontWeight: "600" }}>
                Agregar
              </Text>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

const createStyles = (theme: BusinessTheme) =>
  StyleSheet.create({
    notice: { color: theme.successText, fontSize: 14, lineHeight: 20, marginBottom: 12 },
    form: { padding: 14, gap: 12 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    label: { color: theme.text, fontSize: 15, fontWeight: "600" },
    field: { gap: 8 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 14,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    chipSelected: {
      borderColor: theme.action,
      borderWidth: 2,
      backgroundColor: theme.selectedSurface,
    },
    chipText: { color: theme.text, fontSize: 14 },
    toggle: { paddingVertical: 10, paddingHorizontal: 4 },
    toggleText: { color: theme.action, fontWeight: "600", fontSize: 14 },
    colorRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    swatch: {
      width: 44,
      height: 44,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
    },
    colorInput: { flex: 1, maxWidth: 200 },
  });
