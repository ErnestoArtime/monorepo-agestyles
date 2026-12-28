import { Button, PillGroup } from "@agestyles/ui-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { OperationList, Section } from "../../components/operation-list";
import {
  ReviewCard,
  ReviewForm,
  type ManagedReview,
  type ReviewDraft,
} from "../../components/review-card";
import { useAdmin } from "../../context/admin-context";
import { useNotice } from "../../hooks/use-notice";
import { adminError, serverMessage } from "../../lib/admin";

type Review = ManagedReview & { seller_name: string | null; order_number: number | null };
type Response = { reviews: Review[]; count: number };

const PAGE = 20;
const FILTERS = [
  { value: "all", label: "Todas" },
  { value: "reported", label: "Denunciadas" },
  { value: "hidden", label: "Ocultas" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];
const EMPTY: Record<Filter, string> = {
  all: "Todavía no hay opiniones.",
  reported: "No hay denuncias por revisar.",
  hidden: "No hay opiniones ocultas.",
};

/**
 * Administración → «Opiniones» (AG-224): the ones stores reported go first. Hiding one, showing
 * it again or keeping it after a report always needs a reason, which store and buyer can read.
 */
export default function AdminReviewsScreen() {
  const { adminRequest } = useAdmin();
  const [filter, setFilter] = useState<Filter>("all");
  const [data, setData] = useState<Response | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<ReviewDraft | null>(null);
  /** Something answered or decided changes the order: the next page would skip some. */
  const [moved, setMoved] = useState(false);
  const [, setNotice] = useNotice();
  const asked = useRef(0);

  const load = useCallback(
    async (offset = 0) => {
      const turn = ++asked.current;
      setLoading(true);
      setError("");
      try {
        const page = await adminRequest<Response>(
          `/admin/agestyles/reviews?filter=${filter}&limit=${PAGE}&offset=${offset}`,
        );
        // A slower answer for the filter just left must not replace this one.
        if (turn !== asked.current) return;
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
        if (turn === asked.current)
          setError(adminError(cause, "No se pudieron cargar las opiniones."));
      } finally {
        if (turn === asked.current) setLoading(false);
      }
    },
    [adminRequest, filter],
  );

  useEffect(() => {
    setData(null);
    setDraft(null);
    void load();
  }, [load]);

  async function decide(review: Review, { action, text }: ReviewDraft) {
    setSaving(true);
    setError("");
    try {
      const saved = await adminRequest<{ review: Review }>(
        `/admin/agestyles/reviews/${review.id}`,
        "POST",
        { action, reason: text },
      );
      setData(
        (before) =>
          before && {
            ...before,
            reviews: before.reviews.map((row) => (row.id === review.id ? saved.review : row)),
          },
      );
      setMoved(true);
      setDraft(null);
      setNotice(action === "hide" ? "Opinión oculta." : "La opinión se ve en la Tienda.");
    } catch (cause) {
      setError(serverMessage(cause, "No se pudo guardar la decisión."));
    } finally {
      setSaving(false);
    }
  }

  const open = (review: Review, action: "hide" | "show") =>
    setDraft({ id: review.id, action, text: "", initial: "" });

  return (
    <OperationList
      title="Opiniones"
      subtitle="Lo que escriben los compradores. Las denunciadas por las tiendas van primero."
      loading={loading}
      error={error}
      dirty={!!draft?.text}
      onRefresh={() => {
        setDraft(null);
        void load();
      }}
      isEmpty={!data?.reviews.length}
      empty={EMPTY[filter]}
    >
      <PillGroup
        accessibilityLabel="Qué opiniones ver"
        options={[...FILTERS]}
        value={filter}
        onChange={setFilter}
      />
      {data?.reviews.length ? (
        <Section title={`${data.count} ${data.count === 1 ? "opinión" : "opiniones"}`}>
          {data.reviews.map((review) => (
            <ReviewCard
              key={review.id}
              review={review}
              about={[
                review.reference === "seller"
                  ? `Sobre la tienda ${review.seller_name ?? ""}`.trim()
                  : `${review.product_title ?? "Producto retirado"} · ${review.seller_name ?? "Tienda"}`,
                review.order_number ? `Pedido #${review.order_number}` : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              {draft?.id === review.id ? (
                <ReviewForm
                  draft={draft}
                  label={
                    draft.action === "hide"
                      ? "Motivo para ocultarla"
                      : review.hidden
                        ? "Motivo para volver a mostrarla"
                        : "Motivo para mantenerla"
                  }
                  submit={
                    draft.action === "hide"
                      ? "Ocultar"
                      : review.hidden
                        ? "Volver a mostrar"
                        : "Mantener"
                  }
                  maxLength={500}
                  saving={saving}
                  onChange={(text) => setDraft({ ...draft, text })}
                  onSubmit={() => void decide(review, draft)}
                  onCancel={() => setDraft(null)}
                />
              ) : (
                <View style={styles.actions}>
                  {review.hidden ? (
                    <Button
                      title="Volver a mostrar"
                      variant="secondary"
                      disabled={saving}
                      onPress={() => open(review, "show")}
                    />
                  ) : (
                    <Button
                      title="Ocultar"
                      variant="secondary"
                      disabled={saving}
                      onPress={() => open(review, "hide")}
                    />
                  )}
                  {review.reported && !review.hidden ? (
                    <Button
                      title="Mantener"
                      variant="secondary"
                      disabled={saving}
                      onPress={() => open(review, "show")}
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

const styles = StyleSheet.create({
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 6 },
  more: { marginTop: 14 },
});
