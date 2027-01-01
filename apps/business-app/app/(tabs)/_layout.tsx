import { BusinessHeader } from "../../components/business-header";

import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Redirect, Tabs, type Href } from "expo-router";
import { Icon, IconName } from "@agestyles/icons";
import { Platform, Text, useWindowDimensions } from "react-native";

import { hasPermission } from "../../components/operation-list";
import { useAdmin } from "../../context/admin-context";
import { useBusiness } from "../../context/business-context";
import { useBusinessTheme } from "../../hooks/use-business-theme";
import { useResponsive } from "../../hooks/use-responsive";

const icons: Record<string, IconName> = {
  index: "home",
  products: "package",
  inventory: "warehouse",
  orders: "list",
  more: "more",
};
const labels: Record<string, string> = {
  index: "Resumen",
  products: "Productos",
  inventory: "Inventario",
  orders: "Pedidos",
  more: "Más",
};

export default function BusinessTabs() {
  const { member, ready, seller } = useBusiness();
  const { admin } = useAdmin();
  const { bottom } = useSafeAreaInsets();
  const largeText = useWindowDimensions().fontScale >= 1.2;
  const theme = useBusinessTheme();

  const { isWideWeb } = useResponsive();
  // The tabs are one store's: without it there is nothing to show here.
  if (ready && !seller) return <Redirect href={(admin ? "/admin" : "/entrada") as Href} />;
  return (
    <Tabs
      // In a browser «Atrás» returns to the section before, not always to Resumen (AG-304).
      backBehavior={Platform.OS === "web" ? "fullHistory" : undefined}
      screenOptions={({ route }) => ({
        // Browsers draw their own top bar; Android Chrome's safe-area inset doubled the header.
        ...(Platform.OS === "web" ? { headerStatusBarHeight: 0 } : {}),
        // In a wide browser the side menu replaces the app header and the tab bar.
        headerShown: !isWideWeb,
        header: ({ options }) => (
          <BusinessHeader title={options.title} back={route.name === "team"} />
        ),
        tabBarActiveTintColor: theme.action,
        tabBarInactiveTintColor: theme.muted,
        tabBarStyle: {
          ...(isWideWeb ? { display: "none" as const } : {}),
          backgroundColor: theme.surface,
          borderTopColor: theme.border,
          minHeight: (largeText ? 72 : 62) + bottom,
          paddingTop: 5,
          paddingBottom: 5 + bottom,
        },
        tabBarHideOnKeyboard: true,
        tabBarAccessibilityLabel: labels[route.name],
        tabBarLabel: largeText
          ? ({ color }) => (
              <Text
                style={{ color, fontSize: 11, textAlign: "center" }}
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.3}
              >
                {labels[route.name]}
              </Text>
            )
          : labels[route.name],
        tabBarIcon: ({ color, focused }) => (
          <Icon
            name={icons[route.name] ?? "more"}
            size={22}
            color={focused ? theme.action : color}
          />
        ),
      })}
    >
      <Tabs.Screen name="index" options={{ title: "Resumen" }} />
      <Tabs.Screen
        name="products"
        options={{ title: "Productos", href: hasPermission(member, "products") ? undefined : null }}
      />
      <Tabs.Screen
        name="inventory"
        options={{
          title: "Inventario",
          href: hasPermission(member, "inventory_items") ? undefined : null,
        }}
      />
      <Tabs.Screen
        name="orders"
        options={{ title: "Pedidos", href: hasPermission(member, "orders") ? undefined : null }}
      />
      <Tabs.Screen name="more" options={{ title: "Más" }} />
      <Tabs.Screen name="team" options={{ title: "Equipo y permisos", href: null }} />
    </Tabs>
  );
}
