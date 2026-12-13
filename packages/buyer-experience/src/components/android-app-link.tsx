import { Icon } from "@agestyles/icons";
import { useUiTheme } from "@agestyles/ui-native";
import { Platform, StyleSheet, Text, View } from "react-native";
import { androidApkUrl } from "../config";
import { useAndroidRelease } from "../hooks/use-android-release";

type Props = { placement?: "home" | "footer" } | { placement: "business"; url: string };

export function AndroidAppLink(props: Props) {
  if (Platform.OS !== "web") return null;
  const url = props.placement === "business" ? props.url : androidApkUrl();
  if (!url) return null;
  return <Download url={url} placement={props.placement ?? "home"} />;
}

function Download({ url, placement }: { url: string; placement: "home" | "footer" | "business" }) {
  const { color } = useUiTheme();
  const { version } = useAndroidRelease(url);
  const seller = placement === "business";
  const name = seller ? "Negocio" : "Tienda";
  return (
    <View
      style={[
        placement === "home" && styles.home,
        seller && styles.business,
        placement === "footer" && styles.footer,
      ]}
    >
      <a
        href={url}
        aria-label={`Descargar AgeStyles ${name} para Android`}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: 12,
          boxSizing: "border-box",
          borderRadius: 16,
          textDecoration: "none",
          border: "1px solid " + color.border,
          backgroundColor: color.surface,
          color: color.action,
        }}
      >
        <View style={[styles.mark, { backgroundColor: color.action }]}>
          <Icon name={seller ? "store" : "shoppingBag"} size={21} color={color.onAction} />
        </View>
        <View style={styles.label}>
          <Text style={{ color: color.text, fontWeight: "700", fontSize: 15 }}>
            AgeStyles {name}
          </Text>
          <Text style={{ color: color.muted, fontSize: 12 }}>
            Android 7.0+{version ? " · APK " + version : " · APK"}
          </Text>
        </View>
        <View style={styles.action}>
          <Icon name="arrowDown" size={17} color={color.action} />
          <Text style={{ fontWeight: "600", color: color.action, fontSize: 13 }}>Descargar</Text>
        </View>
      </a>
    </View>
  );
}

const styles = StyleSheet.create({
  home: { marginHorizontal: 16, marginTop: 16, marginBottom: 6 },
  footer: { width: "100%", maxWidth: 330 },
  business: { marginTop: 22 },
  mark: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  label: { flex: 1, minWidth: 0, gap: 3 },
  action: { flexDirection: "row", alignItems: "center", gap: 5 },
});
