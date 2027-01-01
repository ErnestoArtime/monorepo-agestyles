import { mediaVariant } from "@agestyles/api-client/media";
import { formatPrice, lineAmount } from "../lib/format-price";
import { Icon } from "@agestyles/icons";
import { PriceNow, Stepper, useUiTheme } from "@agestyles/ui-native";
import type { HttpTypes } from "@medusajs/types";
import { Image } from "expo-image";
import React, { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

interface CartItemProps {
  item: HttpTypes.StoreCartLineItem;
  /** Why this line costs less than normal: a sale or its quantity (AG-225). */
  discount?: { before: number; note: string } | null;
  currencyCode?: string;
  /** Why it cannot be bought as it is: sold out, or fewer units left (AG-255). */
  problem?: { left: number; note: string };
  onSimilar?: () => void;
  onOpen?: () => void;
  /** Resolves when the cart has answered, also if it could not change it. */
  onUpdateQuantity: (quantity: number) => Promise<void>;
  onRemove: () => void;
}

/** Cart row (reference POS style): thumbnail, name, variant, price and compact stepper. */
export const CartItem = React.memo(function CartItem({
  item,
  discount,
  currencyCode,
  problem,
  onSimilar,
  onOpen,
  onUpdateQuantity,
  onRemove,
}: CartItemProps) {
  const { color } = useUiTheme();
  const title = item.product_title || item.title;
  const thumbnail = item.thumbnail || item.variant?.product?.thumbnail;
  const variant =
    item.variant_title && item.variant_title !== "Default" ? item.variant_title : null;

  // Several quick taps are one change to the last number (AG-197), and the cart sends them one
  // after another. When it has answered, also with an error, the number is again the cart's.
  const [wanted, setWanted] = useState<number | null>(null);
  const taps = useRef(0);
  const quantity = wanted ?? item.quantity;
  const change = (next: number) => {
    const tap = ++taps.current;
    setWanted(next);
    void onUpdateQuantity(next).finally(() => {
      if (tap === taps.current) setWanted(null);
    });
  };
  // The amount shown is still that of the quantity before: dimmed until the cart says the new one.
  const settling = wanted !== null && wanted !== item.quantity;

  return (
    <View
      style={[
        styles.row,
        { borderColor: problem ? color.error : color.border, backgroundColor: color.surface },
      ]}
    >
      <Pressable
        disabled={!onOpen}
        accessibilityRole={onOpen ? "button" : undefined}
        accessibilityLabel={"Ver " + title}
        onPress={onOpen}
        style={({ pressed }) => [styles.product, { opacity: pressed ? 0.65 : 1 }]}
      >
        <View style={[styles.thumb, { backgroundColor: color.placeholder }]}>
          {thumbnail ? (
            <Image
              source={{ uri: mediaVariant(thumbnail, 400) }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
            />
          ) : (
            <Icon name="package" size={22} color={color.muted} />
          )}
        </View>
        <View style={styles.info}>
          <View style={styles.topLine}>
            <Text style={[styles.title, { color: color.text }]} numberOfLines={2}>
              {title}
            </Text>
            {discount ? (
              <PriceNow
                price={formatPrice(lineAmount(item), currencyCode)}
                previousPrice={formatPrice(discount.before, currencyCode)}
                style={[styles.price, settling && styles.settling]}
              />
            ) : (
              <Text
                accessibilityState={{ busy: settling }}
                style={[styles.price, { color: color.text }, settling && styles.settling]}
              >
                {formatPrice(lineAmount(item), currencyCode)}
              </Text>
            )}
          </View>
          {discount ? (
            <Text style={[styles.discount, { color: color.error }]}>{discount.note}</Text>
          ) : null}
          {variant || (item.quantity > 1 && item.unit_price != null) ? (
            <Text style={[styles.variant, { color: color.muted }]}>
              {[
                variant,
                item.quantity > 1 && item.unit_price != null
                  ? formatPrice(item.unit_price, currencyCode) + " c/u"
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {problem ? (
        <View style={styles.problem}>
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.discount, { flex: 1, color: color.error }]}
          >
            {problem.note}
          </Text>
          {problem.left ? (
            <LineAction
              label={`Dejar ${problem.left}`}
              onPress={() => void onUpdateQuantity(problem.left)}
            />
          ) : (
            <>
              {onSimilar ? <LineAction label="Ver parecidos" onPress={onSimilar} /> : null}
              <LineAction label="Quitar" onPress={onRemove} />
            </>
          )}
        </View>
      ) : null}
      {problem?.left === 0 ? null : (
        <View style={styles.actions}>
          <Stepper
            compact
            value={quantity}
            min={1}
            onChange={change}
            label={`Cantidad de ${title}`}
          />
          <Pressable
            onPress={onRemove}
            accessibilityRole="button"
            accessibilityLabel={`Quitar ${title} del carrito`}
            hitSlop={8}
            style={styles.remove}
          >
            <Icon name="close" size={18} color={color.muted} />
          </Pressable>
        </View>
      )}
    </View>
  );
});

function LineAction({ label, onPress }: { label: string; onPress: () => void }) {
  const { color } = useUiTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.lineAction}>
      <Text style={{ color: color.action, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  product: { flexDirection: "row", gap: 12, alignItems: "center" },
  row: {
    gap: 4,
    padding: 10,
    marginBottom: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
  },
  thumb: {
    width: 64,
    height: 64,
    borderRadius: 10,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  info: { flex: 1, gap: 6 },
  topLine: { flexDirection: "row", alignItems: "flex-start", flexWrap: "wrap", gap: 6 },
  title: { flexGrow: 1, flexBasis: 100, fontSize: 15, fontWeight: "600" },
  price: { fontSize: 16, fontWeight: "700", fontVariant: ["tabular-nums"] },
  settling: { opacity: 0.4 },
  variant: { fontSize: 13 },
  discount: { fontSize: 13, fontWeight: "600" },
  actions: {
    paddingLeft: 76,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  problem: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 6 },
  lineAction: { minHeight: 44, paddingHorizontal: 8, justifyContent: "center" },
  remove: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
