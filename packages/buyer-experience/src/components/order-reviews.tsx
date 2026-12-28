import { apiMessage, explainError } from "@agestyles/api-client/error-cause";
import {
  getOrderReviews,
  MAX_COMMENT,
  saveReview,
  type OrderReviews as Reviews,
  type ReviewTarget,
} from "@agestyles/api-client/reviews";
import {
  AppSwitch,
  BottomSheet,
  Button,
  RatingInput,
  RatingStars,
  useToast,
  useUiTheme,
} from "@agestyles/ui-native";
import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { sdk } from "../config";
import { FormField } from "./account/form-field";
import { StoreReply } from "./reviews";

/** «Opinar» about each product and the store of an order that has arrived (AG-224). */
export function OrderReviews({ orderId, revision }: { orderId: string; revision: number }) {
  const { color } = useUiTheme();
  const [data, setData] = useState<Reviews | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState<ReviewTarget | null>(null);

  useEffect(() => {
    let active = true;
    setFailed(false);
    getOrderReviews(sdk.client, orderId)
      .then((result) => active && setData(result))
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [orderId, revision, attempt]);

  if (!data)
    return failed ? (
      <View style={[styles.block, { borderColor: color.border }]}>
        <Text style={[styles.note, { color: color.muted }]}>
          No se pudieron cargar tus opiniones.
        </Text>
        <Button
          title="Reintentar"
          variant="secondary"
          onPress={() => setAttempt((value) => value + 1)}
        />
      </View>
    ) : null;
  if (!data.delivered) return null;
  return (
    <View style={[styles.block, { borderColor: color.border }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: color.text }]}>
        ¿Qué te ha parecido?
      </Text>
      {data.targets.map((target) => {
        const { review } = target;
        const editable = !review || new Date(review.editable_until) > new Date();
        return (
          <View key={target.id} style={styles.target}>
            <View style={styles.row}>
              <View style={styles.name}>
                <Text style={[styles.label, { color: color.text }]}>{target.name}</Text>
                {review ? (
                  <RatingStars value={review.rating} label={`Tu nota: ${review.rating} de 5`} />
                ) : target.reference === "seller" ? (
                  <Text style={[styles.note, { color: color.muted }]}>
                    La atención y la entrega
                  </Text>
                ) : null}
              </View>
              {editable ? (
                <Button
                  title={review ? "Cambiar" : "Opinar"}
                  variant="secondary"
                  accessibilityLabel={`${review ? "Cambiar tu opinión" : "Opinar"} sobre ${target.name}`}
                  onPress={() => setEditing(target)}
                />
              ) : null}
            </View>
            {review?.comment ? (
              <Text style={[styles.note, { color: color.text }]}>{review.comment}</Text>
            ) : null}
            {review?.hidden ? (
              <Text style={[styles.note, { color: color.error }]}>
                AgeStyles ha ocultado esta opinión.
                {review.hidden_reason ? ` Motivo: ${review.hidden_reason}` : ""}
              </Text>
            ) : null}
            {review?.reply ? <StoreReply text={review.reply} /> : null}
          </View>
        );
      })}
      {editing ? (
        <ReviewSheet
          orderId={orderId}
          target={editing}
          signature={data.signature}
          onClose={() => setEditing(null)}
          onSaved={(review) => {
            setEditing(null);
            setData({
              ...data,
              targets: data.targets.map((target) =>
                target.id === editing.id ? { ...target, review } : target,
              ),
            });
          }}
        />
      ) : null}
    </View>
  );
}

function ReviewSheet({
  orderId,
  target,
  signature,
  onClose,
  onSaved,
}: {
  orderId: string;
  target: ReviewTarget;
  signature: string;
  onClose: () => void;
  onSaved: (review: NonNullable<ReviewTarget["review"]>) => void;
}) {
  const { color } = useUiTheme();
  const toast = useToast();
  const [rating, setRating] = useState(target.review?.rating ?? 0);
  const [comment, setComment] = useState(target.review?.comment ?? "");
  const [anonymous, setAnonymous] = useState(target.review?.anonymous ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setSaving(true);
    setError("");
    try {
      const { review } = await saveReview(sdk.client, {
        order_id: orderId,
        reference: target.reference,
        reference_id: target.id,
        rating,
        comment,
        anonymous,
      });
      toast.show(target.review ? "Opinión actualizada" : "Gracias por tu opinión");
      onSaved(review);
    } catch (cause) {
      // Said inside the sheet: a toast would be behind it, and what was written must stay.
      setError(
        apiMessage(cause) ??
          explainError(cause, "No se pudo guardar tu opinión. Inténtalo de nuevo."),
      );
      setSaving(false);
    }
  }

  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={target.reference === "seller" ? `Opinar sobre ${target.name}` : target.name}
      footer={
        <Button
          title={target.review ? "Guardar cambios" : "Publicar opinión"}
          disabled={!rating}
          loading={saving}
          onPress={() => void save()}
        />
      }
    >
      <View style={styles.form}>
        <RatingInput value={rating} onChange={setRating} />
        <FormField
          label="Comentario (opcional)"
          value={comment}
          onChangeText={setComment}
          multiline
          maxLength={MAX_COMMENT}
          placeholder="Qué te gustó y qué mejorarías"
          style={styles.comment}
        />
        <Text style={[styles.note, { color: color.muted, textAlign: "right" }]}>
          {comment.length} de {MAX_COMMENT}
        </Text>
        <View style={styles.row}>
          <View style={styles.name}>
            <Text style={[styles.label, { color: color.text }]}>Sin mi nombre</Text>
            <Text style={[styles.note, { color: color.muted }]}>
              Se publicará como «{anonymous ? "Comprador" : signature}».
            </Text>
          </View>
          <AppSwitch
            value={anonymous}
            onValueChange={setAnonymous}
            accessibilityLabel="Publicar sin mi nombre"
          />
        </View>
        {error ? (
          <Text accessibilityRole="alert" style={[styles.note, { color: color.error }]}>
            {error}
          </Text>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  block: { gap: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 16, fontWeight: "600" },
  target: { gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  name: { flex: 1, minWidth: 0, gap: 4 },
  label: { fontSize: 15, fontWeight: "600" },
  note: { fontSize: 14, lineHeight: 20 },
  form: { gap: 12 },
  comment: { minHeight: 110, paddingVertical: 12, textAlignVertical: "top" },
});
