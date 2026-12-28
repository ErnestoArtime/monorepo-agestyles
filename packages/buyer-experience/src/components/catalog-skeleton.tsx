import { SkeletonBlock } from "@agestyles/ui-native";
import { StyleSheet, View } from "react-native";
import { Colors } from "../constants/theme";
import { useColorScheme } from "../hooks/use-color-scheme";
import { CONTENT_MAX, useResponsive } from "../hooks/use-responsive";

/** Product cards still to come, in the place they will take. */
export function ProductGridSkeleton({ columns, rows = 2 }: { columns: number; rows?: number }) {
  const { isWideWeb } = useResponsive();
  return (
    <View
      accessibilityLabel="Cargando productos"
      accessibilityLiveRegion="polite"
      style={[styles.grid, isWideWeb && styles.wide]}
    >
      {Array.from({ length: rows }, (_, row) => (
        <View key={row} style={styles.row}>
          {Array.from({ length: columns }, (_, column) => (
            <View key={column} style={styles.card}>
              <SkeletonBlock width="100%" height={isWideWeb ? 260 : 190} radius={14} />
              <SkeletonBlock width="85%" height={14} />
              <SkeletonBlock width="45%" height={16} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** The shape of the home page while it loads, instead of an empty screen (AG-210). */
export function CatalogSkeleton() {
  const colors = Colors[useColorScheme() ?? "light"];
  const { isWideWeb, columns } = useResponsive();
  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      <View style={[styles.top, isWideWeb && styles.wide]}>
        <SkeletonBlock width="100%" height={48} radius={24} />
        <SkeletonBlock width="100%" height={isWideWeb ? 320 : 212} radius={16} />
        <View style={styles.pills}>
          {[96, 74, 110].map((width) => (
            <SkeletonBlock key={width} width={width} height={36} radius={18} />
          ))}
        </View>
      </View>
      <ProductGridSkeleton columns={columns} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, overflow: "hidden", paddingTop: 16, gap: 18 },
  top: { paddingHorizontal: 16, gap: 16 },
  pills: { flexDirection: "row", gap: 8 },
  grid: { paddingHorizontal: 16, gap: 18 },
  row: { flexDirection: "row", gap: 12 },
  card: { flex: 1, gap: 8 },
  wide: { width: "100%", maxWidth: CONTENT_MAX, alignSelf: "center" },
});
