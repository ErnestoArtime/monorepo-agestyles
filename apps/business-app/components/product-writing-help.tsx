import { writingInput } from "../lib/ai-product-input";
import { useState, type Dispatch, type SetStateAction } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Button, PillGroup } from "@agestyles/ui-native";
import { Icon } from "@agestyles/icons";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme } from "../hooks/use-business-theme";
import { useResponsive } from "../hooks/use-responsive";
import { aiErrorMessage } from "../lib/ai-errors";
import { buildProductCopyDraft, type ProductCopyTone } from "@agestyles/domain/product-copy";
/** What the server says AI Studio can do for this member (AG-27). */
export type AiStatus = {
  allowed: boolean;
  describe: boolean;
  remove_background: boolean;
  studio_photo?: boolean;
  /** Web search with visible sources (AG-38); absent on older servers. */
  research?: boolean;
  used: number;
  limit: number;
};

/** Result of «Buscar datos en internet»: what was searched and which page backs each fact. */
type WebResearch = {
  searched: boolean;
  query: string;
  note: string;
  facts: { text: string; source: number }[];
  sources: { title: string; url: string }[];
};

export const TONE_OPTIONS: { value: ProductCopyTone; label: string }[] = [
  { value: "commercial", label: "Comercial" },
  { value: "technical", label: "Técnico" },
  { value: "direct", label: "Directo" },
];

