import { Icon } from "@agestyles/icons";
import { PopWhen, useUiTheme } from "@agestyles/ui-native";
import React from "react";
import { Pressable, StyleSheet } from "react-native";
import { useFavorites } from "../context/favorites-context";

/** Saves the product being viewed, next to «Compartir» (AG-163); the cards have their own heart. */
export function FavoriteButton({ product }: { product: { id: string; title?: string | null } }) {
  const { color } = useUiTheme();
  const { isFavorite, toggleFavorite, ready } = useFavorites();
  const favorite = isFavorite(product.id);
  const title = product.title ?? "Producto";
  return (
    <Pressable
      onPress={() => void toggleFavorite(product.id).catch(() => undefined)}
      disabled={!ready}
      accessibilityRole="button"
      accessibilityLabel={
        favorite ? `Quitar ${title} de favoritos` : `Guardar ${title} en favoritos`
      }
      accessibilityState={{ selected: favorite }}
      style={({ pressed }: { pressed: boolean }) => [
        styles.square,
        {
          borderColor: color.border,
          backgroundColor: pressed ? color.placeholder : color.surface,
        },
      ]}
    >
      <PopWhen active={favorite}>
        <Icon
          name="heart"
          size={18}
          color={favorite ? color.error : color.text}
          fill={favorite ? color.error : "none"}
        />
      </PopWhen>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  square: {
    width: 44,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
