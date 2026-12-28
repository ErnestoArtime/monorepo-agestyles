import { MAX_COMMENT, ratingLabel, type Rating } from "@agestyles/api-client/reviews";
import { Button, RatingStars } from "@agestyles/ui-native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { OperationList, Section } from "../components/operation-list";
import {
  ReviewCard,
  ReviewForm,
  type ManagedReview,
  type ReviewDraft,
} from "../components/review-card";
import { useBusiness } from "../context/business-context";
import { useBusinessTheme, type BusinessTheme } from "../hooks/use-business-theme";
import { useNotice } from "../hooks/use-notice";
import { serverMessage } from "../lib/admin";

type Response = {
  summary: Rating | null;
  to_answer: number;
  reviews: ManagedReview[];
  count: number;
  can_edit: boolean;
};
const PAGE = 20;

/**
 * «Opiniones» (AG-224): what buyers say of the store and of what it sold them, the unanswered
 * first. The store answers and reports; only the administration can hide one.
 */
export default function StoreReviewsScreen() {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  const { request, seller } = useBusiness();
  const [data, setData] = useState<Response | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<ReviewDraft | null>(null);
  /** Something answered or decided changes the order: the next page would skip some. */
  const [moved, setMoved] = useState(false);
  const [, setNotice] = useNotice();
  const sellerId = seller?.id;

  const load = useCallback(
    async (offset = 0) => {
      setLoading(true);
      setError("");
      try {
        const page = await request<Response>(
          `/vendor/agestyles/reviews?limit=${PAGE}&offset=${offset}`,
        );
        setMoved(false);
        setData((before) => {
          if (!offset || !before) return page;
          const known = new Set(before.reviews.map(({ id }) => id));
          return {
            ...page,
            reviews: [...before.reviews, ...page.reviews.filter(({ id }) => !known.has(id))],
          };
        });
      } catch (cause) {
        setError(serverMessage(cause, "No se pudieron cargar las opiniones."));
      } finally {
        setLoading(false);
      }
    },
    [request],
  );

  useEffect(() => {
    setData(null);
    setDraft(null);
    if (sellerId) void load();
  }, [load, sellerId]);

  async function send(review: ManagedReview, { action, text }: ReviewDraft) {
    setSaving(true);
    setError("");
    try {
      const reply = action === "reply";
      const saved = await request<{ review: ManagedReview }>(
        `/vendor/agestyles/reviews/${review.id}/${action}`,
        "POST",
        reply ? { reply: text } : { reason: text },
      );
      // It stays where it was, so the list does not jump under the finger.
      setData(
        (before) =>
          before && {
            ...before,
            to_answer: before.to_answer - (reply && !review.reply ? 1 : 0),
            reviews: before.reviews.map((row) => (row.id === review.id ? saved.review : row)),
          },
      );
      setMoved(true);
      setDraft(null);
      setNotice(reply ? "Respuesta publicada." : "Denuncia enviada a AgeStyles.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar. Inténtalo de nuevo."));
    } finally {
      setSaving(false);
    }
  }

  const open = (review: ManagedReview, action: "reply" | "report") => {
    const initial = action === "reply" ? (review.reply ?? "") : "";
    setDraft({ id: review.id, action, text: initial, initial });
  };

  return (
    <OperationList
      title="Opiniones"
      subtitle="Lo que dicen los compradores de tu tienda y de lo que les has vendido."
      loading={loading}
      error={error}
      dirty={!!draft && draft.text !== draft.initial}
      onRefresh={() => {
        setDraft(null);
        void load();
      }}
      isEmpty={!data?.reviews.length}
      empty="Todavía no tienes opiniones. Los compradores pueden dejarlas cuando reciben su pedido."
    >
      {data?.summary ? (
        <View style={styles.summary}>
          <RatingStars value={data.summary.average} label={ratingLabel(data.summary)} size={20} />
          <Text style={styles.text}>Tu tienda: {ratingLabel(data.summary)}</Text>
        </View>
      ) : null}
      {data?.reviews.length ? (
        <Section title={data.to_answer ? `Sin responder: ${data.to_answer}` : "Todo respondido"}>
          {data.reviews.map((review) => (
            <ReviewCard
              key={review.id}
              review={review}
              about={
                review.reference === "seller"
                  ? "Sobre tu tienda"
                  : (review.product_title ?? "Producto retirado")
              }
            >
              {!data.can_edit || review.hidden ? null : draft?.id === review.id ? (
                <ReviewForm
                  draft={draft}
                  label={
                    draft.action === "reply"
                      ? "Tu respuesta, que verá todo el mundo"
                      : "¿Por qué debería revisarla AgeStyles?"
                  }
                  submit={draft.action === "reply" ? "Publicar respuesta" : "Enviar denuncia"}
                  maxLength={draft.action === "reply" ? MAX_COMMENT : 500}
                  saving={saving}
                  onChange={(text) => setDraft({ ...draft, text })}
                  onSubmit={() => void send(review, draft)}
                  onCancel={() => setDraft(null)}
                />
              ) : (
                <View style={styles.actions}>
                  <Button
                    title={review.reply ? "Cambiar respuesta" : "Responder"}
                    variant={review.reply ? "secondary" : "primary"}
                    disabled={saving}
                    onPress={() => open(review, "reply")}
                  />
                  {review.can_report ? (
                    <Button
                      title="Denunciar"
                      variant="secondary"
                      disabled={saving}
                      onPress={() => open(review, "report")}
                    />
                  ) : null}
                </View>
              )}
            </ReviewCard>
          ))}
        </Section>
      ) : null}
      {data && data.reviews.length < data.count ? (
        <Button
          title="Ver más opiniones"
          variant="secondary"
          loading={loading}
          style={styles.more}
          onPress={() => void load(moved ? 0 : data.reviews.length)}
        />
      ) : null}
    </OperationList>
  );
}

const createStyles = (theme: BusinessTheme) =>
  StyleSheet.create({
    summary: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
    text: { color: theme.text, fontSize: 14, lineHeight: 20 },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 6 },
    more: { marginTop: 14 },
  });
