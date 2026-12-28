import { ratingLabel, ratingNumber, type Rating } from "@agestyles/api-client/reviews";
import { Icon } from "@agestyles/icons";
import { Button, RatingStars, useUiTheme } from "@agestyles/ui-native";
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useReviews } from "../hooks/use-reviews";

const day = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium" });

/** Stars with «4,5 · 12 opiniones» next to them; screen readers hear it once. */
export function RatingSummary({ rating }: { rating: Rating }) {
  const { color } = useUiTheme();
  return (
    <View style={styles.summary}>
      <RatingStars value={rating.average} label={ratingLabel(rating)} />
      <View aria-hidden style={styles.summary}>
        <Text style={[styles.average, { color: color.text }]}>{ratingNumber(rating.average)}</Text>
        <Text style={[styles.muted, { color: color.muted }]}>
          {rating.count} {rating.count === 1 ? "opinión" : "opiniones"}
        </Text>
      </View>
    </View>
  );
}

/** The answer of the store, under the review it belongs to. */
export function StoreReply({ text }: { text: string }) {
  const { color } = useUiTheme();
  return (
    <View style={[styles.reply, { backgroundColor: color.quietSurface }]}>
      <Text style={[styles.author, { color: color.text }]}>Respuesta de la tienda</Text>
      <Text style={[styles.body, { color: color.text }]}>{text}</Text>
    </View>
  );
}

function ReviewList({ data, more, loadingMore }: ReturnType<typeof useReviews>) {
  const { color } = useUiTheme();
  if (!data) return null;
  return (
    <>
      {data.reviews.map((review) => (
        <View key={review.id} style={[styles.review, { borderColor: color.border }]}>
          <View style={styles.head}>
            <Text style={[styles.author, { color: color.text }]}>{review.author}</Text>
            <RatingStars value={review.rating} label={`${review.rating} de 5`} size={14} />
          </View>
          <Text style={[styles.muted, { color: color.muted }]}>
            {day.format(new Date(review.created_at))}
            {review.edited ? " · Editada" : ""}
          </Text>
          {review.comment ? (
            <Text style={[styles.body, { color: color.text }]}>{review.comment}</Text>
          ) : null}
          {review.reply ? <StoreReply text={review.reply} /> : null}
        </View>
      ))}
      {data.reviews.length < data.count ? (
        <Button
          title="Ver más opiniones"
          variant="secondary"
          loading={loadingMore}
          onPress={() => void more()}
        />
      ) : null}
    </>
  );
}

/** «Opiniones» of the product page; nothing at all while there are none. */
export function ProductReviews({ reviews }: { reviews: ReturnType<typeof useReviews> }) {
  const { color } = useUiTheme();
  if (!reviews.data?.summary) return null;
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.title, { color: color.text }]}>
        Opiniones
      </Text>
      <RatingSummary rating={reviews.data.summary} />
      <ReviewList {...reviews} />
    </View>
  );
}

/** A store's average on its page; opened, its reviews. The products stay close either way. */
export function StoreReviews({ sellerId }: { sellerId: string }) {
  const { color } = useUiTheme();
  const reviews = useReviews("seller", sellerId);
  const [openFor, setOpenFor] = useState<string | null>(null);
  const summary = reviews.data?.summary;
  if (!summary) return null;
  const expanded = openFor === sellerId;
  return (
    <View style={[styles.card, { borderColor: color.border, backgroundColor: color.surface }]}>
      <Pressable
        onPress={() => setOpenFor(expanded ? null : sellerId)}
        accessibilityRole="button"
        accessibilityLabel={`Opiniones de la tienda: ${ratingLabel(summary)}`}
        accessibilityState={{ expanded }}
        aria-expanded={expanded}
        style={({ pressed }) => [styles.toggle, pressed && { opacity: 0.72 }]}
      >
        <View style={styles.flex}>
          <RatingSummary rating={summary} />
        </View>
        <Icon name={expanded ? "chevronUp" : "chevronDown"} size={19} color={color.action} />
      </Pressable>
      {expanded ? <ReviewList {...reviews} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  summary: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
  average: { fontSize: 15, fontWeight: "700" },
  muted: { fontSize: 13, lineHeight: 18 },
  section: { gap: 12, marginTop: 20, paddingHorizontal: 16 },
  title: { fontSize: 21, fontWeight: "600", letterSpacing: -0.35 },
  review: { gap: 6, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 6,
  },
  author: { fontSize: 14, fontWeight: "600" },
  body: { fontSize: 14, lineHeight: 20 },
  reply: { gap: 4, padding: 12, borderRadius: 12 },
  card: { gap: 12, padding: 12, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth },
  toggle: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 12 },
});
