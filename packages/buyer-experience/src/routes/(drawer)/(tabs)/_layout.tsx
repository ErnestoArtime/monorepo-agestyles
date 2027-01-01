import { PopWhen, useAndroidTracking } from "@agestyles/ui-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Platform, useWindowDimensions } from "react-native";
import { useColorScheme } from "../../../hooks/use-color-scheme";
import { Tabs, useSegments } from "expo-router";
import React from "react";

import { WebScrollFrame } from "../../../components/web-scroll-frame";
import { HapticTab } from "../../../components/haptic-tab";
import { MenuButton } from "../../../components/menu-button";
import { Icon } from "@agestyles/icons";
import { Colors } from "../../../constants/theme";
import { useCart } from "../../../context/cart-context";
import { useResponsive } from "../../../hooks/use-responsive";
import { webContentStyle, webPageHeaderOption } from "../../../components/web-page-header";

export default function TabLayout() {
  const segments: readonly string[] = useSegments();
  const productPage = segments.at(-2) === "product";
  const tracking = useAndroidTracking();
  const colorScheme = useColorScheme();
  const { cart } = useCart();
  const { isWideWeb } = useResponsive();

  const { bottom } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  // Units, as the cart itself says, not different products.
  const itemCount = cart?.items?.reduce((sum, item) => sum + item.quantity, 0) ?? 0;

  const tabs = (
    <Tabs
      // In a browser each page visited is a step of «Atrás»; without this, opening «Tiendas» took
      // the place of the home page and going back left the site (AG-301).
      backBehavior={Platform.OS === "web" ? "fullHistory" : "firstRoute"}
      screenOptions={{
        // Wide browsers: a page heading under the website top bar, not a second app bar.
        ...webPageHeaderOption(isWideWeb),
        // First-level pages keep the menu button on phones and narrow browsers.
        ...(isWideWeb ? {} : { headerLeft: () => <MenuButton /> }),
        // In a browser the bar above the page belongs to the browser; Android Chrome still
        // reports a top safe-area inset, which doubled the header height (AG-24).
        ...(Platform.OS === "web" ? { headerStatusBarHeight: 0 } : {}),
        tabBarActiveTintColor: Colors[colorScheme ?? "light"].tint,
        tabBarInactiveTintColor: Colors[colorScheme ?? "light"].tabIconDefault,
        tabBarStyle: {
          // Wide browsers get the website top bar instead of the app's tab bar.
          ...(isWideWeb || productPage ? { display: "none" as const } : {}),
          backgroundColor: Colors[colorScheme ?? "light"].cardBackground,
          borderTopColor: Colors[colorScheme ?? "light"].border,
          height: (fontScale >= 1.2 ? 76 : 68) + bottom,
          paddingTop: 8,
          paddingBottom: 8 + bottom,
        },
        tabBarActiveBackgroundColor: "transparent",
        tabBarItemStyle: { borderRadius: 14, marginHorizontal: 3 },
        tabBarLabelStyle: { fontSize: 12, fontWeight: "600", letterSpacing: tracking },
        tabBarHideOnKeyboard: true,
        headerShown: true,
        headerStyle: { backgroundColor: Colors[colorScheme ?? "light"].cardBackground },
        headerTintColor: Colors[colorScheme ?? "light"].text,
        headerShadowVisible: false,
        tabBarButton: HapticTab,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="compare"
        options={{
          href: null,
          title: "Comparar productos",
          ...(isWideWeb ? { sceneStyle: webContentStyle } : {}),
        }}
      />
      <Tabs.Screen
        name="stores"
        options={{
          href: null,
          title: "Tiendas",
          ...(isWideWeb ? { sceneStyle: webContentStyle } : {}),
        }}
      />
      <Tabs.Screen
        name="(home)"
        options={{
          title: "Catálogo",
          tabBarIcon: ({ color }) => <Icon name="home" size={24} color={color} />,
          headerShown: false, // Let the home stack manage its own headers
        }}
      />
      <Tabs.Screen
        name="(cart)"
        options={{
          title: "Carrito",
          tabBarIcon: ({ color }) => (
            <PopWhen active={itemCount > 0} count={itemCount}>
              <Icon name="shoppingCart" size={24} color={color} />
            </PopWhen>
          ),
          tabBarBadge: itemCount > 0 ? itemCount : undefined,
          tabBarBadgeStyle: {
            color: Colors[colorScheme ?? "light"].onTint,
            backgroundColor: Colors[colorScheme ?? "light"].tint,
          },
          headerShown: false, // Let the cart stack manage its own headers
        }}
      />
      <Tabs.Screen
        name="favorites"
        options={{
          // The page has its own title; the website top bar replaces the app header.
          headerShown: !isWideWeb,
          title: "Favoritos",
          tabBarIcon: ({ color }) => <Icon name="heart" size={23} color={color} />,
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: "Cuenta",
          tabBarIcon: ({ color }) => <Icon name="user" size={24} color={color} />,
          headerShown: false,
        }}
      />
    </Tabs>
  );
  return <WebScrollFrame>{tabs}</WebScrollFrame>;
}
