import { mediaVariant } from "@agestyles/api-client/media";
import { formatPrice, lineAmount } from "../lib/format-price";
import { Icon } from "@agestyles/icons";
import { Stepper, useUiTheme } from "@agestyles/ui-native";
import type { HttpTypes } from "@medusajs/types";
import { Image } from "expo-image";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

interface CartItemProps {
  item: HttpTypes.StoreCartLineItem;
  currencyCode?: string;
  onOpen?: () => void;
  onUpdateQuantity: (quantity: number) => void;
  onRemove: () => void;
}

/** Cart row (reference POS style): thumbnail, name, variant, price and compact stepper. */
export const CartItem = React.memo(function CartItem({
  item,
  currencyCode,
  onOpen,
  onUpdateQuantity,
  onRemove,
}: CartItemProps) {
  const { color } = useUiTheme();
  const title = item.product_title || item.title;
  const thumbnail = item.thumbnail || item.variant?.product?.thumbnail;
  const variant =
    item.variant_title && item.variant_title !== "Default" ? item.variant_title : null;

  return (
    <View style={[styles.row, { borderColor: color.border, backgroundColor: color.surface }]}>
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
            <Text style={[styles.price, { color: color.text }]}>
              {formatPrice(lineAmount(item), currencyCode)}
            </Text>
          </View>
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
      <View style={styles.actions}>
        <Stepper
          compact
          value={item.quantity}
          min={1}
          onChange={onUpdateQuantity}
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
    </View>
  );
});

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
  variant: { fontSize: 13 },
  actions: {
    paddingLeft: 76,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  remove: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
