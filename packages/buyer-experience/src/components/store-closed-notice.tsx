import { closureReturn } from "@agestyles/api-client/store-closure";
import { Icon } from "@agestyles/icons";
import { useUiTheme } from "@agestyles/ui-native";
import { StyleSheet, Text, View } from "react-native";
import { useStoreDirectory } from "../hooks/use-store-directory";

/** «Cerrada por ahora» of a store (AG-257), where its products cannot be bought. */
export function StoreClosedNotice({ sellerId }: { sellerId: string }) {
  const { color } = useUiTheme();
  const closure = useStoreDirectory().get(sellerId)?.closure;
  if (!closure) return null;
  const back = closureReturn(closure);
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.notice, { backgroundColor: color.quietSurface, borderColor: color.border }]}
    >
      <Icon name="store" size={20} color={color.muted} />
      <View style={styles.text}>
        <Text style={[styles.title, { color: color.text }]}>Tienda cerrada por ahora</Text>
        <Text style={{ color: color.muted, lineHeight: 20 }}>
          {[closure.note, back ? `${back}.` : "No admite pedidos todavía."]
            .filter(Boolean)
            .join(" ")}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  notice: {
    flexDirection: "row",
    gap: 12,
    padding: 14,
    borderWidth: 1,
    borderRadius: 12,
    marginVertical: 8,
  },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: "700" },
});
