import type { PublicReview } from "@agestyles/api-client/reviews";
import { Button, RatingStars, StatusBadge } from "@agestyles/ui-native";
import type { ReactNode } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useBusinessTheme, type BusinessTheme } from "../hooks/use-business-theme";
import { shortDate } from "../lib/admin";

/** A review as the store and the administration get it (AG-224). */
export type ManagedReview = PublicReview & {
  reference: "product" | "seller";
  product_title: string | null;
  hidden: boolean;
  moderation_reason: string | null;
  reported: boolean;
  report_reason: string | null;
  can_report: boolean;
};
export type ReviewDraft = { id: string; action: string; text: string; initial: string };

/** One review with its state; what can be done with it goes below. */
export function ReviewCard({
  review,
  about,
  children,
}: {
  review: ManagedReview;
  about: string;
  children?: ReactNode;
}) {
  const styles = createStyles(useBusinessTheme());
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <RatingStars value={review.rating} label={`${review.rating} de 5`} />
        {review.hidden ? <StatusBadge label="Oculta" tone="error" icon="eyeOff" /> : null}
        {review.reported ? <StatusBadge label="Denunciada" tone="warning" icon="alert" /> : null}
      </View>
      <Text style={styles.about}>{about}</Text>
      <Text style={styles.muted}>
        {review.author} · {shortDate(review.created_at)}
        {review.edited ? " · Editada" : ""}
      </Text>
      {review.comment ? <Text style={styles.text}>{review.comment}</Text> : null}
      {review.reply ? (
        <View style={styles.reply}>
          <Text style={styles.muted}>Respuesta de la tienda</Text>
          <Text style={styles.text}>{review.reply}</Text>
        </View>
      ) : null}
      {review.reported ? (
        <Text style={styles.muted}>Motivo de la denuncia: {review.report_reason}</Text>
      ) : null}
      {review.moderation_reason ? (
        <Text style={styles.muted}>
          {review.hidden ? "Ocultada" : "Revisada"} por AgeStyles: {review.moderation_reason}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

/** The text an action needs: the answer, or the reason. Only one is open at a time. */
export function ReviewForm({
  draft,
  label,
  submit,
  maxLength,
  saving,
  onChange,
  onSubmit,
  onCancel,
}: {
  draft: ReviewDraft;
  label: string;
  submit: string;
  maxLength: number;
  saving: boolean;
  onChange: (text: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const theme = useBusinessTheme();
  const styles = createStyles(theme);
  return (
    <View style={styles.form}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={draft.text}
        onChangeText={onChange}
        multiline
        autoFocus
        maxLength={maxLength}
        accessibilityLabel={label}
        placeholderTextColor={theme.muted}
        style={styles.input}
      />
      <View style={styles.actions}>
        <Button
          title={submit}
          loading={saving}
          disabled={!draft.text.trim() || draft.text === draft.initial}
          onPress={onSubmit}
        />
        <Button title="Cancelar" variant="secondary" disabled={saving} onPress={onCancel} />
      </View>
    </View>
  );
}

const createStyles = (theme: BusinessTheme) =>
  StyleSheet.create({
    card: {
      padding: 14,
      gap: 6,
      borderBottomColor: theme.border,
      borderBottomWidth: StyleSheet.hairlineWidth,
    },
    head: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
    about: { color: theme.text, fontSize: 15, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    text: { color: theme.text, fontSize: 14, lineHeight: 20 },
    reply: { gap: 2, padding: 10, borderRadius: 10, backgroundColor: theme.quietSurface },
    form: { gap: 8, marginTop: 6 },
    label: { color: theme.text, fontSize: 14, fontWeight: "600" },
    input: { ...theme.field, minHeight: 84, paddingVertical: 10, textAlignVertical: "top" },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  });
