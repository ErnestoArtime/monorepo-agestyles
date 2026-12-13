import { Icon } from "@agestyles/icons";
import { useUiTheme } from "@agestyles/ui-native";
import { Platform, StyleSheet, Text, View } from "react-native";
import { androidApkUrl } from "../config";
import { useAndroidRelease } from "../hooks/use-android-release";

const businessUrl = "https://descargas.eav-labs.com/releases/agestyles-negocio-latest.apk";

function Download({
  url,
  business = false,
  primary = false,
}: {
  url: string;
  business?: boolean;
  primary?: boolean;
}) {
  const { color } = useUiTheme();
  const { version } = useAndroidRelease(url);
  const name = business ? "Negocio" : "Tienda";
  const ink = primary ? color.onAction : color.action;
  return (
    <a
      href={url}
      aria-label={`Descargar AgeStyles ${name} para Android`}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        flex: "1 1 124px",
        padding: "10px 12px",
        minHeight: 56,
        boxSizing: "border-box",
        borderRadius: 14,
        textDecoration: "none",
        border: "1px solid " + (primary ? color.action : color.border),
        backgroundColor: primary ? color.action : color.surface,
        color: ink,
      }}
    >
      <View style={styles.label}>
        <Text style={{ color: ink, fontWeight: "700", fontSize: 15 }}>{name}</Text>
        <Text style={{ color: primary ? ink : color.muted, fontSize: 12 }}>
          {version ? "APK " + version : "APK"}
        </Text>
      </View>
      <Icon name="arrowDown" size={19} color={ink} />
    </a>
  );
}

export function AndroidAppLink({
  placement = "home",
}: {
  placement?: "home" | "footer" | "business";
}) {
  const { color } = useUiTheme();
  if (Platform.OS !== "web") return null;
  const seller = placement === "business";
  const buyerUrl = seller ? undefined : androidApkUrl();
  if (!seller && !buyerUrl) return null;
  return (
    <View
      style={[
        styles.block,
        seller && { marginTop: 22 },
        placement === "home" && styles.home,
        placement === "footer" && styles.footer,
      ]}
    >
      <View style={styles.heading}>
        <Icon name="phone" size={16} color={color.muted} />
        <Text style={[styles.title, { color: color.text }]}>Descargar para Android</Text>
        <Text style={{ fontSize: 12, color: color.muted }}>7.0 o superior</Text>
      </View>
      <View style={styles.actions}>
        {buyerUrl && <Download url={buyerUrl} primary />}
        <Download url={businessUrl} business />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 10 },
  home: { marginHorizontal: 16, marginTop: 18, marginBottom: 8 },
  footer: { width: "100%", maxWidth: 320 },
  heading: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  title: { fontSize: 14, fontWeight: "600", flexGrow: 1 },
  actions: { flexDirection: "row", gap: 10, flexWrap: "wrap" },
  label: { flex: 1, gap: 2 },
});