export function ProductWritingHelp({
  title,
  description,
  brand,
  category,
  cover,
  tone,
  setTone,
  setTitle,
  setDescription,
  ai,
  aiBusy,
  setAiBusy,
  setAi,
  disabled,
}: {
  title: string;
  description: string;
  brand: string;
  category: string;
  cover?: string | null;
  tone: ProductCopyTone;
  setTone: (tone: ProductCopyTone) => void;
  setTitle: (title: string) => void;
  setDescription: Dispatch<SetStateAction<string>>;
  ai: AiStatus | null;
  aiBusy: string | null;
  setAiBusy: (value: string | null) => void;
  setAi: Dispatch<SetStateAction<AiStatus | null>>;
  disabled: boolean;
}) {
  const { request } = useBusiness();
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { isWideWeb } = useResponsive();
  const [showAiHelp, setShowAiHelp] = useState(false);
  const [aiNotice, setAiNotice] = useState("");
  const [suggestion, setSuggestion] = useState<{ title: string; description: string } | null>(null);
  const [review, setReview] = useState<{ rule: string; detail: string }[]>([]);
  const [research, setResearch] = useState<WebResearch | null>(null);
  const [addedFacts, setAddedFacts] = useState<number[]>([]);
  const aiLeft = ai ? Math.max(ai.limit - ai.used, 0) : 0;
  const canDescribe = !!ai?.allowed && ai.describe && aiLeft > 0;
  const canResearch = !!ai?.allowed && !!ai.research && aiLeft > 0;

  async function suggestWithAi() {
    setAiBusy("describe");
    setAiNotice("");
    try {
      const result = await request<{
        draft: { title: string; description: string };
        used_image: boolean;
        review?: { rule: string; detail: string }[];
      }>("/vendor/agestyles/ai-studio/describe", "POST", {
        ...writingInput(title, brand, category),
        tone,
        ...(description.trim() ? { notes: description.trim().slice(0, 600) } : {}),
        ...(cover ? { image_url: cover } : {}),
      });
      setSuggestion(result.draft);
      setReview(result.review ?? []);
      if (cover && !result.used_image) {
        setAiNotice("La IA no pudo leer la foto; la propuesta usa solo los datos de la ficha.");
      }
      setAi((current) => (current ? { ...current, used: current.used + 1 } : current));
    } catch (cause) {
      setAiNotice(
        aiErrorMessage(cause, "La IA no pudo preparar la propuesta. Inténtalo más tarde."),
      );
      setAi((current) => (current ? { ...current, used: current.used + 1 } : current));
    } finally {
      setAiBusy(null);
    }
  }

  async function searchWeb() {
    setAiBusy("research");
    setAiNotice("");
    setAddedFacts([]);
    try {
      const result = await request<WebResearch>(
        "/vendor/agestyles/ai-studio/research",
        "POST",
        writingInput(title, brand, category),
      );
      setResearch(result);
    } catch (cause) {
      setResearch(null);
      const message = String((cause as { message?: string })?.message ?? "");
      setAiNotice(
        message.includes("Product search")
          ? "La búsqueda en internet no está disponible ahora. Inténtalo más tarde."
          : aiErrorMessage(cause, "No se pudo buscar en internet. Inténtalo más tarde."),
      );
    } finally {
      setAi((current) => (current ? { ...current, used: current.used + 1 } : current));
      setAiBusy(null);
    }
  }
  /** A found fact only enters the description when the person adds it, after checking its source. */
  function addFact(index: number, text: string) {
    setDescription((current) => (current.trim() ? `${current.trim()}\n${text}` : text));
    setAddedFacts((current) => [...current, index]);
  }

  return (
    <View style={styles.group} pointerEvents={disabled ? "none" : "auto"}>
      <View style={styles.helper}>
        <View style={styles.helperHead}>
          <Icon name="sliders" size={16} color={theme.action} />
          <Text style={styles.helperTitle}>Ayuda para escribir</Text>
          {isWideWeb && (canDescribe || canResearch) ? (
            <Pressable
              accessibilityRole="button"
              aria-expanded={showAiHelp}
              onPress={() => setShowAiHelp((open) => !open)}
              style={styles.aiHelpAction}
            >
              <Text style={styles.link}>Cómo funciona la IA</Text>
            </Pressable>
          ) : null}
        </View>
        <PillGroup
          accessibilityLabel="Estilo del texto"
          value={tone}
          onChange={setTone}
          options={TONE_OPTIONS}
        />
        {canDescribe ? (
          <>
            <Button
              icon="send"
              title={aiBusy === "describe" ? "La IA está escribiendo…" : "Sugerir con IA"}
              loading={aiBusy === "describe"}
              disabled={disabled || !title.trim() || !!aiBusy}
              onPress={() => void suggestWithAi()}
            />
            {!isWideWeb || showAiHelp ? (
              <Text style={styles.hint}>
                Mira la portada y los datos de la ficha. Lo que escribas en la descripción se usa
                como datos confirmados. Quedan {aiLeft} usos este mes.
              </Text>
            ) : null}
          </>
        ) : null}
        {canResearch ? (
          <>
            <Button
              icon="search"
              variant="secondary"
              title={aiBusy === "research" ? "Buscando en internet…" : "Buscar datos en internet"}
              loading={aiBusy === "research"}
              disabled={disabled || !title.trim() || !!aiBusy}
              onPress={() => void searchWeb()}
            />
            {!isWideWeb || showAiHelp ? (
              <Text style={styles.hint}>
                Busca el producto en internet con su nombre, marca y tipo (sin tus notas) y muestra
                las páginas de donde sale cada dato. Tú decides cuáles añadir. Cuenta como un uso.
              </Text>
            ) : null}
          </>
        ) : null}
        <Pressable
          onPress={() => {
            setReview([]);
            setSuggestion({
              title,
              description: buildProductCopyDraft({ name: title, brand, category, tone }),
            });
          }}
          disabled={!title.trim()}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.textAction,
            !title.trim() && styles.disabled,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.link}>
            {canDescribe
              ? "O montar un texto básico con nombre, marca y tipo"
              : "Montar un texto básico con nombre, marca y tipo"}
          </Text>
        </Pressable>
        {isWideWeb && (canDescribe || canResearch) && !title.trim() ? (
          <Text style={styles.hint}>Escribe el nombre para activar la IA.</Text>
        ) : null}
        {aiNotice ? (
          <Text accessibilityRole="alert" style={styles.aiNotice}>
            {aiNotice}
          </Text>
        ) : null}
      </View>
      {research ? (
        <View style={styles.suggestion}>
          <Text style={styles.suggestionLabel}>
            {research.searched
              ? `Se buscó en internet: «${research.query}»`
              : "No se encontró nada en internet"}
          </Text>
          <Text style={styles.suggestionText}>{research.note}</Text>
          {research.facts.map((fact, index) => (
            <View key={`${index}-${fact.text}`} style={styles.fact}>
              <Text style={styles.suggestionText}>
                {fact.text} <Text style={styles.hint}>[fuente {fact.source}]</Text>
              </Text>
              <Button
                variant="secondary"
                title={addedFacts.includes(index) ? "Añadido" : "Añadir a la descripción"}
                disabled={addedFacts.includes(index)}
                onPress={() => addFact(index, fact.text)}
              />
            </View>
          ))}
          {research.sources.length ? (
            <View style={styles.fact}>
              <Text style={styles.suggestionLabel}>Fuentes · ábrelas para comprobar</Text>
              {research.sources.map((source, index) => (
                <Pressable
                  key={source.url}
                  onPress={() => {
                    if (/^https?:\/\//.test(source.url)) void Linking.openURL(source.url);
                  }}
                  accessibilityRole="link"
                  accessibilityLabel={`Fuente ${index + 1}: ${source.title}`}
                  style={styles.textAction}
                >
                  <Text style={styles.link} numberOfLines={2}>
                    {index + 1}. {source.title}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Pressable
            onPress={() => setResearch(null)}
            accessibilityRole="button"
            style={styles.textAction}
          >
            <Text style={styles.mutedLink}>Cerrar resultados</Text>
          </Pressable>
        </View>
      ) : null}
      {suggestion ? (
        <View style={styles.suggestion}>
          <Text style={styles.suggestionLabel}>Propuesta · revisa antes de usar</Text>
          <Text style={styles.suggestionTitle}>{suggestion.title}</Text>
          <Text style={styles.suggestionText}>{suggestion.description}</Text>
          {review.length ? (
            <Text accessibilityRole="alert" style={styles.aiNotice}>
              Revisa antes de usar: la propuesta añade datos que no están en tu ficha (
              {review.map((item) => `${item.rule}: ${item.detail}`).join("; ")}).
            </Text>
          ) : null}
          <View style={styles.row}>
            <Button
              variant="secondary"
              title="Usar nombre"
              onPress={() => setTitle(suggestion.title)}
              style={styles.flex}
            />
            <Button
              title="Usar texto"
              onPress={() => setDescription(suggestion.description)}
              style={styles.flex}
            />
          </View>
          <Pressable
            onPress={() => setSuggestion(null)}
            accessibilityRole="button"
            style={styles.textAction}
          >
            <Text style={styles.mutedLink}>Descartar propuesta</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}
const createStyles = (theme: ReturnType<typeof useBusinessTheme>) =>
  StyleSheet.create({
    group: { gap: 10 },
    link: { color: theme.action, fontSize: 14, fontWeight: "600" },
    mutedLink: { color: theme.muted, fontSize: 13 },
    hint: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    row: { flexDirection: "row", gap: 10 },
    flex: { flex: 1 },
    helper: {
      gap: 10,
      padding: 12,
      borderRadius: 12,
      backgroundColor: theme.background,
    },
    helperHead: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
    helperTitle: { color: theme.text, fontSize: 14, fontWeight: "700" },
    aiHelpAction: { marginLeft: "auto", minHeight: 36, justifyContent: "center" },
    textAction: { minHeight: 36, justifyContent: "center", alignSelf: "flex-start" },
    aiNotice: { color: theme.text, fontSize: 13, lineHeight: 18 },
    suggestion: {
      gap: 8,
      padding: 14,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.action,
    },
    fact: { gap: 6, paddingTop: 8 },
    suggestionLabel: { color: theme.muted, fontSize: 12, fontWeight: "600" },
    suggestionTitle: { color: theme.text, fontSize: 16, fontWeight: "700" },
    suggestionText: { color: theme.text, fontSize: 14, lineHeight: 21 },
    pressed: { opacity: 0.7 },
    disabled: { opacity: 0.45 },
  });
