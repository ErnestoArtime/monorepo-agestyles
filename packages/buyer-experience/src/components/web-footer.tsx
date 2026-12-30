import { AndroidAppLink } from "./android-app-link";
import { useRouter, type Href } from "expo-router";
import React, { useMemo } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { BrandLockup } from "./brand-lockup";
import { useShoppingHelp } from "./shopping-help";
import { Colors } from "../constants/theme";
import { useColorScheme } from "../hooks/use-color-scheme";
import { useCupRate } from "../hooks/use-cup-rate";
import { CONTENT_MAX } from "../hooks/use-responsive";
import { buyerHref, buyerPath, publicStoreUrl } from "../config";

import { rateSourceLine } from "@agestyles/api-client/exchange-rate";

const HOME = "/(drawer)/(tabs)/(home)";

/** Website footer for wide browsers: site map, account links and the Android app. */
export function WebFooter() {
  const colors = Colors[useColorScheme() ?? "light"];
  const styles = useMemo(() => createStyles(colors), [colors]);
  const router = useRouter();
  const help = useShoppingHelp();

  const cupSource = rateSourceLine(useCupRate());

  const link = (label: string, href: Href) => (
    <Pressable key={label} onPress={() => router.push(href)} accessibilityRole="link">
      {({ hovered }: { hovered?: boolean; pressed: boolean }) => (
        <Text style={[styles.link, hovered && styles.linkHover]}>{label}</Text>
      )}
    </Pressable>
  );

  /** The legal pages are plain files of the Tienda website (AG-162), outside the app. */
  const externalLink = (label: string, path: string) => (
    <Pressable
      key={label}
      onPress={() => void Linking.openURL(publicStoreUrl(path))}
      accessibilityRole="link"
    >
      {({ hovered }: { hovered?: boolean; pressed: boolean }) => (
        <Text style={[styles.link, hovered && styles.linkHover]}>{label}</Text>
      )}
    </Pressable>
  );

  return (
    <View style={styles.footer} role="contentinfo">
      <View style={styles.inner}>
        <View style={styles.about}>
          <BrandLockup />
          <Text style={styles.text}>
            Productos de distintas tiendas en un solo lugar. Compara ofertas y compra con envío o
            recogida.
          </Text>
        </View>
        <View style={styles.column}>
          <Text style={styles.heading}>Comprar</Text>
          {link("Inicio", buyerHref(HOME))}
          {link("Todos los productos", {
            pathname: buyerPath(HOME),
            params: { filtro: "todos" },
          } as Href)}
          {link("Novedades", {
            pathname: buyerPath(HOME),
            params: { filtro: "novedades" },
          } as Href)}
          {link("Tiendas", buyerHref("/stores"))}
        </View>
        <View style={styles.column}>
          <Text style={styles.heading}>Tu cuenta</Text>
          {link("Favoritos", buyerHref("/(drawer)/(tabs)/favorites"))}
          {link("Mis pedidos", buyerHref("/(drawer)/(tabs)/account/orders"))}
          {link("Carrito", buyerHref("/(drawer)/(tabs)/(cart)"))}
        </View>
        <View style={styles.column}>
          <Text style={styles.heading}>AgeStyles</Text>
          <Pressable onPress={() => help("", "contact")} accessibilityRole="link">
            {({ hovered }: { hovered?: boolean; pressed: boolean }) => (
              <Text style={[styles.link, hovered && styles.linkHover]}>Contacto</Text>
            )}
          </Pressable>
          {externalLink("Privacidad", "/privacidad")}
          {externalLink("Términos", "/terminos")}
          {externalLink("Cookies", "/cookies")}
        </View>
        <AndroidAppLink placement="footer" />
      </View>
      <View style={[styles.inner, styles.legal]}>
        <Text style={styles.small}>
          © {new Date().getFullYear()} AgeStyles · Fase piloto: los pedidos son reales; si algo
          falla,{" "}
          <Text
            accessibilityRole="link"
            onPress={() => help("", "contact")}
            style={{ color: colors.tint, fontWeight: "600" }}
          >
            avísanos
          </Text>
          .
        </Text>
        {cupSource ? <Text style={styles.small}>Equivalencias en CUP: {cupSource}.</Text> : null}
      </View>
    </View>
  );
}

const createStyles = (colors: (typeof Colors)[keyof typeof Colors]) =>
  StyleSheet.create({
    footer: {
      marginTop: 48,
      paddingTop: 36,
      paddingBottom: 28,
      backgroundColor: colors.cardBackground,
      borderTopColor: colors.border,
      borderTopWidth: StyleSheet.hairlineWidth,
      gap: 28,
    },
    inner: {
      width: "100%",
      maxWidth: CONTENT_MAX,
      alignSelf: "center",
      paddingHorizontal: 16,
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 40,
    },
    about: { flexBasis: 300, flexGrow: 1, gap: 12 },
    column: { minWidth: 160, gap: 10 },
    heading: {
      color: colors.text,
      fontSize: 13,
      fontWeight: "700",
      textTransform: "uppercase",
      letterSpacing: 0.6,
    },
    text: { color: colors.icon, fontSize: 14, lineHeight: 21, maxWidth: 360 },
    link: { color: colors.icon, fontSize: 14 },
    linkHover: { color: colors.text, textDecorationLine: "underline" },

    small: { color: colors.icon, fontSize: 12 },
    legal: {
      paddingTop: 18,
      borderTopColor: colors.border,
      borderTopWidth: StyleSheet.hairlineWidth,
    },
  });
