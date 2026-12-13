import { followButtonLabel } from "@agestyles/api-client/store-follows";
import { Icon } from "@agestyles/icons";
import { AppSwitch, useUiTheme } from "@agestyles/ui-native";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useFollows } from "../context/follows-context";

type StoreRef = { id: string; name: string; handle?: string | null; logo?: string | null };

/** «Seguir» / «Siguiendo» for a store: the page of the store and «Vendido por» in the product. */
export function FollowStoreButton({ store }: { store: StoreRef }) {
  const { color } = useUiTheme();
  const { isFollowing, isBusy, toggleFollow } = useFollows();
  const following = isFollowing(store.id);
  const label = followButtonLabel(following, store.name);
  return (
    <Pressable
      onPress={() => void toggleFollow(store)}
      disabled={isBusy(store.id)}
      accessibilityRole="button"
      accessibilityLabel={label.accessibility}
      accessibilityState={{ selected: following, busy: isBusy(store.id) }}
      hitSlop={6}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: following ? color.quietSurface : color.action,
          borderColor: following ? color.border : color.action + "55",
          opacity: isBusy(store.id) ? 0.55 : pressed ? 0.85 : 1,
        },
      ]}
    >
      <Icon
        name={following ? "check" : "plus"}
        size={15}
        color={following ? color.text : color.onAction}
      />
      <Text style={[styles.text, { color: following ? color.text : color.onAction }]}>
        {label.text}
      </Text>
    </Pressable>
  );
}

/** The opt-in alert of a followed store; the push is off until the customer turns it on. */
export function StoreAlertSwitch({ store }: { store: StoreRef }) {
  const { color } = useUiTheme();
  const { alertOn, isBusy, setAlert } = useFollows();
  return (
    <View style={styles.alertRow}>
      <Icon name="bell" size={16} color={color.muted} />
      <Text style={[styles.alertTitle, { color: color.text }]}>Avisarme de productos nuevos</Text>
      <AppSwitch
        value={alertOn(store.id)}
        disabled={isBusy(store.id)}
        onValueChange={(value) => void setAlert(store, value)}
        accessibilityLabel={`Avisarme de productos nuevos de ${store.name}`}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 22,
    borderWidth: 1,
  },
  text: { fontSize: 14, fontWeight: "600" },
  alertRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 },

  alertTitle: { flex: 1, fontSize: 14, fontWeight: "500" },
});
